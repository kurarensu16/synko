import type { ProjectRole } from '@synko/shared';
import type { Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { recordActivity } from '../lib/activity';
import { appError } from '../lib/errors';
import {
  assertOrgOwnership,
  assertPermission,
  getEffectiveRole,
  type ServiceContext,
} from '../lib/permissions';

export async function listProjectMembersDomain(
  ctx: QueryCtx,
  serviceCtx: ServiceContext,
  projectId: Id<'projects'>,
) {
  assertPermission(serviceCtx, {
    minRole: 'viewer',
    scope: 'projects:read',
    projectId,
  });

  const project = assertOrgOwnership(await ctx.db.get(projectId), serviceCtx, 'Project');

  const [explicitMembers, orgMembers] = await Promise.all([
    ctx.db
      .query('projectMembers')
      .withIndex('by_project', (q) => q.eq('projectId', projectId))
      .collect(),
    ctx.db
      .query('organizationMembers')
      .withIndex('by_org', (q) => q.eq('organizationId', serviceCtx.organizationId))
      .collect(),
  ]);

  const explicitByUser = new Map(explicitMembers.map((pm) => [pm.userId, pm]));
  const orgByUser = new Map(orgMembers.map((om) => [om.userId, om]));

  const members: Array<{
    userId: Id<'users'>;
    profileId: Id<'profiles'>;
    displayName: string;
    email: string;
    role: ProjectRole | 'owner';
    workspaceRole: string;
    accessScope: 'workspace_owner' | 'workspace_team' | 'project_guest';
    isWorkspaceOwner: boolean;
    joinedAt: number;
  }> = [];

  // Always include workspace owner(s) so members know who has implicit workspace-owner access
  for (const om of orgMembers) {
    if (om.role === 'owner') {
      const profile = await ctx.db.get(om.profileId);
      const pm = explicitByUser.get(om.userId);
      members.push({
        userId: om.userId,
        profileId: om.profileId,
        displayName: profile?.displayName ?? 'Owner',
        email: profile?.email ?? '',
        role: 'owner',
        workspaceRole: om.role,
        accessScope: 'workspace_owner',
        isWorkspaceOwner: true,
        joinedAt: pm?.joinedAt ?? om.joinedAt,
      });
    }
  }

  for (const pm of explicitMembers) {
    const om = orgByUser.get(pm.userId);
    if (om?.role === 'owner') continue;
    const profile = await ctx.db.get(pm.profileId);
    const workspaceRole = om?.role ?? 'viewer';
    members.push({
      userId: pm.userId,
      profileId: pm.profileId,
      displayName: profile?.displayName ?? 'Member',
      email: profile?.email ?? '',
      role: pm.role,
      workspaceRole,
      accessScope: workspaceRole === 'viewer' ? 'project_guest' : 'workspace_team',
      isWorkspaceOwner: false,
      joinedAt: pm.joinedAt,
    });
  }

  // Workspace members who aren't explicitly in this project yet (for quick-add dropdown)
  const callerRole = getEffectiveRole(serviceCtx, projectId);
  const canManage = callerRole === 'owner' || callerRole === 'admin';
  const availableWorkspaceMembers: Array<{
    userId: Id<'users'>;
    profileId: Id<'profiles'>;
    displayName: string;
    email: string;
    workspaceRole: string;
  }> = [];

  if (canManage) {
    for (const om of orgMembers) {
      if (om.role === 'owner' || explicitByUser.has(om.userId)) continue;
      const profile = await ctx.db.get(om.profileId);
      availableWorkspaceMembers.push({
        userId: om.userId,
        profileId: om.profileId,
        displayName: profile?.displayName ?? 'Member',
        email: profile?.email ?? '',
        workspaceRole: om.role,
      });
    }
  }

  return {
    projectId: project._id,
    visibility: project.visibility ?? 'workspace',
    myRole: callerRole,
    canManage,
    members,
    availableWorkspaceMembers,
  };
}

export async function addProjectMemberDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    projectId: Id<'projects'>;
    targetUserId: Id<'users'>;
    role: ProjectRole;
  },
) {
  if (serviceCtx.actorType === 'agent') {
    throw appError('FORBIDDEN', 'MCP agents cannot manage project members.');
  }
  assertPermission(serviceCtx, { minRole: 'admin', projectId: input.projectId });
  assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');

  const orgMember = await ctx.db
    .query('organizationMembers')
    .withIndex('by_org_user', (q) =>
      q.eq('organizationId', serviceCtx.organizationId).eq('userId', input.targetUserId),
    )
    .unique();

  if (!orgMember) {
    throw appError('NOT_FOUND', 'Workspace member not found.');
  }
  if (orgMember.role === 'owner') {
    throw appError('CONFLICT', 'Workspace owners already have full access to all projects.');
  }

  const existing = await ctx.db
    .query('projectMembers')
    .withIndex('by_project_user', (q) =>
      q.eq('projectId', input.projectId).eq('userId', input.targetUserId),
    )
    .unique();

  if (existing) {
    await ctx.db.patch(existing._id, { role: input.role });
  } else {
    await ctx.db.insert('projectMembers', {
      organizationId: serviceCtx.organizationId,
      projectId: input.projectId,
      profileId: orgMember.profileId,
      userId: input.targetUserId,
      role: input.role,
      joinedAt: Date.now(),
    });
  }

  await recordActivity(ctx, serviceCtx, {
    projectId: input.projectId,
    action: 'project.member_added',
    entityType: 'project_member',
    entityId: orgMember.profileId,
    metadata: { targetUserId: input.targetUserId, role: input.role },
  });

  return { added: true, projectId: input.projectId, userId: input.targetUserId, role: input.role };
}

