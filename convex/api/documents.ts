import { v } from 'convex/values';
import { mutation, query } from '../_generated/server';
import {
  deleteDocumentDomain,
  getDocumentDomain,
  getDocumentVersionDomain,
  linkTaskDocumentDomain,
  listDocumentVersionsDomain,
  restoreDocumentVersionDomain,
  searchDocumentsDomain,
  setDocumentApprovalDomain,
  upsertDocumentDomain,
} from '../domain/documents';
import { requireUserContext } from '../lib/context';
import { documentApprovalStatusValidator, documentTypeValidator } from '../lib/validators';

export const list = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
    query: v.optional(v.string()),
    documentType: v.optional(documentTypeValidator),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { organizationId, ...input } = args;
    const serviceCtx = await requireUserContext(ctx, organizationId);
    return await searchDocumentsDomain(ctx, serviceCtx, input);
  },
});

export const get = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
    documentId: v.optional(v.id('documents')),
    projectId: v.optional(v.id('projects')),
    slug: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { organizationId, ...input } = args;
    const serviceCtx = await requireUserContext(ctx, organizationId);
    return await getDocumentDomain(ctx, serviceCtx, input);
  },
});

export const upsert = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
    documentId: v.optional(v.id('documents')),
    title: v.string(),
    content: v.string(),
    documentType: v.optional(documentTypeValidator),
    changeSummary: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { organizationId, ...input } = args;
    const serviceCtx = await requireUserContext(ctx, organizationId);
    return await upsertDocumentDomain(ctx, serviceCtx, input);
  },
});

export const remove = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    documentId: v.id('documents'),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await deleteDocumentDomain(ctx, serviceCtx, args.documentId);
  },
});

export const listVersions = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
    documentId: v.id('documents'),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await listDocumentVersionsDomain(ctx, serviceCtx, args.documentId);
  },
});

export const getVersion = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
    documentId: v.id('documents'),
    versionNumber: v.number(),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await getDocumentVersionDomain(ctx, serviceCtx, {
      documentId: args.documentId,
      versionNumber: args.versionNumber,
    });
  },
});

export const restoreVersion = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    documentId: v.id('documents'),
    versionNumber: v.number(),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await restoreDocumentVersionDomain(ctx, serviceCtx, {
      documentId: args.documentId,
      versionNumber: args.versionNumber,
    });
  },
});

export const linkTask = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    action: v.union(v.literal('add'), v.literal('remove')),
    taskRef: v.string(),
    documentId: v.id('documents'),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await linkTaskDocumentDomain(ctx, serviceCtx, {
      action: args.action,
      taskRef: args.taskRef,
      documentId: args.documentId,
    });
  },
});

export const setApproval = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    documentId: v.id('documents'),
    approvalStatus: documentApprovalStatusValidator,
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await setDocumentApprovalDomain(ctx, serviceCtx, {
      documentId: args.documentId,
      approvalStatus: args.approvalStatus,
    });
  },
});
