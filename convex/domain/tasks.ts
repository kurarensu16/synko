import {
  SECURITY_LIMITS,
  parseTaskKey,
  type TaskChecklistKind,
  type TaskPriority,
  type TaskStatus,
  type TaskType,
} from '@synko/shared';
import { v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import { internalMutation, internalQuery, type MutationCtx, type QueryCtx } from '../_generated/server';
import { recordActivity } from '../lib/activity';
import { appError } from '../lib/errors';
import {
  assertOrgOwnership,
  assertPermission,
  assertProjectAccess,
  hasScope,
  type ServiceContext,
} from '../lib/permissions';
import {
  serviceCtxValidator,
  taskChecklistItemValidator,
  taskPriorityValidator,
  taskStatusValidator,
  taskTypeValidator,
} from '../lib/validators';
import { addTaskCommentDomain, getCommentsForTask } from './comments';
import { getLabelsForTask, syncTaskLabelsByName } from './labels';
import { emitNotification } from './notifications';

type DbCtx = QueryCtx | MutationCtx;

/**
 * Resolves a task by either its Convex Id<"tasks"> or human-readable key (e.g. "PO-42").
 * Enforces strict tenant isolation and allowedProjectIds, always throwing NOT_FOUND on mismatch.
 */
export async function resolveTaskRef(
  ctx: DbCtx,
  serviceCtx: ServiceContext,
  taskRef: string,
): Promise<Doc<'tasks'>> {
  const trimmed = taskRef.trim();
  const parsedKey = parseTaskKey(trimmed);

  let task: Doc<'tasks'> | null = null;
  if (parsedKey) {
    task = await ctx.db
      .query('tasks')
      .withIndex('by_org_key', (q) =>
        q.eq('organizationId', serviceCtx.organizationId).eq('key', parsedKey.normalized),
      )
      .unique();
  } else {
    const normalizedId = ctx.db.normalizeId('tasks', trimmed);
    if (normalizedId) {
      task = await ctx.db.get(normalizedId);
    }
  }

  const owned = assertOrgOwnership(task, serviceCtx, 'Task');
  assertProjectAccess(serviceCtx, owned.projectId);
  return owned;
}

function buildTaskSearchText(key: string, title: string, description: string): string {
  return `${key} ${title}\n${description}`;
}

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export interface TaskChecklistItemInput {
  id: string;
  text: string;
  done: boolean;
  kind?: TaskChecklistKind;
}

function summarizeChecklist(
  items: Array<{ id: string; text: string; done: boolean; kind?: TaskChecklistKind }> | undefined,
) {
  const list = items ?? [];
  let done = 0;
  let securityTotal = 0;
  let securityDone = 0;
  for (const item of list) {
    if (item.done) done++;
    if (item.kind === 'security') {
      securityTotal++;
      if (item.done) securityDone++;
    }
  }
  return {
    total: list.length,
    done,
    securityTotal,
    securityDone,
  };
}

function normalizeAndValidateChecklist(
  items: TaskChecklistItemInput[],
  existingItems: Array<{ id: string; text: string; done: boolean; kind?: TaskChecklistKind }> | undefined,
  actorType: ServiceContext['actorType'],
): Array<{ id: string; text: string; done: boolean; kind: TaskChecklistKind }> {
  if (items.length > SECURITY_LIMITS.MAX_TASK_CHECKLIST_ITEMS) {
    throw appError(
      'VALIDATION_ERROR',
      `A task can have at most ${SECURITY_LIMITS.MAX_TASK_CHECKLIST_ITEMS} checklist items.`,
    );
  }
  const existingMap = new Map((existingItems ?? []).map((item) => [item.id, item]));
  const normalized: Array<{ id: string; text: string; done: boolean; kind: TaskChecklistKind }> = [];

  for (const item of items) {
    const id = item.id.trim();
    const text = item.text.trim();
    const kind: TaskChecklistKind = item.kind ?? 'acceptance';
    if (!id || id.length > 64) {
      throw appError('VALIDATION_ERROR', 'Checklist item id is invalid.');
    }
    if (!text || text.length > SECURITY_LIMITS.MAX_CHECKLIST_ITEM_LENGTH) {
      throw appError(
        'VALIDATION_ERROR',
        `Checklist item text must be 1-${SECURITY_LIMITS.MAX_CHECKLIST_ITEM_LENGTH} characters.`,
      );
    }

    const prev = existingMap.get(id);
    if (
      actorType === 'agent' &&
      item.done &&
      (kind === 'security' || prev?.kind === 'security') &&
      !prev?.done
    ) {
      throw appError(
        'FORBIDDEN',
        'Only human workspace members can sign off security checklist items.',
      );
    }
    normalized.push({ id, text, done: Boolean(item.done), kind });
  }
  return normalized;
}

export async function listTasksDomain(
  ctx: QueryCtx,
  serviceCtx: ServiceContext,
  input: {
    projectId: Id<'projects'>;
    status?: TaskStatus[];
    priority?: TaskPriority[];
    taskType?: TaskType[];
    assigneeId?: Id<'profiles'>;
    milestoneId?: Id<'milestones'>;
    cycleId?: Id<'cycles'>;
    label?: string;
    labelId?: Id<'labels'>;
    search?: string;
    includeDrafts?: boolean;
    overdueOnly?: boolean;
    unassignedOnly?: boolean;
    limit?: number;
  },
) {
  assertPermission(serviceCtx, {
    minRole: 'viewer',
    scope: 'tasks:read',
    projectId: input.projectId,
  });

  assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');
  const limit = Math.min(Math.max(input.limit ?? 50, 1), SECURITY_LIMITS.MAX_PAGE_LIMIT);

  // Optional label filter: resolve matching taskIds upfront via index
  let labelFilterTaskIds: Set<string> | null = null;
  if (input.labelId || (input.label && input.label.trim().length > 0)) {
    let targetLabelId: Id<'labels'> | null = null;
    if (input.labelId) {
      const labelDoc = await ctx.db.get(input.labelId);
      if (labelDoc && labelDoc.organizationId === serviceCtx.organizationId) {
        targetLabelId = labelDoc._id;
      }
    } else if (input.label) {
      const nameLower = input.label.trim().toLowerCase();
      const labelDoc = await ctx.db
        .query('labels')
        .withIndex('by_org_name_lower', (q) =>
          q.eq('organizationId', serviceCtx.organizationId).eq('nameLower', nameLower),
        )
        .first();
      if (labelDoc) targetLabelId = labelDoc._id;
    }

    if (!targetLabelId) {
      return { tasks: [], totalMatched: 0, nextCursor: null as string | null };
    }
    const joins = await ctx.db
      .query('taskLabels')
      .withIndex('by_label', (q) => q.eq('labelId', targetLabelId!))
      .collect();
    labelFilterTaskIds = new Set(joins.map((j) => j.taskId));
  }

  let tasks: Doc<'tasks'>[];
  if (input.search && input.search.trim().length > 0) {
    tasks = await ctx.db
      .query('tasks')
      .withSearchIndex('search_tasks', (q) => {
        const base = q.search('searchText', input.search!.trim()).eq('projectId', input.projectId);
        return base;
      })
      .take(200);
  } else {
    tasks = await ctx.db
      .query('tasks')
      .withIndex('by_project_status_pos', (q) => q.eq('projectId', input.projectId))
      .collect();
  }

  // Precompute subtask counts per parent in O(N) without extra DB roundtrips
  const subtaskTotals = new Map<string, { total: number; done: number }>();
  for (const t of tasks) {
    if (t.parentTaskId) {
      const curr = subtaskTotals.get(t.parentTaskId) ?? { total: 0, done: 0 };
      curr.total++;
      if (t.status === 'done') curr.done++;
      subtaskTotals.set(t.parentTaskId, curr);
    }
  }

  const today = todayIsoDate();
  const wantsDrafts = Boolean(input.includeDrafts || input.status?.includes('draft'));
  const filtered = tasks.filter((t) => {
    if (!wantsDrafts && t.status === 'draft') return false;
    if (labelFilterTaskIds && !labelFilterTaskIds.has(t._id)) return false;
    if (input.milestoneId && t.milestoneId !== input.milestoneId) return false;
    if (input.cycleId && t.cycleId !== input.cycleId) return false;
    if (input.status && input.status.length > 0 && !input.status.includes(t.status)) return false;
    if (input.priority && input.priority.length > 0 && !input.priority.includes(t.priority))
      return false;
    if (input.taskType && input.taskType.length > 0) {
      const effectiveType: TaskType = t.taskType ?? 'feature';
      if (!input.taskType.includes(effectiveType)) return false;
    }
    if (input.assigneeId && t.assigneeId !== input.assigneeId) return false;
    if (input.unassignedOnly && t.assigneeId !== undefined) return false;
    if (input.overdueOnly) {
      if (!t.dueDate || t.status === 'done' || t.status === 'cancelled' || t.status === 'draft') {
        return false;
      }
      if (t.dueDate >= today) return false;
    }
    return true;
  });

  const sliced = filtered.slice(0, limit);

  const enriched = await Promise.all(
    sliced.map(async (task) => {
      const [assignee, depEdges, ghLinks, docLinks, labels, commentRows, milestone, cycle] =
        await Promise.all([
          task.assigneeId ? ctx.db.get(task.assigneeId) : Promise.resolve(null),
          ctx.db
            .query('taskDependencies')
            .withIndex('by_task', (q) => q.eq('taskId', task._id))
            .collect(),
          ctx.db
            .query('taskGithubLinks')
            .withIndex('by_task', (q) => q.eq('taskId', task._id))
            .collect(),
          ctx.db
            .query('taskDocumentLinks')
            .withIndex('by_task', (q) => q.eq('taskId', task._id))
            .collect(),
          getLabelsForTask(ctx, task._id),
          ctx.db
            .query('taskComments')
            .withIndex('by_task', (q) => q.eq('taskId', task._id))
            .collect(),
          task.milestoneId ? ctx.db.get(task.milestoneId) : Promise.resolve(null),
          task.cycleId ? ctx.db.get(task.cycleId) : Promise.resolve(null),
        ]);

      let isBlocked = false;
      if (
        task.status !== 'done' &&
        task.status !== 'cancelled' &&
        task.status !== 'draft' &&
        depEdges.length > 0
      ) {
        for (const edge of depEdges) {
          const prereq = await ctx.db.get(edge.dependsOnTaskId);
          if (prereq && prereq.status !== 'done' && prereq.status !== 'cancelled') {
            isBlocked = true;
            break;
          }
        }
      }

      const linkedPrCount = ghLinks.filter((l) => l.pullRequestId !== undefined).length;
      const subCounts = subtaskTotals.get(task._id) ?? { total: 0, done: 0 };

      return {
        id: task._id,
        projectId: task.projectId,
        parentTaskId: task.parentTaskId ?? null,
        key: task.key,
        number: task.number,
        title: task.title,
        descriptionExcerpt:
          task.description.length > 260
            ? `${task.description.slice(0, 260)}…`
            : task.description,
        status: task.status,
        priority: task.priority,
        taskType: task.taskType ?? 'feature',
        checklistSummary: summarizeChecklist(task.checklist),
        position: task.position,
        assignee: assignee
          ? { id: assignee._id, displayName: assignee.displayName, avatarUrl: assignee.avatarUrl ?? null }
          : null,
        milestone: milestone ? { id: milestone._id, name: milestone.name } : null,
        cycle: cycle ? { id: cycle._id, number: cycle.number, name: cycle.name } : null,
        draftNote: task.draftNote ?? null,
        draftSource: task.draftSource ?? null,
        draftTokenName: task.draftTokenName ?? null,
        labels,
        startDate: task.startDate ?? null,
        dueDate: task.dueDate ?? null,
        isBlocked,
        linkedPrCount,
        linkedDocCount: docLinks.length,
        subtaskCount: subCounts.total,
        subtaskDoneCount: subCounts.done,
        commentCount: commentRows.length,
        completedAt: task.completedAt ?? null,
        createdAt: task._creationTime,
        updatedAt: task.updatedAt,
      };
    }),
  );

  return {
    tasks: enriched,
    totalMatched: filtered.length,
    nextCursor: null as string | null,
  };
}

export async function listMyTasksDomain(
  ctx: QueryCtx,
  serviceCtx: ServiceContext,
  input?: { includeCompleted?: boolean },
) {
  assertPermission(serviceCtx, { minRole: 'viewer', scope: 'tasks:read' });
  const assigned = await ctx.db
    .query('tasks')
    .withIndex('by_org_assignee', (q) =>
      q.eq('organizationId', serviceCtx.organizationId).eq('assigneeId', serviceCtx.profileId),
    )
    .collect();

  const includeCompleted = Boolean(input?.includeCompleted);
  const filtered = assigned
    .filter((t) => {
      if (
        serviceCtx.allowedProjectIds !== undefined &&
        serviceCtx.allowedProjectIds !== null &&
        !serviceCtx.allowedProjectIds.includes(t.projectId)
      ) {
        return false;
      }
      if (t.status === 'draft') return false;
      if (!includeCompleted && (t.status === 'done' || t.status === 'cancelled')) return false;
      return true;
    })
    .sort((a, b) => {
      if (a.dueDate && b.dueDate && a.dueDate !== b.dueDate) {
        return a.dueDate.localeCompare(b.dueDate);
      }
      if (a.dueDate && !b.dueDate) return -1;
      if (!a.dueDate && b.dueDate) return 1;
      return b.updatedAt - a.updatedAt;
    });

  return await Promise.all(
    filtered.map(async (task) => {
      const [project, labels, subtasks, commentRows] = await Promise.all([
        ctx.db.get(task.projectId),
        getLabelsForTask(ctx, task._id),
        ctx.db
          .query('tasks')
          .withIndex('by_project_parent', (q) =>
            q.eq('projectId', task.projectId).eq('parentTaskId', task._id),
          )
          .collect(),
        ctx.db
          .query('taskComments')
          .withIndex('by_task', (q) => q.eq('taskId', task._id))
          .collect(),
      ]);
      const subtaskDoneCount = subtasks.filter((s) => s.status === 'done').length;

      return {
        ...task,
        id: task._id,
        projectKey: project?.key ?? '',
        projectName: project?.name ?? 'Project',
        labels,
        subtaskCount: subtasks.length,
        subtaskDoneCount,
        commentCount: commentRows.length,
      };
    }),
  );
}

export async function getTaskContextDomain(
  ctx: QueryCtx,
  serviceCtx: ServiceContext,
  taskRef: string,
) {
  assertPermission(serviceCtx, { minRole: 'viewer', scope: 'tasks:read' });
  const task = await resolveTaskRef(ctx, serviceCtx, taskRef);

  const canReadGithub = hasScope(serviceCtx, 'github:read');
  const canReadDocs = hasScope(serviceCtx, 'documents:read');
  const redactedSections: Array<'github' | 'documents'> = [];
  if (!canReadGithub) redactedSections.push('github');
  if (!canReadDocs) redactedSections.push('documents');

  const [
    project,
    assignee,
    reporter,
    parentTask,
    subtasks,
    blockedByEdges,
    blocksEdges,
    ghLinks,
    docLinks,
    labels,
    comments,
    milestone,
    cycle,
    recentActivity,
  ] = await Promise.all([
    ctx.db.get(task.projectId),
    task.assigneeId ? ctx.db.get(task.assigneeId) : Promise.resolve(null),
    ctx.db.get(task.reporterId),
    task.parentTaskId ? ctx.db.get(task.parentTaskId) : Promise.resolve(null),
    ctx.db
      .query('tasks')
      .withIndex('by_project_parent', (q) =>
        q.eq('projectId', task.projectId).eq('parentTaskId', task._id),
      )
      .collect(),
    ctx.db
      .query('taskDependencies')
      .withIndex('by_task', (q) => q.eq('taskId', task._id))
      .collect(),
    ctx.db
      .query('taskDependencies')
      .withIndex('by_depends_on', (q) => q.eq('dependsOnTaskId', task._id))
      .collect(),
    canReadGithub
      ? ctx.db
          .query('taskGithubLinks')
          .withIndex('by_task', (q) => q.eq('taskId', task._id))
          .collect()
      : Promise.resolve([]),
    canReadDocs
      ? ctx.db
          .query('taskDocumentLinks')
          .withIndex('by_task', (q) => q.eq('taskId', task._id))
          .collect()
      : Promise.resolve([]),
    getLabelsForTask(ctx, task._id),
    getCommentsForTask(ctx, task._id, 15),
    task.milestoneId ? ctx.db.get(task.milestoneId) : Promise.resolve(null),
    task.cycleId ? ctx.db.get(task.cycleId) : Promise.resolve(null),
    ctx.db
      .query('activityLogs')
      .withIndex('by_entity', (q) => q.eq('entityType', 'task').eq('entityId', task._id))
      .order('desc')
      .take(10),
  ]);

  const blockedBy = (
    await Promise.all(
      blockedByEdges.map(async (edge) => {
        const t = await ctx.db.get(edge.dependsOnTaskId);
        return t ? { id: t._id, key: t.key, title: t.title, status: t.status } : null;
      }),
    )
  ).filter((x): x is NonNullable<typeof x> => x !== null);

  const blocks = (
    await Promise.all(
      blocksEdges.map(async (edge) => {
        const t = await ctx.db.get(edge.taskId);
        return t ? { id: t._id, key: t.key, title: t.title, status: t.status } : null;
      }),
    )
  ).filter((x): x is NonNullable<typeof x> => x !== null);

  const linkedPullRequests = (
    await Promise.all(
      ghLinks
        .filter((l) => l.pullRequestId !== undefined)
        .map(async (link) => {
          const pr = await ctx.db.get(link.pullRequestId!);
          if (!pr) return null;
          const repo = await ctx.db.get(pr.repositoryId);
          return {
            linkId: link._id,
            id: pr._id,
            repository: repo?.fullName ?? 'unknown',
            number: pr.number,
            title: pr.title,
            state: pr.state,
            draft: pr.draft,
            headBranch: pr.headBranch,
            htmlUrl: pr.htmlUrl,
            authorLogin: pr.authorLogin,
            mergedAt: pr.mergedAt ?? null,
            linkSource: link.linkSource,
          };
        }),
    )
  ).filter((x): x is NonNullable<typeof x> => x !== null);

  const linkedCommits = (
    await Promise.all(
      ghLinks
        .filter((l) => l.commitId !== undefined)
        .map(async (link) => {
          const commit = await ctx.db.get(link.commitId!);
          if (!commit) return null;
          const repo = await ctx.db.get(commit.repositoryId);
          return {
            linkId: link._id,
            id: commit._id,
            repository: repo?.fullName ?? 'unknown',
            sha: commit.sha,
            branch: commit.branch,
            message: commit.message,
            authorName: commit.authorName,
            htmlUrl: commit.htmlUrl,
            committedAt: commit.committedAt,
          };
        }),
    )
  ).filter((x): x is NonNullable<typeof x> => x !== null);

  const linkedDocuments = (
    await Promise.all(
      docLinks.map(async (link) => {
        const doc = await ctx.db.get(link.documentId);
        if (!doc) return null;
        const normalized = doc.content.replace(/\s+/g, ' ').trim();
        return {
          linkId: link._id,
          id: doc._id,
          title: doc.title,
          slug: doc.slug,
          documentType: doc.documentType,
          approvalStatus: doc.approvalStatus ?? 'draft',
          currentVersion: doc.currentVersion,
          excerpt: normalized.length > 220 ? `${normalized.slice(0, 220)}…` : normalized,
        };
      }),
    )
  ).filter((x): x is NonNullable<typeof x> => x !== null);

  return {
    task: {
      id: task._id,
      projectId: task.projectId,
      projectKey: project?.key ?? '',
      key: task.key,
      number: task.number,
      title: task.title,
      description: task.description,
      status: task.status,
      priority: task.priority,
      taskType: task.taskType ?? 'feature',
      checklist: (task.checklist ?? []).map((item) => ({
        id: item.id,
        text: item.text,
        done: item.done,
        kind: item.kind ?? ('acceptance' as TaskChecklistKind),
      })),
      position: task.position,
      assignee: assignee
        ? { id: assignee._id, displayName: assignee.displayName, email: assignee.email }
        : null,
      reporter: reporter
        ? { id: reporter._id, displayName: reporter.displayName, email: reporter.email }
        : null,
      milestone: milestone
        ? { id: milestone._id, name: milestone.name, targetDate: milestone.targetDate ?? null }
        : null,
      cycle: cycle
        ? { id: cycle._id, number: cycle.number, name: cycle.name, status: cycle.status }
        : null,
      draftNote: task.draftNote ?? null,
      draftSource: task.draftSource ?? null,
      draftTokenName: task.draftTokenName ?? null,
      startDate: task.startDate ?? null,
      dueDate: task.dueDate ?? null,
      completedAt: task.completedAt ?? null,
      createdAt: task._creationTime,
      updatedAt: task.updatedAt,
    },
    parentTask: parentTask
      ? { id: parentTask._id, key: parentTask.key, title: parentTask.title, status: parentTask.status }
      : null,
    subtasks: subtasks.map((s) => ({
      id: s._id,
      key: s.key,
      title: s.title,
      status: s.status,
      priority: s.priority,
    })),
    blockedBy,
    blocks,
    linkedPullRequests,
    linkedCommits,
    linkedDocuments,
    labels,
    comments,
    redactedSections,
    recentActivity: recentActivity.map((a) => ({
      id: a._id,
      actorType: a.actorType,
      action: a.action,
      metadata: a.metadata,
      createdAt: a._creationTime,
    })),
  };
}

export async function createTaskDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    projectId: Id<'projects'>;
    title: string;
    description?: string;
    status?: 'draft' | 'backlog' | 'todo' | 'in_progress' | 'in_review';
    priority?: TaskPriority;
    taskType?: TaskType;
    checklist?: TaskChecklistItemInput[];
    assigneeId?: Id<'profiles'>;
    parentTaskId?: Id<'tasks'>;
    milestoneId?: Id<'milestones'>;
    cycleId?: Id<'cycles'>;
    draftNote?: string;
    startDate?: string;
    dueDate?: string;
    labels?: string[];
    idempotencyKey?: string;
  },
) {
  const isDraftOnlyAgent =
    serviceCtx.actorType === 'agent' && !hasScope(serviceCtx, 'tasks:write');
  if (isDraftOnlyAgent) {
    assertPermission(serviceCtx, {
      minRole: 'member',
      scope: 'tasks:draft',
      projectId: input.projectId,
    });
  } else {
    assertPermission(serviceCtx, {
      minRole: 'member',
      scope: 'tasks:write',
      projectId: input.projectId,
    });
  }

  const project = assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');

  const title = input.title.trim();
  if (!title || title.length > SECURITY_LIMITS.MAX_TASK_TITLE_LENGTH) {
    throw appError(
      'VALIDATION_ERROR',
      `Task title must be 1-${SECURITY_LIMITS.MAX_TASK_TITLE_LENGTH} characters.`,
    );
  }

  const description = input.description ?? '';
  if (description.length > SECURITY_LIMITS.MAX_TASK_DESCRIPTION_LENGTH) {
    throw appError('VALIDATION_ERROR', 'Task description exceeds maximum allowed length.');
  }

  // Idempotency check before allocating nextTaskNumber
  if (input.idempotencyKey) {
    const existing = await ctx.db
      .query('tasks')
      .withIndex('by_project_idempotency', (q) =>
        q.eq('projectId', project._id).eq('idempotencyKey', input.idempotencyKey!),
      )
      .unique();
    if (existing) {
      return {
        created: false,
        task: {
          id: existing._id,
          key: existing.key,
          number: existing.number,
          title: existing.title,
          status: existing.status,
          priority: existing.priority,
          projectId: existing.projectId,
          createdAt: existing._creationTime,
        },
      };
    }
  }

  if (input.parentTaskId) {
    const parent = assertOrgOwnership(await ctx.db.get(input.parentTaskId), serviceCtx, 'Parent task');
    if (parent.projectId !== project._id) {
      throw appError('VALIDATION_ERROR', 'Parent task must belong to the same project.');
    }
  }

  if (input.assigneeId) {
    const assignee = await ctx.db.get(input.assigneeId);
    if (!assignee) {
      throw appError('VALIDATION_ERROR', 'Assignee profile not found.');
    }
    const assigneeMember = await ctx.db
      .query('organizationMembers')
      .withIndex('by_org_user', (q) =>
        q.eq('organizationId', serviceCtx.organizationId).eq('userId', assignee.userId),
      )
      .unique();
    if (!assigneeMember) {
      throw appError('VALIDATION_ERROR', 'Assignee must be a member of this workspace.');
    }
  }

  if (input.milestoneId) {
    const m = assertOrgOwnership(await ctx.db.get(input.milestoneId), serviceCtx, 'Milestone');
    if (m.projectId !== project._id) {
      throw appError('VALIDATION_ERROR', 'Milestone must belong to the same project.');
    }
  }

  if (input.cycleId) {
    const c = assertOrgOwnership(await ctx.db.get(input.cycleId), serviceCtx, 'Cycle');
    if (c.projectId !== project._id) {
      throw appError('VALIDATION_ERROR', 'Cycle must belong to the same project.');
    }
  }

  // Draft-only agents are unconditionally staged into Agent Drafts ('draft' status)
  const status: TaskStatus = isDraftOnlyAgent ? 'draft' : (input.status ?? 'todo');
  const priority = input.priority ?? 'medium';
  const taskType: TaskType = input.taskType ?? 'feature';
  const normalizedChecklist =
    input.checklist !== undefined
      ? normalizeAndValidateChecklist(input.checklist, undefined, serviceCtx.actorType)
      : undefined;
  const draftNote = input.draftNote?.trim();
  if (draftNote && draftNote.length > SECURITY_LIMITS.MAX_DRAFT_NOTE_LENGTH) {
    throw appError('VALIDATION_ERROR', 'Draft note exceeds maximum allowed length.');
  }
  let draftTokenName: string | undefined;
  if (status === 'draft' && serviceCtx.mcpTokenId) {
    const tok = await ctx.db.get(serviceCtx.mcpTokenId);
    draftTokenName = tok?.name;
  }

  // Compute tail Kanban position in target column
  const lastInCol = await ctx.db
    .query('tasks')
    .withIndex('by_project_status_pos', (q) =>
      q.eq('projectId', project._id).eq('status', status),
    )
    .order('desc')
    .first();
  const position = lastInCol ? lastInCol.position + 1000 : 1000;

  // Atomically allocate sequential PO-N key inside the Convex ACID transaction
  const allocatedNumber = project.nextTaskNumber;
  const key = `${project.key}-${allocatedNumber}`;
  const now = Date.now();

  await ctx.db.patch(project._id, {
    nextTaskNumber: allocatedNumber + 1,
    updatedAt: now,
  });

  const taskId = await ctx.db.insert('tasks', {
    organizationId: serviceCtx.organizationId,
    projectId: project._id,
    number: allocatedNumber,
    key,
    ...(input.parentTaskId ? { parentTaskId: input.parentTaskId } : {}),
    title,
    description,
    searchText: buildTaskSearchText(key, title, description),
    status,
    priority,
    taskType,
    ...(normalizedChecklist && normalizedChecklist.length > 0
      ? { checklist: normalizedChecklist }
      : {}),
    ...(input.assigneeId ? { assigneeId: input.assigneeId } : {}),
    reporterId: serviceCtx.profileId,
    ...(input.milestoneId ? { milestoneId: input.milestoneId } : {}),
    ...(input.cycleId ? { cycleId: input.cycleId } : {}),
    ...(draftNote ? { draftNote } : {}),
    ...(status === 'draft' ? { draftSource: serviceCtx.actorType } : {}),
    ...(draftTokenName ? { draftTokenName } : {}),
    ...(input.startDate ? { startDate: input.startDate } : {}),
    ...(input.dueDate ? { dueDate: input.dueDate } : {}),
    position,
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
    updatedAt: now,
  });

  const appliedLabels =
    input.labels && input.labels.length > 0
      ? await syncTaskLabelsByName(ctx, serviceCtx, { _id: taskId, projectId: project._id }, input.labels)
      : [];

  await recordActivity(ctx, serviceCtx, {
    projectId: project._id,
    action: status === 'draft' ? 'task.draft_proposed' : 'task.created',
    entityType: 'task',
    entityId: taskId,
    metadata: {
      key,
      title,
      status,
      priority,
      ...(appliedLabels.length > 0 ? { labels: appliedLabels.map((l) => l.name) } : {}),
    },
  });

  // Actionable notifications (assignment or Agent Draft proposal)
  const actorProfile = await ctx.db.get(serviceCtx.profileId);
  const actorLabel =
    serviceCtx.actorType === 'agent'
      ? (draftTokenName ?? 'MCP Agent')
      : (actorProfile?.displayName ?? 'Member');

  if (status === 'draft') {
    const members = await ctx.db
      .query('organizationMembers')
      .withIndex('by_org', (q) => q.eq('organizationId', serviceCtx.organizationId))
      .collect();
    const reviewers = members
      .filter((m) => m.role === 'owner' || m.role === 'admin')
      .slice(0, 10);
    for (const r of reviewers) {
      await emitNotification(ctx, {
        organizationId: serviceCtx.organizationId,
        projectId: project._id,
        recipientProfileId: r.profileId,
        type: 'draft_proposed',
        actorType: serviceCtx.actorType,
        actorProfileId: serviceCtx.profileId,
        actorLabel,
        entityType: 'task',
        entityId: taskId,
        taskKey: key,
        title: `New Agent Draft: ${key}`,
        body: draftNote ? `${title} — ${draftNote}` : title,
      });
    }
  } else if (input.assigneeId) {
    await emitNotification(ctx, {
      organizationId: serviceCtx.organizationId,
      projectId: project._id,
      recipientProfileId: input.assigneeId,
      type: 'task_assigned',
      actorType: serviceCtx.actorType,
      actorProfileId: serviceCtx.profileId,
      actorLabel,
      entityType: 'task',
      entityId: taskId,
      taskKey: key,
      title: `Assigned to ${key}`,
      body: title,
    });
  }

  return {
    created: true,
    task: {
      id: taskId,
      key,
      number: allocatedNumber,
      title,
      status,
      priority,
      taskType,
      labels: appliedLabels,
      projectId: project._id,
      createdAt: now,
    },
  };
}

