import {
  SECURITY_LIMITS,
  deriveProjectKey,
  isValidProjectKey,
  slugify,
  type ProjectHealth,
  type ProjectStatus,
  type ProjectTemplate,
  type ProjectVisibility,
} from '@synko/shared';
import { v } from 'convex/values';
import type { Id } from '../_generated/dataModel';
import { internalMutation, internalQuery, type MutationCtx, type QueryCtx } from '../_generated/server';
import { recordActivity } from '../lib/activity';
import { appError } from '../lib/errors';
import {
  assertOrgOwnership,
  assertPermission,
  assertProjectAccess,
  getEffectiveRole,
  type ServiceContext,
} from '../lib/permissions';
import {
  cycleStatusValidator,
  milestoneStatusValidator,
  projectHealthValidator,
  projectStatusValidator,
  serviceCtxValidator,
} from '../lib/validators';
import { listCyclesDomain, listMilestonesDomain } from './planning';
import { postProjectUpdateDomain, seedProjectTemplateDomain } from './projectLifecycle';

export async function listProjectsDomain(
  ctx: QueryCtx,
  serviceCtx: ServiceContext,
  input: { status?: ProjectStatus },
) {
  assertPermission(serviceCtx, { minRole: 'viewer', scope: 'projects:read' });

  const allProjects = input.status
    ? await ctx.db
        .query('projects')
        .withIndex('by_org_status', (q) =>
          q.eq('organizationId', serviceCtx.organizationId).eq('status', input.status!),
        )
        .collect()
    : await ctx.db
        .query('projects')
        .withIndex('by_org_status', (q) => q.eq('organizationId', serviceCtx.organizationId))
        .collect();

  const visible =
    serviceCtx.allowedProjectIds !== undefined && serviceCtx.allowedProjectIds !== null
      ? allProjects.filter((p) => serviceCtx.allowedProjectIds!.includes(p._id))
      : allProjects;

  return await Promise.all(
    visible.map(async (project) => {
      const tasks = await ctx.db
        .query('tasks')
        .withIndex('by_project_status_pos', (q) => q.eq('projectId', project._id))
        .collect();

      const counts = {
        total: tasks.filter((t) => t.status !== 'draft').length,
        draft: 0,
        backlog: 0,
        todo: 0,
        in_progress: 0,
        in_review: 0,
        done: 0,
        cancelled: 0,
      };
      for (const t of tasks) {
        counts[t.status]++;
      }

      return {
        id: project._id,
        key: project.key,
        name: project.name,
        slug: project.slug,
        description: project.description,
        status: project.status,
        visibility: project.visibility ?? 'workspace',
        health: project.health ?? 'on_track',
        leadId: project.leadId ?? null,
        goalProgress: {
          completed: (project.goals ?? []).filter((g) => g.done).length,
          total: (project.goals ?? []).length,
        },
        closedAt: project.closedAt ?? null,
        myRole: getEffectiveRole(serviceCtx, project._id),
        startDate: project.startDate ?? null,
        targetDate: project.targetDate ?? null,
        createdAt: project._creationTime,
        updatedAt: project.updatedAt,
        taskCounts: counts,
      };
    }),
  );
}

export async function getProjectDomain(
  ctx: QueryCtx,
  serviceCtx: ServiceContext,
  projectId: Id<'projects'>,
) {
  assertPermission(serviceCtx, { minRole: 'viewer', scope: 'projects:read', projectId });
  const project = assertOrgOwnership(await ctx.db.get(projectId), serviceCtx, 'Project');
  assertProjectAccess(serviceCtx, project._id);
  return project;
}

