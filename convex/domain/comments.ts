import { SECURITY_LIMITS } from '@synko/shared';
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
import { emitNotification } from './notifications';
import { resolveTaskRef } from './tasks';

export async function getCommentsForTask(ctx: QueryCtx, taskId: Id<'tasks'>, limit = 15) {
  const rows = await ctx.db
    .query('taskComments')
    .withIndex('by_task', (q) => q.eq('taskId', taskId))
    .order('desc')
    .take(limit);

  // Return chronologically (oldest → newest) for natural thread display
  const ordered = [...rows].reverse();

  return await Promise.all(
    ordered.map(async (comment) => {
      const [author, token] = await Promise.all([
        comment.authorProfileId ? ctx.db.get(comment.authorProfileId) : Promise.resolve(null),
        comment.mcpTokenId ? ctx.db.get(comment.mcpTokenId) : Promise.resolve(null),
      ]);
      return {
        id: comment._id,
        taskId: comment.taskId,
        body: comment.body,
        actorType: comment.actorType,
        author: author
          ? { id: author._id, displayName: author.displayName }
          : null,
        mcpTokenName: token?.name ?? null,
        createdAt: comment._creationTime,
        updatedAt: comment.updatedAt,
      };
    }),
  );
}

export async function addTaskCommentDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    taskRef: string;
    body: string;
  },
) {
  const task = await resolveTaskRef(ctx, serviceCtx, input.taskRef);
  assertPermission(serviceCtx, {
    minRole: 'member',
    scope: 'tasks:write',
    projectId: task.projectId,
  });

  const body = input.body.trim();
  if (!body || body.length > SECURITY_LIMITS.MAX_COMMENT_BODY_LENGTH) {
    throw appError(
      'VALIDATION_ERROR',
      `Comment must be 1-${SECURITY_LIMITS.MAX_COMMENT_BODY_LENGTH} characters.`,
    );
  }

  const now = Date.now();
  const commentId = await ctx.db.insert('taskComments', {
    organizationId: serviceCtx.organizationId,
    projectId: task.projectId,
    taskId: task._id,
    body,
    actorType: serviceCtx.actorType,
    authorProfileId: serviceCtx.profileId,
    ...(serviceCtx.mcpTokenId ? { mcpTokenId: serviceCtx.mcpTokenId } : {}),
    updatedAt: now,
  });

  await recordActivity(ctx, serviceCtx, {
    projectId: task.projectId,
    action: 'task.commented',
    entityType: 'task',
    entityId: task._id,
    metadata: {
      key: task.key,
      commentId,
      excerpt: body.length > 120 ? `${body.slice(0, 120)}…` : body,
    },
  });

  const [author, token] = await Promise.all([
    ctx.db.get(serviceCtx.profileId),
    serviceCtx.mcpTokenId ? ctx.db.get(serviceCtx.mcpTokenId) : Promise.resolve(null),
  ]);

  const actorLabel =
    serviceCtx.actorType === 'agent'
      ? (token?.name ?? 'MCP Agent')
      : (author?.displayName ?? 'Member');

  const recipients = new Set<Id<'profiles'>>();
  if (task.assigneeId) recipients.add(task.assigneeId);
  recipients.add(task.reporterId);

  for (const recipientProfileId of recipients) {
    await emitNotification(ctx, {
      organizationId: serviceCtx.organizationId,
      projectId: task.projectId,
      recipientProfileId,
      type: 'task_commented',
      actorType: serviceCtx.actorType,
      actorProfileId: serviceCtx.profileId,
      actorLabel,
      entityType: 'task',
      entityId: task._id,
      taskKey: task.key,
      title: `${actorLabel} commented on ${task.key}`,
      body: body.length > 160 ? `${body.slice(0, 160)}…` : body,
    });
  }

  return {
    comment: {
      id: commentId,
      taskId: task._id,
      taskKey: task.key,
      body,
      actorType: serviceCtx.actorType,
      author: author ? { id: author._id, displayName: author.displayName } : null,
      createdAt: now,
      updatedAt: now,
    },
  };
}

export async function deleteTaskCommentDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: { commentId: Id<'taskComments'> },
) {
  if (serviceCtx.actorType === 'agent') {
    throw appError('FORBIDDEN', 'Comment deletion is not permitted for MCP agents.');
  }
  const comment = assertOrgOwnership(await ctx.db.get(input.commentId), serviceCtx, 'Comment');
  assertPermission(serviceCtx, { minRole: 'member', projectId: comment.projectId });
  const isAuthor = comment.authorProfileId === serviceCtx.profileId;
  const effectiveRole = getEffectiveRole(serviceCtx, comment.projectId);
  const isAdmin = effectiveRole === 'admin' || effectiveRole === 'owner';
  if (!isAuthor && !isAdmin) {
    throw appError('FORBIDDEN', 'You can only delete your own comments unless you are an admin.');
  }

  await ctx.db.delete(comment._id);

  const task = await ctx.db.get(comment.taskId);
  await recordActivity(ctx, serviceCtx, {
    projectId: comment.projectId,
    action: 'task.comment_deleted',
    entityType: 'task',
    entityId: comment.taskId,
    metadata: { key: task?.key ?? comment.taskId, commentId: comment._id },
  });

  return { deleted: true, id: comment._id };
}