export async function updateTaskDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    taskRef: string;
    title?: string;
    description?: string;
    status?: TaskStatus;
    priority?: TaskPriority;
    taskType?: TaskType;
    checklist?: TaskChecklistItemInput[];
    assigneeId?: Id<'profiles'> | null;
    milestoneId?: Id<'milestones'> | null;
    cycleId?: Id<'cycles'> | null;
    startDate?: string | null;
    dueDate?: string | null;
    position?: number;
    labels?: string[];
  },
) {
  assertPermission(serviceCtx, { minRole: 'member', scope: 'tasks:write' });
  const task = await resolveTaskRef(ctx, serviceCtx, input.taskRef);

  if (
    serviceCtx.actorType === 'agent' &&
    task.status === 'draft' &&
    input.status !== undefined &&
    input.status !== 'draft'
  ) {
    throw appError(
      'FORBIDDEN',
      'Only human workspace members can approve an Agent Draft onto the live board.',
    );
  }

  const patch: Record<string, unknown> = { updatedAt: Date.now() };
  const changedFields: string[] = [];

  let nextTitle = task.title;
  let nextDescription = task.description;

  if (input.title !== undefined) {
    const trimmed = input.title.trim();
    if (!trimmed || trimmed.length > SECURITY_LIMITS.MAX_TASK_TITLE_LENGTH) {
      throw appError('VALIDATION_ERROR', 'Invalid task title.');
    }
    nextTitle = trimmed;
    patch.title = trimmed;
    changedFields.push('title');
  }

  if (input.description !== undefined) {
    if (input.description.length > SECURITY_LIMITS.MAX_TASK_DESCRIPTION_LENGTH) {
      throw appError('VALIDATION_ERROR', 'Task description exceeds maximum allowed length.');
    }
    nextDescription = input.description;
    patch.description = input.description;
    changedFields.push('description');
  }

  if (input.title !== undefined || input.description !== undefined) {
    patch.searchText = buildTaskSearchText(task.key, nextTitle, nextDescription);
  }

  if (input.status !== undefined && input.status !== task.status) {
    patch.status = input.status;
    changedFields.push('status');
    if (input.status === 'done') {
      patch.completedAt = Date.now();
    } else if (task.completedAt !== undefined) {
      patch.completedAt = undefined;
    }
  }

  if (input.priority !== undefined && input.priority !== task.priority) {
    patch.priority = input.priority;
    changedFields.push('priority');
  }

  if (input.taskType !== undefined && input.taskType !== (task.taskType ?? 'feature')) {
    patch.taskType = input.taskType;
    changedFields.push('taskType');
  }

  if (input.checklist !== undefined) {
    patch.checklist = normalizeAndValidateChecklist(
      input.checklist,
      task.checklist,
      serviceCtx.actorType,
    );
    changedFields.push('checklist');
  }

  if (input.assigneeId !== undefined) {
    if (input.assigneeId === null) {
      patch.assigneeId = undefined;
    } else {
      const assignee = await ctx.db.get(input.assigneeId);
      if (!assignee) {
        throw appError('VALIDATION_ERROR', 'Assignee profile not found.');
      }
      const member = await ctx.db
        .query('organizationMembers')
        .withIndex('by_org_user', (q) =>
          q.eq('organizationId', serviceCtx.organizationId).eq('userId', assignee.userId),
        )
        .unique();
      if (!member) {
        throw appError('VALIDATION_ERROR', 'Assignee must be a member of this workspace.');
      }
      patch.assigneeId = input.assigneeId;
    }
    changedFields.push('assigneeId');
  }

  if (input.milestoneId !== undefined) {
    if (input.milestoneId === null) {
      patch.milestoneId = undefined;
    } else {
      const m = assertOrgOwnership(await ctx.db.get(input.milestoneId), serviceCtx, 'Milestone');
      if (m.projectId !== task.projectId) {
        throw appError('VALIDATION_ERROR', 'Milestone must belong to the same project.');
      }
      patch.milestoneId = m._id;
    }
    changedFields.push('milestoneId');
  }

  if (input.cycleId !== undefined) {
    if (input.cycleId === null) {
      patch.cycleId = undefined;
    } else {
      const c = assertOrgOwnership(await ctx.db.get(input.cycleId), serviceCtx, 'Cycle');
      if (c.projectId !== task.projectId) {
        throw appError('VALIDATION_ERROR', 'Cycle must belong to the same project.');
      }
      patch.cycleId = c._id;
    }
    changedFields.push('cycleId');
  }

  if (input.startDate !== undefined) {
    patch.startDate = input.startDate === null ? undefined : input.startDate;
    changedFields.push('startDate');
  }

  if (input.dueDate !== undefined) {
    patch.dueDate = input.dueDate === null ? undefined : input.dueDate;
    changedFields.push('dueDate');
  }

  if (input.position !== undefined) {
    patch.position = input.position;
    changedFields.push('position');
  }

  let updatedLabels: Array<{ id: Id<'labels'>; name: string; color: string }> | undefined;
  if (input.labels !== undefined) {
    updatedLabels = await syncTaskLabelsByName(ctx, serviceCtx, task, input.labels);
    changedFields.push('labels');
  }

  await ctx.db.patch(task._id, patch);

  await recordActivity(ctx, serviceCtx, {
    projectId: task.projectId,
    action: input.status === 'done' && task.status !== 'done' ? 'task.completed' : 'task.updated',
    entityType: 'task',
    entityId: task._id,
    metadata: {
      key: task.key,
      changedFields,
      ...(input.status ? { fromStatus: task.status, toStatus: input.status } : {}),
    },
  });

  if (
    input.assigneeId !== undefined &&
    input.assigneeId !== null &&
    input.assigneeId !== task.assigneeId
  ) {
    const actorProfile = await ctx.db.get(serviceCtx.profileId);
    const tokenDoc = serviceCtx.mcpTokenId ? await ctx.db.get(serviceCtx.mcpTokenId) : null;
    await emitNotification(ctx, {
      organizationId: serviceCtx.organizationId,
      projectId: task.projectId,
      recipientProfileId: input.assigneeId,
      type: 'task_assigned',
      actorType: serviceCtx.actorType,
      actorProfileId: serviceCtx.profileId,
      actorLabel:
        serviceCtx.actorType === 'agent'
          ? (tokenDoc?.name ?? 'MCP Agent')
          : (actorProfile?.displayName ?? 'Member'),
      entityType: 'task',
      entityId: task._id,
      taskKey: task.key,
      title: `Assigned to ${task.key}`,
      body: nextTitle,
    });
  }

  const updated = (await ctx.db.get(task._id))!;
  return {
    id: updated._id,
    key: updated.key,
    title: updated.title,
    status: updated.status,
    priority: updated.priority,
    taskType: updated.taskType ?? 'feature',
    checklist: (updated.checklist ?? []).map((item) => ({
      id: item.id,
      text: item.text,
      done: item.done,
      kind: item.kind ?? ('acceptance' as TaskChecklistKind),
    })),
    assigneeId: updated.assigneeId ?? null,
    position: updated.position,
    ...(updatedLabels !== undefined ? { labels: updatedLabels } : {}),
    completedAt: updated.completedAt ?? null,
    updatedAt: updated.updatedAt,
  };
}