export async function createProjectDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    name: string;
    key?: string;
    description?: string;
    status?: 'planning' | 'active' | 'on_hold';
    visibility?: ProjectVisibility;
    template?: ProjectTemplate;
    seedDefaultLabels?: boolean;
    leadId?: Id<'profiles'>;
    startDate?: string;
    targetDate?: string;
    initialCycle?: {
      name?: string;
      goal?: string;
      startDate: string;
      endDate: string;
    };
    initialMilestones?: Array<{
      name: string;
      description?: string;
      targetDate?: string;
    }>;
  },
) {
  assertPermission(serviceCtx, { minRole: 'admin', scope: 'projects:write' });

  const name = input.name.trim();
  if (!name || name.length > SECURITY_LIMITS.MAX_PROJECT_NAME_LENGTH) {
    throw appError(
      'VALIDATION_ERROR',
      `Project name must be 1-${SECURITY_LIMITS.MAX_PROJECT_NAME_LENGTH} characters.`,
    );
  }

  const description = input.description ?? '';
  if (description.length > SECURITY_LIMITS.MAX_PROJECT_DESCRIPTION_LENGTH) {
    throw appError('VALIDATION_ERROR', 'Project description exceeds maximum allowed length.');
  }

  if (input.startDate && input.targetDate && input.targetDate < input.startDate) {
    throw appError('VALIDATION_ERROR', 'Project target date must be on or after start date.');
  }

  if (input.initialCycle) {
    const start = input.initialCycle.startDate.trim();
    const end = input.initialCycle.endDate.trim();
    if (!start || !end || end < start) {
      throw appError('VALIDATION_ERROR', 'Cycle end date must be on or after start date.');
    }
  }

  const initialMilestones = input.initialMilestones ?? [];
  if (initialMilestones.length > 10) {
    throw appError('VALIDATION_ERROR', 'You can add at most 10 initial milestones at once.');
  }
  for (const m of initialMilestones) {
    const mName = m.name.trim();
    if (!mName || mName.length > SECURITY_LIMITS.MAX_MILESTONE_NAME_LENGTH) {
      throw appError(
        'VALIDATION_ERROR',
        `Milestone name must be 1-${SECURITY_LIMITS.MAX_MILESTONE_NAME_LENGTH} characters.`,
      );
    }
  }

  const explicitKey = input.key ? input.key.trim().toUpperCase() : null;
  let key = explicitKey ?? deriveProjectKey(name);
  if (!isValidProjectKey(key)) {
    throw appError(
      'VALIDATION_ERROR',
      'Project key must be 2-10 uppercase alphanumeric characters starting with a letter.',
    );
  }

  if (explicitKey) {
    const existingKey = await ctx.db
      .query('projects')
      .withIndex('by_org_key', (q) =>
        q.eq('organizationId', serviceCtx.organizationId).eq('key', explicitKey),
      )
      .unique();
    if (existingKey) {
      throw appError('CONFLICT', `Project key '${explicitKey}' is already in use in this workspace.`);
    }
  } else {
    // Auto-disambiguate derived keys (e.g. TEST -> TEST2 -> TEST3) when user omits custom key
    const baseKey = key;
    let suffix = 2;
    while (true) {
      const collision = await ctx.db
        .query('projects')
        .withIndex('by_org_key', (q) =>
          q.eq('organizationId', serviceCtx.organizationId).eq('key', key),
        )
        .unique();
      if (!collision) break;
      const suffixStr = String(suffix++);
      key = `${baseKey.slice(0, 10 - suffixStr.length)}${suffixStr}`;
    }
  }

  const baseSlug = slugify(name);
  let slug = baseSlug;
  let slugSuffix = 2;
  while (true) {
    const existingSlug = await ctx.db
      .query('projects')
      .withIndex('by_org_slug', (q) =>
        q.eq('organizationId', serviceCtx.organizationId).eq('slug', slug),
      )
      .unique();
    if (!existingSlug) break;
    slug = `${baseSlug}-${slugSuffix++}`;
  }

  const now = Date.now();
  const visibility: ProjectVisibility = input.visibility ?? 'private';
  const template: ProjectTemplate = input.template ?? 'blank';
  const leadId = input.leadId ?? serviceCtx.profileId;
  const projectId = await ctx.db.insert('projects', {
    organizationId: serviceCtx.organizationId,
    key,
    name,
    slug,
    description,
    status: input.status ?? 'active',
    visibility,
    leadId,
    health: 'on_track',
    nextTaskNumber: 1,
    ...(input.startDate ? { startDate: input.startDate } : {}),
    ...(input.targetDate ? { targetDate: input.targetDate } : {}),
    createdBy: serviceCtx.profileId,
    updatedAt: now,
  });

  // Creator automatically becomes an explicit project admin
  await ctx.db.insert('projectMembers', {
    organizationId: serviceCtx.organizationId,
    projectId,
    profileId: serviceCtx.profileId,
    userId: serviceCtx.userId,
    role: 'admin',
    joinedAt: now,
  });

  const seededGoals =
    template !== 'blank'
      ? await seedProjectTemplateDomain(ctx, serviceCtx, {
          projectId,
          projectName: name,
          template,
        })
      : [];

  if (seededGoals.length > 0) {
    await ctx.db.patch(projectId, { goals: seededGoals });
  }

  // Seed default IT triage labels (feature, bug, chore, infra) scoped to this project
  if (input.seedDefaultLabels !== false) {
    const starterLabels = [
      { name: 'feature', color: '#3B82F6' },
      { name: 'bug', color: '#F43F5E' },
      { name: 'chore', color: '#64748B' },
      { name: 'infra', color: '#14B8A6' },
    ];
    for (const lbl of starterLabels) {
      await ctx.db.insert('labels', {
        organizationId: serviceCtx.organizationId,
        projectId,
        name: lbl.name,
        nameLower: lbl.name,
        color: lbl.color,
        createdBy: serviceCtx.profileId,
      });
    }
  }

  let initialCycleId: Id<'cycles'> | null = null;
  if (input.initialCycle) {
    const cycleName = (input.initialCycle.name?.trim() || 'Cycle 1').slice(
      0,
      SECURITY_LIMITS.MAX_CYCLE_NAME_LENGTH,
    );
    const cycleGoal = (input.initialCycle.goal ?? '').trim();
    const cycleStart = input.initialCycle.startDate.trim();
    const cycleEnd = input.initialCycle.endDate.trim();

    initialCycleId = await ctx.db.insert('cycles', {
      organizationId: serviceCtx.organizationId,
      projectId,
      number: 1,
      name: cycleName,
      goal: cycleGoal,
      startDate: cycleStart,
      endDate: cycleEnd,
      status: 'active',
      createdBy: serviceCtx.profileId,
      updatedAt: now,
    });

    await recordActivity(ctx, serviceCtx, {
      projectId,
      action: 'cycle.created',
      entityType: 'cycle',
      entityId: initialCycleId,
      metadata: {
        number: 1,
        name: cycleName,
        status: 'active',
        startDate: cycleStart,
        endDate: cycleEnd,
      },
    });
  }

  let milestonesCreated = 0;
  for (const m of initialMilestones) {
    const mName = m.name.trim();
    const mDesc = (m.description ?? '').trim();
    const mTarget = m.targetDate?.trim() || undefined;
    const milestoneId = await ctx.db.insert('milestones', {
      organizationId: serviceCtx.organizationId,
      projectId,
      name: mName,
      description: mDesc,
      ...(mTarget ? { targetDate: mTarget } : {}),
      status: 'open',
      createdBy: serviceCtx.profileId,
      updatedAt: now,
    });
    milestonesCreated++;
    await recordActivity(ctx, serviceCtx, {
      projectId,
      action: 'milestone.created',
      entityType: 'milestone',
      entityId: milestoneId,
      metadata: { name: mName, targetDate: mTarget ?? null },
    });
  }

  await recordActivity(ctx, serviceCtx, {
    projectId,
    action: 'project.created',
    entityType: 'project',
    entityId: projectId,
    metadata: {
      key,
      name,
      slug,
      visibility,
      template,
      hasInitialCycle: initialCycleId !== null,
      milestonesCount: milestonesCreated,
    },
  });

  return {
    id: projectId,
    key,
    name,
    slug,
    description,
    status: input.status ?? 'active',
    visibility,
    health: 'on_track' as ProjectHealth,
    leadId,
    template,
    goalsCount: seededGoals.length,
    initialCycleId,
    milestonesCount: milestonesCreated,
    createdAt: now,
    updatedAt: now,
  };
}

