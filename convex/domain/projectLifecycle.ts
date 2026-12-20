import {
  SECURITY_LIMITS,
  slugify,
  type ProjectHealth,
  type ProjectTemplate,
} from '@synko/shared';
import type { Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { recordActivity } from '../lib/activity';
import { appError } from '../lib/errors';
import { assertOrgOwnership, assertPermission, type ServiceContext } from '../lib/permissions';

export interface ProjectGoalInput {
  id: string;
  title: string;
  done: boolean;
}

function isoDateDaysAhead(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Seeds starter milestones, exit-criteria goals, and an initiation brief doc
 * inside the same atomic mutation as project creation.
 */
export async function seedProjectTemplateDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    projectId: Id<'projects'>;
    projectName: string;
    template: ProjectTemplate;
  },
): Promise<ProjectGoalInput[]> {
  if (input.template === 'blank') return [];

  const now = Date.now();
  const isSchool = input.template === 'school_group';

  const starterGoals: ProjectGoalInput[] = isSchool
    ? [
        { id: 'goal-1', title: 'Finalize problem statement & scope with group', done: false },
        { id: 'goal-2', title: 'Complete working prototype and test core scenarios', done: false },
        { id: 'goal-3', title: 'Deliver final report and presentation deck', done: false },
      ]
    : [
        { id: 'goal-1', title: 'Sign off technical specification & architecture', done: false },
        { id: 'goal-2', title: 'Ship implementation with automated tests passing', done: false },
        { id: 'goal-3', title: 'Verify production deployment and health metrics', done: false },
      ];

  const starterMilestones = isSchool
    ? [
        {
          name: 'Research & Scope',
          description: 'Define requirements, division of work, and timeline.',
          targetDate: isoDateDaysAhead(7),
        },
        {
          name: 'Build & Prototype',
          description: 'Implement core deliverables and verify requirements.',
          targetDate: isoDateDaysAhead(21),
        },
        {
          name: 'Report & Presentation',
          description: 'Finalize documentation, slides, and rehearsal.',
          targetDate: isoDateDaysAhead(30),
        },
      ]
    : [
        {
          name: 'Spec & Design',
          description: 'Lock schema, API/MCP contracts, and UI specifications.',
          targetDate: isoDateDaysAhead(7),
        },
        {
          name: 'Implementation',
          description: 'Deliver vertical slices with unit and integration tests.',
          targetDate: isoDateDaysAhead(21),
        },
        {
          name: 'QA & Launch',
          description: 'Hardening, security review, and production release.',
          targetDate: isoDateDaysAhead(30),
        },
      ];

  for (const m of starterMilestones) {
    await ctx.db.insert('milestones', {
      organizationId: serviceCtx.organizationId,
      projectId: input.projectId,
      name: m.name,
      description: m.description,
      targetDate: m.targetDate,
      status: 'open',
      createdBy: serviceCtx.profileId,
      updatedAt: now,
    });
  }

  const docTitle = isSchool ? 'Group Project Charter' : 'Project Brief';
  const docContent = isSchool
    ? `# ${input.projectName} — Group Project Charter\n\n## Objective\nDescribe the problem being solved and expected deliverables.\n\n## Team Roles & Ownership\n- **Lead:** Coordinate schedule and final submission\n- **Members:** Own assigned milestones and tasks\n\n## Key Deadlines\n- Research & Scope\n- Prototype Check-in\n- Final Submission & Demo\n`
    : `# ${input.projectName} — Project Brief\n\n## Problem & Goal\nWhat user or engineering outcome are we delivering?\n\n## Scope & Non-Goals\n- **In scope:** Core vertical slice deliverables\n- **Out of scope:** Deferred enhancements\n\n## Risks & Dependencies\nList key technical dependencies and mitigation steps.\n`;

  const docSlug = slugify(docTitle);
  const docId = await ctx.db.insert('documents', {
    organizationId: serviceCtx.organizationId,
    projectId: input.projectId,
    title: docTitle,
    slug: docSlug,
    content: docContent,
    searchText: `${docTitle}\n${docContent}`.toLowerCase(),
    documentType: 'requirement',
    currentVersion: 1,
    createdBy: serviceCtx.profileId,
    updatedBy: serviceCtx.profileId,
    updatedAt: now,
  });

  await ctx.db.insert('documentVersions', {
    organizationId: serviceCtx.organizationId,
    documentId: docId,
    versionNumber: 1,
    title: docTitle,
    content: docContent,
    changeSummary: `Seeded from ${input.template} project template`,
    actorType: serviceCtx.actorType,
    createdBy: serviceCtx.profileId,
  });

  return starterGoals;
}

