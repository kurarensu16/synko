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
    projectId?: Id<'projects'>;
    projectRole?: InviteRole;
    email?: string;
    expiresInDays?: number;
  },
) {
  if (serviceCtx.actorType === 'agent') {
    throw appError('FORBIDDEN', 'MCP agents cannot create workspace invites.');
  }

  let targetProjectName: string | null = null;
  let effectiveWorkspaceRole: InviteRole = input.role;
  let effectiveProjectRole: InviteRole | undefined = undefined;

  if (input.projectId) {
    assertPermission(serviceCtx, { minRole: 'admin', projectId: input.projectId });
    const project = assertOrgOwnership(
      await ctx.db.get(input.projectId),
      serviceCtx,
      'Project',
    );
    targetProjectName = project.name;
    // Project-scoped invites grant minimal workspace role ('viewer') so the invitee
    // cannot see other private projects or create new workspace projects.
    effectiveWorkspaceRole = 'viewer';
    effectiveProjectRole = input.projectRole ?? input.role;
  } else {
    assertPermission(serviceCtx, { minRole: 'admin' });
  }

  const days = Math.min(Math.max(Math.round(input.expiresInDays ?? 7), 1), 30);
  const expiresAt = Date.now() + days * 24 * 60 * 60 * 1000;
  const normalizedEmail = input.email?.trim().toLowerCase() || undefined;
  if (normalizedEmail && !normalizedEmail.includes('@')) {
    throw appError('VALIDATION_ERROR', 'Please enter a valid email address or leave blank.');
  }

  const { rawToken, tokenPrefix, tokenHash } = await generateInviteToken();
  const inviteId = await ctx.db.insert('organizationInvites', {
    organizationId: serviceCtx.organizationId,
    role: effectiveWorkspaceRole,
    ...(input.projectId ? { projectId: input.projectId } : {}),
    ...(effectiveProjectRole ? { projectRole: effectiveProjectRole } : {}),
    ...(normalizedEmail ? { email: normalizedEmail } : {}),
    tokenPrefix,
    tokenHash,
    createdBy: serviceCtx.profileId,
    expiresAt,
  });

  await recordActivity(ctx, serviceCtx, {
    ...(input.projectId ? { projectId: input.projectId } : {}),
    action: input.projectId ? 'project.invite_created' : 'organization.invite_created',
    entityType: 'organization_invite',
    entityId: inviteId,
    metadata: {
      role: effectiveProjectRole ?? effectiveWorkspaceRole,
      projectId: input.projectId ?? null,
      projectName: targetProjectName,
      email: normalizedEmail ?? null,
      expiresAt,
    },
  });

  return {
    invite: {
      id: inviteId,
      role: effectiveWorkspaceRole,
      projectId: input.projectId ?? null,
      projectName: targetProjectName,
      projectRole: effectiveProjectRole ?? null,
      email: normalizedEmail ?? null,
      tokenPrefix,
      expiresAt,
    },
    rawToken,
  };
}