export async function deleteTaskDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  taskRef: string,
) {
  if (serviceCtx.actorType === 'agent') {
    throw appError('FORBIDDEN', 'Task deletion is not permitted for MCP agents.');
  }
  assertPermission(serviceCtx, { minRole: 'admin' });
  const task = await resolveTaskRef(ctx, serviceCtx, taskRef);

  const [depsA, depsB, links, docLinks, comments, labelJoins, childSubtasks] = await Promise.all([
    ctx.db
      .query('taskDependencies')
      .withIndex('by_task', (q) => q.eq('taskId', task._id))
      .collect(),
    ctx.db
      .query('taskDependencies')
      .withIndex('by_depends_on', (q) => q.eq('dependsOnTaskId', task._id))
      .collect(),
    ctx.db
      .query('taskGithubLinks')
      .withIndex('by_task', (q) => q.eq('taskId', task._id))
      .collect(),
    ctx.db
      .query('taskDocumentLinks')
      .withIndex('by_task', (q) => q.eq('taskId', task._id))
      .collect(),
    ctx.db
      .query('taskComments')
      .withIndex('by_task', (q) => q.eq('taskId', task._id))
      .collect(),
    ctx.db
      .query('taskLabels')
      .withIndex('by_task', (q) => q.eq('taskId', task._id))
      .collect(),
    ctx.db
      .query('tasks')
      .withIndex('by_project_parent', (q) =>
        q.eq('projectId', task.projectId).eq('parentTaskId', task._id),
      )
      .collect(),
  ]);

  for (const d of [...depsA, ...depsB]) await ctx.db.delete(d._id);
  for (const l of links) await ctx.db.delete(l._id);
  for (const dl of docLinks) await ctx.db.delete(dl._id);
  for (const c of comments) await ctx.db.delete(c._id);
  for (const tl of labelJoins) await ctx.db.delete(tl._id);
  for (const sub of childSubtasks) {
    await ctx.db.patch(sub._id, { parentTaskId: undefined, updatedAt: Date.now() });
  }

  await ctx.db.delete(task._id);
  await recordActivity(ctx, serviceCtx, {
    projectId: task.projectId,
    action: 'task.deleted',
    entityType: 'task',
    entityId: task._id,
    metadata: { key: task.key, title: task.title },
  });

  return { deleted: true, key: task.key };
}

