import {
  SECURITY_LIMITS,
  type CycleStatus,
  type MilestoneStatus,
  type TaskType,
} from '@synko/shared';
import type { Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { recordActivity } from '../lib/activity';
import { appError } from '../lib/errors';
import { assertOrgOwnership, assertPermission, type ServiceContext } from '../lib/permissions';
import { upsertDocumentDomain } from './documents';

export async function listMilestonesDomain(
  ctx: QueryCtx,
  serviceCtx: ServiceContext,
  input: { projectId: Id<'projects'>; status?: MilestoneStatus },
) {
  assertPermission(serviceCtx, {
    minRole: 'viewer',
    scope: 'projects:read',
    projectId: input.projectId,
  });
  const project = assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');

  const rows = input.status
    ? await ctx.db
        .query('milestones')
        .withIndex('by_project_status', (q) =>
          q.eq('projectId', project._id).eq('status', input.status!),
        )
        .collect()
    : await ctx.db
        .query('milestones')
        .withIndex('by_project', (q) => q.eq('projectId', project._id))
        .collect();

  const hydrated = await Promise.all(
    rows.map(async (m) => {
      const tasks = await ctx.db
        .query('tasks')
        .withIndex('by_milestone', (q) => q.eq('milestoneId', m._id))
        .collect();
      const nonDraft = tasks.filter((t) => t.status !== 'draft');
      const done = nonDraft.filter((t) => t.status === 'done').length;
      const inProgress = nonDraft.filter(
        (t) => t.status === 'in_progress' || t.status === 'in_review',
      ).length;
      const cancelled = nonDraft.filter((t) => t.status === 'cancelled').length;
      const denom = nonDraft.length - cancelled;

      return {
        id: m._id,
        projectId: m.projectId,
        name: m.name,
        description: m.description,
        targetDate: m.targetDate ?? null,
        status: m.status,
        taskCounts: {
          total: nonDraft.length,
          done,
          inProgress,
          completionRate: denom > 0 ? Number((done / denom).toFixed(3)) : 0,
        },
        createdAt: m._creationTime,
        updatedAt: m.updatedAt,
      };
    }),
  );

  return hydrated.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'open' ? -1 : 1;
    if (a.targetDate && b.targetDate) return a.targetDate.localeCompare(b.targetDate);
    if (a.targetDate) return -1;
    if (b.targetDate) return 1;
    return b.createdAt - a.createdAt;
  });
}

export async function createMilestoneDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    projectId: Id<'projects'>;
    name: string;
    description?: string;
    targetDate?: string;
  },
) {
  assertPermission(serviceCtx, {
    minRole: 'member',
    scope: 'projects:write',
    projectId: input.projectId,
  });
  const project = assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');

  const name = input.name.trim();
  if (!name || name.length > SECURITY_LIMITS.MAX_MILESTONE_NAME_LENGTH) {
    throw appError(
      'VALIDATION_ERROR',
      `Milestone name must be 1-${SECURITY_LIMITS.MAX_MILESTONE_NAME_LENGTH} characters.`,
    );
  }
  const description = (input.description ?? '').trim();
  const now = Date.now();

  const milestoneId = await ctx.db.insert('milestones', {
    organizationId: serviceCtx.organizationId,
    projectId: project._id,
    name,
    description,
    ...(input.targetDate ? { targetDate: input.targetDate } : {}),
    status: 'open',
    createdBy: serviceCtx.profileId,
    updatedAt: now,
  });

  await recordActivity(ctx, serviceCtx, {
    projectId: project._id,
    action: 'milestone.created',
    entityType: 'milestone',
    entityId: milestoneId,
    metadata: { name, targetDate: input.targetDate ?? null },
  });

  return {
    milestone: {
      id: milestoneId,
      projectId: project._id,
      name,
      description,
      targetDate: input.targetDate ?? null,
      status: 'open' as const,
      createdAt: now,
      updatedAt: now,
    },
  };
}

