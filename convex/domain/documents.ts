import {
  SECURITY_LIMITS,
  slugify,
  type DocumentApprovalStatus,
  type DocumentType,
} from '@synko/shared';
import { v } from 'convex/values';
import type { Doc, Id } from '../_generated/dataModel';
import {
  internalMutation,
  internalQuery,
  type MutationCtx,
  type QueryCtx,
} from '../_generated/server';
import { recordActivity } from '../lib/activity';
import { appError } from '../lib/errors';
import {
  assertOrgOwnership,
  assertPermission,
  assertProjectAccess,
  type ServiceContext,
} from '../lib/permissions';
import { documentTypeValidator, serviceCtxValidator } from '../lib/validators';
import { resolveTaskRef } from './tasks';

function buildDocumentSearchText(title: string, content: string): string {
  return `${title}\n${content}`;
}

function buildExcerpt(content: string, query?: string): string {
  const normalized = content.replace(/\s+/g, ' ').trim();
  if (!normalized) return '';
  if (query && query.trim().length > 0) {
    const idx = normalized.toLowerCase().indexOf(query.trim().toLowerCase());
    if (idx >= 0) {
      const start = Math.max(0, idx - 60);
      const end = Math.min(normalized.length, idx + 140);
      const prefix = start > 0 ? '…' : '';
      const suffix = end < normalized.length ? '…' : '';
      return `${prefix}${normalized.slice(start, end)}${suffix}`;
    }
  }
  return normalized.length > 180 ? `${normalized.slice(0, 180)}…` : normalized;
}

export async function searchDocumentsDomain(
  ctx: QueryCtx,
  serviceCtx: ServiceContext,
  input: {
    projectId: Id<'projects'>;
    query?: string;
    documentType?: DocumentType;
    limit?: number;
  },
) {
  assertPermission(serviceCtx, {
    minRole: 'viewer',
    scope: 'documents:read',
    projectId: input.projectId,
  });
  assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');

  const limit = Math.min(Math.max(input.limit ?? 25, 1), 50);

  let docs: Doc<'documents'>[];
  if (input.query && input.query.trim().length > 0) {
    docs = await ctx.db
      .query('documents')
      .withSearchIndex('search_documents', (q) => {
        const base = q
          .search('searchText', input.query!.trim())
          .eq('projectId', input.projectId);
        return input.documentType ? base.eq('documentType', input.documentType) : base;
      })
      .take(limit);
  } else if (input.documentType) {
    docs = await ctx.db
      .query('documents')
      .withIndex('by_project_type', (q) =>
        q.eq('projectId', input.projectId).eq('documentType', input.documentType!),
      )
      .order('desc')
      .take(limit);
  } else {
    docs = await ctx.db
      .query('documents')
      .withIndex('by_project_updated', (q) => q.eq('projectId', input.projectId))
      .order('desc')
      .take(limit);
  }

  return docs.map((d) => ({
    id: d._id,
    projectId: d.projectId,
    title: d.title,
    slug: d.slug,
    documentType: d.documentType,
    approvalStatus: (d.approvalStatus ?? 'draft') as DocumentApprovalStatus,
    currentVersion: d.currentVersion,
    excerpt: buildExcerpt(d.content, input.query),
    updatedAt: d.updatedAt,
    createdAt: d._creationTime,
  }));
}