export async function reviewDraftTaskDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    taskRef: string;
    decision: 'approve_todo' | 'approve_backlog' | 'decline';
  },
) {
  if (serviceCtx.actorType === 'agent') {
    throw appError('FORBIDDEN', 'Only human workspace members can review Agent Drafts.');
  }
  const task = await resolveTaskRef(ctx, serviceCtx, input.taskRef);
  assertPermission(serviceCtx, { minRole: 'member', projectId: task.projectId });
  if (task.status !== 'draft') {
    throw appError('VALIDATION_ERROR', `Task '${task.key}' is not a pending Agent Draft.`);
  }

  if (input.decision === 'decline') {
    const [depsA, depsB, links, docLinks, comments, labelJoins] = await Promise.all([
      ctx.db
        .query('taskDependencies')
        .withIndex('by_task', (q) => q.eq('taskId', task._id))
        .collect(),
      ctx.db
        .query('taskDependencies')
        .withIndex('by_depends_on', (q) => q.eq('dependsOnTaskId', task._id))
        .collect(),
      ctx.db
        .query('taskGithubLinks')
        .withIndex('by_task', (q) => q.eq('taskId', task._id))
        .collect(),
      ctx.db
        .query('taskDocumentLinks')
        .withIndex('by_task', (q) => q.eq('taskId', task._id))
        .collect(),
      ctx.db
        .query('taskComments')
        .withIndex('by_task', (q) => q.eq('taskId', task._id))
        .collect(),
      ctx.db
        .query('taskLabels')
        .withIndex('by_task', (q) => q.eq('taskId', task._id))
        .collect(),
    ]);
    for (const d of [...depsA, ...depsB]) await ctx.db.delete(d._id);
    for (const l of links) await ctx.db.delete(l._id);
    for (const dl of docLinks) await ctx.db.delete(dl._id);
    for (const c of comments) await ctx.db.delete(c._id);
    for (const tl of labelJoins) await ctx.db.delete(tl._id);
    await ctx.db.delete(task._id);

    await recordActivity(ctx, serviceCtx, {
      projectId: task.projectId,
      action: 'task.draft_declined',
      entityType: 'task',
      entityId: task._id,
      metadata: { key: task.key, title: task.title },
    });

    return { decision: 'decline' as const, key: task.key };
  }

  const targetStatus: TaskStatus = input.decision === 'approve_todo' ? 'todo' : 'backlog';
  const lastInCol = await ctx.db
    .query('tasks')
    .withIndex('by_project_status_pos', (q) =>
      q.eq('projectId', task.projectId).eq('status', targetStatus),
    )
    .order('desc')
    .first();
  const nextPos = lastInCol ? lastInCol.position + 1000 : 1000;

  await ctx.db.patch(task._id, {
    status: targetStatus,
    position: nextPos,
    updatedAt: Date.now(),
  });

  await recordActivity(ctx, serviceCtx, {
    projectId: task.projectId,
    action: 'task.draft_approved',
    entityType: 'task',
    entityId: task._id,
    metadata: { key: task.key, title: task.title, targetStatus },
  });

  return { decision: input.decision, key: task.key, status: targetStatus };
}