export async function updateProjectDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    projectId: Id<'projects'>;
    name?: string;
    description?: string;
    status?: ProjectStatus;
    visibility?: ProjectVisibility;
    leadId?: Id<'profiles'> | null;
    health?: ProjectHealth;
    startDate?: string | null;
    targetDate?: string | null;
  },
) {
  assertPermission(serviceCtx, {
    minRole: 'admin',
    scope: 'projects:write',
    projectId: input.projectId,
  });

  const project = assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');
  const patch: Record<string, unknown> = { updatedAt: Date.now() };
  const changedFields: string[] = [];

  if (input.name !== undefined) {
    const trimmed = input.name.trim();
    if (!trimmed || trimmed.length > SECURITY_LIMITS.MAX_PROJECT_NAME_LENGTH) {
      throw appError('VALIDATION_ERROR', 'Invalid project name.');
    }
    patch.name = trimmed;
    changedFields.push('name');
  }
  if (input.description !== undefined) {
    if (input.description.length > SECURITY_LIMITS.MAX_PROJECT_DESCRIPTION_LENGTH) {
      throw appError('VALIDATION_ERROR', 'Project description exceeds maximum allowed length.');
    }
    patch.description = input.description;
    changedFields.push('description');
  }
  if (input.status !== undefined) {
    patch.status = input.status;
    changedFields.push('status');
  }
  if (input.visibility !== undefined) {
    patch.visibility = input.visibility;
    changedFields.push('visibility');
  }
  if (input.leadId !== undefined) {
    if (input.leadId === null) {
      patch.leadId = undefined;
    } else {
      const leadProfile = await ctx.db.get(input.leadId);
      if (!leadProfile) {
        throw appError('VALIDATION_ERROR', 'Selected project lead not found.');
      }
      const leadMember = await ctx.db
        .query('organizationMembers')
        .withIndex('by_org_user', (q) =>
          q.eq('organizationId', serviceCtx.organizationId).eq('userId', leadProfile.userId),
        )
        .unique();
      if (!leadMember) {
        throw appError('VALIDATION_ERROR', 'Project lead must belong to this workspace.');
      }
      patch.leadId = input.leadId;
    }
    changedFields.push('leadId');
  }
  if (input.health !== undefined) {
    patch.health = input.health;
    changedFields.push('health');
  }
  if (input.startDate !== undefined) {
    patch.startDate = input.startDate === null ? undefined : input.startDate;
    changedFields.push('startDate');
  }
  if (input.targetDate !== undefined) {
    patch.targetDate = input.targetDate === null ? undefined : input.targetDate;
    changedFields.push('targetDate');
  }

  await ctx.db.patch(project._id, patch);
  await recordActivity(ctx, serviceCtx, {
    projectId: project._id,
    action: 'project.updated',
    entityType: 'project',
    entityId: project._id,
    metadata: { key: project.key, changedFields },
  });

  const updated = await ctx.db.get(project._id);
  return updated!;
}