export async function listProjectUpdatesDomain(
  ctx: QueryCtx,
  serviceCtx: ServiceContext,
  input: { projectId: Id<'projects'>; limit?: number },
) {
  assertPermission(serviceCtx, {
    minRole: 'viewer',
    scope: 'projects:read',
    projectId: input.projectId,
  });
  assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');

  const limit = Math.min(Math.max(input.limit ?? 20, 1), 50);
  const updates = await ctx.db
    .query('projectStatusUpdates')
    .withIndex('by_project', (q) => q.eq('projectId', input.projectId))
    .order('desc')
    .take(limit);

  return await Promise.all(
    updates.map(async (u) => {
      const [author, token] = await Promise.all([
        ctx.db.get(u.authorProfileId),
        u.mcpTokenId ? ctx.db.get(u.mcpTokenId) : Promise.resolve(null),
      ]);
      return {
        id: u._id,
        projectId: u.projectId,
        health: u.health,
        summary: u.summary,
        riskNote: u.riskNote ?? null,
        actorType: u.actorType,
        authorName: author?.displayName ?? 'Member',
        mcpTokenName: token?.name ?? null,
        createdAt: u._creationTime,
      };
    }),
  );
}

export async function postProjectUpdateDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    projectId: Id<'projects'>;
    health: ProjectHealth;
    summary: string;
    riskNote?: string;
  },
) {
  assertPermission(serviceCtx, {
    minRole: 'member',
    scope: 'projects:write',
    projectId: input.projectId,
  });
  const project = assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');

  const summary = input.summary.trim();
  if (!summary || summary.length > SECURITY_LIMITS.MAX_STATUS_UPDATE_SUMMARY_LENGTH) {
    throw appError(
      'VALIDATION_ERROR',
      `Status summary must be between 1 and ${SECURITY_LIMITS.MAX_STATUS_UPDATE_SUMMARY_LENGTH} characters.`,
    );
  }

  const riskNote = input.riskNote?.trim() || undefined;
  if (riskNote && riskNote.length > SECURITY_LIMITS.MAX_STATUS_UPDATE_RISK_LENGTH) {
    throw appError(
      'VALIDATION_ERROR',
      `Risk note must be at most ${SECURITY_LIMITS.MAX_STATUS_UPDATE_RISK_LENGTH} characters.`,
    );
  }

  const now = Date.now();
  const updateId = await ctx.db.insert('projectStatusUpdates', {
    organizationId: serviceCtx.organizationId,
    projectId: project._id,
    health: input.health,
    summary,
    ...(riskNote ? { riskNote } : {}),
    authorProfileId: serviceCtx.profileId,
    actorType: serviceCtx.actorType,
    ...(serviceCtx.mcpTokenId ? { mcpTokenId: serviceCtx.mcpTokenId } : {}),
  });

  await ctx.db.patch(project._id, {
    health: input.health,
    updatedAt: now,
  });

  await recordActivity(ctx, serviceCtx, {
    projectId: project._id,
    action: 'project.status_update_posted',
    entityType: 'project',
    entityId: project._id,
    metadata: {
      updateId,
      health: input.health,
      summaryPreview: summary.slice(0, 120),
    },
  });

  return {
    id: updateId,
    projectId: project._id,
    health: input.health,
    summary,
    riskNote: riskNote ?? null,
    createdAt: now,
  };
}

export async function updateProjectGoalsDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    projectId: Id<'projects'>;
    goals: ProjectGoalInput[];
  },
) {
  assertPermission(serviceCtx, {
    minRole: 'member',
    scope: 'projects:write',
    projectId: input.projectId,
  });
  const project = assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');

  if (input.goals.length > SECURITY_LIMITS.MAX_PROJECT_GOALS) {
    throw appError(
      'VALIDATION_ERROR',
      `A project can have at most ${SECURITY_LIMITS.MAX_PROJECT_GOALS} goals.`,
    );
  }

  const normalized: ProjectGoalInput[] = [];
  for (const g of input.goals) {
    const title = g.title.trim();
    if (!title || title.length > SECURITY_LIMITS.MAX_GOAL_TITLE_LENGTH) {
      throw appError(
        'VALIDATION_ERROR',
        `Each goal title must be between 1 and ${SECURITY_LIMITS.MAX_GOAL_TITLE_LENGTH} characters.`,
      );
    }
    normalized.push({
      id: g.id.trim() || `goal-${normalized.length + 1}`,
      title,
      done: Boolean(g.done),
    });
  }

  await ctx.db.patch(project._id, {
    goals: normalized,
    updatedAt: Date.now(),
  });

  const completedCount = normalized.filter((g) => g.done).length;
  await recordActivity(ctx, serviceCtx, {
    projectId: project._id,
    action: 'project.goals_updated',
    entityType: 'project',
    entityId: project._id,
    metadata: { completedCount, totalCount: normalized.length },
  });

  return {
    projectId: project._id,
    goals: normalized,
    completedCount,
    totalCount: normalized.length,
  };
}

