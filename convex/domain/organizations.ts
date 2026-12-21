import { getAuthUserId } from '@convex-dev/auth/server';
import { slugify, type OrgRole } from '@synko/shared';
import { v } from 'convex/values';
import type { Id } from '../_generated/dataModel';
import { internalQuery, type MutationCtx, type QueryCtx } from '../_generated/server';
import { recordActivity } from '../lib/activity';
import { requireUserContext } from '../lib/context';
import { appError } from '../lib/errors';
import { assertPermission, type ServiceContext } from '../lib/permissions';

export async function bootstrapMeDomain(
  ctx: MutationCtx,
  input?: { displayName?: string; workspaceName?: string },
) {
  const userId = await getAuthUserId(ctx);
  if (!userId) {
    throw appError('UNAUTHORIZED', 'Authentication required.');
  }

  const authUser = await ctx.db.get(userId);
  if (!authUser) {
    throw appError('UNAUTHORIZED', 'Authenticated user record not found.');
  }

  const email = (authUser.email ?? `${userId}@local.synko`).toLowerCase();
  const displayName =
    input?.displayName?.trim() ||
    (typeof authUser.name === 'string' && authUser.name.trim()) ||
    (authUser.email ? authUser.email.split('@')[0] : '') ||
    'Developer';
  const defaultWorkspaceName =
    input?.workspaceName?.trim() ||
    (displayName === 'Developer' ? 'Personal Workspace' : `${displayName}'s Workspace`);
  const now = Date.now();

  let profile = await ctx.db
    .query('profiles')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .unique();

  if (!profile) {
    const profileId = await ctx.db.insert('profiles', {
      userId,
      email,
      displayName,
      ...(typeof authUser.image === 'string' ? { avatarUrl: authUser.image } : {}),
      updatedAt: now,
    });
    profile = await ctx.db.get(profileId);
  }

  if (!profile) {
    throw appError('INTERNAL_ERROR', 'Failed to create user profile.');
  }

  const existingMemberships = await ctx.db
    .query('organizationMembers')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .collect();

  if (existingMemberships.length === 0) {
    const baseSlug = slugify(defaultWorkspaceName);
    const suffix = Math.random().toString(36).slice(2, 6);
    const existingSlug = await ctx.db
      .query('organizations')
      .withIndex('by_slug', (q) => q.eq('slug', baseSlug))
      .unique();
    const slug = existingSlug ? `${baseSlug}-${suffix}` : baseSlug;

    const orgId = await ctx.db.insert('organizations', {
      name: defaultWorkspaceName,
      slug,
      createdBy: profile._id,
      updatedAt: now,
    });

    await ctx.db.insert('organizationMembers', {
      organizationId: orgId,
      profileId: profile._id,
      userId,
      role: 'owner',
      joinedAt: now,
    });

    await recordActivity(
      ctx,
      {
        userId,
        profileId: profile._id,
        organizationId: orgId,
        role: 'owner',
        actorType: 'user',
      },
      {
        action: 'organization.created',
        entityType: 'organization',
        entityId: orgId,
        metadata: { name: defaultWorkspaceName, slug },
      },
    );
  }

  return await getMeDomain(ctx);
}

export async function getMeDomain(ctx: QueryCtx) {
  const userId = await getAuthUserId(ctx);
  if (!userId) return null;

  const profile = await ctx.db
    .query('profiles')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .unique();

  if (!profile) {
    return { bootstrapped: false as const, profile: null, organizations: [] };
  }

  const memberships = await ctx.db
    .query('organizationMembers')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .collect();

  const organizations = (
    await Promise.all(
      memberships.map(async (m) => {
        const org = await ctx.db.get(m.organizationId);
        if (!org) return null;
        return {
          id: org._id,
          name: org.name,
          slug: org.slug,
          role: m.role,
          joinedAt: m.joinedAt,
        };
      }),
    )
  ).filter((item): item is NonNullable<typeof item> => item !== null);

  return {
    bootstrapped: true as const,
    profile: {
      id: profile._id,
      email: profile.email,
      displayName: profile.displayName,
      avatarUrl: profile.avatarUrl ?? null,
      notificationPrefs: {
        taskAssigned: profile.notificationPrefs?.taskAssigned ?? true,
        taskCommented: profile.notificationPrefs?.taskCommented ?? true,
        draftProposed: profile.notificationPrefs?.draftProposed ?? true,
        prMerged: profile.notificationPrefs?.prMerged ?? true,
      },
    },
    organizations,
  };
}