export async function approveAllDraftsDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: { projectId: Id<'projects'>; targetStatus: 'todo' | 'backlog' },
) {
  if (serviceCtx.actorType === 'agent') {
    throw appError('FORBIDDEN', 'Only human workspace members can approve Agent Drafts.');
  }
  assertPermission(serviceCtx, { minRole: 'member', projectId: input.projectId });
  const project = assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');

  const drafts = await ctx.db
    .query('tasks')
    .withIndex('by_project_status_pos', (q) =>
      q.eq('projectId', project._id).eq('status', 'draft'),
    )
    .collect();

  const lastInCol = await ctx.db
    .query('tasks')
    .withIndex('by_project_status_pos', (q) =>
      q.eq('projectId', project._id).eq('status', input.targetStatus),
    )
    .order('desc')
    .first();
  let nextPos = lastInCol ? lastInCol.position + 1000 : 1000;
  const now = Date.now();

  for (const d of drafts) {
    await ctx.db.patch(d._id, {
      status: input.targetStatus,
      position: nextPos,
      updatedAt: now,
    });
    nextPos += 1000;
  }

  if (drafts.length > 0) {
    await recordActivity(ctx, serviceCtx, {
      projectId: project._id,
      action: 'tasks.drafts_bulk_approved',
      entityType: 'project',
      entityId: project._id,
      metadata: {
        count: drafts.length,
        targetStatus: input.targetStatus,
        keys: drafts.slice(0, 20).map((d) => d.key),
      },
    });
  }

  return { approvedCount: drafts.length, targetStatus: input.targetStatus };
}

