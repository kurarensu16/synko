import { v } from 'convex/values';
import type { Id } from '../_generated/dataModel';
import { internalQuery, type QueryCtx } from '../_generated/server';
import {
  assertOrgOwnership,
  assertPermission,
  hasScope,
  type ServiceContext,
} from '../lib/permissions';
import { serviceCtxValidator } from '../lib/validators';
import { listProjectActivityDomain } from './activity';
import { getProjectBlockersDomain } from './dependencies';
import { listCyclesDomain, listMilestonesDomain } from './planning';
import { listProjectMembersDomain } from './projectMembers';

export interface MemberWorkloadEntry {
  profileId: Id<'profiles'>;
  userId: Id<'users'>;
  displayName: string;
  role: string;
  openCount: number;
  inProgressCount: number;
  inReviewCount: number;
  urgentHighCount: number;
  overdueCount: number;
  doneLast14DaysCount: number;
  loadLevel: 'light' | 'balanced' | 'overloaded';
}

export async function getProjectWorkloadDomain(
  ctx: QueryCtx,
  serviceCtx: ServiceContext,
  projectId: Id<'projects'>,
) {
  assertPermission(serviceCtx, { minRole: 'viewer', scope: 'projects:read', projectId });
  const project = assertOrgOwnership(await ctx.db.get(projectId), serviceCtx, 'Project');

  const [membersResult, tasks] = await Promise.all([
    listProjectMembersDomain(ctx, serviceCtx, project._id),
    ctx.db
      .query('tasks')
      .withIndex('by_project_number', (q) => q.eq('projectId', project._id))
      .collect(),
  ]);

  const today = new Date().toISOString().slice(0, 10);
  const fourteenDaysAgo = Date.now() - 14 * 86_400_000;

  const buckets = new Map<
    string,
    {
      profileId: Id<'profiles'>;
      userId: Id<'users'>;
      displayName: string;
      role: string;
      openCount: number;
      inProgressCount: number;
      inReviewCount: number;
      urgentHighCount: number;
      overdueCount: number;
      doneLast14DaysCount: number;
    }
  >();

  for (const m of membersResult.members) {
    buckets.set(m.profileId, {
      profileId: m.profileId,
      userId: m.userId,
      displayName: m.displayName,
      role: m.role,
      openCount: 0,
      inProgressCount: 0,
      inReviewCount: 0,
      urgentHighCount: 0,
      overdueCount: 0,
      doneLast14DaysCount: 0,
    });
  }

  let unassignedOpenCount = 0;
  let unassignedUrgentHighCount = 0;

  for (const t of tasks) {
    if (t.status === 'draft') continue;
    const isClosed = t.status === 'done' || t.status === 'cancelled';

    if (!t.assigneeId) {
      if (!isClosed) {
        unassignedOpenCount++;
        if (t.priority === 'urgent' || t.priority === 'high') unassignedUrgentHighCount++;
      }
      continue;
    }

    let bucket = buckets.get(t.assigneeId);
    if (!bucket) {
      const profile = await ctx.db.get(t.assigneeId);
      if (!profile) continue;
      bucket = {
        profileId: profile._id,
        userId: profile.userId,
        displayName: profile.displayName,
        role: 'member',
        openCount: 0,
        inProgressCount: 0,
        inReviewCount: 0,
        urgentHighCount: 0,
        overdueCount: 0,
        doneLast14DaysCount: 0,
      };
      buckets.set(t.assigneeId, bucket);
    }

    if (t.status === 'done' && t.completedAt && t.completedAt >= fourteenDaysAgo) {
      bucket.doneLast14DaysCount++;
    }
    if (!isClosed) {
      bucket.openCount++;
      if (t.status === 'in_progress') bucket.inProgressCount++;
      if (t.status === 'in_review') bucket.inReviewCount++;
      if (t.priority === 'urgent' || t.priority === 'high') bucket.urgentHighCount++;
      if (t.dueDate && t.dueDate < today) bucket.overdueCount++;
    }
  }

  const members: MemberWorkloadEntry[] = [...buckets.values()]
    .map((b) => {
      const loadLevel: MemberWorkloadEntry['loadLevel'] =
        b.openCount >= 6 || b.inProgressCount >= 3 || b.urgentHighCount >= 3
          ? 'overloaded'
          : b.openCount >= 2 || b.inProgressCount >= 1
            ? 'balanced'
            : 'light';
      return { ...b, loadLevel };
    })
    .sort((a, b) => b.openCount - a.openCount || b.inProgressCount - a.inProgressCount);

  return {
    projectId: project._id,
    members,
    unassignedOpenCount,
    unassignedUrgentHighCount,
  };
}