export async function updateProfileForUserDomain(
  ctx: MutationCtx,
  userId: Id<'users'>,
  input: {
    displayName?: string;
    notificationPrefs?: {
      taskAssigned: boolean;
      taskCommented: boolean;
      draftProposed: boolean;
      prMerged: boolean;
    };
  },
) {
  const profile = await ctx.db
    .query('profiles')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .unique();
  if (!profile) {
    throw appError('NOT_FOUND', 'User profile not found.');
  }

  const patch: Record<string, unknown> = { updatedAt: Date.now() };
  if (input.displayName !== undefined) {
    const trimmed = input.displayName.trim();
    if (!trimmed || trimmed.length > 80) {
      throw appError('VALIDATION_ERROR', 'Display name must be 1-80 characters.');
    }
    patch.displayName = trimmed;
  }
  if (input.notificationPrefs !== undefined) {
    patch.notificationPrefs = input.notificationPrefs;
  }

  await ctx.db.patch(profile._id, patch);
  const updated = (await ctx.db.get(profile._id))!;
  return {
    id: updated._id,
    displayName: updated.displayName,
    email: updated.email,
    notificationPrefs: {
      taskAssigned: updated.notificationPrefs?.taskAssigned ?? true,
      taskCommented: updated.notificationPrefs?.taskCommented ?? true,
      draftProposed: updated.notificationPrefs?.draftProposed ?? true,
      prMerged: updated.notificationPrefs?.prMerged ?? true,
    },
  };
}

export async function updateProfileDomain(
  ctx: MutationCtx,
  input: {
    displayName?: string;
    notificationPrefs?: {
      taskAssigned: boolean;
      taskCommented: boolean;
      draftProposed: boolean;
      prMerged: boolean;
    };
  },
) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw appError('UNAUTHORIZED', 'Authentication required.');
  return await updateProfileForUserDomain(ctx, userId, input);
}

export async function createOrganizationForUserDomain(
  ctx: MutationCtx,
  userId: Id<'users'>,
  input: { name: string },
) {
  const trimmed = input.name.trim();
  if (!trimmed || trimmed.length > 100) {
    throw appError('VALIDATION_ERROR', 'Workspace name must be 1-100 characters.');
  }
  const profile = await ctx.db
    .query('profiles')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .unique();
  if (!profile) {
    throw appError('UNAUTHORIZED', 'User profile not initialized.');
  }

  const baseSlug = slugify(trimmed);
  let slug = baseSlug;
  let suffix = 2;
  while (true) {
    const existing = await ctx.db
      .query('organizations')
      .withIndex('by_slug', (q) => q.eq('slug', slug))
      .unique();
    if (!existing) break;
    slug = `${baseSlug}-${suffix++}`;
  }

  const now = Date.now();
  const orgId = await ctx.db.insert('organizations', {
    name: trimmed,
    slug,
    createdBy: profile._id,
    updatedAt: now,
  });

  await ctx.db.insert('organizationMembers', {
    organizationId: orgId,
    profileId: profile._id,
    userId,
    role: 'owner',
    joinedAt: now,
  });

  await recordActivity(
    ctx,
    {
      userId,
      profileId: profile._id,
      organizationId: orgId,
      role: 'owner',
      actorType: 'user',
    },
    {
      action: 'organization.created',
      entityType: 'organization',
      entityId: orgId,
      metadata: { name: trimmed, slug },
    },
  );

  return { id: orgId, name: trimmed, slug, role: 'owner' as const };
}