export async function batchReviewDraftsDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    projectId: Id<'projects'>;
    taskRefs: string[];
    decision: 'approve_todo' | 'approve_backlog' | 'decline';
  },
) {
  if (serviceCtx.actorType === 'agent') {
    throw appError('FORBIDDEN', 'Only human workspace members can review Agent Drafts.');
  }
  assertPermission(serviceCtx, { minRole: 'member', projectId: input.projectId });
  const project = assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');

  const uniqueRefs = [...new Set(input.taskRefs.map((r) => r.trim()).filter(Boolean))];
  if (uniqueRefs.length === 0) {
    throw appError('VALIDATION_ERROR', 'Select at least one Agent Draft.');
  }
  if (uniqueRefs.length > 100) {
    throw appError('VALIDATION_ERROR', 'Cannot batch review more than 100 drafts at once.');
  }

  const matchedDrafts = [];
  for (const ref of uniqueRefs) {
    const task = await resolveTaskRef(ctx, serviceCtx, ref);
    if (task.projectId !== project._id) {
      throw appError('NOT_FOUND', `Draft '${ref}' not found in this project.`);
    }
    if (task.status !== 'draft') {
      throw appError('VALIDATION_ERROR', `Task '${task.key}' is not a pending Agent Draft.`);
    }
    matchedDrafts.push(task);
  }

  const now = Date.now();
  if (input.decision === 'decline') {
    for (const task of matchedDrafts) {
      const [depsA, depsB, links, docLinks, comments, labelJoins] = await Promise.all([
        ctx.db.query('taskDependencies').withIndex('by_task', (q) => q.eq('taskId', task._id)).collect(),
        ctx.db
          .query('taskDependencies')
          .withIndex('by_depends_on', (q) => q.eq('dependsOnTaskId', task._id))
          .collect(),
        ctx.db.query('taskGithubLinks').withIndex('by_task', (q) => q.eq('taskId', task._id)).collect(),
        ctx.db.query('taskDocumentLinks').withIndex('by_task', (q) => q.eq('taskId', task._id)).collect(),
        ctx.db.query('taskComments').withIndex('by_task', (q) => q.eq('taskId', task._id)).collect(),
        ctx.db.query('taskLabels').withIndex('by_task', (q) => q.eq('taskId', task._id)).collect(),
      ]);
      for (const d of [...depsA, ...depsB]) await ctx.db.delete(d._id);
      for (const l of links) await ctx.db.delete(l._id);
      for (const dl of docLinks) await ctx.db.delete(dl._id);
      for (const c of comments) await ctx.db.delete(c._id);
      for (const tl of labelJoins) await ctx.db.delete(tl._id);
      await ctx.db.delete(task._id);
    }

    await recordActivity(ctx, serviceCtx, {
      projectId: project._id,
      action: 'tasks.drafts_batch_declined',
      entityType: 'project',
      entityId: project._id,
      metadata: {
        count: matchedDrafts.length,
        keys: matchedDrafts.slice(0, 20).map((d) => d.key),
      },
    });

    return {
      decision: input.decision,
      processedCount: matchedDrafts.length,
      keys: matchedDrafts.map((d) => d.key),
    };
  }

  const targetStatus = input.decision === 'approve_todo' ? 'todo' : 'backlog';
  const lastInCol = await ctx.db
    .query('tasks')
    .withIndex('by_project_status_pos', (q) =>
      q.eq('projectId', project._id).eq('status', targetStatus),
    )
    .order('desc')
    .first();
  let nextPos = lastInCol ? lastInCol.position + 1000 : 1000;

  for (const task of matchedDrafts) {
    await ctx.db.patch(task._id, {
      status: targetStatus,
      position: nextPos,
      updatedAt: now,
    });
    nextPos += 1000;
  }

  await recordActivity(ctx, serviceCtx, {
    projectId: project._id,
    action: 'tasks.drafts_bulk_approved',
    entityType: 'project',
    entityId: project._id,
    metadata: {
      count: matchedDrafts.length,
      targetStatus,
      keys: matchedDrafts.slice(0, 20).map((d) => d.key),
    },
  });

  return {
    decision: input.decision,
    processedCount: matchedDrafts.length,
    targetStatus,
    keys: matchedDrafts.map((d) => d.key),
  };
}

