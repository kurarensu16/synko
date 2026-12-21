import { v } from 'convex/values';
import { mutation, query } from '../_generated/server';
import { addTaskCommentDomain, deleteTaskCommentDomain } from '../domain/comments';
import {
  createLabelDomain,
  deleteLabelDomain,
  listLabelsDomain,
  toggleTaskLabelDomain,
  updateLabelDomain,
} from '../domain/labels';
import {
  approveAllDraftsDomain,
  batchReviewDraftsDomain,
  bulkCreateTasksDomain,
  createTaskDomain,
  deleteTaskDomain,
  getTaskContextDomain,
  listMyTasksDomain,
  listTasksDomain,
  reviewDraftTaskDomain,
  updateTaskChecklistDomain,
  updateTaskDomain,
} from '../domain/tasks';
import { requireUserContext } from '../lib/context';
import {
  taskChecklistItemValidator,
  taskPriorityValidator,
  taskStatusValidator,
  taskTypeValidator,
} from '../lib/validators';

export const listMine = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
    includeCompleted: v.optional(v.boolean()),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await listMyTasksDomain(ctx, serviceCtx, {
      ...(args.includeCompleted !== undefined ? { includeCompleted: args.includeCompleted } : {}),
    });
  },
});

export const listByProject = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
    status: v.optional(v.array(taskStatusValidator)),
    priority: v.optional(v.array(taskPriorityValidator)),
    taskType: v.optional(v.array(taskTypeValidator)),
    assigneeId: v.optional(v.id('profiles')),
    milestoneId: v.optional(v.id('milestones')),
    cycleId: v.optional(v.id('cycles')),
    label: v.optional(v.string()),
    labelId: v.optional(v.id('labels')),
    search: v.optional(v.string()),
    includeDrafts: v.optional(v.boolean()),
    overdueOnly: v.optional(v.boolean()),
    unassignedOnly: v.optional(v.boolean()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { organizationId, ...input } = args;
    const serviceCtx = await requireUserContext(ctx, organizationId);
    return await listTasksDomain(ctx, serviceCtx, input);
  },
});

export const getContext = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
    taskRef: v.string(),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await getTaskContextDomain(ctx, serviceCtx, args.taskRef);
  },
});

export const create = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
    title: v.string(),
    description: v.optional(v.string()),
    status: v.optional(
      v.union(
        v.literal('draft'),
        v.literal('backlog'),
        v.literal('todo'),
        v.literal('in_progress'),
        v.literal('in_review'),
      ),
    ),
    priority: v.optional(taskPriorityValidator),
    taskType: v.optional(taskTypeValidator),
    checklist: v.optional(v.array(taskChecklistItemValidator)),
    assigneeId: v.optional(v.id('profiles')),
    parentTaskId: v.optional(v.id('tasks')),
    milestoneId: v.optional(v.id('milestones')),
    cycleId: v.optional(v.id('cycles')),
    draftNote: v.optional(v.string()),
    startDate: v.optional(v.string()),
    dueDate: v.optional(v.string()),
    labels: v.optional(v.array(v.string())),
    idempotencyKey: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { organizationId, ...input } = args;
    const serviceCtx = await requireUserContext(ctx, organizationId);
    return await createTaskDomain(ctx, serviceCtx, input);
  },
});

export const update = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    taskRef: v.string(),
    title: v.optional(v.string()),
    description: v.optional(v.string()),
    status: v.optional(taskStatusValidator),
    priority: v.optional(taskPriorityValidator),
    taskType: v.optional(taskTypeValidator),
    checklist: v.optional(v.array(taskChecklistItemValidator)),
    assigneeId: v.optional(v.union(v.id('profiles'), v.null())),
    milestoneId: v.optional(v.union(v.id('milestones'), v.null())),
    cycleId: v.optional(v.union(v.id('cycles'), v.null())),
    startDate: v.optional(v.union(v.string(), v.null())),
    dueDate: v.optional(v.union(v.string(), v.null())),
    position: v.optional(v.number()),
    labels: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const { organizationId, ...input } = args;
    const serviceCtx = await requireUserContext(ctx, organizationId);
    return await updateTaskDomain(ctx, serviceCtx, input);
  },
});

