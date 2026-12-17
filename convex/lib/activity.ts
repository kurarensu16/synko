import type { Id } from '../_generated/dataModel';
import type { MutationCtx } from '../_generated/server';
import type { ServiceContext } from './permissions';

export interface ActivityEntryInput {
  projectId?: Id<'projects'>;
  action: string;
  entityType: string;
  entityId: string;
  metadata?: Record<string, unknown>;
}

/**
 * Writes an immutable audit log inside the active ACID Convex mutation.
 */
export async function recordActivity(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  entry: ActivityEntryInput,
): Promise<Id<'activityLogs'>> {
  return await ctx.db.insert('activityLogs', {
    organizationId: serviceCtx.organizationId,
    ...(entry.projectId ? { projectId: entry.projectId } : {}),
    actorType: serviceCtx.actorType,
    actorProfileId: serviceCtx.profileId,
    ...(serviceCtx.mcpTokenId ? { mcpTokenId: serviceCtx.mcpTokenId } : {}),
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    metadata: entry.metadata ?? {},
  });
}