export async function archiveProjectDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  projectId: Id<'projects'>,
) {
  return await updateProjectDomain(ctx, serviceCtx, { projectId, status: 'archived' });
}

export async function deleteProjectDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: { projectId: Id<'projects'>; confirmKey: string },
) {
  if (serviceCtx.actorType === 'agent') {
    throw appError('FORBIDDEN', 'Project deletion is not permitted for MCP agents.');
  }
  assertPermission(serviceCtx, { minRole: 'owner', projectId: input.projectId });

  const project = assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');
  if (input.confirmKey.trim().toUpperCase() !== project.key) {
    throw appError('VALIDATION_ERROR', `Confirmation key must match '${project.key}'.`);
  }

  // Cascade project-owned children in MVP (small fan-out)
  const deps = await ctx.db
    .query('taskDependencies')
    .withIndex('by_project', (q) => q.eq('projectId', project._id))
    .collect();
  for (const d of deps) await ctx.db.delete(d._id);

  const tasks = await ctx.db
    .query('tasks')
    .withIndex('by_project_number', (q) => q.eq('projectId', project._id))
    .collect();
  for (const t of tasks) {
    const links = await ctx.db
      .query('taskGithubLinks')
      .withIndex('by_task', (q) => q.eq('taskId', t._id))
      .collect();
    for (const l of links) await ctx.db.delete(l._id);
    const docLinks = await ctx.db
      .query('taskDocumentLinks')
      .withIndex('by_task', (q) => q.eq('taskId', t._id))
      .collect();
    for (const dl of docLinks) await ctx.db.delete(dl._id);
    const comments = await ctx.db
      .query('taskComments')
      .withIndex('by_task', (q) => q.eq('taskId', t._id))
      .collect();
    for (const c of comments) await ctx.db.delete(c._id);
    const labelJoins = await ctx.db
      .query('taskLabels')
      .withIndex('by_task', (q) => q.eq('taskId', t._id))
      .collect();
    for (const tl of labelJoins) await ctx.db.delete(tl._id);
    await ctx.db.delete(t._id);
  }

  const projectLabels = await ctx.db
    .query('labels')
    .withIndex('by_project', (q) => q.eq('projectId', project._id))
    .collect();
  for (const pl of projectLabels) await ctx.db.delete(pl._id);

  const milestones = await ctx.db
    .query('milestones')
    .withIndex('by_project', (q) => q.eq('projectId', project._id))
    .collect();
  for (const m of milestones) await ctx.db.delete(m._id);

  const cycles = await ctx.db
    .query('cycles')
    .withIndex('by_project', (q) => q.eq('projectId', project._id))
    .collect();
  for (const c of cycles) await ctx.db.delete(c._id);

  const projMembers = await ctx.db
    .query('projectMembers')
    .withIndex('by_project', (q) => q.eq('projectId', project._id))
    .collect();
  for (const pm of projMembers) await ctx.db.delete(pm._id);

  const statusUpdates = await ctx.db
    .query('projectStatusUpdates')
    .withIndex('by_project', (q) => q.eq('projectId', project._id))
    .collect();
  for (const u of statusUpdates) await ctx.db.delete(u._id);

  const docs = await ctx.db
    .query('documents')
    .withIndex('by_project_updated', (q) => q.eq('projectId', project._id))
    .collect();
  for (const doc of docs) {
    const versions = await ctx.db
      .query('documentVersions')
      .withIndex('by_document_version', (q) => q.eq('documentId', doc._id))
      .collect();
    for (const ver of versions) await ctx.db.delete(ver._id);
    await ctx.db.delete(doc._id);
  }

  await ctx.db.delete(project._id);
  await recordActivity(ctx, serviceCtx, {
    action: 'project.deleted',
    entityType: 'project',
    entityId: project._id,
    metadata: { key: project.key, name: project.name },
  });

  return { deleted: true, key: project.key };
}