export async function updateMilestoneDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    milestoneId: Id<'milestones'>;
    name?: string;
    description?: string;
    targetDate?: string | null;
    status?: MilestoneStatus;
  },
) {
  assertPermission(serviceCtx, { minRole: 'member', scope: 'projects:write' });
  const milestone = assertOrgOwnership(
    await ctx.db.get(input.milestoneId),
    serviceCtx,
    'Milestone',
  );
  assertPermission(serviceCtx, {
    minRole: 'member',
    scope: 'projects:write',
    projectId: milestone.projectId,
  });

  const patch: Record<string, unknown> = { updatedAt: Date.now() };
  if (input.name !== undefined) {
    const trimmed = input.name.trim();
    if (!trimmed || trimmed.length > SECURITY_LIMITS.MAX_MILESTONE_NAME_LENGTH) {
      throw appError('VALIDATION_ERROR', 'Invalid milestone name.');
    }
    patch.name = trimmed;
  }
  if (input.description !== undefined) patch.description = input.description.trim();
  if (input.targetDate !== undefined) {
    patch.targetDate = input.targetDate === null ? undefined : input.targetDate;
  }
  if (input.status !== undefined) patch.status = input.status;

  await ctx.db.patch(milestone._id, patch);
  await recordActivity(ctx, serviceCtx, {
    projectId: milestone.projectId,
    action: 'milestone.updated',
    entityType: 'milestone',
    entityId: milestone._id,
    metadata: { name: (patch.name as string | undefined) ?? milestone.name, status: input.status },
  });

  const updated = (await ctx.db.get(milestone._id))!;
  return {
    milestone: {
      id: updated._id,
      projectId: updated.projectId,
      name: updated.name,
      description: updated.description,
      targetDate: updated.targetDate ?? null,
      status: updated.status,
      updatedAt: updated.updatedAt,
    },
  };
}

export async function deleteMilestoneDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: { milestoneId: Id<'milestones'> },
) {
  if (serviceCtx.actorType === 'agent') {
    throw appError('FORBIDDEN', 'Milestone deletion is not permitted for MCP agents.');
  }
  assertPermission(serviceCtx, { minRole: 'admin' });
  const milestone = assertOrgOwnership(
    await ctx.db.get(input.milestoneId),
    serviceCtx,
    'Milestone',
  );

  const tasks = await ctx.db
    .query('tasks')
    .withIndex('by_milestone', (q) => q.eq('milestoneId', milestone._id))
    .collect();
  const now = Date.now();
  for (const t of tasks) {
    await ctx.db.patch(t._id, { milestoneId: undefined, updatedAt: now });
  }

  await ctx.db.delete(milestone._id);
  await recordActivity(ctx, serviceCtx, {
    projectId: milestone.projectId,
    action: 'milestone.deleted',
    entityType: 'milestone',
    entityId: milestone._id,
    metadata: { name: milestone.name },
  });

  return { deleted: true, id: milestone._id };
}

export async function listCyclesDomain(
  ctx: QueryCtx,
  serviceCtx: ServiceContext,
  input: { projectId: Id<'projects'>; status?: CycleStatus },
) {
  assertPermission(serviceCtx, {
    minRole: 'viewer',
    scope: 'projects:read',
    projectId: input.projectId,
  });
  const project = assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');

  const rows = input.status
    ? await ctx.db
        .query('cycles')
        .withIndex('by_project_status', (q) =>
          q.eq('projectId', project._id).eq('status', input.status!),
        )
        .collect()
    : await ctx.db
        .query('cycles')
        .withIndex('by_project', (q) => q.eq('projectId', project._id))
        .collect();

  const hydrated = await Promise.all(
    rows.map(async (c) => {
      const tasks = await ctx.db
        .query('tasks')
        .withIndex('by_cycle', (q) => q.eq('cycleId', c._id))
        .collect();
      const nonDraft = tasks.filter((t) => t.status !== 'draft');
      const done = nonDraft.filter((t) => t.status === 'done').length;
      const inProgress = nonDraft.filter(
        (t) => t.status === 'in_progress' || t.status === 'in_review',
      ).length;
      const cancelled = nonDraft.filter((t) => t.status === 'cancelled').length;
      const denom = nonDraft.length - cancelled;
      const remaining = nonDraft.filter(
        (t) => t.status !== 'done' && t.status !== 'cancelled',
      ).length;

      return {
        id: c._id,
        projectId: c.projectId,
        number: c.number,
        name: c.name,
        goal: c.goal,
        startDate: c.startDate,
        endDate: c.endDate,
        status: c.status,
        taskCounts: {
          total: nonDraft.length,
          done,
          inProgress,
          remaining,
          completionRate: denom > 0 ? Number((done / denom).toFixed(3)) : 0,
        },
        createdAt: c._creationTime,
        updatedAt: c.updatedAt,
      };
    }),
  );

  return hydrated.sort((a, b) => {
    const rank = (s: CycleStatus) => (s === 'active' ? 0 : s === 'upcoming' ? 1 : 2);
    if (rank(a.status) !== rank(b.status)) return rank(a.status) - rank(b.status);
    return b.number - a.number;
  });
}

