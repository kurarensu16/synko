import {
  SECURITY_LIMITS,
  findDisallowedScopes,
  hasMinRole,
  type McpTokenScope,
} from '@synko/shared';
import { v } from 'convex/values';
import type { Id } from '../_generated/dataModel';
import { internalMutation, internalQuery, type MutationCtx, type QueryCtx } from '../_generated/server';
import { recordActivity } from '../lib/activity';
import { resolveMcpTokenContext } from '../lib/context';
import { generateMcpToken } from '../lib/crypto';
import { appError } from '../lib/errors';
import { assertOrgOwnership, assertPermission, type ServiceContext } from '../lib/permissions';
import { rateLimiter } from '../lib/rateLimit';

export async function listMcpTokensDomain(ctx: QueryCtx, serviceCtx: ServiceContext) {
  assertPermission(serviceCtx, { minRole: 'viewer' });

  const canSeeAll = hasMinRole(serviceCtx.role, 'admin');
  const tokens = canSeeAll
    ? await ctx.db
        .query('mcpTokens')
        .withIndex('by_org', (q) => q.eq('organizationId', serviceCtx.organizationId))
        .collect()
    : await ctx.db
        .query('mcpTokens')
        .withIndex('by_org_user', (q) =>
          q.eq('organizationId', serviceCtx.organizationId).eq('userId', serviceCtx.userId),
        )
        .collect();

  return await Promise.all(
    tokens
      .sort((a, b) => b._creationTime - a._creationTime)
      .map(async (t) => {
        const owner = await ctx.db.get(t.profileId);
        // Never return tokenHash or raw token
        return {
          id: t._id,
          name: t.name,
          tokenPrefix: t.tokenPrefix,
          scopes: t.scopes,
          projectIds: t.projectIds ?? null,
          owner: owner ? { id: owner._id, displayName: owner.displayName, email: owner.email } : null,
          expiresAt: t.expiresAt ?? null,
          lastUsedAt: t.lastUsedAt ?? null,
          revokedAt: t.revokedAt ?? null,
          createdAt: t._creationTime,
        };
      }),
  );
}

export async function createMcpTokenDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    name: string;
    scopes: McpTokenScope[];
    projectIds?: Id<'projects'>[];
    expiresAt?: number;
  },
) {
  if (serviceCtx.actorType === 'agent') {
    throw appError('FORBIDDEN', 'MCP agents cannot mint new MCP tokens.');
  }
  assertPermission(serviceCtx, { minRole: 'viewer' });

  const name = input.name.trim();
  if (!name || name.length > 80) {
    throw appError('VALIDATION_ERROR', 'Token name must be 1-80 characters.');
  }

  const uniqueScopes = Array.from(new Set(input.scopes));
  if (uniqueScopes.length === 0) {
    throw appError('VALIDATION_ERROR', 'At least one scope must be selected.');
  }

  const disallowed = findDisallowedScopes(serviceCtx.role, uniqueScopes);
  if (disallowed.length > 0) {
    throw appError(
      'FORBIDDEN',
      `Your workspace role '${serviceCtx.role}' cannot grant scopes: ${disallowed.join(', ')}.`,
    );
  }

  // Enforce max 20 active tokens per user per workspace
  const existingUserTokens = await ctx.db
    .query('mcpTokens')
    .withIndex('by_org_user', (q) =>
      q.eq('organizationId', serviceCtx.organizationId).eq('userId', serviceCtx.userId),
    )
    .collect();
  const activeCount = existingUserTokens.filter((t) => t.revokedAt === undefined).length;
  if (activeCount >= SECURITY_LIMITS.MAX_ACTIVE_MCP_TOKENS_PER_USER) {
    throw appError(
      'CONFLICT',
      `Maximum of ${SECURITY_LIMITS.MAX_ACTIVE_MCP_TOKENS_PER_USER} active MCP tokens reached. Revoke an unused token first.`,
    );
  }

  // Verify every projectId in optional allowlist belongs to this organization
  let validProjectIds: Id<'projects'>[] | undefined;
  if (input.projectIds && input.projectIds.length > 0) {
    const uniqueProjectIds = Array.from(new Set(input.projectIds));
    for (const pid of uniqueProjectIds) {
      assertOrgOwnership(await ctx.db.get(pid), serviceCtx, 'Project');
    }
    validProjectIds = uniqueProjectIds;
  }

  if (input.expiresAt !== undefined && input.expiresAt <= Date.now()) {
    throw appError('VALIDATION_ERROR', 'Token expiration must be in the future.');
  }

  const { rawToken, tokenPrefix, tokenHash } = await generateMcpToken();

  const tokenId = await ctx.db.insert('mcpTokens', {
    organizationId: serviceCtx.organizationId,
    userId: serviceCtx.userId,
    profileId: serviceCtx.profileId,
    name,
    tokenPrefix,
    tokenHash,
    scopes: uniqueScopes,
    ...(validProjectIds ? { projectIds: validProjectIds } : {}),
    ...(input.expiresAt !== undefined ? { expiresAt: input.expiresAt } : {}),
  });

  await recordActivity(ctx, serviceCtx, {
    action: 'mcp_token.created',
    entityType: 'mcp_token',
    entityId: tokenId,
    metadata: { name, tokenPrefix, scopes: uniqueScopes },
  });

  return {
    id: tokenId,
    name,
    token: rawToken, // Returned ONCE at creation time
    tokenPrefix,
    scopes: uniqueScopes,
    projectIds: validProjectIds ?? null,
    expiresAt: input.expiresAt ?? null,
  };
}

export async function revokeMcpTokenDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  tokenId: Id<'mcpTokens'>,
) {
  if (serviceCtx.actorType === 'agent') {
    throw appError('FORBIDDEN', 'MCP agents cannot revoke tokens.');
  }
  assertPermission(serviceCtx, { minRole: 'viewer' });

  const token = assertOrgOwnership(await ctx.db.get(tokenId), serviceCtx, 'MCP token');
  const isOwnerOfToken = token.userId === serviceCtx.userId;
  if (!isOwnerOfToken && !hasMinRole(serviceCtx.role, 'admin')) {
    throw appError('FORBIDDEN', 'Only workspace admins can revoke another member\'s token.');
  }

  if (token.revokedAt !== undefined) {
    return { id: token._id, revokedAt: token.revokedAt };
  }

  const revokedAt = Date.now();
  await ctx.db.patch(token._id, { revokedAt });
  await recordActivity(ctx, serviceCtx, {
    action: 'mcp_token.revoked',
    entityType: 'mcp_token',
    entityId: token._id,
    metadata: { name: token.name, tokenPrefix: token.tokenPrefix },
  });

  return { id: token._id, revokedAt };
}

export const resolveTokenForMcpInternal = internalQuery({
  args: { tokenHash: v.string() },
  handler: async (ctx, args) => {
    return await resolveMcpTokenContext(ctx, args.tokenHash);
  },
});

export const consumeMcpRateLimitInternal = internalMutation({
  args: {
    tokenId: v.id('mcpTokens'),
    touchLastUsed: v.boolean(),
  },
  handler: async (ctx, args) => {
    const status = await rateLimiter.limit(ctx, 'mcpRequests', {
      key: args.tokenId,
    });

    if (status.ok && args.touchLastUsed) {
      await ctx.db.patch(args.tokenId, { lastUsedAt: Date.now() });
    }

    return status;
  },
});
