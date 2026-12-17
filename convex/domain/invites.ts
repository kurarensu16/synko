import { getAuthUserId } from '@convex-dev/auth/server';
import type { Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { recordActivity } from '../lib/activity';
import { generateInviteToken, sha256Hex } from '../lib/crypto';
import { appError } from '../lib/errors';
import { assertOrgOwnership, assertPermission, type ServiceContext } from '../lib/permissions';

export type InviteRole = 'admin' | 'member' | 'viewer';

export async function createInviteDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    role: InviteRole;
    email?: string;
    expiresInDays?: number;
  },
) {
  if (serviceCtx.actorType === 'agent') {
    throw appError('FORBIDDEN', 'MCP agents cannot create workspace invites.');
  }
  assertPermission(serviceCtx, { minRole: 'admin' });

  const days = Math.min(Math.max(Math.round(input.expiresInDays ?? 7), 1), 30);
  const expiresAt = Date.now() + days * 24 * 60 * 60 * 1000;
  const normalizedEmail = input.email?.trim().toLowerCase() || undefined;
  if (normalizedEmail && !normalizedEmail.includes('@')) {
    throw appError('VALIDATION_ERROR', 'Please enter a valid email address or leave blank.');
  }

  const { rawToken, tokenPrefix, tokenHash } = await generateInviteToken();
  const inviteId = await ctx.db.insert('organizationInvites', {
    organizationId: serviceCtx.organizationId,
    role: input.role,
    ...(normalizedEmail ? { email: normalizedEmail } : {}),
    tokenPrefix,
    tokenHash,
    createdBy: serviceCtx.profileId,
    expiresAt,
  });

  await recordActivity(ctx, serviceCtx, {
    action: 'organization.invite_created',
    entityType: 'organization_invite',
    entityId: inviteId,
    metadata: { role: input.role, email: normalizedEmail ?? null, expiresAt },
  });

  return {
    invite: {
      id: inviteId,
      role: input.role,
      email: normalizedEmail ?? null,
      tokenPrefix,
      expiresAt,
    },
    rawToken,
  };
}

export async function listInvitesDomain(ctx: QueryCtx, serviceCtx: ServiceContext) {
  assertPermission(serviceCtx, { minRole: 'admin' });

  const invites = await ctx.db
    .query('organizationInvites')
    .withIndex('by_org', (q) => q.eq('organizationId', serviceCtx.organizationId))
    .order('desc')
    .take(50);

  const now = Date.now();
  return await Promise.all(
    invites.map(async (inv) => {
      const [creator, acceptor] = await Promise.all([
        ctx.db.get(inv.createdBy),
        inv.acceptedBy ? ctx.db.get(inv.acceptedBy) : Promise.resolve(null),
      ]);
      const status: 'active' | 'accepted' | 'revoked' | 'expired' = inv.acceptedAt
        ? 'accepted'
        : inv.revokedAt
          ? 'revoked'
          : inv.expiresAt <= now
            ? 'expired'
            : 'active';

      return {
        id: inv._id,
        role: inv.role,
        email: inv.email ?? null,
        tokenPrefix: inv.tokenPrefix,
        status,
        expiresAt: inv.expiresAt,
        createdAt: inv._creationTime,
        createdByName: creator?.displayName ?? 'Admin',
        acceptedByName: acceptor?.displayName ?? null,
        acceptedAt: inv.acceptedAt ?? null,
      };
    }),
  );
}

export async function revokeInviteDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: { inviteId: Id<'organizationInvites'> },
) {
  if (serviceCtx.actorType === 'agent') {
    throw appError('FORBIDDEN', 'MCP agents cannot revoke workspace invites.');
  }
  assertPermission(serviceCtx, { minRole: 'admin' });
  const invite = assertOrgOwnership(
    await ctx.db.get(input.inviteId),
    serviceCtx,
    'Workspace invite',
  );

  if (invite.acceptedAt) {
    throw appError('CONFLICT', 'This invite has already been accepted.');
  }

  await ctx.db.patch(invite._id, { revokedAt: Date.now() });
  await recordActivity(ctx, serviceCtx, {
    action: 'organization.invite_revoked',
    entityType: 'organization_invite',
    entityId: invite._id,
    metadata: { tokenPrefix: invite.tokenPrefix },
  });

  return { revoked: true, id: invite._id };
}