export async function createCycleDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    projectId: Id<'projects'>;
    name?: string;
    goal?: string;
    startDate: string;
    endDate: string;
    status?: CycleStatus;
  },
) {
  assertPermission(serviceCtx, {
    minRole: 'member',
    scope: 'projects:write',
    projectId: input.projectId,
  });
  const project = assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');

  if (input.endDate < input.startDate) {
    throw appError('VALIDATION_ERROR', 'Cycle end date must be on or after start date.');
  }

  const existingCycles = await ctx.db
    .query('cycles')
    .withIndex('by_project', (q) => q.eq('projectId', project._id))
    .collect();

  const nextNumber =
    existingCycles.reduce((max, c) => Math.max(max, c.number), 0) + 1;
  const name = (input.name?.trim() || `Cycle ${nextNumber}`).slice(
    0,
    SECURITY_LIMITS.MAX_CYCLE_NAME_LENGTH,
  );
  const goal = (input.goal ?? '').trim();
  const hasActive = existingCycles.some((c) => c.status === 'active');
  const status: CycleStatus = input.status ?? (hasActive ? 'upcoming' : 'active');
  const now = Date.now();

  if (status === 'active') {
    for (const c of existingCycles) {
      if (c.status === 'active') {
        await ctx.db.patch(c._id, { status: 'completed', updatedAt: now });
      }
    }
  }

  const cycleId = await ctx.db.insert('cycles', {
    organizationId: serviceCtx.organizationId,
    projectId: project._id,
    number: nextNumber,
    name,
    goal,
    startDate: input.startDate,
    endDate: input.endDate,
    status,
    createdBy: serviceCtx.profileId,
    updatedAt: now,
  });

  await recordActivity(ctx, serviceCtx, {
    projectId: project._id,
    action: 'cycle.created',
    entityType: 'cycle',
    entityId: cycleId,
    metadata: { number: nextNumber, name, status, startDate: input.startDate, endDate: input.endDate },
  });

  return {
    cycle: {
      id: cycleId,
      projectId: project._id,
      number: nextNumber,
      name,
      goal,
      startDate: input.startDate,
      endDate: input.endDate,
      status,
      createdAt: now,
      updatedAt: now,
    },
  };
}

export async function updateCycleDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    cycleId: Id<'cycles'>;
    name?: string;
    goal?: string;
    startDate?: string;
    endDate?: string;
    status?: CycleStatus;
  },
) {
  assertPermission(serviceCtx, { minRole: 'member', scope: 'projects:write' });
  const cycle = assertOrgOwnership(await ctx.db.get(input.cycleId), serviceCtx, 'Cycle');
  assertPermission(serviceCtx, {
    minRole: 'member',
    scope: 'projects:write',
    projectId: cycle.projectId,
  });

  const nextStart = input.startDate ?? cycle.startDate;
  const nextEnd = input.endDate ?? cycle.endDate;
  if (nextEnd < nextStart) {
    throw appError('VALIDATION_ERROR', 'Cycle end date must be on or after start date.');
  }

  const now = Date.now();
  if (input.status === 'active' && cycle.status !== 'active') {
    const activeOthers = await ctx.db
      .query('cycles')
      .withIndex('by_project_status', (q) =>
        q.eq('projectId', cycle.projectId).eq('status', 'active'),
      )
      .collect();
    for (const other of activeOthers) {
      if (other._id !== cycle._id) {
        await ctx.db.patch(other._id, { status: 'completed', updatedAt: now });
      }
    }
  }

  const patch: Record<string, unknown> = { updatedAt: now };
  if (input.name !== undefined) {
    const trimmed = input.name.trim();
    if (!trimmed || trimmed.length > SECURITY_LIMITS.MAX_CYCLE_NAME_LENGTH) {
      throw appError('VALIDATION_ERROR', 'Invalid cycle name.');
    }
    patch.name = trimmed;
  }
  if (input.goal !== undefined) patch.goal = input.goal.trim();
  if (input.startDate !== undefined) patch.startDate = input.startDate;
  if (input.endDate !== undefined) patch.endDate = input.endDate;
  if (input.status !== undefined) patch.status = input.status;

  await ctx.db.patch(cycle._id, patch);
  const updated = (await ctx.db.get(cycle._id))!;

  return {
    cycle: {
      id: updated._id,
      projectId: updated.projectId,
      number: updated.number,
      name: updated.name,
      goal: updated.goal,
      startDate: updated.startDate,
      endDate: updated.endDate,
      status: updated.status,
      updatedAt: updated.updatedAt,
    },
  };
}

