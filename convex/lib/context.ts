import { getAuthUserId } from '@convex-dev/auth/server';
import type { Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { appError } from './errors';
import type { ServiceContext } from './permissions';

type DbCtx = QueryCtx | MutationCtx;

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

  return {
    userId,
    profileId: profile._id,
    organizationId: membership.organizationId,
    role: membership.role,
    actorType: 'user',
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
      allowedProjectIds: token.projectIds ?? null,
    },
    needsLastUsedTouch,
  };
}
