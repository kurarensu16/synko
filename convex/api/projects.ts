import { v } from 'convex/values';
import { mutation, query } from '../_generated/server';
import {
  completeCycleDomain,
  createCycleDomain,
  createMilestoneDomain,
  deleteCycleDomain,
  deleteMilestoneDomain,
  getMilestoneReleaseReadinessDomain,
  listCyclesDomain,
  listMilestonesDomain,
  publishMilestoneChangelogDomain,
  updateCycleDomain,
  updateMilestoneDomain,
} from '../domain/planning';
import {
  archiveProjectDomain,
  createProjectDomain,
  deleteProjectDomain,
  listProjectsDomain,
  updateProjectDomain,
} from '../domain/projects';
import {
  addProjectMemberDomain,
  listProjectMembersDomain,
  removeProjectMemberDomain,
  updateProjectMemberRoleDomain,
} from '../domain/projectMembers';
import {
  closeProjectDomain,
  listProjectUpdatesDomain,
  postProjectUpdateDomain,
  updateProjectGoalsDomain,
} from '../domain/projectLifecycle';
import { requireUserContext } from '../lib/context';
import {
  cycleStatusValidator,
  milestoneStatusValidator,
  projectGoalValidator,
  projectHealthValidator,
  projectRoleValidator,
  projectStatusValidator,
  projectTemplateValidator,
  projectVisibilityValidator,
} from '../lib/validators';

export const list = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
    status: v.optional(projectStatusValidator),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await listProjectsDomain(ctx, serviceCtx, { status: args.status });
  },
});

export const create = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    name: v.string(),
    key: v.optional(v.string()),
    description: v.optional(v.string()),
    status: v.optional(v.union(v.literal('planning'), v.literal('active'), v.literal('on_hold'))),
    visibility: v.optional(projectVisibilityValidator),
    template: v.optional(projectTemplateValidator),
    seedDefaultLabels: v.optional(v.boolean()),
    leadId: v.optional(v.id('profiles')),
    startDate: v.optional(v.string()),
    targetDate: v.optional(v.string()),
    initialCycle: v.optional(
      v.object({
        name: v.optional(v.string()),
        goal: v.optional(v.string()),
        startDate: v.string(),
        endDate: v.string(),
      }),
    ),
    initialMilestones: v.optional(
      v.array(
        v.object({
          name: v.string(),
          description: v.optional(v.string()),
          targetDate: v.optional(v.string()),
        }),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const { organizationId, ...input } = args;
    const serviceCtx = await requireUserContext(ctx, organizationId);
    return await createProjectDomain(ctx, serviceCtx, input);
  },
});

export const update = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
    name: v.optional(v.string()),
    description: v.optional(v.string()),
    status: v.optional(projectStatusValidator),
    visibility: v.optional(projectVisibilityValidator),
    leadId: v.optional(v.union(v.id('profiles'), v.null())),
    health: v.optional(projectHealthValidator),
    startDate: v.optional(v.union(v.string(), v.null())),
    targetDate: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args) => {
    const { organizationId, ...input } = args;
    const serviceCtx = await requireUserContext(ctx, organizationId);
    return await updateProjectDomain(ctx, serviceCtx, input);
  },
});

export const archive = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await archiveProjectDomain(ctx, serviceCtx, args.projectId);
  },
});

export const remove = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
    confirmKey: v.string(),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await deleteProjectDomain(ctx, serviceCtx, {
      projectId: args.projectId,
      confirmKey: args.confirmKey,
    });
  },
});

export const listMilestones = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
    status: v.optional(milestoneStatusValidator),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await listMilestonesDomain(ctx, serviceCtx, {
      projectId: args.projectId,
      ...(args.status ? { status: args.status } : {}),
    });
  },
});

export const createMilestone = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
    name: v.string(),
    description: v.optional(v.string()),
    targetDate: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { organizationId, ...input } = args;
    const serviceCtx = await requireUserContext(ctx, organizationId);
    return await createMilestoneDomain(ctx, serviceCtx, input);
  },
});

export const updateMilestone = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    milestoneId: v.id('milestones'),
    name: v.optional(v.string()),
    description: v.optional(v.string()),
    targetDate: v.optional(v.union(v.string(), v.null())),
    status: v.optional(milestoneStatusValidator),
  },
  handler: async (ctx, args) => {
    const { organizationId, ...input } = args;
    const serviceCtx = await requireUserContext(ctx, organizationId);
    return await updateMilestoneDomain(ctx, serviceCtx, input);
  },
});