export async function updateProjectMemberRoleDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    projectId: Id<'projects'>;
    targetUserId: Id<'users'>;
    newRole: ProjectRole;
  },
) {
  if (serviceCtx.actorType === 'agent') {
    throw appError('FORBIDDEN', 'MCP agents cannot manage project members.');
  }
  assertPermission(serviceCtx, { minRole: 'admin', projectId: input.projectId });
  assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');

  const membership = await ctx.db
    .query('projectMembers')
    .withIndex('by_project_user', (q) =>
      q.eq('projectId', input.projectId).eq('userId', input.targetUserId),
    )
    .unique();

  if (!membership) {
    throw appError('NOT_FOUND', 'Project member not found.');
  }

  const previousRole = membership.role;
  await ctx.db.patch(membership._id, { role: input.newRole });

  await recordActivity(ctx, serviceCtx, {
    projectId: input.projectId,
    action: 'project.member_role_updated',
    entityType: 'project_member',
    entityId: membership.profileId,
    metadata: { targetUserId: input.targetUserId, previousRole, newRole: input.newRole },
  });

  return { updated: true, projectId: input.projectId, userId: input.targetUserId, role: input.newRole };
}

export async function removeProjectMemberDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    projectId: Id<'projects'>;
    targetUserId: Id<'users'>;
  },
) {
  if (serviceCtx.actorType === 'agent') {
    throw appError('FORBIDDEN', 'MCP agents cannot manage project members.');
  }
  assertPermission(serviceCtx, { minRole: 'admin', projectId: input.projectId });
  assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');

  const orgMember = await ctx.db
    .query('organizationMembers')
    .withIndex('by_org_user', (q) =>
      q.eq('organizationId', serviceCtx.organizationId).eq('userId', input.targetUserId),
    )
    .unique();

  if (orgMember?.role === 'owner') {
    throw appError('FORBIDDEN', 'Cannot remove a workspace owner from a project.');
  }

  const membership = await ctx.db
    .query('projectMembers')
    .withIndex('by_project_user', (q) =>
      q.eq('projectId', input.projectId).eq('userId', input.targetUserId),
    )
    .unique();

  if (!membership) {
    throw appError('NOT_FOUND', 'Project member not found.');
  }

  await ctx.db.delete(membership._id);

  await recordActivity(ctx, serviceCtx, {
    projectId: input.projectId,
    action: 'project.member_removed',
    entityType: 'project_member',
    entityId: membership.profileId,
    metadata: { targetUserId: input.targetUserId, previousRole: membership.role },
  });

  return { removed: true, projectId: input.projectId, userId: input.targetUserId };
}
