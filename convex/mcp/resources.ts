import { internal } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import type { ActionCtx } from '../_generated/server';
import { appError } from '../lib/errors';
import type { ServiceContext } from '../lib/permissions';

export const MCP_STATIC_RESOURCES = [
  {
    uri: 'synko://projects',
    name: 'Accessible Projects',
    description: 'List of projects accessible in the authenticated workspace with task counts.',
    mimeType: 'application/json',
  },
];

export const MCP_RESOURCE_TEMPLATES = [
  {
    uriTemplate: 'synko://projects/{project_id}',
    name: 'Project Brief',
    description: 'Overview stats, blockers count, docs index, connected repos, and recent activity.',
    mimeType: 'application/json',
  },
  {
    uriTemplate: 'synko://projects/{project_id}/tasks',
    name: 'Project Tasks',
    description: 'Tasks belonging to the specified project (up to 100).',
    mimeType: 'application/json',
  },
  {
    uriTemplate: 'synko://projects/{project_id}/documents',
    name: 'Project Documents Index',
    description: 'Documentation index (id, title, slug, type, version, excerpt) for the project.',
    mimeType: 'application/json',
  },
  {
    uriTemplate: 'synko://projects/{project_id}/activity',
    name: 'Project Activity',
    description: 'Latest 30 human, agent, and GitHub activity events for the project.',
    mimeType: 'application/json',
  },
  {
    uriTemplate: 'synko://tasks/{task_ref}',
    name: 'Task Context',
    description: 'Full task details, dependencies, linked PRs/commits, and recent activity.',
    mimeType: 'application/json',
  },
];

function serializeServiceCtx(ctx: ServiceContext) {
  return {
    userId: ctx.userId,
    profileId: ctx.profileId,
    organizationId: ctx.organizationId,
    role: ctx.role,
    actorType: ctx.actorType,
    ...(ctx.mcpTokenId ? { mcpTokenId: ctx.mcpTokenId } : {}),
    ...(ctx.tokenScopes ? { tokenScopes: [...ctx.tokenScopes] } : {}),
    ...(ctx.allowedProjectIds !== undefined
      ? { allowedProjectIds: ctx.allowedProjectIds ? [...ctx.allowedProjectIds] : null }
      : {}),
    ...(ctx.projectRoles ? { projectRoles: { ...ctx.projectRoles } } : {}),
  };
}

export async function readMcpResource(
  ctx: ActionCtx,
  serviceCtx: ServiceContext,
  uri: string,
) {
  const sCtx = serializeServiceCtx(serviceCtx);

  if (uri === 'synko://projects') {
    const projects = await ctx.runQuery(internal.domain.projects.listProjectsInternal, {
      serviceCtx: sCtx,
    });
    return {
      contents: [
        { uri, mimeType: 'application/json', text: JSON.stringify({ projects }) },
      ],
    };
  }

  const projectBriefMatch = /^synko:\/\/projects\/([^/]+)$/.exec(uri);
  if (projectBriefMatch?.[1]) {
    const brief = await ctx.runQuery(internal.domain.reporting.getProjectBriefInternal, {
      serviceCtx: sCtx,
      projectId: projectBriefMatch[1] as Id<'projects'>,
    });
    return {
      contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(brief) }],
    };
  }

  const projectTasksMatch = /^synko:\/\/projects\/([^/]+)\/tasks$/.exec(uri);
  if (projectTasksMatch?.[1]) {
    const tasks = await ctx.runQuery(internal.domain.tasks.listTasksInternal, {
      serviceCtx: sCtx,
      projectId: projectTasksMatch[1] as Id<'projects'>,
      limit: 100,
    });
    return {
      contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(tasks) }],
    };
  }

  const projectDocsMatch = /^synko:\/\/projects\/([^/]+)\/documents$/.exec(uri);
  if (projectDocsMatch?.[1]) {
    const documents = await ctx.runQuery(internal.domain.documents.searchDocumentsInternal, {
      serviceCtx: sCtx,
      projectId: projectDocsMatch[1] as Id<'projects'>,
      limit: 50,
    });
    return {
      contents: [
        { uri, mimeType: 'application/json', text: JSON.stringify({ documents }) },
      ],
    };
  }

  const projectActivityMatch = /^synko:\/\/projects\/([^/]+)\/activity$/.exec(uri);
  if (projectActivityMatch?.[1]) {
    const activity = await ctx.runQuery(internal.domain.activity.listProjectActivityInternal, {
      serviceCtx: sCtx,
      projectId: projectActivityMatch[1] as Id<'projects'>,
      limit: 30,
    });
    return {
      contents: [
        { uri, mimeType: 'application/json', text: JSON.stringify({ activity }) },
      ],
    };
  }

  const taskMatch = /^synko:\/\/tasks\/([^/]+)$/.exec(uri);
  if (taskMatch?.[1]) {
    const taskContext = await ctx.runQuery(internal.domain.tasks.getTaskContextInternal, {
      serviceCtx: sCtx,
      taskRef: decodeURIComponent(taskMatch[1]),
    });
    return {
      contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(taskContext) }],
    };
  }

  throw appError('NOT_FOUND', `Resource URI '${uri}' not found.`);
}