export async function getDocumentDomain(
  ctx: QueryCtx,
  serviceCtx: ServiceContext,
  input: {
    documentId?: Id<'documents'>;
    projectId?: Id<'projects'>;
    slug?: string;
  },
) {
  assertPermission(serviceCtx, { minRole: 'viewer', scope: 'documents:read' });

  let doc: Doc<'documents'> | null = null;
  if (input.documentId) {
    doc = await ctx.db.get(input.documentId);
  } else if (input.projectId && input.slug) {
    assertProjectAccess(serviceCtx, input.projectId);
    assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');
    doc = await ctx.db
      .query('documents')
      .withIndex('by_project_slug', (q) =>
        q.eq('projectId', input.projectId!).eq('slug', input.slug!.trim().toLowerCase()),
      )
      .unique();
  } else {
    throw appError(
      'VALIDATION_ERROR',
      'Provide either documentId or both projectId and slug.',
    );
  }

  const owned = assertOrgOwnership(doc, serviceCtx, 'Document');
  assertProjectAccess(serviceCtx, owned.projectId);

  const [createdBy, updatedBy, approvedByProfile, latestVersion, docLinks] = await Promise.all([
    ctx.db.get(owned.createdBy),
    ctx.db.get(owned.updatedBy),
    owned.approvedBy ? ctx.db.get(owned.approvedBy) : Promise.resolve(null),
    ctx.db
      .query('documentVersions')
      .withIndex('by_document_version', (q) =>
        q.eq('documentId', owned._id).eq('versionNumber', owned.currentVersion),
      )
      .unique(),
    ctx.db
      .query('taskDocumentLinks')
      .withIndex('by_document', (q) => q.eq('documentId', owned._id))
      .collect(),
  ]);

  const linkedTasks = (
    await Promise.all(
      docLinks.map(async (link) => {
        const task = await ctx.db.get(link.taskId);
        if (!task) return null;
        return {
          linkId: link._id,
          id: task._id,
          key: task.key,
          title: task.title,
          status: task.status,
          priority: task.priority,
        };
      }),
    )
  ).filter((x): x is NonNullable<typeof x> => x !== null);

  return {
    id: owned._id,
    projectId: owned.projectId,
    title: owned.title,
    slug: owned.slug,
    documentType: owned.documentType,
    approvalStatus: (owned.approvalStatus ?? 'draft') as DocumentApprovalStatus,
    approvedBy: approvedByProfile
      ? { id: approvedByProfile._id, displayName: approvedByProfile.displayName }
      : null,
    approvedAt: owned.approvedAt ?? null,
    currentVersion: owned.currentVersion,
    content: owned.content,
    lastActorType: latestVersion?.actorType ?? 'user',
    linkedTasks,
    createdBy: createdBy ? { id: createdBy._id, displayName: createdBy.displayName } : null,
    updatedBy: updatedBy ? { id: updatedBy._id, displayName: updatedBy.displayName } : null,
    createdAt: owned._creationTime,
    updatedAt: owned.updatedAt,
  };
}