export async function closeProjectDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    projectId: Id<'projects'>;
    generateRetrospective?: boolean;
    lessonsLearned?: string;
  },
) {
  if (serviceCtx.actorType === 'agent') {
    throw appError('FORBIDDEN', 'MCP agents cannot close projects.');
  }
  assertPermission(serviceCtx, {
    minRole: 'admin',
    projectId: input.projectId,
  });
  const project = assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');

  const [tasks, mergedPrs] = await Promise.all([
    ctx.db
      .query('tasks')
      .withIndex('by_project_number', (q) => q.eq('projectId', project._id))
      .collect(),
    ctx.db
      .query('githubPullRequests')
      .withIndex('by_project_state', (q) =>
        q.eq('projectId', project._id).eq('state', 'merged'),
      )
      .collect(),
  ]);

  const nonDraftTasks = tasks.filter((t) => t.status !== 'draft');
  const doneCount = nonDraftTasks.filter((t) => t.status === 'done').length;
  const cancelledCount = nonDraftTasks.filter((t) => t.status === 'cancelled').length;
  const openRemaining = nonDraftTasks.filter(
    (t) => t.status !== 'done' && t.status !== 'cancelled',
  ).length;
  const goals = project.goals ?? [];
  const goalsDone = goals.filter((g) => g.done).length;

  const now = Date.now();
  let retrospectiveDocId: Id<'documents'> | undefined = project.retrospectiveDocId;

  if (input.generateRetrospective !== false) {
    const title = `${project.name} — Retrospective & Lessons Learned`;
    const baseSlug = slugify(title);
    let slug = baseSlug;
    let suffix = 2;
    while (true) {
      const collision = await ctx.db
        .query('documents')
        .withIndex('by_project_slug', (q) => q.eq('projectId', project._id).eq('slug', slug))
        .unique();
      if (!collision) break;
      slug = `${baseSlug}-${suffix++}`;
    }

    const goalLines =
      goals.length > 0
        ? goals.map((g) => `- [${g.done ? 'x' : ' '}] ${g.title}`).join('\n')
        : '_No explicit exit criteria recorded._';

    const notes = input.lessonsLearned?.trim()
      ? input.lessonsLearned.trim()
      : '_Add reflections on what went well, bottlenecks encountered, and improvements for the next project._';

    const content = [
      `# ${title}`,
      '',
      `**Closed:** ${new Date(now).toISOString().slice(0, 10)}`,
      `**Final Health:** ${project.health ?? 'on_track'}`,
      '',
      '## Final Delivery Metrics',
      `- **Tasks Completed:** ${doneCount} / ${nonDraftTasks.length} (${cancelledCount} cancelled, ${openRemaining} remaining open)`,
      `- **Goals Met:** ${goalsDone} / ${goals.length}`,
      `- **Merged GitHub PRs:** ${mergedPrs.length}`,
      '',
      '## Exit Criteria Checklist',
      goalLines,
      '',
      '## Lessons Learned & Notes',
      notes,
      '',
    ].join('\n');

    retrospectiveDocId = await ctx.db.insert('documents', {
      organizationId: serviceCtx.organizationId,
      projectId: project._id,
      title,
      slug,
      content,
      searchText: `${title}\n${content}`.toLowerCase(),
      documentType: 'meeting_notes',
      currentVersion: 1,
      createdBy: serviceCtx.profileId,
      updatedBy: serviceCtx.profileId,
      updatedAt: now,
    });

    await ctx.db.insert('documentVersions', {
      organizationId: serviceCtx.organizationId,
      documentId: retrospectiveDocId,
      versionNumber: 1,
      title,
      content,
      changeSummary: 'Generated during guided project closure',
      actorType: serviceCtx.actorType,
      createdBy: serviceCtx.profileId,
    });
  }

  await ctx.db.patch(project._id, {
    status: 'completed',
    closedAt: now,
    ...(retrospectiveDocId ? { retrospectiveDocId } : {}),
    updatedAt: now,
  });

  await recordActivity(ctx, serviceCtx, {
    projectId: project._id,
    action: 'project.closed',
    entityType: 'project',
    entityId: project._id,
    metadata: {
      doneCount,
      openRemaining,
      goalsDone,
      goalsTotal: goals.length,
      mergedPrs: mergedPrs.length,
      retrospectiveDocId: retrospectiveDocId ?? null,
    },
  });

  return {
    closed: true,
    projectId: project._id,
    closedAt: now,
    retrospectiveDocId: retrospectiveDocId ?? null,
    summary: {
      totalTasks: nonDraftTasks.length,
      doneCount,
      openRemaining,
      goalsDone,
      goalsTotal: goals.length,
      mergedPrs: mergedPrs.length,
    },
  };
}