export async function updateTaskChecklistDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    taskRef: string;
    checklist: TaskChecklistItemInput[];
  },
) {
  assertPermission(serviceCtx, { minRole: 'member', scope: 'tasks:write' });
  const task = await resolveTaskRef(ctx, serviceCtx, input.taskRef);
  assertPermission(serviceCtx, {
    minRole: 'member',
    scope: 'tasks:write',
    projectId: task.projectId,
  });

  const normalized = normalizeAndValidateChecklist(
    input.checklist,
    task.checklist,
    serviceCtx.actorType,
  );
  const now = Date.now();
  await ctx.db.patch(task._id, {
    checklist: normalized,
    updatedAt: now,
  });

  await recordActivity(ctx, serviceCtx, {
    projectId: task.projectId,
    action: 'task.checklist_updated',
    entityType: 'task',
    entityId: task._id,
    metadata: {
      key: task.key,
      ...summarizeChecklist(normalized),
    },
  });

  return {
    taskId: task._id,
    key: task.key,
    checklist: normalized,
    checklistSummary: summarizeChecklist(normalized),
    updatedAt: now,
  };
}

export const listTasksInternal = internalQuery({
  args: {
    serviceCtx: serviceCtxValidator,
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
    const { serviceCtx, ...input } = args;
    return await listTasksDomain(ctx, serviceCtx, input);
  },
});

export const getTaskContextInternal = internalQuery({
  args: {
    serviceCtx: serviceCtxValidator,
    taskRef: v.string(),
  },
  handler: async (ctx, args) => {
    return await getTaskContextDomain(ctx, args.serviceCtx, args.taskRef);
  },
});

export const createTaskInternal = internalMutation({
  args: {
    serviceCtx: serviceCtxValidator,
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
    const { serviceCtx, ...input } = args;
    return await createTaskDomain(ctx, serviceCtx, input);
  },
});

export const updateTaskInternal = internalMutation({
  args: {
    serviceCtx: serviceCtxValidator,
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
    labels: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const { serviceCtx, ...input } = args;
    return await updateTaskDomain(ctx, serviceCtx, input);
  },
});

export const addTaskCommentInternal = internalMutation({
  args: {
    serviceCtx: serviceCtxValidator,
    taskRef: v.string(),
    body: v.string(),
  },
  handler: async (ctx, args) => {
    return await addTaskCommentDomain(ctx, args.serviceCtx, {
      taskRef: args.taskRef,
      body: args.body,
    });
  },
});

export interface BulkTaskItemInput {
  ref?: string;
  parentRef?: string;
  dependsOnRefs?: string[];
  title: string;
  description?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  startDate?: string;
  dueDate?: string;
  idempotencyKey?: string;
}

/**
 * Atomically imports up to 100 tasks (50 for MCP agents) in a single Convex ACID mutation:
 * - Allocates sequential PO-N keys
 * - Deduplicates by optional idempotencyKey
 * - Wires within-batch parentRef subtasks and cycle-safe dependsOnRefs dependencies
 * - Logs one summary tasks.bulk_imported activity entry
 */