export async function upsertDocumentDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    projectId: Id<'projects'>;
    documentId?: Id<'documents'>;
    title: string;
    content: string;
    documentType?: DocumentType;
    changeSummary?: string;
  },
) {
  assertPermission(serviceCtx, {
    minRole: 'member',
    scope: 'documents:write',
    projectId: input.projectId,
  });
  const project = assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');

  const title = input.title.trim();
  if (!title || title.length > SECURITY_LIMITS.MAX_DOCUMENT_TITLE_LENGTH) {
    throw appError(
      'VALIDATION_ERROR',
      `Document title must be 1-${SECURITY_LIMITS.MAX_DOCUMENT_TITLE_LENGTH} characters.`,
    );
  }

  if (input.content.length > SECURITY_LIMITS.MAX_DOCUMENT_CONTENT_LENGTH) {
    throw appError(
      'VALIDATION_ERROR',
      `Document content exceeds maximum length of ${SECURITY_LIMITS.MAX_DOCUMENT_CONTENT_LENGTH} characters.`,
    );
  }

  const changeSummary = (input.changeSummary ?? (input.documentId ? 'Updated document' : 'Initial version'))
    .trim()
    .slice(0, 500);
  const now = Date.now();

  if (!input.documentId) {
    const baseSlug = slugify(title);
    const existingSlug = await ctx.db
      .query('documents')
      .withIndex('by_project_slug', (q) =>
        q.eq('projectId', project._id).eq('slug', baseSlug),
      )
      .unique();
    const slug = existingSlug ? `${baseSlug}-${Math.random().toString(36).slice(2, 6)}` : baseSlug;
    const documentType = input.documentType ?? 'general';

    const documentId = await ctx.db.insert('documents', {
      organizationId: serviceCtx.organizationId,
      projectId: project._id,
      title,
      slug,
      content: input.content,
      searchText: buildDocumentSearchText(title, input.content),
      documentType,
      approvalStatus: 'draft',
      currentVersion: 1,
      createdBy: serviceCtx.profileId,
      updatedBy: serviceCtx.profileId,
      updatedAt: now,
    });

    await ctx.db.insert('documentVersions', {
      organizationId: serviceCtx.organizationId,
      documentId,
      versionNumber: 1,
      title,
      content: input.content,
      changeSummary,
      actorType: serviceCtx.actorType,
      createdBy: serviceCtx.profileId,
    });

    await recordActivity(ctx, serviceCtx, {
      projectId: project._id,
      action: 'document.created',
      entityType: 'document',
      entityId: documentId,
      metadata: { title, slug, documentType, versionNumber: 1 },
    });

    return {
      created: true,
      document: {
        id: documentId,
        projectId: project._id,
        title,
        slug,
        documentType,
        approvalStatus: 'draft' as DocumentApprovalStatus,
        currentVersion: 1,
        updatedAt: now,
      },
    };
  }

  // Update existing document + append immutable version snapshot
  const existing = assertOrgOwnership(await ctx.db.get(input.documentId), serviceCtx, 'Document');
  if (existing.projectId !== project._id) {
    throw appError('NOT_FOUND', 'Document not found in the specified project.');
  }

  const nextVersion = existing.currentVersion + 1;
  const documentType = input.documentType ?? existing.documentType;
  const contentOrTitleChanged = title !== existing.title || input.content !== existing.content;
  const wasApproved = (existing.approvalStatus ?? 'draft') === 'approved';
  const approvalReset = wasApproved && contentOrTitleChanged;
  const nextApprovalStatus: DocumentApprovalStatus = approvalReset
    ? 'in_review'
    : (existing.approvalStatus ?? 'draft');

  await ctx.db.patch(existing._id, {
    title,
    content: input.content,
    searchText: buildDocumentSearchText(title, input.content),
    documentType,
    ...(approvalReset
      ? {
          approvalStatus: 'in_review',
          approvedBy: undefined,
          approvedAt: undefined,
        }
      : {}),
    currentVersion: nextVersion,
    updatedBy: serviceCtx.profileId,
    updatedAt: now,
  });

  await ctx.db.insert('documentVersions', {
    organizationId: serviceCtx.organizationId,
    documentId: existing._id,
    versionNumber: nextVersion,
    title,
    content: input.content,
    changeSummary,
    actorType: serviceCtx.actorType,
    createdBy: serviceCtx.profileId,
  });

  await recordActivity(ctx, serviceCtx, {
    projectId: existing.projectId,
    action: 'document.updated',
    entityType: 'document',
    entityId: existing._id,
    metadata: {
      title,
      slug: existing.slug,
      fromVersion: existing.currentVersion,
      toVersion: nextVersion,
      changeSummary,
      ...(approvalReset ? { approvalReset: true } : {}),
    },
  });

  return {
    created: false,
    document: {
      id: existing._id,
      projectId: existing.projectId,
      title,
      slug: existing.slug,
      documentType,
      approvalStatus: nextApprovalStatus,
      approvalReset,
      currentVersion: nextVersion,
      updatedAt: now,
    },
  };
}

export async function setDocumentApprovalDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    documentId: Id<'documents'>;
    approvalStatus: DocumentApprovalStatus;
  },
) {
  const doc = assertOrgOwnership(await ctx.db.get(input.documentId), serviceCtx, 'Document');
  assertProjectAccess(serviceCtx, doc.projectId);

  if (input.approvalStatus === 'approved') {
    if (serviceCtx.actorType === 'agent') {
      throw appError(
        'FORBIDDEN',
        'Only human project admins or workspace owners can approve documents.',
      );
    }
    assertPermission(serviceCtx, {
      minRole: 'admin',
      scope: 'documents:write',
      projectId: doc.projectId,
    });
  } else {
    assertPermission(serviceCtx, {
      minRole: 'member',
      scope: 'documents:write',
      projectId: doc.projectId,
    });
  }

  const fromStatus: DocumentApprovalStatus = doc.approvalStatus ?? 'draft';
  const now = Date.now();
  await ctx.db.patch(doc._id, {
    approvalStatus: input.approvalStatus,
    approvedBy: input.approvalStatus === 'approved' ? serviceCtx.profileId : undefined,
    approvedAt: input.approvalStatus === 'approved' ? now : undefined,
    updatedAt: now,
  });

  await recordActivity(ctx, serviceCtx, {
    projectId: doc.projectId,
    action: 'document.approval_updated',
    entityType: 'document',
    entityId: doc._id,
    metadata: {
      title: doc.title,
      slug: doc.slug,
      fromStatus,
      toStatus: input.approvalStatus,
    },
  });

  return {
    documentId: doc._id,
    approvalStatus: input.approvalStatus,
    approvedBy: input.approvalStatus === 'approved' ? serviceCtx.profileId : null,
    approvedAt: input.approvalStatus === 'approved' ? now : null,
  };
}

