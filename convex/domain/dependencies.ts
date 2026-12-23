import { v } from 'convex/values';
import type { Id } from '../_generated/dataModel';
import { internalMutation, internalQuery, type MutationCtx, type QueryCtx } from '../_generated/server';
import { recordActivity } from '../lib/activity';
import { appError } from '../lib/errors';
import { assertOrgOwnership, assertPermission, type ServiceContext } from '../lib/permissions';
import { serviceCtxValidator } from '../lib/validators';
import { resolveTaskRef } from './tasks';

/**
 * Adds a blocking dependency (`taskRef` is blocked by `dependsOnTaskRef`).
 * Runs an atomic BFS cycle check inside the Convex ACID mutation to guarantee a DAG.
 */
export async function addDependencyDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: { taskRef: string; dependsOnTaskRef: string },
) {
  const task = await resolveTaskRef(ctx, serviceCtx, input.taskRef);
  assertPermission(serviceCtx, {
    minRole: 'member',
    scope: 'tasks:write',
    projectId: task.projectId,
  });
  const prerequisite = await resolveTaskRef(ctx, serviceCtx, input.dependsOnTaskRef);

  if (task._id === prerequisite._id) {
    throw appError('VALIDATION_ERROR', 'A task cannot depend on itself.');
  }

  if (task.projectId !== prerequisite.projectId) {
    throw appError(
      'VALIDATION_ERROR',
      'Task dependencies must belong to the same project.',
    );
  }

  const existing = await ctx.db
    .query('taskDependencies')
    .withIndex('by_pair', (q) =>
      q.eq('taskId', task._id).eq('dependsOnTaskId', prerequisite._id),
    )
    .unique();

  if (existing) {
    throw appError(
      'CONFLICT',
      `Dependency '${task.key}' -> '${prerequisite.key}' already exists.`,
    );
  }

  // BFS from prerequisite: if prerequisite transitively depends on task, inserting creates a cycle!
  const visited = new Set<string>();
  const queue: Id<'tasks'>[] = [prerequisite._id];
  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current === task._id) {
      throw appError(
        'CONFLICT',
        `Cannot add dependency: '${prerequisite.key}' already depends on '${task.key}' (circular dependency).`,
        { taskKey: task.key, dependsOnKey: prerequisite.key },
      );
    }
    if (visited.has(current)) continue;
    visited.add(current);

    const edges = await ctx.db
      .query('taskDependencies')
      .withIndex('by_task', (q) => q.eq('taskId', current))
      .collect();
    for (const edge of edges) {
      queue.push(edge.dependsOnTaskId);
    }
  }

  const depId = await ctx.db.insert('taskDependencies', {
    organizationId: serviceCtx.organizationId,
    projectId: task.projectId,
    taskId: task._id,
    dependsOnTaskId: prerequisite._id,
    createdBy: serviceCtx.profileId,
  });

  await recordActivity(ctx, serviceCtx, {
    projectId: task.projectId,
    action: 'task.dependency_added',
    entityType: 'task',
    entityId: task._id,
    metadata: {
      dependencyId: depId,
      taskKey: task.key,
      dependsOnKey: prerequisite.key,
    },
  });

  return {
    action: 'add' as const,
    taskKey: task.key,
    dependsOnKey: prerequisite.key,
  };
}

