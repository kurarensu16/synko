import { getAuthUserId } from '@convex-dev/auth/server';
import type { OrgRole } from '@synko/shared';
import type { Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { appError } from './errors';
import type { ServiceContext } from './permissions';

type DbCtx = QueryCtx | MutationCtx;

/**
 * Computes a user's effective project allowlist and per-project role map inside an organization.
 * - Workspace `owner` has unrestricted access (`allowedProjectIds = null`).
 * - Non-owners see projects where they have a `projectMembers` row, plus any project
 *   with `visibility === 'workspace'` (legacy projects without `visibility` default to `'workspace'`).
 */
export async function resolveUserProjectAccess(
  ctx: DbCtx,
  organizationId: Id<'organizations'>,
  userId: Id<'users'>,
  orgRole: OrgRole,
): Promise<{
  allowedProjectIds: Id<'projects'>[] | null;
  projectRoles?: Record<string, OrgRole>;
}> {
  if (orgRole === 'owner') {
    return { allowedProjectIds: null };
  }

  const [memberships, orgProjects] = await Promise.all([
    ctx.db
      .query('projectMembers')
      .withIndex('by_org_user', (q) =>
        q.eq('organizationId', organizationId).eq('userId', userId),
      )
      .collect(),
    ctx.db
      .query('projects')
      .withIndex('by_org_status', (q) => q.eq('organizationId', organizationId))
      .collect(),
  ]);

  const allowedSet = new Set<Id<'projects'>>();
  const projectRoles: Record<string, OrgRole> = {};

  for (const pm of memberships) {
    allowedSet.add(pm.projectId);
    projectRoles[pm.projectId] = pm.role;
  }

  for (const project of orgProjects) {
    if ((project.visibility ?? 'workspace') === 'workspace') {
      allowedSet.add(project._id);
    }
  }

  return {
    allowedProjectIds: [...allowedSet],
    ...(Object.keys(projectRoles).length > 0 ? { projectRoles } : {}),
  };
}

/**
 * Builds a verified ServiceContext for an authenticated Web Dashboard user.
 */
export async function requireUserContext(
  ctx: DbCtx,
  organizationId?: Id<'organizations'>,
): Promise<ServiceContext> {
  const userId = await getAuthUserId(ctx);
  if (!userId) {
    throw appError('UNAUTHORIZED', 'Authentication required.');
  }

  const profile = await ctx.db
    .query('profiles')
    .withIndex('by_user', (q) => q.eq('userId', userId))
    .unique();

  if (!profile) {
    throw appError('UNAUTHORIZED', 'Workspace profile not bootstrapped yet.');
  }

  const membership = organizationId
    ? await ctx.db
        .query('organizationMembers')
        .withIndex('by_org_user', (q) =>
          q.eq('organizationId', organizationId).eq('userId', userId),
        )
        .unique()
    : await ctx.db
        .query('organizationMembers')
        .withIndex('by_user', (q) => q.eq('userId', userId))
        .first();

  if (!membership) {
    throw appError(
      organizationId ? 'NOT_FOUND' : 'UNAUTHORIZED',
      organizationId ? 'Organization not found.' : 'No active workspace membership found.',
    );
  }

  const access = await resolveUserProjectAccess(
    ctx,
    membership.organizationId,
    userId,
    membership.role,
  );

  return {
    userId,
    profileId: profile._id,
    organizationId: membership.organizationId,
    role: membership.role,
    actorType: 'user',
    allowedProjectIds: access.allowedProjectIds,
    ...(access.projectRoles ? { projectRoles: access.projectRoles } : {}),
  };
}

/**
 * Resolves a verified ServiceContext from a SHA-256 hashed MCP Bearer token.
 * Always re-checks the token owner's LIVE workspace role so demotions take effect immediately.
 */
export async function resolveMcpTokenContext(
  ctx: DbCtx,
  tokenHash: string,
  nowMs = Date.now(),
): Promise<{ serviceCtx: ServiceContext; needsLastUsedTouch: boolean } | null> {
  const token = await ctx.db
    .query('mcpTokens')
    .withIndex('by_token_hash', (q) => q.eq('tokenHash', tokenHash))
    .unique();

  if (!token) return null;
  if (token.revokedAt !== undefined) return null;
  if (token.expiresAt !== undefined && token.expiresAt <= nowMs) return null;

  const membership = await ctx.db
    .query('organizationMembers')
    .withIndex('by_org_user', (q) =>
      q.eq('organizationId', token.organizationId).eq('userId', token.userId),
    )
    .unique();

  if (!membership) return null;

  const access = await resolveUserProjectAccess(
    ctx,
    token.organizationId,
    token.userId,
    membership.role,
  );

  let effectiveAllowedProjectIds: Id<'projects'>[] | null;
  if (access.allowedProjectIds === null) {
    effectiveAllowedProjectIds = token.projectIds ?? null;
  } else if (token.projectIds && token.projectIds.length > 0) {
    const userSet = new Set(access.allowedProjectIds);
    effectiveAllowedProjectIds = token.projectIds.filter((id) => userSet.has(id));
  } else {
    effectiveAllowedProjectIds = access.allowedProjectIds;
  }

  const needsLastUsedTouch =
    token.lastUsedAt === undefined || nowMs - token.lastUsedAt > 60_000;

  return {
    serviceCtx: {
      userId: token.userId,
      profileId: token.profileId,
      organizationId: token.organizationId,
      role: membership.role,
      actorType: 'agent',
      mcpTokenId: token._id,
      tokenScopes: token.scopes,
      allowedProjectIds: effectiveAllowedProjectIds,
      ...(access.projectRoles ? { projectRoles: access.projectRoles } : {}),
    },
    needsLastUsedTouch,
  };
}