export async function bulkCreateTasksDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    projectId: Id<'projects'>;
    tasks: BulkTaskItemInput[];
    sourceFormat?: string;
  },
) {
  const isDraftOnlyAgent =
    serviceCtx.actorType === 'agent' && !hasScope(serviceCtx, 'tasks:write');
  if (isDraftOnlyAgent) {
    assertPermission(serviceCtx, {
      minRole: 'member',
      scope: 'tasks:draft',
      projectId: input.projectId,
    });
  } else {
    assertPermission(serviceCtx, {
      minRole: 'member',
      scope: 'tasks:write',
      projectId: input.projectId,
    });
  }

  let draftTokenName: string | undefined;
  if (isDraftOnlyAgent && serviceCtx.mcpTokenId) {
    const tok = await ctx.db.get(serviceCtx.mcpTokenId);
    draftTokenName = tok?.name;
  }

  const project = assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');
  const maxBatch =
    serviceCtx.actorType === 'agent'
      ? SECURITY_LIMITS.MAX_MCP_BULK_CREATE_TASKS
      : SECURITY_LIMITS.MAX_BULK_IMPORT_TASKS;

  if (input.tasks.length === 0) {
    throw appError('VALIDATION_ERROR', 'Provide at least one task to import.');
  }
  if (input.tasks.length > maxBatch) {
    throw appError(
      'VALIDATION_ERROR',
      `Batch size ${input.tasks.length} exceeds maximum allowed limit of ${maxBatch} tasks.`,
    );
  }

  // Track current tail Kanban position per status column
  const tailPosByStatus = new Map<TaskStatus, number>();
  const statuses: TaskStatus[] = [
    'draft',
    'backlog',
    'todo',
    'in_progress',
    'in_review',
    'done',
    'cancelled',
  ];
  for (const st of statuses) {
    const last = await ctx.db
      .query('tasks')
      .withIndex('by_project_status_pos', (q) => q.eq('projectId', project._id).eq('status', st))
      .order('desc')
      .first();
    tailPosByStatus.set(st, last ? last.position : 0);
  }

  let nextNumber = project.nextTaskNumber;
  const now = Date.now();
  const refToTaskId = new Map<string, Id<'tasks'>>();
  const createdTasks: Array<{
    id: Id<'tasks'>;
    key: string;
    title: string;
    status: TaskStatus;
    priority: TaskPriority;
    ref: string | null;
    created: boolean;
  }> = [];

  let createdCount = 0;
  let skippedCount = 0;

  // Pass 1: Insert tasks (or resolve idempotent duplicates)
  for (const item of input.tasks) {
    const title = item.title.trim();
    if (!title || title.length > SECURITY_LIMITS.MAX_TASK_TITLE_LENGTH) {
      throw appError(
        'VALIDATION_ERROR',
        `Invalid task title (must be 1-${SECURITY_LIMITS.MAX_TASK_TITLE_LENGTH} chars).`,
      );
    }

    const description = item.description ?? '';
    if (description.length > SECURITY_LIMITS.MAX_TASK_DESCRIPTION_LENGTH) {
      throw appError('VALIDATION_ERROR', `Description for '${title}' exceeds maximum length.`);
    }

    if (item.idempotencyKey) {
      const existing = await ctx.db
        .query('tasks')
        .withIndex('by_project_idempotency', (q) =>
          q.eq('projectId', project._id).eq('idempotencyKey', item.idempotencyKey!),
        )
        .unique();
      if (existing) {
        skippedCount++;
        if (item.ref) refToTaskId.set(item.ref.trim(), existing._id);
        refToTaskId.set(existing.key, existing._id);
        createdTasks.push({
          id: existing._id,
          key: existing.key,
          title: existing.title,
          status: existing.status,
          priority: existing.priority,
          ref: item.ref ?? null,
          created: false,
        });
        continue;
      }
    }

    const status: TaskStatus = isDraftOnlyAgent ? 'draft' : (item.status ?? 'todo');
    const priority: TaskPriority = item.priority ?? 'medium';
    const nextPos = (tailPosByStatus.get(status) ?? 0) + 1000;
    tailPosByStatus.set(status, nextPos);

    const allocatedNumber = nextNumber++;
    const key = `${project.key}-${allocatedNumber}`;

    const taskId = await ctx.db.insert('tasks', {
      organizationId: serviceCtx.organizationId,
      projectId: project._id,
      number: allocatedNumber,
      key,
      title,
      description,
      searchText: buildTaskSearchText(key, title, description),
      status,
      priority,
      reporterId: serviceCtx.profileId,
      ...(status === 'draft' ? { draftSource: serviceCtx.actorType } : {}),
      ...(status === 'draft' && draftTokenName ? { draftTokenName } : {}),
      ...(item.startDate ? { startDate: item.startDate } : {}),
      ...(item.dueDate ? { dueDate: item.dueDate } : {}),
      position: nextPos,
      ...(item.idempotencyKey ? { idempotencyKey: item.idempotencyKey } : {}),
      ...(status === 'done' ? { completedAt: now } : {}),
      updatedAt: now,
    });

    createdCount++;
    if (item.ref) refToTaskId.set(item.ref.trim(), taskId);
    refToTaskId.set(key, taskId);
    createdTasks.push({
      id: taskId,
      key,
      title,
      status,
      priority,
      ref: item.ref ?? null,
      created: true,
    });
  }

  if (nextNumber !== project.nextTaskNumber) {
    await ctx.db.patch(project._id, {
      nextTaskNumber: nextNumber,
      updatedAt: now,
    });
  }

  // Pass 2: Wire within-batch parentRef subtasks and cycle-safe dependsOnRefs dependencies
  let dependenciesLinked = 0;
  for (let i = 0; i < input.tasks.length; i++) {
    const item = input.tasks[i]!;
    const created = createdTasks[i]!;

    if (item.parentRef) {
      const parentId = refToTaskId.get(item.parentRef.trim());
      if (parentId && parentId !== created.id) {
        await ctx.db.patch(created.id, { parentTaskId: parentId });
      }
    }

    if (item.dependsOnRefs && item.dependsOnRefs.length > 0) {
      for (const depRefRaw of item.dependsOnRefs) {
        const depRef = depRefRaw.trim();
        let prereqId = refToTaskId.get(depRef);
        if (!prereqId) {
          const parsedKey = parseTaskKey(depRef);
          if (parsedKey) {
            const existingTask = await ctx.db
              .query('tasks')
              .withIndex('by_org_key', (q) =>
                q.eq('organizationId', serviceCtx.organizationId).eq('key', parsedKey.normalized),
              )
              .unique();
            if (existingTask && existingTask.projectId === project._id) {
              prereqId = existingTask._id;
            }
          }
        }
        if (!prereqId || prereqId === created.id) continue;

        const existingEdge = await ctx.db
          .query('taskDependencies')
          .withIndex('by_pair', (q) =>
            q.eq('taskId', created.id).eq('dependsOnTaskId', prereqId!),
          )
          .unique();
        if (existingEdge) continue;

        // BFS cycle check
        const visited = new Set<string>();
        const queue: Id<'tasks'>[] = [prereqId];
        let wouldCycle = false;
        while (queue.length > 0) {
          const cur = queue.shift()!;
          if (cur === created.id) {
            wouldCycle = true;
            break;
          }
          if (visited.has(cur)) continue;
          visited.add(cur);
          const edges = await ctx.db
            .query('taskDependencies')
            .withIndex('by_task', (q) => q.eq('taskId', cur))
            .collect();
          for (const e of edges) queue.push(e.dependsOnTaskId);
        }
        if (wouldCycle) {
          throw appError(
            'CONFLICT',
            `Circular dependency detected in import batch involving '${created.key}'.`,
          );
        }

        await ctx.db.insert('taskDependencies', {
          organizationId: serviceCtx.organizationId,
          projectId: project._id,
          taskId: created.id,
          dependsOnTaskId: prereqId,
          createdBy: serviceCtx.profileId,
        });
        dependenciesLinked++;
      }
    }
  }

  await recordActivity(ctx, serviceCtx, {
    projectId: project._id,
    action: 'tasks.bulk_imported',
    entityType: 'project',
    entityId: project._id,
    metadata: {
      sourceFormat: input.sourceFormat ?? 'json',
      createdCount,
      skippedCount,
      dependenciesLinked,
      keys: createdTasks.slice(0, 20).map((t) => t.key),
    },
  });

  const draftedCount = createdTasks.filter((t) => t.created && t.status === 'draft').length;
  if (draftedCount > 0) {
    const members = await ctx.db
      .query('organizationMembers')
      .withIndex('by_org', (q) => q.eq('organizationId', serviceCtx.organizationId))
      .collect();
    const reviewers = members
      .filter((m) => m.role === 'owner' || m.role === 'admin')
      .slice(0, 10);
    for (const r of reviewers) {
      await emitNotification(ctx, {
        organizationId: serviceCtx.organizationId,
        projectId: project._id,
        recipientProfileId: r.profileId,
        type: 'draft_proposed',
        actorType: serviceCtx.actorType,
        actorProfileId: serviceCtx.profileId,
        actorLabel: draftTokenName ?? 'MCP Agent',
        entityType: 'project',
        entityId: project._id,
        title: `${draftedCount} new Agent ${draftedCount === 1 ? 'Draft' : 'Drafts'} in ${project.key}`,
        body: `Proposed via bulk import (${createdTasks
          .slice(0, 3)
          .map((t) => t.key)
          .join(', ')})`,
      });
    }
  }

  return {
    createdCount,
    skippedCount,
    dependenciesLinked,
    tasks: createdTasks,
  };
}

const bulkTaskItemValidator = v.object({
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
});

export const bulkCreateTasksInternal = internalMutation({
  args: {
    serviceCtx: serviceCtxValidator,
    projectId: v.id('projects'),
    sourceFormat: v.optional(v.string()),
    tasks: v.array(bulkTaskItemValidator),
  },
  handler: async (ctx, args) => {
    const { serviceCtx, ...input } = args;
    return await bulkCreateTasksDomain(ctx, serviceCtx, input);
  },
});
