import {
  SECURITY_LIMITS,
  findDisallowedScopes,
  hasMinRole,
  type McpTokenScope,
  type OrgRole,
} from '@synko/shared';
import { v } from 'convex/values';
import type { Id } from '../_generated/dataModel';
import { internalMutation, internalQuery, type MutationCtx, type QueryCtx } from '../_generated/server';
import { recordActivity } from '../lib/activity';
import { resolveMcpTokenContext } from '../lib/context';
import { generateMcpToken } from '../lib/crypto';
import { appError } from '../lib/errors';
import {
  assertOrgOwnership,
  assertPermission,
  assertProjectAccess,
  getEffectiveRole,
  type ServiceContext,
} from '../lib/permissions';
import { rateLimiter } from '../lib/rateLimit';

const ROLE_ORDER: Record<OrgRole, number> = {
  viewer: 0,
  member: 1,
  admin: 2,
  owner: 3,
};

export async function listMcpTokensDomain(
  ctx: QueryCtx,
  serviceCtx: ServiceContext,
  input?: { projectId?: Id<'projects'> },
) {
  assertPermission(serviceCtx, {
    minRole: 'viewer',
    ...(input?.projectId ? { projectId: input.projectId } : {}),
  });

  if (input?.projectId) {
    assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');
  }

  const effectiveRole = input?.projectId
    ? getEffectiveRole(serviceCtx, input.projectId)
    : serviceCtx.role;
  const canSeeAll = hasMinRole(effectiveRole, 'admin');

  const rawTokens = canSeeAll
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

  const tokens = input?.projectId
    ? rawTokens.filter(
        (t) => t.projectIds && t.projectIds.includes(input.projectId!),
      )
    : rawTokens;

  // Resolve project keys/names once for clean badges in UI
  const allProjects = await ctx.db
    .query('projects')
    .withIndex('by_org_status', (q) => q.eq('organizationId', serviceCtx.organizationId))
    .collect();
  const projectMap = new Map(allProjects.map((p) => [p._id, { id: p._id, key: p.key, name: p.name }]));

  return await Promise.all(
    tokens
      .sort((a, b) => b._creationTime - a._creationTime)
      .map(async (t) => {
        const owner = await ctx.db.get(t.profileId);
        const scopedProjects = t.projectIds
          ? t.projectIds
              .map((pid) => projectMap.get(pid))
              .filter((p): p is NonNullable<typeof p> => p !== undefined)
          : null;
        // Never return tokenHash or raw token
        return {
          id: t._id,
          name: t.name,
          tokenPrefix: t.tokenPrefix,
          scopes: t.scopes,
          projectIds: t.projectIds ?? null,
          projects: scopedProjects,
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

  // Verify every projectId in optional allowlist belongs to this organization & caller has access
  let validProjectIds: Id<'projects'>[] | undefined;
  let effectiveRoleForScopes: OrgRole = serviceCtx.role;
  if (input.projectIds && input.projectIds.length > 0) {
    const uniqueProjectIds = Array.from(new Set(input.projectIds));
    let lowestRole: OrgRole | null = null;
    for (const pid of uniqueProjectIds) {
      assertOrgOwnership(await ctx.db.get(pid), serviceCtx, 'Project');
      assertProjectAccess(serviceCtx, pid);
      const projRole = getEffectiveRole(serviceCtx, pid);
      if (lowestRole === null || ROLE_ORDER[projRole] < ROLE_ORDER[lowestRole]) {
        lowestRole = projRole;
      }
    }
    validProjectIds = uniqueProjectIds;
    if (lowestRole !== null) {
      effectiveRoleForScopes = lowestRole;
    }
  }

  const disallowed = findDisallowedScopes(effectiveRoleForScopes, uniqueScopes);
  if (disallowed.length > 0) {
    throw appError(
      'FORBIDDEN',
      `Your role '${effectiveRoleForScopes}' cannot grant scopes: ${disallowed.join(', ')}.`,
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
    ...(validProjectIds && validProjectIds.length === 1 ? { projectId: validProjectIds[0] } : {}),
    action: 'mcp_token.created',
    entityType: 'mcp_token',
    entityId: tokenId,
    metadata: {
      name,
      tokenPrefix,
      scopes: uniqueScopes,
      projectCount: validProjectIds?.length ?? null,
    },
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
  const singleProjectId =
    token.projectIds && token.projectIds.length === 1 ? token.projectIds[0] : undefined;
  const isProjectAdmin =
    singleProjectId !== undefined &&
    hasMinRole(getEffectiveRole(serviceCtx, singleProjectId), 'admin');
  if (!isOwnerOfToken && !hasMinRole(serviceCtx.role, 'admin') && !isProjectAdmin) {
    throw appError('FORBIDDEN', 'Only workspace or project admins can revoke another member\'s token.');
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
