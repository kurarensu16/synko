import { SECURITY_LIMITS, type ActorType } from '@synko/shared';
import { v } from 'convex/values';
import type { Id } from '../_generated/dataModel';
import { internalQuery, type QueryCtx } from '../_generated/server';
import { assertOrgOwnership, assertPermission, type ServiceContext } from '../lib/permissions';
import { actorTypeValidator, serviceCtxValidator } from '../lib/validators';

export async function listWorkspaceActivityDomain(
  ctx: QueryCtx,
  serviceCtx: ServiceContext,
  input: { actorType?: ActorType; limit?: number },
) {
  assertPermission(serviceCtx, { minRole: 'viewer', scope: 'projects:read' });
  const limit = Math.min(Math.max(input.limit ?? 30, 1), SECURITY_LIMITS.MAX_PAGE_LIMIT);

  const logs = input.actorType
    ? await ctx.db
        .query('activityLogs')
        .withIndex('by_org_actor', (q) =>
          q.eq('organizationId', serviceCtx.organizationId).eq('actorType', input.actorType!),
        )
        .order('desc')
        .take(limit)
    : await ctx.db
        .query('activityLogs')
        .withIndex('by_org', (q) => q.eq('organizationId', serviceCtx.organizationId))
        .order('desc')
        .take(limit);

  const visible =
    serviceCtx.allowedProjectIds !== undefined && serviceCtx.allowedProjectIds !== null
      ? logs.filter(
          (l) => l.projectId === undefined || serviceCtx.allowedProjectIds!.includes(l.projectId),
        )
      : logs;

  return await enrichActivityLogs(ctx, visible);
}

export async function listProjectActivityDomain(
  ctx: QueryCtx,
  serviceCtx: ServiceContext,
  input: { projectId: Id<'projects'>; actorType?: ActorType; limit?: number },
) {
  assertPermission(serviceCtx, {
    minRole: 'viewer',
    scope: 'projects:read',
    projectId: input.projectId,
  });
  assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');
  const limit = Math.min(Math.max(input.limit ?? 30, 1), SECURITY_LIMITS.MAX_PAGE_LIMIT);

  const logs = input.actorType
    ? await ctx.db
        .query('activityLogs')
        .withIndex('by_project_actor', (q) =>
          q.eq('projectId', input.projectId).eq('actorType', input.actorType!),
        )
        .order('desc')
        .take(limit)
    : await ctx.db
        .query('activityLogs')
        .withIndex('by_project', (q) => q.eq('projectId', input.projectId))
        .order('desc')
        .take(limit);

  return await enrichActivityLogs(ctx, logs);
}

export async function listWorkspaceActivityPageDomain(
  ctx: QueryCtx,
  serviceCtx: ServiceContext,
  input: { actorType?: ActorType; cursor: string | null; numItems?: number },
) {
  assertPermission(serviceCtx, { minRole: 'viewer', scope: 'projects:read' });
  const numItems = Math.min(Math.max(input.numItems ?? 20, 1), SECURITY_LIMITS.MAX_PAGE_LIMIT);

  const result = input.actorType
    ? await ctx.db
        .query('activityLogs')
        .withIndex('by_org_actor', (q) =>
          q.eq('organizationId', serviceCtx.organizationId).eq('actorType', input.actorType!),
        )
        .order('desc')
        .paginate({ numItems, cursor: input.cursor })
    : await ctx.db
        .query('activityLogs')
        .withIndex('by_org', (q) => q.eq('organizationId', serviceCtx.organizationId))
        .order('desc')
        .paginate({ numItems, cursor: input.cursor });

  const visible =
    serviceCtx.allowedProjectIds !== undefined && serviceCtx.allowedProjectIds !== null
      ? result.page.filter(
          (l) => l.projectId === undefined || serviceCtx.allowedProjectIds!.includes(l.projectId),
        )
      : result.page;

  return {
    page: await enrichActivityLogs(ctx, visible),
    isDone: result.isDone,
    continueCursor: result.continueCursor,
  };
}

export async function listProjectActivityPageDomain(
  ctx: QueryCtx,
  serviceCtx: ServiceContext,
  input: {
    projectId: Id<'projects'>;
    actorType?: ActorType;
    cursor: string | null;
    numItems?: number;
  },
) {
  assertPermission(serviceCtx, {
    minRole: 'viewer',
    scope: 'projects:read',
    projectId: input.projectId,
  });
  assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');
  const numItems = Math.min(Math.max(input.numItems ?? 20, 1), SECURITY_LIMITS.MAX_PAGE_LIMIT);

  const result = input.actorType
    ? await ctx.db
        .query('activityLogs')
        .withIndex('by_project_actor', (q) =>
          q.eq('projectId', input.projectId).eq('actorType', input.actorType!),
        )
        .order('desc')
        .paginate({ numItems, cursor: input.cursor })
    : await ctx.db
        .query('activityLogs')
        .withIndex('by_project', (q) => q.eq('projectId', input.projectId))
        .order('desc')
        .paginate({ numItems, cursor: input.cursor });

  return {
    page: await enrichActivityLogs(ctx, result.page),
    isDone: result.isDone,
    continueCursor: result.continueCursor,
  };
}

async function enrichActivityLogs(
  ctx: QueryCtx,
  logs: Array<{
    _id: Id<'activityLogs'>;
    _creationTime: number;
    projectId?: Id<'projects'>;
    actorType: ActorType;
    actorProfileId?: Id<'profiles'>;
    mcpTokenId?: Id<'mcpTokens'>;
    action: string;
    entityType: string;
    entityId: string;
    metadata: unknown;
  }>,
) {
  return await Promise.all(
    logs.map(async (log) => {
      const [actor, token] = await Promise.all([
        log.actorProfileId ? ctx.db.get(log.actorProfileId) : Promise.resolve(null),
        log.mcpTokenId ? ctx.db.get(log.mcpTokenId) : Promise.resolve(null),
      ]);

      return {
        id: log._id,
        projectId: log.projectId ?? null,
        actorType: log.actorType,
        actor: actor
          ? { id: actor._id, displayName: actor.displayName, avatarUrl: actor.avatarUrl ?? null }
          : null,
        mcpToken: token ? { id: token._id, name: token.name, tokenPrefix: token.tokenPrefix } : null,
        action: log.action,
        entityType: log.entityType,
        entityId: log.entityId,
        metadata: log.metadata,
        createdAt: log._creationTime,
      };
    }),
  );
}

export const listProjectActivityInternal = internalQuery({
  args: {
    serviceCtx: serviceCtxValidator,
    projectId: v.id('projects'),
    actorType: v.optional(actorTypeValidator),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { serviceCtx, ...input } = args;
    return await listProjectActivityDomain(ctx, serviceCtx, input);
  },
});