export async function completeCycleDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    cycleId: Id<'cycles'>;
    carryOverToCycleId?: Id<'cycles'>;
  },
) {
  assertPermission(serviceCtx, { minRole: 'member', scope: 'projects:write' });
  const cycle = assertOrgOwnership(await ctx.db.get(input.cycleId), serviceCtx, 'Cycle');
  assertPermission(serviceCtx, {
    minRole: 'member',
    scope: 'projects:write',
    projectId: cycle.projectId,
  });

  let targetCycleId: Id<'cycles'> | undefined;
  if (input.carryOverToCycleId) {
    const target = assertOrgOwnership(
      await ctx.db.get(input.carryOverToCycleId),
      serviceCtx,
      'Target cycle',
    );
    if (target.projectId !== cycle.projectId) {
      throw appError('VALIDATION_ERROR', 'Target cycle must belong to the same project.');
    }
    if (target._id === cycle._id) {
      throw appError('VALIDATION_ERROR', 'Cannot carry tasks over into the same cycle.');
    }
    targetCycleId = target._id;
  }

  const now = Date.now();
  await ctx.db.patch(cycle._id, { status: 'completed', updatedAt: now });

  let carriedOverCount = 0;
  if (targetCycleId) {
    const tasks = await ctx.db
      .query('tasks')
      .withIndex('by_cycle', (q) => q.eq('cycleId', cycle._id))
      .collect();
    for (const t of tasks) {
      if (t.status !== 'done' && t.status !== 'cancelled' && t.status !== 'draft') {
        await ctx.db.patch(t._id, { cycleId: targetCycleId, updatedAt: now });
        carriedOverCount++;
      }
    }
    // Activate the carry-over target if it was upcoming
    const target = await ctx.db.get(targetCycleId);
    if (target && target.status === 'upcoming') {
      await ctx.db.patch(targetCycleId, { status: 'active', updatedAt: now });
    }
  }

  await recordActivity(ctx, serviceCtx, {
    projectId: cycle.projectId,
    action: 'cycle.completed',
    entityType: 'cycle',
    entityId: cycle._id,
    metadata: {
      name: cycle.name,
      carriedOverCount,
      carryOverToCycleId: targetCycleId ?? null,
    },
  });

  return { completed: true, cycleId: cycle._id, carriedOverCount };
}

export async function deleteCycleDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: { cycleId: Id<'cycles'> },
) {
  if (serviceCtx.actorType === 'agent') {
    throw appError('FORBIDDEN', 'Cycle deletion is not permitted for MCP agents.');
  }
  assertPermission(serviceCtx, { minRole: 'admin' });
  const cycle = assertOrgOwnership(await ctx.db.get(input.cycleId), serviceCtx, 'Cycle');

  const tasks = await ctx.db
    .query('tasks')
    .withIndex('by_cycle', (q) => q.eq('cycleId', cycle._id))
    .collect();
  const now = Date.now();
  for (const t of tasks) {
    await ctx.db.patch(t._id, { cycleId: undefined, updatedAt: now });
  }

  await ctx.db.delete(cycle._id);
  await recordActivity(ctx, serviceCtx, {
    projectId: cycle.projectId,
    action: 'cycle.deleted',
    entityType: 'cycle',
    entityId: cycle._id,
    metadata: { name: cycle.name },
  });

  return { deleted: true, id: cycle._id };
}