export const listProjectsInternal = internalQuery({
  args: {
    serviceCtx: serviceCtxValidator,
    status: v.optional(projectStatusValidator),
  },
  handler: async (ctx, args) => {
    return await listProjectsDomain(ctx, args.serviceCtx, { status: args.status });
  },
});

export const createProjectInternal = internalMutation({
  args: {
    serviceCtx: serviceCtxValidator,
    name: v.string(),
    key: v.optional(v.string()),
    description: v.optional(v.string()),
    status: v.optional(v.union(v.literal('planning'), v.literal('active'), v.literal('on_hold'))),
    startDate: v.optional(v.string()),
    targetDate: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { serviceCtx, ...input } = args;
    return await createProjectDomain(ctx, serviceCtx, input);
  },
});

export const listMilestonesInternal = internalQuery({
  args: {
    serviceCtx: serviceCtxValidator,
    projectId: v.id('projects'),
    status: v.optional(milestoneStatusValidator),
  },
  handler: async (ctx, args) => {
    return await listMilestonesDomain(ctx, args.serviceCtx, {
      projectId: args.projectId,
      ...(args.status ? { status: args.status } : {}),
    });
  },
});

export const listCyclesInternal = internalQuery({
  args: {
    serviceCtx: serviceCtxValidator,
    projectId: v.id('projects'),
    status: v.optional(cycleStatusValidator),
  },
  handler: async (ctx, args) => {
    return await listCyclesDomain(ctx, args.serviceCtx, {
      projectId: args.projectId,
      ...(args.status ? { status: args.status } : {}),
    });
  },
});

export const postProjectUpdateInternal = internalMutation({
  args: {
    serviceCtx: serviceCtxValidator,
    projectId: v.id('projects'),
    health: projectHealthValidator,
    summary: v.string(),
    riskNote: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { serviceCtx, ...input } = args;
    return await postProjectUpdateDomain(ctx, serviceCtx, input);
  },
});