export async function listDocumentVersionsDomain(
  ctx: QueryCtx,
  serviceCtx: ServiceContext,
  documentId: Id<'documents'>,
) {
  assertPermission(serviceCtx, { minRole: 'viewer', scope: 'documents:read' });
  const doc = assertOrgOwnership(await ctx.db.get(documentId), serviceCtx, 'Document');
  assertProjectAccess(serviceCtx, doc.projectId);

  const versions = await ctx.db
    .query('documentVersions')
    .withIndex('by_document_version', (q) => q.eq('documentId', doc._id))
    .order('desc')
    .collect();

  return await Promise.all(
    versions.map(async (ver) => {
      const author = ver.createdBy ? await ctx.db.get(ver.createdBy) : null;
      return {
        id: ver._id,
        versionNumber: ver.versionNumber,
        title: ver.title,
        changeSummary: ver.changeSummary,
        actorType: ver.actorType,
        createdBy: author ? { id: author._id, displayName: author.displayName } : null,
        createdAt: ver._creationTime,
      };
    }),
  );
}

export async function getDocumentVersionDomain(
  ctx: QueryCtx,
  serviceCtx: ServiceContext,
  input: { documentId: Id<'documents'>; versionNumber: number },
) {
  assertPermission(serviceCtx, { minRole: 'viewer', scope: 'documents:read' });
  const doc = assertOrgOwnership(await ctx.db.get(input.documentId), serviceCtx, 'Document');
  assertProjectAccess(serviceCtx, doc.projectId);

  const version = await ctx.db
    .query('documentVersions')
    .withIndex('by_document_version', (q) =>
      q.eq('documentId', doc._id).eq('versionNumber', input.versionNumber),
    )
    .unique();

  if (!version) {
    throw appError('NOT_FOUND', `Document version v${input.versionNumber} not found.`);
  }

  return {
    id: version._id,
    documentId: doc._id,
    versionNumber: version.versionNumber,
    title: version.title,
    content: version.content,
    changeSummary: version.changeSummary,
    actorType: version.actorType,
    createdAt: version._creationTime,
  };
}

export async function restoreDocumentVersionDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: { documentId: Id<'documents'>; versionNumber: number },
) {
  const doc = assertOrgOwnership(await ctx.db.get(input.documentId), serviceCtx, 'Document');
  assertPermission(serviceCtx, {
    minRole: 'member',
    scope: 'documents:write',
    projectId: doc.projectId,
  });

  const targetVersion = await ctx.db
    .query('documentVersions')
    .withIndex('by_document_version', (q) =>
      q.eq('documentId', doc._id).eq('versionNumber', input.versionNumber),
    )
    .unique();

  if (!targetVersion) {
    throw appError('NOT_FOUND', `Document version v${input.versionNumber} not found.`);
  }

  return await upsertDocumentDomain(ctx, serviceCtx, {
    projectId: doc.projectId,
    documentId: doc._id,
    title: targetVersion.title,
    content: targetVersion.content,
    documentType: doc.documentType,
    changeSummary: `Restored from v${targetVersion.versionNumber}`,
  });
}

export async function deleteDocumentDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  documentId: Id<'documents'>,
) {
  if (serviceCtx.actorType === 'agent') {
    throw appError('FORBIDDEN', 'Document deletion is not permitted for MCP agents.');
  }
  const doc = assertOrgOwnership(await ctx.db.get(documentId), serviceCtx, 'Document');
  assertPermission(serviceCtx, { minRole: 'admin', projectId: doc.projectId });

  const [versions, taskLinks] = await Promise.all([
    ctx.db
      .query('documentVersions')
      .withIndex('by_document_version', (q) => q.eq('documentId', doc._id))
      .collect(),
    ctx.db
      .query('taskDocumentLinks')
      .withIndex('by_document', (q) => q.eq('documentId', doc._id))
      .collect(),
  ]);
  for (const ver of versions) {
    await ctx.db.delete(ver._id);
  }
  for (const link of taskLinks) {
    await ctx.db.delete(link._id);
  }

  await ctx.db.delete(doc._id);
  await recordActivity(ctx, serviceCtx, {
    projectId: doc.projectId,
    action: 'document.deleted',
    entityType: 'document',
    entityId: doc._id,
    metadata: { title: doc.title, slug: doc.slug },
  });

  return { deleted: true, slug: doc.slug };
}