export async function getMilestoneReleaseReadinessDomain(
  ctx: QueryCtx | MutationCtx,
  serviceCtx: ServiceContext,
  input: { milestoneId: Id<'milestones'> },
) {
  assertPermission(serviceCtx, { minRole: 'viewer', scope: 'projects:read' });
  const milestone = assertOrgOwnership(
    await ctx.db.get(input.milestoneId),
    serviceCtx,
    'Milestone',
  );
  assertPermission(serviceCtx, {
    minRole: 'viewer',
    scope: 'projects:read',
    projectId: milestone.projectId,
  });

  const project = assertOrgOwnership(await ctx.db.get(milestone.projectId), serviceCtx, 'Project');
  const allTasks = await ctx.db
    .query('tasks')
    .withIndex('by_milestone', (q) => q.eq('milestoneId', milestone._id))
    .collect();

  const activeTasks = allTasks.filter((t) => t.status !== 'draft' && t.status !== 'cancelled');
  const doneTasks = activeTasks.filter((t) => t.status === 'done');
  const openTasks = activeTasks.filter((t) => t.status !== 'done');

  const openSecurityTasks = openTasks
    .filter((t) => t.taskType === 'security')
    .map((t) => ({ id: t._id, key: t.key, title: t.title, status: t.status, priority: t.priority }));

  const openBugTasks = openTasks
    .filter((t) => t.taskType === 'bug')
    .map((t) => ({ id: t._id, key: t.key, title: t.title, status: t.status, priority: t.priority }));

  const incompleteSecurityChecks: Array<{
    taskId: Id<'tasks'>;
    key: string;
    title: string;
    remainingCount: number;
    totalCount: number;
  }> = [];

  for (const t of activeTasks) {
    const secItems = (t.checklist ?? []).filter((item) => item.kind === 'security');
    if (secItems.length > 0) {
      const remaining = secItems.filter((item) => !item.done).length;
      if (remaining > 0) {
        incompleteSecurityChecks.push({
          taskId: t._id,
          key: t.key,
          title: t.title,
          remainingCount: remaining,
          totalCount: secItems.length,
        });
      }
    }
  }

  // Collect linked docs and linked merged PRs across milestone tasks
  const seenDocIds = new Set<string>();
  const unapprovedLinkedDocs: Array<{
    id: Id<'documents'>;
    title: string;
    documentType: string;
    approvalStatus: string;
  }> = [];

  const mergedPrsByTask = new Map<string, Array<{ number: number; title: string; htmlUrl: string }>>();

  for (const t of activeTasks) {
    const [docLinks, ghLinks] = await Promise.all([
      ctx.db.query('taskDocumentLinks').withIndex('by_task', (q) => q.eq('taskId', t._id)).collect(),
      ctx.db.query('taskGithubLinks').withIndex('by_task', (q) => q.eq('taskId', t._id)).collect(),
    ]);

    for (const dl of docLinks) {
      if (seenDocIds.has(dl.documentId)) continue;
      seenDocIds.add(dl.documentId);
      const doc = await ctx.db.get(dl.documentId);
      if (!doc) continue;
      const approvalStatus = doc.approvalStatus ?? 'draft';
      if (
        (doc.documentType === 'requirement' ||
          doc.documentType === 'technical_spec' ||
          doc.documentType === 'architecture') &&
        approvalStatus !== 'approved'
      ) {
        unapprovedLinkedDocs.push({
          id: doc._id,
          title: doc.title,
          documentType: doc.documentType,
          approvalStatus,
        });
      }
    }

    const taskPrs: Array<{ number: number; title: string; htmlUrl: string }> = [];
    for (const gl of ghLinks) {
      if (!gl.pullRequestId) continue;
      const pr = await ctx.db.get(gl.pullRequestId);
      if (pr && pr.state === 'merged') {
        taskPrs.push({ number: pr.number, title: pr.title, htmlUrl: pr.htmlUrl });
      }
    }
    if (taskPrs.length > 0) {
      mergedPrsByTask.set(t._id, taskPrs);
    }
  }

  const readinessStatus: 'ready' | 'warnings' | 'blocked' =
    openSecurityTasks.length > 0 || incompleteSecurityChecks.length > 0
      ? 'blocked'
      : openTasks.length > 0 || openBugTasks.length > 0 || unapprovedLinkedDocs.length > 0
        ? 'warnings'
        : 'ready';

  const completionPct =
    activeTasks.length > 0 ? Math.round((doneTasks.length / activeTasks.length) * 100) : 0;

  // Build deterministic grouped Release Notes Markdown
  const buckets: Record<TaskType, typeof doneTasks> = {
    feature: [],
    security: [],
    bug: [],
    chore: [],
  };
  for (const t of doneTasks) {
    const kind: TaskType = t.taskType ?? 'feature';
    buckets[kind].push(t);
  }

  const formatBucket = (heading: string, list: typeof doneTasks): string => {
    if (list.length === 0) return '';
    const lines = list.map((t) => {
      const prs = mergedPrsByTask.get(t._id) ?? [];
      const prSuffix =
        prs.length > 0 ? ` (${prs.map((p) => `[#${p.number}](${p.htmlUrl})`).join(', ')})` : '';
      return `- **${t.key}** ${t.title}${prSuffix}`;
    });
    return `## ${heading}\n${lines.join('\n')}\n`;
  };

  const today = new Date().toISOString().slice(0, 10);
  const sections = [
    formatBucket('Features', buckets.feature),
    formatBucket('Security', buckets.security),
    formatBucket('Bug Fixes', buckets.bug),
    formatBucket('Maintenance & Chores', buckets.chore),
  ].filter(Boolean);

  const changelogMarkdown = [
    `# Release Notes — ${milestone.name}`,
    '',
    `> **Project:** ${project.name} (\`${project.key}\`) · **Date:** ${today}${milestone.targetDate ? ` · **Target:** ${milestone.targetDate}` : ''} · **Shipped:** ${doneTasks.length}/${activeTasks.length} tasks (${completionPct}%)`,
    '',
    ...(sections.length > 0
      ? sections
      : ['_No completed tasks in this milestone yet._', '']),
  ].join('\n');

  return {
    milestone: {
      id: milestone._id,
      name: milestone.name,
      status: milestone.status,
      targetDate: milestone.targetDate ?? null,
    },
    readinessStatus,
    summary: {
      totalTasks: activeTasks.length,
      doneTasks: doneTasks.length,
      openTasks: openTasks.length,
      completionPct,
    },
    checks: {
      openSecurityTasks,
      openBugTasks,
      incompleteSecurityChecks,
      unapprovedLinkedDocs,
    },
    changelogMarkdown,
  };
}

export async function publishMilestoneChangelogDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: { milestoneId: Id<'milestones'>; title?: string },
) {
  if (serviceCtx.actorType === 'agent') {
    throw appError('FORBIDDEN', 'Only human members can publish a milestone release changelog doc.');
  }
  const milestone = assertOrgOwnership(
    await ctx.db.get(input.milestoneId),
    serviceCtx,
    'Milestone',
  );
  assertPermission(serviceCtx, {
    minRole: 'member',
    scope: 'projects:write',
    projectId: milestone.projectId,
  });
  assertPermission(serviceCtx, {
    minRole: 'member',
    scope: 'documents:write',
    projectId: milestone.projectId,
  });

  const readiness = await getMilestoneReleaseReadinessDomain(ctx, serviceCtx, {
    milestoneId: milestone._id,
  });

  const docTitle =
    input.title?.trim() || `Release Notes — ${milestone.name}`;

  const docResult = await upsertDocumentDomain(ctx, serviceCtx, {
    projectId: milestone.projectId,
    title: docTitle,
    content: readiness.changelogMarkdown,
    documentType: 'general',
    changeSummary: `Published release changelog for milestone ${milestone.name}`,
  });

  return {
    documentId: docResult.document.id,
    title: docResult.document.title,
    readinessStatus: readiness.readinessStatus,
  };
}