export async function createOrganizationDomain(ctx: MutationCtx, input: { name: string }) {
  const userId = await getAuthUserId(ctx);
  if (!userId) throw appError('UNAUTHORIZED', 'Authentication required.');
  return await createOrganizationForUserDomain(ctx, userId, input);
}

export async function leaveOrganizationDomain(ctx: MutationCtx, serviceCtx: ServiceContext) {
  if (serviceCtx.actorType === 'agent') {
    throw appError('FORBIDDEN', 'MCP agents cannot leave workspaces.');
  }
  const membership = await ctx.db
    .query('organizationMembers')
    .withIndex('by_org_user', (q) =>
      q.eq('organizationId', serviceCtx.organizationId).eq('userId', serviceCtx.userId),
    )
    .unique();
  if (!membership) {
    throw appError('NOT_FOUND', 'Membership not found.');
  }

  if (membership.role === 'owner') {
    const allMembers = await ctx.db
      .query('organizationMembers')
      .withIndex('by_org', (q) => q.eq('organizationId', serviceCtx.organizationId))
      .collect();
    if (allMembers.filter((m) => m.role === 'owner').length <= 1) {
      throw appError(
        'CONFLICT',
        'You are the last owner of this workspace. Promote another member to owner before leaving.',
      );
    }
  }

  await ctx.db.delete(membership._id);
  await recordActivity(ctx, serviceCtx, {
    action: 'member.left',
    entityType: 'organization_member',
    entityId: membership._id,
    metadata: { userId: serviceCtx.userId },
  });

  return { left: true, organizationId: serviceCtx.organizationId };
}

export async function updateOrganizationDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: { name: string },
) {
  assertPermission(serviceCtx, { minRole: 'admin' });
  const trimmed = input.name.trim();
  if (!trimmed || trimmed.length > 100) {
    throw appError('VALIDATION_ERROR', 'Organization name must be 1-100 characters.');
  }

  const org = await ctx.db.get(serviceCtx.organizationId);
  if (!org) {
    throw appError('NOT_FOUND', 'Organization not found.');
  }

  await ctx.db.patch(org._id, { name: trimmed, updatedAt: Date.now() });
  await recordActivity(ctx, serviceCtx, {
    action: 'organization.updated',
    entityType: 'organization',
    entityId: org._id,
    metadata: { name: trimmed },
  });

  return { id: org._id, name: trimmed, slug: org.slug };
}

