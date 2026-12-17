import { v } from 'convex/values';
import { mutation, query } from '../_generated/server';
import {
  addDependencyDomain,
  getProjectBlockersDomain,
  removeDependencyDomain,
} from '../domain/dependencies';
import { requireUserContext } from '../lib/context';

export const listBlockers = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await getProjectBlockersDomain(ctx, serviceCtx, args.projectId);
  },
});

export const add = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    taskRef: v.string(),
    dependsOnTaskRef: v.string(),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await addDependencyDomain(ctx, serviceCtx, {
      taskRef: args.taskRef,
      dependsOnTaskRef: args.dependsOnTaskRef,
    });
  },
});

export const remove = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    taskRef: v.string(),
    dependsOnTaskRef: v.string(),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await removeDependencyDomain(ctx, serviceCtx, {
      taskRef: args.taskRef,
      dependsOnTaskRef: args.dependsOnTaskRef,
    });
  },
});