export async function previewInviteForUserDomain(
  ctx: QueryCtx,
  userId: Id<'users'>,
  rawToken: string,
) {
  const trimmed = rawToken.trim();
  if (!trimmed.startsWith('sy_inv_')) {
    return { valid: false as const, reason: 'Invalid invite link.' };
  }

  const tokenHash = await sha256Hex(trimmed);
  const invite = await ctx.db
    .query('organizationInvites')
    .withIndex('by_token_hash', (q) => q.eq('tokenHash', tokenHash))
    .unique();

  if (!invite) {
    return { valid: false as const, reason: 'Invite link not found.' };
  }
  if (invite.revokedAt) {
    return { valid: false as const, reason: 'This invite link has been revoked.' };
  }
  if (invite.acceptedAt) {
    return { valid: false as const, reason: 'This invite link has already been used.' };
  }
  if (invite.expiresAt <= Date.now()) {
    return { valid: false as const, reason: 'This invite link has expired.' };
  }

  const org = await ctx.db.get(invite.organizationId);
  if (!org) {
    return { valid: false as const, reason: 'Workspace no longer exists.' };
  }

  const existingMember = await ctx.db
    .query('organizationMembers')
    .withIndex('by_org_user', (q) =>
      q.eq('organizationId', invite.organizationId).eq('userId', userId),
    )
    .unique();

  return {
    valid: true as const,
    organizationId: org._id,
    organizationName: org.name,
    role: invite.role,
    emailRestricted: invite.email ?? null,
    expiresAt: invite.expiresAt,
    alreadyMember: Boolean(existingMember),
  };
}

export async function previewInviteDomain(ctx: QueryCtx, rawToken: string) {
  const userId = await getAuthUserId(ctx);
  if (!userId) {
    throw appError('UNAUTHORIZED', 'Sign in to preview this workspace invite.');
  }
  return await previewInviteForUserDomain(ctx, userId, rawToken);
}

export async function acceptInviteForUserDomain(
  ctx: MutationCtx,
  userId: Id<'users'>,
  rawToken: string,
) {
  const trimmed = rawToken.trim();
  if (!trimmed.startsWith('sy_inv_')) {
    throw appError('VALIDATION_ERROR', 'Invalid invite link.');
  }

  const tokenHash = await sha256Hex(trimmed);
  const invite = await ctx.db
    .query('organizationInvites')
    .withIndex('by_token_hash', (q) => q.eq('tokenHash', tokenHash))
    .unique();

  if (!invite || invite.revokedAt) {
    throw appError('NOT_FOUND', 'Invite link is invalid or has been revoked.');
  }
  if (invite.acceptedAt) {
    throw appError('CONFLICT', 'This invite link has already been used.');
  }
  if (invite.expiresAt <= Date.now()) {
    throw appError('VALIDATION_ERROR', 'This invite link has expired.');
  }

  const org = await ctx.db.get(invite.organizationId);
  if (!org) {
    throw appError('NOT_FOUND', 'Workspace not found.');
  }

  const profile = await ctx.db
    .query('profiles')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .unique();
  if (!profile) {
    throw appError('UNAUTHORIZED', 'User profile not initialized.');
  }

  if (invite.email && profile.email.toLowerCase() !== invite.email.toLowerCase()) {
    throw appError(
      'FORBIDDEN',
      `This invite is restricted to ${invite.email}.`,
    );
  }

  const existingMember = await ctx.db
    .query('organizationMembers')
    .withIndex('by_org_user', (q) =>
      q.eq('organizationId', org._id).eq('userId', userId),
    )
    .unique();

  if (existingMember) {
    return {
      joined: false,
      alreadyMember: true,
      organizationId: org._id,
      organizationName: org.name,
      role: existingMember.role,
    };
  }

  const now = Date.now();
  await ctx.db.insert('organizationMembers', {
    organizationId: org._id,
    profileId: profile._id,
    userId,
    role: invite.role,
    joinedAt: now,
  });

  await ctx.db.patch(invite._id, {
    acceptedBy: profile._id,
    acceptedAt: now,
  });

  await recordActivity(
    ctx,
    {
      userId,
      profileId: profile._id,
      organizationId: org._id,
      role: invite.role,
      actorType: 'user',
    },
    {
      action: 'member.joined_via_invite',
      entityType: 'organization_member',
      entityId: profile._id,
      metadata: { role: invite.role, invitePrefix: invite.tokenPrefix },
    },
  );

  return {
    joined: true,
    alreadyMember: false,
    organizationId: org._id,
    organizationName: org.name,
    role: invite.role,
  };
}

export async function acceptInviteDomain(ctx: MutationCtx, rawToken: string) {
  const userId = await getAuthUserId(ctx);
  if (!userId) {
    throw appError('UNAUTHORIZED', 'Sign in to accept this workspace invite.');
  }
  return await acceptInviteForUserDomain(ctx, userId, rawToken);
}