export async function listInvitesDomain(
  ctx: QueryCtx,
  serviceCtx: ServiceContext,
  input?: { projectId?: Id<'projects'> },
) {
  if (input?.projectId) {
    assertPermission(serviceCtx, { minRole: 'admin', projectId: input.projectId });
    assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');
  } else {
    assertPermission(serviceCtx, { minRole: 'admin' });
  }

  const rawInvites = await ctx.db
    .query('organizationInvites')
    .withIndex('by_org', (q) => q.eq('organizationId', serviceCtx.organizationId))
    .order('desc')
    .take(50);

  const invites = input?.projectId
    ? rawInvites.filter((inv) => inv.projectId === input.projectId)
    : rawInvites;

  const now = Date.now();
  return await Promise.all(
    invites.map(async (inv) => {
      const [creator, acceptor, project] = await Promise.all([
        ctx.db.get(inv.createdBy),
        inv.acceptedBy ? ctx.db.get(inv.acceptedBy) : Promise.resolve(null),
        inv.projectId ? ctx.db.get(inv.projectId) : Promise.resolve(null),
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
        projectId: inv.projectId ?? null,
        projectName: project?.name ?? null,
        projectRole: inv.projectRole ?? null,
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
  const invite = assertOrgOwnership(
    await ctx.db.get(input.inviteId),
    serviceCtx,
    'Workspace invite',
  );
  if (invite.projectId) {
    assertPermission(serviceCtx, { minRole: 'admin', projectId: invite.projectId });
  } else {
    assertPermission(serviceCtx, { minRole: 'admin' });
  }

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

  const [existingMember, targetProject, existingProjectMember] = await Promise.all([
    ctx.db
      .query('organizationMembers')
      .withIndex('by_org_user', (q) =>
        q.eq('organizationId', invite.organizationId).eq('userId', userId),
      )
      .unique(),
    invite.projectId ? ctx.db.get(invite.projectId) : Promise.resolve(null),
    invite.projectId
      ? ctx.db
          .query('projectMembers')
          .withIndex('by_project_user', (q) =>
            q.eq('projectId', invite.projectId!).eq('userId', userId),
          )
          .unique()
      : Promise.resolve(null),
  ]);

  if (invite.projectId && !targetProject) {
    return { valid: false as const, reason: 'Target project no longer exists.' };
  }

  return {
    valid: true as const,
    organizationId: org._id,
    organizationName: org.name,
    role: invite.projectRole ?? invite.role,
    projectId: targetProject?._id ?? null,
    projectName: targetProject?.name ?? null,
    projectKey: targetProject?.key ?? null,
    projectRole: invite.projectRole ?? null,
    emailRestricted: invite.email ?? null,
    expiresAt: invite.expiresAt,
    alreadyMember: invite.projectId
      ? Boolean(existingProjectMember) || existingMember?.role === 'owner'
      : Boolean(existingMember),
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

  const targetProject = invite.projectId ? await ctx.db.get(invite.projectId) : null;
  if (invite.projectId && !targetProject) {
    throw appError('NOT_FOUND', 'Target project no longer exists.');
  }

  // Workspace-wide invite: if already in workspace, return early without consuming invite
  if (!invite.projectId && existingMember) {
    return {
      joined: false,
      alreadyMember: true,
      organizationId: org._id,
      organizationName: org.name,
      projectId: null,
      projectName: null,
      role: existingMember.role,
    };
  }

  const now = Date.now();
  let effectiveOrgRole = existingMember?.role ?? invite.role;

  if (!existingMember) {
    await ctx.db.insert('organizationMembers', {
      organizationId: org._id,
      profileId: profile._id,
      userId,
      role: invite.projectId ? 'viewer' : invite.role,
      joinedAt: now,
    });
    effectiveOrgRole = invite.projectId ? 'viewer' : invite.role;
  }

  if (invite.projectId && targetProject) {
    const projectRole = invite.projectRole ?? invite.role;
    const existingProjectMember = await ctx.db
      .query('projectMembers')
      .withIndex('by_project_user', (q) =>
        q.eq('projectId', invite.projectId!).eq('userId', userId),
      )
      .unique();

    if (existingProjectMember) {
      await ctx.db.patch(existingProjectMember._id, { role: projectRole });
    } else if (existingMember?.role !== 'owner') {
      await ctx.db.insert('projectMembers', {
        organizationId: org._id,
        projectId: invite.projectId,
        profileId: profile._id,
        userId,
        role: projectRole,
        joinedAt: now,
      });
    }
  }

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
      role: effectiveOrgRole,
      actorType: 'user',
    },
    {
      ...(invite.projectId ? { projectId: invite.projectId } : {}),
      action: invite.projectId
        ? 'project.member_joined_via_invite'
        : 'member.joined_via_invite',
      entityType: invite.projectId ? 'project_member' : 'organization_member',
      entityId: profile._id,
      metadata: {
        role: invite.projectRole ?? invite.role,
        projectId: invite.projectId ?? null,
        invitePrefix: invite.tokenPrefix,
      },
    },
  );

  return {
    joined: true,
    alreadyMember: false,
    organizationId: org._id,
    organizationName: org.name,
    projectId: targetProject?._id ?? null,
    projectName: targetProject?.name ?? null,
    role: invite.projectRole ?? invite.role,
  };
}

export async function acceptInviteDomain(ctx: MutationCtx, rawToken: string) {
  const userId = await getAuthUserId(ctx);
  if (!userId) {
    throw appError('UNAUTHORIZED', 'Sign in to accept this workspace invite.');
  }
  return await acceptInviteForUserDomain(ctx, userId, rawToken);
}