export const deleteMilestone = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    milestoneId: v.id('milestones'),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await deleteMilestoneDomain(ctx, serviceCtx, { milestoneId: args.milestoneId });
  },
});

export const getMilestoneReleaseReadiness = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
    milestoneId: v.id('milestones'),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await getMilestoneReleaseReadinessDomain(ctx, serviceCtx, {
      milestoneId: args.milestoneId,
    });
  },
});

export const publishMilestoneChangelog = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    milestoneId: v.id('milestones'),
    title: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await publishMilestoneChangelogDomain(ctx, serviceCtx, {
      milestoneId: args.milestoneId,
      ...(args.title ? { title: args.title } : {}),
    });
  },
});

export const listCycles = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
    status: v.optional(cycleStatusValidator),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await listCyclesDomain(ctx, serviceCtx, {
      projectId: args.projectId,
      ...(args.status ? { status: args.status } : {}),
    });
  },
});

export const createCycle = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
    name: v.optional(v.string()),
    goal: v.optional(v.string()),
    startDate: v.string(),
    endDate: v.string(),
    status: v.optional(cycleStatusValidator),
  },
  handler: async (ctx, args) => {
    const { organizationId, ...input } = args;
    const serviceCtx = await requireUserContext(ctx, organizationId);
    return await createCycleDomain(ctx, serviceCtx, input);
  },
});

export const updateCycle = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    cycleId: v.id('cycles'),
    name: v.optional(v.string()),
    goal: v.optional(v.string()),
    startDate: v.optional(v.string()),
    endDate: v.optional(v.string()),
    status: v.optional(cycleStatusValidator),
  },
  handler: async (ctx, args) => {
    const { organizationId, ...input } = args;
    const serviceCtx = await requireUserContext(ctx, organizationId);
    return await updateCycleDomain(ctx, serviceCtx, input);
  },
});

export const completeCycle = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    cycleId: v.id('cycles'),
    carryOverToCycleId: v.optional(v.id('cycles')),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await completeCycleDomain(ctx, serviceCtx, {
      cycleId: args.cycleId,
      ...(args.carryOverToCycleId ? { carryOverToCycleId: args.carryOverToCycleId } : {}),
    });
  },
});

export const deleteCycle = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    cycleId: v.id('cycles'),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await deleteCycleDomain(ctx, serviceCtx, { cycleId: args.cycleId });
  },
});

export const listMembers = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await listProjectMembersDomain(ctx, serviceCtx, args.projectId);
  },
});

export const addMember = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
    targetUserId: v.id('users'),
    role: projectRoleValidator,
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await addProjectMemberDomain(ctx, serviceCtx, {
      projectId: args.projectId,
      targetUserId: args.targetUserId,
      role: args.role,
    });
  },
});

export const updateMemberRole = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
    targetUserId: v.id('users'),
    newRole: projectRoleValidator,
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await updateProjectMemberRoleDomain(ctx, serviceCtx, {
      projectId: args.projectId,
      targetUserId: args.targetUserId,
      newRole: args.newRole,
    });
  },
});

export const removeMember = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
    targetUserId: v.id('users'),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await removeProjectMemberDomain(ctx, serviceCtx, {
      projectId: args.projectId,
      targetUserId: args.targetUserId,
    });
  },
});

export const listUpdates = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await listProjectUpdatesDomain(ctx, serviceCtx, {
      projectId: args.projectId,
      ...(args.limit !== undefined ? { limit: args.limit } : {}),
    });
  },
});

export const postUpdate = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
    health: projectHealthValidator,
    summary: v.string(),
    riskNote: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { organizationId, ...input } = args;
    const serviceCtx = await requireUserContext(ctx, organizationId);
    return await postProjectUpdateDomain(ctx, serviceCtx, input);
  },
});

export const updateGoals = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
    goals: v.array(projectGoalValidator),
  },
  handler: async (ctx, args) => {
    const { organizationId, ...input } = args;
    const serviceCtx = await requireUserContext(ctx, organizationId);
    return await updateProjectGoalsDomain(ctx, serviceCtx, input);
  },
});

export const closeProject = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
    generateRetrospective: v.optional(v.boolean()),
    lessonsLearned: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { organizationId, ...input } = args;
    const serviceCtx = await requireUserContext(ctx, organizationId);
    return await closeProjectDomain(ctx, serviceCtx, input);
  },
});
