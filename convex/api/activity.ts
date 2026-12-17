import { v } from 'convex/values';
import { mutation, query } from '../_generated/server';
import {
  listProjectActivityDomain,
  listProjectActivityPageDomain,
  listWorkspaceActivityDomain,
  listWorkspaceActivityPageDomain,
} from '../domain/activity';
import {
  listInboxDomain,
  markAllNotificationsReadDomain,
  markNotificationReadDomain,
} from '../domain/notifications';
import { requireUserContext } from '../lib/context';
import { actorTypeValidator } from '../lib/validators';

export const listWorkspace = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
    actorType: v.optional(actorTypeValidator),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await listWorkspaceActivityDomain(ctx, serviceCtx, {
      actorType: args.actorType,
      limit: args.limit,
    });
  },
});

export const listByProject = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
    actorType: v.optional(actorTypeValidator),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await listProjectActivityDomain(ctx, serviceCtx, {
      projectId: args.projectId,
      actorType: args.actorType,
      limit: args.limit,
    });
  },
});

export const listWorkspacePage = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
    actorType: v.optional(actorTypeValidator),
    cursor: v.union(v.string(), v.null()),
    numItems: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await listWorkspaceActivityPageDomain(ctx, serviceCtx, {
      actorType: args.actorType,
      cursor: args.cursor,
      numItems: args.numItems,
    });
  },
});

export const listByProjectPage = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
    actorType: v.optional(actorTypeValidator),
    cursor: v.union(v.string(), v.null()),
    numItems: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await listProjectActivityPageDomain(ctx, serviceCtx, {
      projectId: args.projectId,
      actorType: args.actorType,
      cursor: args.cursor,
      numItems: args.numItems,
    });
  },
});

export const listInbox = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
    unreadOnly: v.optional(v.boolean()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await listInboxDomain(ctx, serviceCtx, {
      ...(args.unreadOnly !== undefined ? { unreadOnly: args.unreadOnly } : {}),
      ...(args.limit !== undefined ? { limit: args.limit } : {}),
    });
  },
});

export const markNotificationRead = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    notificationId: v.id('notifications'),
    read: v.boolean(),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await markNotificationReadDomain(ctx, serviceCtx, {
      notificationId: args.notificationId,
      read: args.read,
    });
  },
});

export const markAllNotificationsRead = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await markAllNotificationsReadDomain(ctx, serviceCtx);
  },
});
