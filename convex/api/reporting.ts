import { v } from 'convex/values';
import { query } from '../_generated/server';
import {
  getProjectBriefDomain,
  getProjectReportDomain,
  getProjectWorkloadDomain,
} from '../domain/reporting';
import { requireUserContext } from '../lib/context';

export const getProjectBrief = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await getProjectBriefDomain(ctx, serviceCtx, args.projectId);
  },
});

export const getProjectReport = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
    startDate: v.optional(v.string()),
    endDate: v.optional(v.string()),
    activityLimit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { organizationId, ...input } = args;
    const serviceCtx = await requireUserContext(ctx, organizationId);
    return await getProjectReportDomain(ctx, serviceCtx, input);
  },
});

export const getProjectWorkload = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await getProjectWorkloadDomain(ctx, serviceCtx, args.projectId);
  },
});