export async function getProjectBriefDomain(
  ctx: QueryCtx,
  serviceCtx: ServiceContext,
  projectId: Id<'projects'>,
) {
  assertPermission(serviceCtx, { minRole: 'viewer', scope: 'projects:read', projectId });
  const project = assertOrgOwnership(await ctx.db.get(projectId), serviceCtx, 'Project');

  const canReadTasks = hasScope(serviceCtx, 'tasks:read');
  const canReadDocs = hasScope(serviceCtx, 'documents:read');
  const canReadGithub = hasScope(serviceCtx, 'github:read');
  const redactedSections: Array<'tasks' | 'documents' | 'github'> = [];
  if (!canReadTasks) redactedSections.push('tasks');
  if (!canReadDocs) redactedSections.push('documents');
  if (!canReadGithub) redactedSections.push('github');

  const [tasks, docs, repos, blockersResult, recentActivity, leadProfile, latestUpdates] =
    await Promise.all([
      ctx.db
        .query('tasks')
        .withIndex('by_project_number', (q) => q.eq('projectId', project._id))
        .collect(),
      canReadDocs
        ? ctx.db
            .query('documents')
            .withIndex('by_project_updated', (q) => q.eq('projectId', project._id))
            .order('desc')
            .take(25)
        : Promise.resolve([]),
      canReadGithub
        ? ctx.db
            .query('githubRepositories')
            .withIndex('by_project', (q) => q.eq('projectId', project._id))
            .collect()
        : Promise.resolve([]),
      canReadTasks
        ? getProjectBlockersDomain(ctx, serviceCtx, project._id)
        : Promise.resolve({ blockedTasks: [] }),
      listProjectActivityDomain(ctx, serviceCtx, { projectId: project._id, limit: 10 }),
      project.leadId ? ctx.db.get(project.leadId) : Promise.resolve(null),
      ctx.db
        .query('projectStatusUpdates')
        .withIndex('by_project', (q) => q.eq('projectId', project._id))
        .order('desc')
        .take(1),
    ]);

  const latestUpdateDoc = latestUpdates[0] ?? null;
  const latestUpdateAuthor = latestUpdateDoc
    ? await ctx.db.get(latestUpdateDoc.authorProfileId)
    : null;
  const goals = project.goals ?? [];

  const statistics = {
    total: tasks.filter((t) => t.status !== 'draft').length,
    draft: 0,
    backlog: 0,
    todo: 0,
    in_progress: 0,
    in_review: 0,
    done: 0,
    cancelled: 0,
  };
  for (const t of tasks) statistics[t.status]++;

  const activeRepos = repos.filter((r) => r.isActive);
  const repositories = await Promise.all(
    activeRepos.map(async (repo) => {
      const openPrs = await ctx.db
        .query('githubPullRequests')
        .withIndex('by_repo_state', (q) =>
          q.eq('repositoryId', repo._id).eq('state', 'open'),
        )
        .collect();
      return {
        id: repo._id,
        fullName: repo.fullName,
        defaultBranch: repo.defaultBranch,
        htmlUrl: repo.htmlUrl,
        openPrCount: openPrs.length,
      };
    }),
  );

  return {
    project: {
      id: project._id,
      key: project.key,
      name: project.name,
      slug: project.slug,
      description: project.description,
      status: project.status,
      visibility: project.visibility ?? 'workspace',
      health: project.health ?? 'on_track',
      lead: leadProfile
        ? {
            profileId: leadProfile._id,
            displayName: leadProfile.displayName,
            email: leadProfile.email,
          }
        : null,
      goals,
      goalsSummary: {
        completed: goals.filter((g) => g.done).length,
        total: goals.length,
      },
      closedAt: project.closedAt ?? null,
      retrospectiveDocId: project.retrospectiveDocId ?? null,
      startDate: project.startDate ?? null,
      targetDate: project.targetDate ?? null,
    },
    latestStatusUpdate: latestUpdateDoc
      ? {
          id: latestUpdateDoc._id,
          health: latestUpdateDoc.health,
          summary: latestUpdateDoc.summary,
          riskNote: latestUpdateDoc.riskNote ?? null,
          actorType: latestUpdateDoc.actorType,
          authorName: latestUpdateAuthor?.displayName ?? 'Member',
          createdAt: latestUpdateDoc._creationTime,
        }
      : null,
    statistics,
    blockedTaskCount: blockersResult.blockedTasks.length,
    documents: docs.map((d) => ({
      id: d._id,
      title: d.title,
      slug: d.slug,
      documentType: d.documentType,
      currentVersion: d.currentVersion,
      updatedAt: d.updatedAt,
    })),
    repositories,
    redactedSections,
    recentActivity,
  };
}

