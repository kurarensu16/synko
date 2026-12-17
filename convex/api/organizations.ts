import { v } from 'convex/values';
import { mutation, query } from '../_generated/server';
import {
  acceptInviteDomain,
  createInviteDomain,
  listInvitesDomain,
  previewInviteDomain,
  revokeInviteDomain,
} from '../domain/invites';
import {
  bootstrapMeDomain,
  createOrganizationDomain,
  getMeDomain,
  leaveOrganizationDomain,
  listMembersDomain,
  removeMemberDomain,
  updateMemberRoleDomain,
  updateOrganizationDomain,
  updateProfileDomain,
} from '../domain/organizations';
import { requireUserContext } from '../lib/context';
import { inviteRoleValidator, orgRoleValidator } from '../lib/validators';

export const getMe = query({
  args: {},
  handler: async (ctx) => {
    return await getMeDomain(ctx);
  },
});

export const bootstrapMe = mutation({
  args: {
    displayName: v.optional(v.string()),
    workspaceName: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    return await bootstrapMeDomain(ctx, args);
  },
});

export const updateProfile = mutation({
  args: {
    displayName: v.optional(v.string()),
    notificationPrefs: v.optional(
      v.object({
        taskAssigned: v.boolean(),
        taskCommented: v.boolean(),
        draftProposed: v.boolean(),
        prMerged: v.boolean(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    return await updateProfileDomain(ctx, args);
  },
});

export const create = mutation({
  args: {
    name: v.string(),
  },
  handler: async (ctx, args) => {
    return await createOrganizationDomain(ctx, { name: args.name });
  },
});

export const leave = mutation({
  args: {
    organizationId: v.id('organizations'),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await leaveOrganizationDomain(ctx, serviceCtx);
  },
});

export const update = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    name: v.string(),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await updateOrganizationDomain(ctx, serviceCtx, { name: args.name });
  },
});

export const listMembers = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await listMembersDomain(ctx, serviceCtx);
  },
});

export const updateMemberRole = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    targetUserId: v.id('users'),
    newRole: orgRoleValidator,
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await updateMemberRoleDomain(ctx, serviceCtx, {
      targetUserId: args.targetUserId,
      newRole: args.newRole,
    });
  },
});

export const removeMember = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    targetUserId: v.id('users'),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await removeMemberDomain(ctx, serviceCtx, {
      targetUserId: args.targetUserId,
    });
  },
});

export const createInvite = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    role: inviteRoleValidator,
    projectId: v.optional(v.id('projects')),
    projectRole: v.optional(inviteRoleValidator),
    email: v.optional(v.string()),
    expiresInDays: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await createInviteDomain(ctx, serviceCtx, {
      role: args.role,
      ...(args.projectId !== undefined ? { projectId: args.projectId } : {}),
      ...(args.projectRole !== undefined ? { projectRole: args.projectRole } : {}),
      ...(args.email !== undefined ? { email: args.email } : {}),
      ...(args.expiresInDays !== undefined ? { expiresInDays: args.expiresInDays } : {}),
    });
  },
});

export const listInvites = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.optional(v.id('projects')),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await listInvitesDomain(
      ctx,
      serviceCtx,
      args.projectId ? { projectId: args.projectId } : undefined,
    );
  },
});

export const revokeInvite = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    inviteId: v.id('organizationInvites'),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await revokeInviteDomain(ctx, serviceCtx, { inviteId: args.inviteId });
  },
});

export const previewInvite = query({
  args: {
    rawToken: v.string(),
  },
  handler: async (ctx, args) => {
    return await previewInviteDomain(ctx, args.rawToken);
  },
});

export const acceptInvite = mutation({
  args: {
    rawToken: v.string(),
  },
  handler: async (ctx, args) => {
    return await acceptInviteDomain(ctx, args.rawToken);
  },
});