export const moveCard = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    taskId: v.id('tasks'),
    status: taskStatusValidator,
    position: v.number(),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await updateTaskDomain(ctx, serviceCtx, {
      taskRef: args.taskId,
      status: args.status,
      position: args.position,
    });
  },
});

export const updateChecklist = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    taskRef: v.string(),
    checklist: v.array(taskChecklistItemValidator),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await updateTaskChecklistDomain(ctx, serviceCtx, {
      taskRef: args.taskRef,
      checklist: args.checklist,
    });
  },
});

export const remove = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    taskRef: v.string(),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await deleteTaskDomain(ctx, serviceCtx, args.taskRef);
  },
});

export const reviewDraft = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    taskRef: v.string(),
    decision: v.union(
      v.literal('approve_todo'),
      v.literal('approve_backlog'),
      v.literal('decline'),
    ),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await reviewDraftTaskDomain(ctx, serviceCtx, {
      taskRef: args.taskRef,
      decision: args.decision,
    });
  },
});

export const approveAllDrafts = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
    targetStatus: v.union(v.literal('todo'), v.literal('backlog')),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await approveAllDraftsDomain(ctx, serviceCtx, {
      projectId: args.projectId,
      targetStatus: args.targetStatus,
    });
  },
});

export const batchReviewDrafts = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
    taskRefs: v.array(v.string()),
    decision: v.union(
      v.literal('approve_todo'),
      v.literal('approve_backlog'),
      v.literal('decline'),
    ),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await batchReviewDraftsDomain(ctx, serviceCtx, {
      projectId: args.projectId,
      taskRefs: args.taskRefs,
      decision: args.decision,
    });
  },
});

export const addComment = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    taskRef: v.string(),
    body: v.string(),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await addTaskCommentDomain(ctx, serviceCtx, {
      taskRef: args.taskRef,
      body: args.body,
    });
  },
});

export const deleteComment = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    commentId: v.id('taskComments'),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await deleteTaskCommentDomain(ctx, serviceCtx, { commentId: args.commentId });
  },
});

export const listLabels = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.optional(v.id('projects')),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await listLabelsDomain(ctx, serviceCtx, {
      ...(args.projectId ? { projectId: args.projectId } : {}),
    });
  },
});

export const createLabel = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.optional(v.id('projects')),
    name: v.string(),
    color: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await createLabelDomain(ctx, serviceCtx, {
      ...(args.projectId ? { projectId: args.projectId } : {}),
      name: args.name,
      ...(args.color ? { color: args.color } : {}),
    });
  },
});

export const updateLabel = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    labelId: v.id('labels'),
    name: v.optional(v.string()),
    color: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await updateLabelDomain(ctx, serviceCtx, {
      labelId: args.labelId,
      ...(args.name !== undefined ? { name: args.name } : {}),
      ...(args.color !== undefined ? { color: args.color } : {}),
    });
  },
});

export const deleteLabel = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    labelId: v.id('labels'),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await deleteLabelDomain(ctx, serviceCtx, { labelId: args.labelId });
  },
});

export const toggleLabel = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    taskRef: v.string(),
    labelId: v.id('labels'),
    action: v.union(v.literal('add'), v.literal('remove')),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await toggleTaskLabelDomain(ctx, serviceCtx, {
      taskRef: args.taskRef,
      labelId: args.labelId,
      action: args.action,
    });
  },
});

export const bulkCreate = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
    sourceFormat: v.optional(v.string()),
    tasks: v.array(
      v.object({
        ref: v.optional(v.string()),
        parentRef: v.optional(v.string()),
        dependsOnRefs: v.optional(v.array(v.string())),
        title: v.string(),
        description: v.optional(v.string()),
        status: v.optional(taskStatusValidator),
        priority: v.optional(taskPriorityValidator),
        startDate: v.optional(v.string()),
        dueDate: v.optional(v.string()),
        idempotencyKey: v.optional(v.string()),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const { organizationId, ...input } = args;
    const serviceCtx = await requireUserContext(ctx, organizationId);
    return await bulkCreateTasksDomain(ctx, serviceCtx, input);
  },
});