export async function getProjectReportDomain(
  ctx: QueryCtx,
  serviceCtx: ServiceContext,
  input: {
    projectId: Id<'projects'>;
    cycleId?: Id<'cycles'>;
    milestoneId?: Id<'milestones'>;
    startDate?: string;
    endDate?: string;
    activityLimit?: number;
  },
) {
  assertPermission(serviceCtx, {
    minRole: 'viewer',
    scope: 'projects:read',
    projectId: input.projectId,
  });
  const project = assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');

  const startMs = input.startDate ? Date.parse(`${input.startDate}T00:00:00.000Z`) : 0;
  const endMs = input.endDate ? Date.parse(`${input.endDate}T23:59:59.999Z`) : Number.MAX_SAFE_INTEGER;
  const nowMs = Date.now();
  const DAY_MS = 86_400_000;
  const today = new Date(nowMs).toISOString().slice(0, 10);

  const [allTasks, prs, blockersResult, cycles, milestones, recentActivity, latestUpdates, workload] =
    await Promise.all([
      ctx.db
        .query('tasks')
        .withIndex('by_project_number', (q) => q.eq('projectId', project._id))
        .collect(),
      ctx.db
        .query('githubPullRequests')
        .withIndex('by_project_state', (q) => q.eq('projectId', project._id).eq('state', 'merged'))
        .collect(),
      getProjectBlockersDomain(ctx, serviceCtx, project._id),
      listCyclesDomain(ctx, serviceCtx, { projectId: project._id }),
      listMilestonesDomain(ctx, serviceCtx, { projectId: project._id }),
      listProjectActivityDomain(ctx, serviceCtx, {
        projectId: project._id,
        limit: Math.min(Math.max(input.activityLimit ?? 20, 1), 50),
      }),
      ctx.db
        .query('projectStatusUpdates')
        .withIndex('by_project', (q) => q.eq('projectId', project._id))
        .order('desc')
        .take(1),
      getProjectWorkloadDomain(ctx, serviceCtx, project._id),
    ]);

  const reportGoals = project.goals ?? [];
  const latestUpdate = latestUpdates[0] ?? null;

  const tasks = allTasks.filter((t) => {
    if (input.cycleId && t.cycleId !== input.cycleId) return false;
    if (input.milestoneId && t.milestoneId !== input.milestoneId) return false;
    return true;
  });

  const totals = {
    total: tasks.filter((t) => t.status !== 'draft').length,
    draft: 0,
    backlog: 0,
    todo: 0,
    in_progress: 0,
    in_review: 0,
    done: 0,
    cancelled: 0,
    completionRate: 0,
  };

  let tasksCreated = 0;
  let tasksCompleted = 0;
  let overdueCount = 0;
  let unassignedCount = 0;

  for (const t of tasks) {
    totals[t.status]++;
    if (t.status === 'draft') continue;
    if (t._creationTime >= startMs && t._creationTime <= endMs) tasksCreated++;
    if (t.completedAt && t.completedAt >= startMs && t.completedAt <= endMs) tasksCompleted++;
    if (t.status !== 'done' && t.status !== 'cancelled') {
      if (t.dueDate && t.dueDate < today) overdueCount++;
      if (!t.assigneeId) unassignedCount++;
    }
  }

  const denominator = totals.total - totals.cancelled;
  totals.completionRate = denominator > 0 ? Number((totals.done / denominator).toFixed(3)) : 0;

  const prsMerged = prs.filter(
    (pr) => pr.mergedAt !== undefined && pr.mergedAt >= startMs && pr.mergedAt <= endMs,
  ).length;

  const activeCycle = cycles.find((c) => c.status === 'active') ?? null;

  // Deterministic bottleneck & risk signals (zero LLM cost, shared by Web UI & MCP agents)
  const assigneeNameById = new Map<string, string>();
  for (const m of workload.members) {
    assigneeNameById.set(m.profileId, m.displayName);
  }

  const staleInProgress: Array<{
    key: string;
    title: string;
    daysStale: number;
    assigneeName: string | null;
  }> = [];
  const staleInReview: Array<{
    key: string;
    title: string;
    daysStale: number;
  }> = [];
  const unassignedUrgent: Array<{
    key: string;
    title: string;
    priority: 'urgent' | 'high';
  }> = [];

  for (const t of tasks) {
    if (t.status === 'draft' || t.status === 'done' || t.status === 'cancelled') continue;
    const daysStale = Math.floor((nowMs - t.updatedAt) / DAY_MS);
    if (t.status === 'in_progress' && daysStale >= 5) {
      staleInProgress.push({
        key: t.key,
        title: t.title,
        daysStale,
        assigneeName: t.assigneeId ? (assigneeNameById.get(t.assigneeId) ?? null) : null,
      });
    }
    if (t.status === 'in_review' && daysStale >= 3) {
      staleInReview.push({
        key: t.key,
        title: t.title,
        daysStale,
      });
    }
    if (!t.assigneeId && (t.priority === 'urgent' || t.priority === 'high')) {
      unassignedUrgent.push({
        key: t.key,
        title: t.title,
        priority: t.priority,
      });
    }
  }

  staleInProgress.sort((a, b) => b.daysStale - a.daysStale);
  staleInReview.sort((a, b) => b.daysStale - a.daysStale);

  const overloadedMembers = workload.members
    .filter((m) => m.loadLevel === 'overloaded')
    .map((m) => ({
      profileId: m.profileId,
      displayName: m.displayName,
      openCount: m.openCount,
      inProgressCount: m.inProgressCount,
      urgentHighCount: m.urgentHighCount,
    }));

  // Active cycle pace & mid-cycle scope creep
  let cyclePace: {
    cycleId: Id<'cycles'>;
    cycleName: string;
    totalTasks: number;
    doneTasks: number;
    remainingTasks: number;
    addedMidCycleCount: number;
    daysElapsed: number;
    daysRemaining: number;
    expectedProgressPct: number;
    actualProgressPct: number;
    paceStatus: 'ahead' | 'on_pace' | 'behind';
  } | null = null;

  if (activeCycle) {
    const cycleStartMs = Date.parse(`${activeCycle.startDate}T00:00:00.000Z`);
    const cycleStartCutoffMs = Date.parse(`${activeCycle.startDate}T23:59:59.999Z`);
    const cycleEndMs = Date.parse(`${activeCycle.endDate}T23:59:59.999Z`);
    const cycleTasks = allTasks.filter(
      (t) => t.cycleId === activeCycle.id && t.status !== 'draft' && t.status !== 'cancelled',
    );
    const totalCycleTasks = cycleTasks.length;
    const doneCycleTasks = cycleTasks.filter((t) => t.status === 'done').length;
    const remainingCycleTasks = Math.max(totalCycleTasks - doneCycleTasks, 0);
    const addedMidCycleCount = cycleTasks.filter(
      (t) => t._creationTime > cycleStartCutoffMs,
    ).length;

    const totalDurationMs = Math.max(cycleEndMs - cycleStartMs, DAY_MS);
    const elapsedMs = Math.max(0, Math.min(nowMs - cycleStartMs, totalDurationMs));
    const daysElapsed = Math.floor(elapsedMs / DAY_MS);
    const daysRemaining = Math.max(0, Math.ceil((cycleEndMs - nowMs) / DAY_MS));
    const expectedProgressPct = Math.round((elapsedMs / totalDurationMs) * 100);
    const actualProgressPct =
      totalCycleTasks > 0 ? Math.round((doneCycleTasks / totalCycleTasks) * 100) : 0;

    const paceStatus: 'ahead' | 'on_pace' | 'behind' =
      remainingCycleTasks === 0 || actualProgressPct >= expectedProgressPct + 10
        ? 'ahead'
        : actualProgressPct + 15 < expectedProgressPct && remainingCycleTasks > 0
          ? 'behind'
          : 'on_pace';

    cyclePace = {
      cycleId: activeCycle.id,
      cycleName: activeCycle.name,
      totalTasks: totalCycleTasks,
      doneTasks: doneCycleTasks,
      remainingTasks: remainingCycleTasks,
      addedMidCycleCount,
      daysElapsed,
      daysRemaining,
      expectedProgressPct,
      actualProgressPct,
      paceStatus,
    };
  }

  return {
    project: {
      id: project._id,
      key: project.key,
      name: project.name,
      status: project.status,
      health: project.health ?? 'on_track',
      goalsSummary: {
        completed: reportGoals.filter((g) => g.done).length,
        total: reportGoals.length,
      },
      latestStatusUpdate: latestUpdate
        ? {
            health: latestUpdate.health,
            summary: latestUpdate.summary,
            riskNote: latestUpdate.riskNote ?? null,
            createdAt: latestUpdate._creationTime,
          }
        : null,
    },
    window: {
      startDate: input.startDate ?? null,
      endDate: input.endDate ?? null,
    },
    totals,
    activeCycle,
    cyclePace,
    milestones: milestones.map((m) => ({
      id: m.id,
      name: m.name,
      status: m.status,
      targetDate: m.targetDate,
      taskCounts: m.taskCounts,
    })),
    windowActivity: {
      tasksCreated,
      tasksCompleted,
      prsMerged,
    },
    attentionNeeded: {
      overdueCount,
      unassignedCount,
      blockedCount: blockersResult.blockedTasks.length,
      pendingDraftsCount: totals.draft,
    },
    riskSignals: {
      staleInProgress: staleInProgress.slice(0, 10),
      staleInReview: staleInReview.slice(0, 10),
      unassignedUrgent: unassignedUrgent.slice(0, 10),
      overloadedMembers,
    },
    memberWorkload: workload.members,
    recentActivity,
  };
}

export const getProjectBriefInternal = internalQuery({
  args: {
    serviceCtx: serviceCtxValidator,
    projectId: v.id('projects'),
  },
  handler: async (ctx, args) => {
    return await getProjectBriefDomain(ctx, args.serviceCtx, args.projectId);
  },
});

export const getProjectReportInternal = internalQuery({
  args: {
    serviceCtx: serviceCtxValidator,
    projectId: v.id('projects'),
    cycleId: v.optional(v.id('cycles')),
    milestoneId: v.optional(v.id('milestones')),
    startDate: v.optional(v.string()),
    endDate: v.optional(v.string()),
    activityLimit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { serviceCtx, ...input } = args;
    return await getProjectReportDomain(ctx, serviceCtx, input);
  },
});