export async function linkTaskDocumentDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    action: 'add' | 'remove';
    taskRef: string;
    documentId: Id<'documents'>;
  },
) {
  const task = await resolveTaskRef(ctx, serviceCtx, input.taskRef);
  assertPermission(serviceCtx, {
    minRole: 'member',
    scope: 'tasks:write',
    projectId: task.projectId,
  });
  const doc = assertOrgOwnership(await ctx.db.get(input.documentId), serviceCtx, 'Document');
  assertProjectAccess(serviceCtx, doc.projectId);

  if (doc.projectId !== task.projectId) {
    throw appError('NOT_FOUND', 'Document not found in this task project.');
  }

  const existing = await ctx.db
    .query('taskDocumentLinks')
    .withIndex('by_pair', (q) => q.eq('taskId', task._id).eq('documentId', doc._id))
    .unique();

  if (input.action === 'add') {
    if (!existing) {
      await ctx.db.insert('taskDocumentLinks', {
        organizationId: serviceCtx.organizationId,
        projectId: task.projectId,
        taskId: task._id,
        documentId: doc._id,
        createdBy: serviceCtx.profileId,
      });

      await recordActivity(ctx, serviceCtx, {
        projectId: task.projectId,
        action: 'task.document_linked',
        entityType: 'task',
        entityId: task._id,
        metadata: {
          taskKey: task.key,
          documentId: doc._id,
          documentTitle: doc.title,
        },
      });
    }
    return {
      action: 'add' as const,
      taskKey: task.key,
      document: { id: doc._id, title: doc.title, slug: doc.slug, currentVersion: doc.currentVersion },
    };
  }

  if (!existing) {
    throw appError('NOT_FOUND', 'Task-document link not found.');
  }

  await ctx.db.delete(existing._id);
  await recordActivity(ctx, serviceCtx, {
    projectId: task.projectId,
    action: 'task.document_unlinked',
    entityType: 'task',
    entityId: task._id,
    metadata: {
      taskKey: task.key,
      documentId: doc._id,
      documentTitle: doc.title,
    },
  });

  return {
    action: 'remove' as const,
    taskKey: task.key,
    document: { id: doc._id, title: doc.title, slug: doc.slug, currentVersion: doc.currentVersion },
  };
}

export const linkTaskDocumentInternal = internalMutation({
  args: {
    serviceCtx: serviceCtxValidator,
    action: v.union(v.literal('add'), v.literal('remove')),
    taskRef: v.string(),
    documentId: v.id('documents'),
  },
  handler: async (ctx, args) => {
    return await linkTaskDocumentDomain(ctx, args.serviceCtx, {
      action: args.action,
      taskRef: args.taskRef,
      documentId: args.documentId,
    });
  },
});

export const searchDocumentsInternal = internalQuery({
  args: {
    serviceCtx: serviceCtxValidator,
    projectId: v.id('projects'),
    query: v.optional(v.string()),
    documentType: v.optional(documentTypeValidator),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { serviceCtx, ...input } = args;
    return await searchDocumentsDomain(ctx, serviceCtx, input);
  },
});

export const getDocumentInternal = internalQuery({
  args: {
    serviceCtx: serviceCtxValidator,
    documentId: v.optional(v.id('documents')),
    projectId: v.optional(v.id('projects')),
    slug: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { serviceCtx, ...input } = args;
    return await getDocumentDomain(ctx, serviceCtx, input);
  },
});

export const upsertDocumentInternal = internalMutation({
  args: {
    serviceCtx: serviceCtxValidator,
    projectId: v.id('projects'),
    documentId: v.optional(v.id('documents')),
    title: v.string(),
    content: v.string(),
    documentType: v.optional(documentTypeValidator),
    changeSummary: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { serviceCtx, ...input } = args;
    return await upsertDocumentDomain(ctx, serviceCtx, input);
  },
});