export async function removeDependencyDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: { taskRef: string; dependsOnTaskRef: string },
) {
  const task = await resolveTaskRef(ctx, serviceCtx, input.taskRef);
  assertPermission(serviceCtx, {
    minRole: 'member',
    scope: 'tasks:write',
    projectId: task.projectId,
  });
  const prerequisite = await resolveTaskRef(ctx, serviceCtx, input.dependsOnTaskRef);

  if (task.projectId !== prerequisite.projectId) {
    throw appError('NOT_FOUND', 'Dependency link not found.');
  }

  const existing = await ctx.db
    .query('taskDependencies')
    .withIndex('by_pair', (q) =>
      q.eq('taskId', task._id).eq('dependsOnTaskId', prerequisite._id),
    )
    .unique();

  if (!existing) {
    throw appError('NOT_FOUND', 'Dependency link not found.');
  }

  await ctx.db.delete(existing._id);
  await recordActivity(ctx, serviceCtx, {
    projectId: task.projectId,
    action: 'task.dependency_removed',
    entityType: 'task',
    entityId: task._id,
    metadata: { taskKey: task.key, dependsOnKey: prerequisite.key },
  });

  return {
    action: 'remove' as const,
    taskKey: task.key,
    dependsOnKey: prerequisite.key,
  };
}

export async function getProjectBlockersDomain(
  ctx: QueryCtx,
  serviceCtx: ServiceContext,
  projectId: Id<'projects'>,
) {
  assertPermission(serviceCtx, { minRole: 'viewer', scope: 'tasks:read', projectId });
  assertOrgOwnership(await ctx.db.get(projectId), serviceCtx, 'Project');

  const deps = await ctx.db
    .query('taskDependencies')
    .withIndex('by_project', (q) => q.eq('projectId', projectId))
    .collect();

  const grouped = new Map<Id<'tasks'>, Id<'tasks'>[]>();
  for (const dep of deps) {
    const arr = grouped.get(dep.taskId) ?? [];
    arr.push(dep.dependsOnTaskId);
    grouped.set(dep.taskId, arr);
  }

  const blockedTasks: Array<{
    task: { id: Id<'tasks'>; key: string; title: string; status: string; priority: string };
    waitingOn: Array<{
      id: Id<'tasks'>;
      key: string;
      title: string;
      status: string;
      assignee: { id: Id<'profiles'>; displayName: string } | null;
    }>;
  }> = [];

  for (const [taskId, prereqIds] of grouped.entries()) {
    const task = await ctx.db.get(taskId);
    if (!task || task.status === 'done' || task.status === 'cancelled') continue;

    const unfinishedPrereqs = [];
    for (const prereqId of prereqIds) {
      const prereq = await ctx.db.get(prereqId);
      if (!prereq || prereq.status === 'done' || prereq.status === 'cancelled') continue;
      const assignee = prereq.assigneeId ? await ctx.db.get(prereq.assigneeId) : null;
      unfinishedPrereqs.push({
        id: prereq._id,
        key: prereq.key,
        title: prereq.title,
        status: prereq.status,
        assignee: assignee ? { id: assignee._id, displayName: assignee.displayName } : null,
      });
    }

    if (unfinishedPrereqs.length > 0) {
      blockedTasks.push({
        task: {
          id: task._id,
          key: task.key,
          title: task.title,
          status: task.status,
          priority: task.priority,
        },
        waitingOn: unfinishedPrereqs,
      });
    }
  }

  return { blockedTasks };
}

export const manageDependencyInternal = internalMutation({
  args: {
    serviceCtx: serviceCtxValidator,
    action: v.union(v.literal('add'), v.literal('remove')),
    taskRef: v.string(),
    dependsOnTaskRef: v.string(),
  },
  handler: async (ctx, args) => {
    if (args.action === 'add') {
      return await addDependencyDomain(ctx, args.serviceCtx, {
        taskRef: args.taskRef,
        dependsOnTaskRef: args.dependsOnTaskRef,
      });
    }
    return await removeDependencyDomain(ctx, args.serviceCtx, {
      taskRef: args.taskRef,
      dependsOnTaskRef: args.dependsOnTaskRef,
    });
  },
});

export const getProjectBlockersInternal = internalQuery({
  args: {
    serviceCtx: serviceCtxValidator,
    projectId: v.id('projects'),
  },
  handler: async (ctx, args) => {
    return await getProjectBlockersDomain(ctx, args.serviceCtx, args.projectId);
  },
});