export async function listMembersDomain(ctx: QueryCtx, serviceCtx: ServiceContext) {
  assertPermission(serviceCtx, { minRole: 'viewer' });
  const [memberships, orgProjects] = await Promise.all([
    ctx.db
      .query('organizationMembers')
      .withIndex('by_org', (q) => q.eq('organizationId', serviceCtx.organizationId))
      .collect(),
    ctx.db
      .query('projects')
      .withIndex('by_org_status', (q) => q.eq('organizationId', serviceCtx.organizationId))
      .collect(),
  ]);

  const projectById = new Map(orgProjects.map((p) => [p._id, p]));
  const callerAllowedSet =
    serviceCtx.allowedProjectIds !== undefined && serviceCtx.allowedProjectIds !== null
      ? new Set(serviceCtx.allowedProjectIds)
      : null;

  return await Promise.all(
    memberships.map(async (m) => {
      const [profile, pmRows] = await Promise.all([
        ctx.db.get(m.profileId),
        ctx.db
          .query('projectMembers')
          .withIndex('by_org_user', (q) =>
            q.eq('organizationId', serviceCtx.organizationId).eq('userId', m.userId),
          )
          .collect(),
      ]);

      const visibleProjects = pmRows
        .map((pm) => {
          const proj = projectById.get(pm.projectId);
          if (!proj) return null;
          if (callerAllowedSet && !callerAllowedSet.has(proj._id)) return null;
          return {
            projectId: proj._id,
            key: proj.key,
            name: proj.name,
            role: pm.role,
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null);

      const accessScope: 'workspace_owner' | 'workspace_team' | 'project_guest' =
        m.role === 'owner'
          ? 'workspace_owner'
          : m.role === 'viewer' && pmRows.length > 0
            ? 'project_guest'
            : 'workspace_team';

      return {
        membershipId: m._id,
        userId: m.userId,
        profileId: m.profileId,
        role: m.role,
        accessScope,
        projects: visibleProjects,
        joinedAt: m.joinedAt,
        email: profile?.email ?? '',
        displayName: profile?.displayName ?? 'Unknown',
        avatarUrl: profile?.avatarUrl ?? null,
      };
    }),
  );
}

export async function updateMemberRoleDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: { targetUserId: Id<'users'>; newRole: OrgRole },
) {
  assertPermission(serviceCtx, { minRole: 'admin' });

  const target = await ctx.db
    .query('organizationMembers')
    .withIndex('by_org_user', (q) =>
      q.eq('organizationId', serviceCtx.organizationId).eq('userId', input.targetUserId),
    )
    .unique();

  if (!target) {
    throw appError('NOT_FOUND', 'Member not found.');
  }

  if (serviceCtx.role !== 'owner' && (target.role === 'owner' || input.newRole === 'owner')) {
    throw appError('FORBIDDEN', 'Only workspace owners can modify owner roles.');
  }

  if (target.role === 'owner' && input.newRole !== 'owner') {
    const allMembers = await ctx.db
      .query('organizationMembers')
      .withIndex('by_org', (q) => q.eq('organizationId', serviceCtx.organizationId))
      .collect();
    const ownerCount = allMembers.filter((m) => m.role === 'owner').length;
    if (ownerCount <= 1) {
      throw appError('CONFLICT', 'Cannot demote the last workspace owner.');
    }
  }

  await ctx.db.patch(target._id, { role: input.newRole });
  await recordActivity(ctx, serviceCtx, {
    action: 'member.role_updated',
    entityType: 'organization_member',
    entityId: target._id,
    metadata: { targetUserId: input.targetUserId, from: target.role, to: input.newRole },
  });

  return { membershipId: target._id, role: input.newRole };
}

export async function removeMemberDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: { targetUserId: Id<'users'> },
) {
  assertPermission(serviceCtx, { minRole: 'admin' });

  const target = await ctx.db
    .query('organizationMembers')
    .withIndex('by_org_user', (q) =>
      q.eq('organizationId', serviceCtx.organizationId).eq('userId', input.targetUserId),
    )
    .unique();

  if (!target) {
    throw appError('NOT_FOUND', 'Member not found.');
  }

  if (target.role === 'owner') {
    if (serviceCtx.role !== 'owner') {
      throw appError('FORBIDDEN', 'Only workspace owners can remove an owner.');
    }
    const allMembers = await ctx.db
      .query('organizationMembers')
      .withIndex('by_org', (q) => q.eq('organizationId', serviceCtx.organizationId))
      .collect();
    if (allMembers.filter((m) => m.role === 'owner').length <= 1) {
      throw appError('CONFLICT', 'Cannot remove the last workspace owner.');
    }
  }

  const pmRows = await ctx.db
    .query('projectMembers')
    .withIndex('by_org_user', (q) =>
      q.eq('organizationId', serviceCtx.organizationId).eq('userId', input.targetUserId),
    )
    .collect();
  for (const pm of pmRows) {
    await ctx.db.delete(pm._id);
  }

  await ctx.db.delete(target._id);
  await recordActivity(ctx, serviceCtx, {
    action: 'member.removed',
    entityType: 'organization_member',
    entityId: target._id,
    metadata: { targetUserId: input.targetUserId },
  });

  return { removed: true };
}

export const resolveUserContextForActionInternal = internalQuery({
  args: {
    organizationId: v.optional(v.id('organizations')),
  },
  handler: async (ctx, args) => {
    return await requireUserContext(ctx, args.organizationId);
  },
});
