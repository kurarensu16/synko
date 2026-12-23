import {
  SECURITY_LIMITS,
  addTaskCommentInputSchema,
  createProjectInputSchema,
  createTaskInputSchema,
  cycleStatusSchema,
  documentTypeSchema,
  entityIdSchema,
  isoDateSchema,
  listTasksInputSchema,
  milestoneStatusSchema,
  projectStatusSchema,
  taskPrioritySchema,
  taskStatusSchema,
  updateTaskInputSchema,
  upsertDocumentInputSchema,
} from '@synko/shared';
import { z } from 'zod';
import { internal } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import type { ActionCtx } from '../_generated/server';
import { isAppError } from '../lib/errors';
import type { ServiceContext } from '../lib/permissions';

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export const MCP_TOOL_DEFINITIONS: McpToolDefinition[] = [
  {
    name: 'list_projects',
    description: 'List accessible projects in the authenticated workspace with task status counts.',
    inputSchema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['planning', 'active', 'on_hold', 'completed', 'archived'],
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_project_brief',
    description:
      'Retrieve a complete project snapshot in one call: metadata, task status counts, blocker count, docs index, connected repos, and latest 10 activity events.',
    inputSchema: {
      type: 'object',
      required: ['project_id'],
      properties: {
        project_id: { type: 'string', description: 'Convex project ID' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'create_project',
    description: 'Create a new project in the active workspace (requires admin or owner role).',
    inputSchema: {
      type: 'object',
      required: ['name'],
      properties: {
        name: { type: 'string', minLength: 1, maxLength: 120 },
        key: { type: 'string', pattern: '^[A-Z][A-Z0-9]{1,9}$' },
        description: { type: 'string', maxLength: 10000 },
        status: { type: 'string', enum: ['planning', 'active', 'on_hold'] },
        start_date: { type: 'string', description: 'YYYY-MM-DD' },
        target_date: { type: 'string', description: 'YYYY-MM-DD' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'list_tasks',
    description:
      'List, filter, and full-text search tasks in a project (supports overdue_only and unassigned_only).',
    inputSchema: {
      type: 'object',
      required: ['project_id'],
      properties: {
        project_id: { type: 'string' },
        status: {
          type: 'array',
          items: {
            type: 'string',
            enum: ['draft', 'backlog', 'todo', 'in_progress', 'in_review', 'done', 'cancelled'],
          },
        },
        priority: {
          type: 'array',
          items: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] },
        },
        task_type: {
          type: 'array',
          items: { type: 'string', enum: ['feature', 'bug', 'chore', 'security'] },
        },
        assignee_id: { type: 'string' },
        milestone_id: { type: 'string' },
        cycle_id: { type: 'string' },
        label: { type: 'string', maxLength: 32, description: 'Filter by label name (case-insensitive)' },
        search: { type: 'string', maxLength: 200 },
        include_drafts: { type: 'boolean', description: 'Include unapproved Agent Drafts' },
        overdue_only: { type: 'boolean' },
        unassigned_only: { type: 'boolean' },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_task_context',
    description:
      'Retrieve full task context in one call: task fields, labels, subtasks, dependencies/blockers, linked spec documents, comments, linked GitHub PRs and commits, and recent activity. Sections requiring missing scopes are redacted. Accepts Convex task ID or key (e.g. PO-42).',
    inputSchema: {
      type: 'object',
      required: ['task_ref'],
      properties: {
        task_ref: { type: 'string', description: 'Task Convex ID or key like PO-42' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'create_task',
    description:
      'Create a new task in an authorized project. Pass idempotency_key to prevent duplicates when retrying.',
    inputSchema: {
      type: 'object',
      required: ['project_id', 'title'],
      properties: {
        project_id: { type: 'string' },
        title: { type: 'string', minLength: 1, maxLength: 200 },
        description: { type: 'string', maxLength: 20000 },
        status: { type: 'string', enum: ['draft', 'backlog', 'todo', 'in_progress', 'in_review'] },
        priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] },
        task_type: { type: 'string', enum: ['feature', 'bug', 'chore', 'security'] },
        checklist: {
          type: 'array',
          maxItems: 20,
          items: {
            type: 'object',
            required: ['id', 'text', 'done'],
            properties: {
              id: { type: 'string', maxLength: 64 },
              text: { type: 'string', maxLength: 200 },
              done: { type: 'boolean' },
              kind: { type: 'string', enum: ['acceptance', 'security'] },
            },
          },
          description: 'Optional acceptance/security checklist items (agents cannot sign off security items)',
        },
        assignee_id: { type: 'string' },
        parent_task_id: { type: 'string' },
        milestone_id: { type: 'string' },
        cycle_id: { type: 'string' },
        draft_note: { type: 'string', maxLength: 1000, description: 'Optional rationale when proposing an Agent Draft' },
        start_date: { type: 'string', description: 'YYYY-MM-DD' },
        due_date: { type: 'string', description: 'YYYY-MM-DD' },
        labels: {
          type: 'array',
          items: { type: 'string', minLength: 1, maxLength: 32 },
          maxItems: 10,
          description: 'Optional label names (created automatically if missing)',
        },
        idempotency_key: { type: 'string', maxLength: 128 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'update_task',
    description:
      'Update fields on an existing task (title, description, status, priority, assignee, dates). Accepts task ID or key (e.g. PO-42).',
    inputSchema: {
      type: 'object',
      required: ['task_ref'],
      properties: {
        task_ref: { type: 'string' },
        title: { type: 'string', minLength: 1, maxLength: 200 },
        description: { type: 'string', maxLength: 20000 },
        status: {
          type: 'string',
          enum: ['backlog', 'todo', 'in_progress', 'in_review', 'done', 'cancelled'],
        },
        priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] },
        task_type: { type: 'string', enum: ['feature', 'bug', 'chore', 'security'] },
        checklist: {
          type: 'array',
          maxItems: 20,
          items: {
            type: 'object',
            required: ['id', 'text', 'done'],
            properties: {
              id: { type: 'string', maxLength: 64 },
              text: { type: 'string', maxLength: 200 },
              done: { type: 'boolean' },
              kind: { type: 'string', enum: ['acceptance', 'security'] },
            },
          },
        },
        assignee_id: { type: ['string', 'null'] },
        milestone_id: { type: ['string', 'null'] },
        cycle_id: { type: ['string', 'null'] },
        start_date: { type: ['string', 'null'] },
        due_date: { type: ['string', 'null'] },
        labels: {
          type: 'array',
          items: { type: 'string', minLength: 1, maxLength: 32 },
          maxItems: 10,
          description: 'Replace task labels with this list of label names',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'manage_task_dependency',
    description:
      'Add or remove a blocking dependency (task_ref depends on depends_on_task_ref). Rejects self-dependencies and circular chains.',
    inputSchema: {
      type: 'object',
      required: ['action', 'task_ref', 'depends_on_task_ref'],
      properties: {
        action: { type: 'string', enum: ['add', 'remove'] },
        task_ref: { type: 'string' },
        depends_on_task_ref: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_project_blockers',
    description:
      'List all non-completed tasks in a project that are blocked by at least one unfinished prerequisite task.',
    inputSchema: {
      type: 'object',
      required: ['project_id'],
      properties: {
        project_id: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'get_project_report',
    description:
      'Generate a structured progress and health report for a project, including active cycle, milestones, pending Agent Drafts, and optional cycle/milestone/date filters.',
    inputSchema: {
      type: 'object',
      required: ['project_id'],
      properties: {
        project_id: { type: 'string' },
        cycle_id: { type: 'string' },
        milestone_id: { type: 'string' },
        start_date: { type: 'string', description: 'YYYY-MM-DD' },
        end_date: { type: 'string', description: 'YYYY-MM-DD' },
        activity_limit: { type: 'integer', minimum: 1, maximum: 50 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'list_milestones',
    description: 'List release milestones for a project with task completion metrics.',
    inputSchema: {
      type: 'object',
      required: ['project_id'],
      properties: {
        project_id: { type: 'string' },
        status: { type: 'string', enum: ['open', 'completed'] },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'list_cycles',
    description: 'List sprints/cycles for a project (active, upcoming, completed) with task progress.',
    inputSchema: {
      type: 'object',
      required: ['project_id'],
      properties: {
        project_id: { type: 'string' },
        status: { type: 'string', enum: ['upcoming', 'active', 'completed'] },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'search_documents',
    description:
      'List or full-text search project documentation (requirements, technical specs, architecture notes).',
    inputSchema: {
      type: 'object',
      required: ['project_id'],
      properties: {
        project_id: { type: 'string' },
        query: { type: 'string', minLength: 1, maxLength: 200 },
        document_type: {
          type: 'string',
          enum: ['requirement', 'technical_spec', 'architecture', 'meeting_notes', 'general'],
        },
        limit: { type: 'integer', minimum: 1, maximum: 50 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'read_document',
    description:
      'Retrieve the full Markdown content and version metadata of a project document by document_id or (project_id + slug).',
    inputSchema: {
      type: 'object',
      properties: {
        document_id: { type: 'string' },
        project_id: { type: 'string' },
        slug: { type: 'string' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'upsert_document',
    description:
      'Create a new Markdown document or update an existing document by document_id. Every update increments current_version and snapshots documentVersions.',
    inputSchema: {
      type: 'object',
      required: ['project_id', 'title', 'content'],
      properties: {
        project_id: { type: 'string' },
        document_id: { type: 'string', description: 'Omit to create; include to update' },
        title: { type: 'string', minLength: 1, maxLength: 200 },
        content: { type: 'string', maxLength: 200000 },
        document_type: {
          type: 'string',
          enum: ['requirement', 'technical_spec', 'architecture', 'meeting_notes', 'general'],
        },
        change_summary: { type: 'string', maxLength: 500 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'link_github_pr',
    description:
      'Link a synced GitHub pull request (from a repository connected to the task project) to a Synko task.',
    inputSchema: {
      type: 'object',
      required: ['task_ref'],
      properties: {
        task_ref: { type: 'string', description: 'Task ID or key like PO-42' },
        pull_request_id: { type: 'string' },
        repository_full_name: { type: 'string', description: 'e.g. acme/synko' },
        pr_number: { type: 'integer', minimum: 1 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'bulk_create_tasks',
    description:
      'Atomically create up to 50 tasks in one call with optional subtasks (parent_ref), within-batch dependencies (depends_on_refs), and per-task idempotency_key.',
    inputSchema: {
      type: 'object',
      required: ['project_id', 'tasks'],
      properties: {
        project_id: { type: 'string' },
        tasks: {
          type: 'array',
          minItems: 1,
          maxItems: 50,
          items: {
            type: 'object',
            required: ['title'],
            properties: {
              ref: { type: 'string', description: 'Optional local ID referenced by parent_ref / depends_on_refs' },
              parent_ref: { type: 'string' },
              depends_on_refs: { type: 'array', items: { type: 'string' } },
              title: { type: 'string', minLength: 1, maxLength: 200 },
              description: { type: 'string', maxLength: 20000 },
              status: {
                type: 'string',
                enum: ['draft', 'backlog', 'todo', 'in_progress', 'in_review', 'done', 'cancelled'],
              },
              priority: { type: 'string', enum: ['low', 'medium', 'high', 'urgent'] },
              start_date: { type: 'string', description: 'YYYY-MM-DD' },
              due_date: { type: 'string', description: 'YYYY-MM-DD' },
              idempotency_key: { type: 'string', maxLength: 128 },
            },
            additionalProperties: false,
          },
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'link_task_document',
    description:
      'Link or unlink a technical spec / requirement document to a Synko task so get_task_context returns the spec automatically.',
    inputSchema: {
      type: 'object',
      required: ['action', 'task_ref', 'document_id'],
      properties: {
        action: { type: 'string', enum: ['add', 'remove'] },
        task_ref: { type: 'string', description: 'Task ID or key like PO-42' },
        document_id: { type: 'string', description: 'Document Convex ID' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'add_task_comment',
    description:
      'Post a Markdown comment or agent handoff note onto a task without overwriting its description. Accepts task ID or key (e.g. PO-42).',
    inputSchema: {
      type: 'object',
      required: ['task_ref', 'body'],
      properties: {
        task_ref: { type: 'string', description: 'Task ID or key like PO-42' },
        body: { type: 'string', minLength: 1, maxLength: 10000, description: 'Markdown comment body' },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'post_project_update',
    description:
      'Post a timestamped project health check-in (on_track | at_risk | off_track) with summary and optional risk note. Requires projects:write scope.',
    inputSchema: {
      type: 'object',
      required: ['project_id', 'health', 'summary'],
      properties: {
        project_id: { type: 'string', description: 'Synko project ID' },
        health: { type: 'string', enum: ['on_track', 'at_risk', 'off_track'] },
        summary: { type: 'string', minLength: 1, maxLength: 2000 },
        risk_note: { type: 'string', maxLength: 1000 },
      },
      additionalProperties: false,
    },
  },
];

const listProjectsArgs = z.object({ status: projectStatusSchema.optional() });
const projectIdArgs = z.object({ project_id: entityIdSchema });
const taskRefArgs = z.object({ task_ref: z.string().trim().min(1).max(64) });
const manageDepArgs = z.object({
  action: z.enum(['add', 'remove']),
  task_ref: z.string().trim().min(1).max(64),
  depends_on_task_ref: z.string().trim().min(1).max(64),
});
const reportArgs = z.object({
  project_id: entityIdSchema,
  cycle_id: entityIdSchema.optional(),
  milestone_id: entityIdSchema.optional(),
  start_date: isoDateSchema.optional(),
  end_date: isoDateSchema.optional(),
  activity_limit: z.number().int().min(1).max(50).optional(),
});
const listMilestonesArgs = z.object({
  project_id: entityIdSchema,
  status: milestoneStatusSchema.optional(),
});
const listCyclesArgs = z.object({
  project_id: entityIdSchema,
  status: cycleStatusSchema.optional(),
});
const searchDocumentsArgs = z.object({
  project_id: entityIdSchema,
  query: z.string().trim().min(1).max(200).optional(),
  document_type: documentTypeSchema.optional(),
  limit: z.number().int().min(1).max(50).optional(),
});
const readDocumentArgs = z
  .object({
    document_id: entityIdSchema.optional(),
    project_id: entityIdSchema.optional(),
    slug: z.string().trim().min(1).max(128).optional(),
  })
  .refine((val) => Boolean(val.document_id || (val.project_id && val.slug)), {
    message: 'Provide either document_id or both project_id and slug.',
  });
const linkGithubPrArgs = z
  .object({
    task_ref: z.string().trim().min(1).max(64),
    pull_request_id: entityIdSchema.optional(),
    repository_full_name: z.string().trim().min(1).max(200).optional(),
    pr_number: z.number().int().positive().optional(),
  })
  .refine((val) => Boolean(val.pull_request_id || (val.repository_full_name && val.pr_number)), {
    message: 'Provide either pull_request_id or both repository_full_name and pr_number.',
  });
const linkTaskDocumentArgs = z.object({
  action: z.enum(['add', 'remove']),
  task_ref: z.string().trim().min(1).max(64),
  document_id: entityIdSchema,
});
const postProjectUpdateArgs = z.object({
  project_id: entityIdSchema,
  health: z.enum(['on_track', 'at_risk', 'off_track']),
  summary: z.string().trim().min(1).max(2000),
  risk_note: z.string().trim().max(1000).optional(),
});
const bulkCreateTasksArgs = z.object({
  project_id: entityIdSchema,
  tasks: z
    .array(
      z.object({
        ref: z.string().trim().min(1).max(64).optional(),
        parent_ref: z.string().trim().min(1).max(64).optional(),
        depends_on_refs: z.array(z.string().trim().min(1).max(64)).optional(),
        title: z.string().trim().min(1).max(SECURITY_LIMITS.MAX_TASK_TITLE_LENGTH),
        description: z.string().max(SECURITY_LIMITS.MAX_TASK_DESCRIPTION_LENGTH).optional(),
        status: taskStatusSchema.optional(),
        priority: taskPrioritySchema.optional(),
        start_date: isoDateSchema.optional(),
        due_date: isoDateSchema.optional(),
        idempotency_key: z.string().min(1).max(128).optional(),
      }),
    )
    .min(1)
    .max(SECURITY_LIMITS.MAX_MCP_BULK_CREATE_TASKS),
});

function formatSuccess(data: unknown) {
  return {
    content: [{ type: 'text', text: JSON.stringify({ ok: true, data }) }],
    isError: false,
  };
}

function formatError(code: string, message: string, details?: unknown) {
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify({
          ok: false,
          error: { code, message, ...(details ? { details } : {}) },
        }),
      },
    ],
    isError: true,
  };
}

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

export async function callMcpTool(
  ctx: ActionCtx,
  serviceCtx: ServiceContext,
  toolName: string,
  rawArgs: unknown,
) {
  const sCtx = serializeServiceCtx(serviceCtx);
  const argsObj = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};

  try {
    switch (toolName) {
      case 'list_projects': {
        const parsed = listProjectsArgs.parse(argsObj);
        const projects = await ctx.runQuery(internal.domain.projects.listProjectsInternal, {
          serviceCtx: sCtx,
          ...(parsed.status ? { status: parsed.status } : {}),
        });
        return formatSuccess({ projects });
      }

      case 'get_project_brief': {
        const parsed = projectIdArgs.parse(argsObj);
        const brief = await ctx.runQuery(internal.domain.reporting.getProjectBriefInternal, {
          serviceCtx: sCtx,
          projectId: parsed.project_id as Id<'projects'>,
        });
        return formatSuccess(brief);
      }

      case 'create_project': {
        const parsed = createProjectInputSchema.parse(argsObj);
        const project = await ctx.runMutation(internal.domain.projects.createProjectInternal, {
          serviceCtx: sCtx,
          name: parsed.name,
          ...(parsed.key ? { key: parsed.key } : {}),
          description: parsed.description,
          status: parsed.status,
          ...(parsed.start_date ? { startDate: parsed.start_date } : {}),
          ...(parsed.target_date ? { targetDate: parsed.target_date } : {}),
        });
        return formatSuccess({ project });
      }

      case 'list_tasks': {
        const parsed = listTasksInputSchema.parse(argsObj);
        const result = await ctx.runQuery(internal.domain.tasks.listTasksInternal, {
          serviceCtx: sCtx,
          projectId: parsed.project_id as Id<'projects'>,
          ...(parsed.status ? { status: parsed.status } : {}),
          ...(parsed.priority ? { priority: parsed.priority } : {}),
          ...(parsed.task_type ? { taskType: parsed.task_type } : {}),
          ...(parsed.assignee_id ? { assigneeId: parsed.assignee_id as Id<'profiles'> } : {}),
          ...(parsed.milestone_id ? { milestoneId: parsed.milestone_id as Id<'milestones'> } : {}),
          ...(parsed.cycle_id ? { cycleId: parsed.cycle_id as Id<'cycles'> } : {}),
          ...(parsed.label ? { label: parsed.label } : {}),
          ...(parsed.search ? { search: parsed.search } : {}),
          ...(parsed.include_drafts !== undefined ? { includeDrafts: parsed.include_drafts } : {}),
          overdueOnly: parsed.overdue_only,
          unassignedOnly: parsed.unassigned_only,
          limit: parsed.limit,
        });
        return formatSuccess(result);
      }

      case 'get_task_context': {
        const parsed = taskRefArgs.parse(argsObj);
        const context = await ctx.runQuery(internal.domain.tasks.getTaskContextInternal, {
          serviceCtx: sCtx,
          taskRef: parsed.task_ref,
        });
        return formatSuccess(context);
      }

      case 'create_task': {
        const parsed = createTaskInputSchema.parse(argsObj);
        const result = await ctx.runMutation(internal.domain.tasks.createTaskInternal, {
          serviceCtx: sCtx,
          projectId: parsed.project_id as Id<'projects'>,
          title: parsed.title,
          description: parsed.description,
          status: parsed.status,
          priority: parsed.priority,
          ...(parsed.task_type ? { taskType: parsed.task_type } : {}),
          ...(parsed.checklist ? { checklist: parsed.checklist } : {}),
          ...(parsed.assignee_id ? { assigneeId: parsed.assignee_id as Id<'profiles'> } : {}),
          ...(parsed.parent_task_id ? { parentTaskId: parsed.parent_task_id as Id<'tasks'> } : {}),
          ...(parsed.milestone_id ? { milestoneId: parsed.milestone_id as Id<'milestones'> } : {}),
          ...(parsed.cycle_id ? { cycleId: parsed.cycle_id as Id<'cycles'> } : {}),
          ...(parsed.draft_note ? { draftNote: parsed.draft_note } : {}),
          ...(parsed.start_date ? { startDate: parsed.start_date } : {}),
          ...(parsed.due_date ? { dueDate: parsed.due_date } : {}),
          ...(parsed.labels ? { labels: parsed.labels } : {}),
          ...(parsed.idempotency_key ? { idempotencyKey: parsed.idempotency_key } : {}),
        });
        return formatSuccess(result);
      }

      case 'update_task': {
        const parsed = updateTaskInputSchema.parse(argsObj);
        const task = await ctx.runMutation(internal.domain.tasks.updateTaskInternal, {
          serviceCtx: sCtx,
          taskRef: parsed.task_ref,
          ...(parsed.title !== undefined ? { title: parsed.title } : {}),
          ...(parsed.description !== undefined ? { description: parsed.description } : {}),
          ...(parsed.status !== undefined ? { status: parsed.status } : {}),
          ...(parsed.priority !== undefined ? { priority: parsed.priority } : {}),
          ...(parsed.task_type !== undefined ? { taskType: parsed.task_type } : {}),
          ...(parsed.checklist !== undefined ? { checklist: parsed.checklist } : {}),
          ...(parsed.assignee_id !== undefined
            ? { assigneeId: parsed.assignee_id as Id<'profiles'> | null }
            : {}),
          ...(parsed.milestone_id !== undefined
            ? { milestoneId: parsed.milestone_id as Id<'milestones'> | null }
            : {}),
          ...(parsed.cycle_id !== undefined
            ? { cycleId: parsed.cycle_id as Id<'cycles'> | null }
            : {}),
          ...(parsed.start_date !== undefined ? { startDate: parsed.start_date } : {}),
          ...(parsed.due_date !== undefined ? { dueDate: parsed.due_date } : {}),
          ...(parsed.labels !== undefined ? { labels: parsed.labels } : {}),
        });
        return formatSuccess({ task });
      }

      case 'manage_task_dependency': {
        const parsed = manageDepArgs.parse(argsObj);
        const res = await ctx.runMutation(internal.domain.dependencies.manageDependencyInternal, {
          serviceCtx: sCtx,
          action: parsed.action,
          taskRef: parsed.task_ref,
          dependsOnTaskRef: parsed.depends_on_task_ref,
        });
        return formatSuccess(res);
      }

      case 'get_project_blockers': {
        const parsed = projectIdArgs.parse(argsObj);
        const res = await ctx.runQuery(internal.domain.dependencies.getProjectBlockersInternal, {
          serviceCtx: sCtx,
          projectId: parsed.project_id as Id<'projects'>,
        });
        return formatSuccess(res);
      }

      case 'get_project_report': {
        const parsed = reportArgs.parse(argsObj);
        const report = await ctx.runQuery(internal.domain.reporting.getProjectReportInternal, {
          serviceCtx: sCtx,
          projectId: parsed.project_id as Id<'projects'>,
          ...(parsed.cycle_id ? { cycleId: parsed.cycle_id as Id<'cycles'> } : {}),
          ...(parsed.milestone_id ? { milestoneId: parsed.milestone_id as Id<'milestones'> } : {}),
          ...(parsed.start_date ? { startDate: parsed.start_date } : {}),
          ...(parsed.end_date ? { endDate: parsed.end_date } : {}),
          ...(parsed.activity_limit ? { activityLimit: parsed.activity_limit } : {}),
        });
        return formatSuccess(report);
      }

      case 'list_milestones': {
        const parsed = listMilestonesArgs.parse(argsObj);
        const milestones = await ctx.runQuery(internal.domain.projects.listMilestonesInternal, {
          serviceCtx: sCtx,
          projectId: parsed.project_id as Id<'projects'>,
          ...(parsed.status ? { status: parsed.status } : {}),
        });
        return formatSuccess({ milestones });
      }

      case 'list_cycles': {
        const parsed = listCyclesArgs.parse(argsObj);
        const cycles = await ctx.runQuery(internal.domain.projects.listCyclesInternal, {
          serviceCtx: sCtx,
          projectId: parsed.project_id as Id<'projects'>,
          ...(parsed.status ? { status: parsed.status } : {}),
        });
        return formatSuccess({ cycles });
      }

      case 'search_documents': {
        const parsed = searchDocumentsArgs.parse(argsObj);
        const documents = await ctx.runQuery(internal.domain.documents.searchDocumentsInternal, {
          serviceCtx: sCtx,
          projectId: parsed.project_id as Id<'projects'>,
          ...(parsed.query ? { query: parsed.query } : {}),
          ...(parsed.document_type ? { documentType: parsed.document_type } : {}),
          ...(parsed.limit ? { limit: parsed.limit } : {}),
        });
        return formatSuccess({ documents });
      }

      case 'read_document': {
        const parsed = readDocumentArgs.parse(argsObj);
        const document = await ctx.runQuery(internal.domain.documents.getDocumentInternal, {
          serviceCtx: sCtx,
          ...(parsed.document_id ? { documentId: parsed.document_id as Id<'documents'> } : {}),
          ...(parsed.project_id ? { projectId: parsed.project_id as Id<'projects'> } : {}),
          ...(parsed.slug ? { slug: parsed.slug } : {}),
        });
        return formatSuccess({ document });
      }

      case 'upsert_document': {
        const parsed = upsertDocumentInputSchema.parse(argsObj);
        const res = await ctx.runMutation(internal.domain.documents.upsertDocumentInternal, {
          serviceCtx: sCtx,
          projectId: parsed.project_id as Id<'projects'>,
          ...(parsed.document_id ? { documentId: parsed.document_id as Id<'documents'> } : {}),
          title: parsed.title,
          content: parsed.content,
          documentType: parsed.document_type,
          changeSummary: parsed.change_summary,
        });
        return formatSuccess(res);
      }

      case 'link_github_pr': {
        const parsed = linkGithubPrArgs.parse(argsObj);
        const res = await ctx.runMutation(internal.domain.github.linkPullRequestInternal, {
          serviceCtx: sCtx,
          taskRef: parsed.task_ref,
          ...(parsed.pull_request_id
            ? { pullRequestId: parsed.pull_request_id as Id<'githubPullRequests'> }
            : {}),
          ...(parsed.repository_full_name
            ? { repositoryFullName: parsed.repository_full_name }
            : {}),
          ...(parsed.pr_number !== undefined ? { prNumber: parsed.pr_number } : {}),
        });
        return formatSuccess(res);
      }

      case 'bulk_create_tasks': {
        const parsed = bulkCreateTasksArgs.parse(argsObj);
        const res = await ctx.runMutation(internal.domain.tasks.bulkCreateTasksInternal, {
          serviceCtx: sCtx,
          projectId: parsed.project_id as Id<'projects'>,
          sourceFormat: 'mcp',
          tasks: parsed.tasks.map((t) => ({
            ...(t.ref ? { ref: t.ref } : {}),
            ...(t.parent_ref ? { parentRef: t.parent_ref } : {}),
            ...(t.depends_on_refs ? { dependsOnRefs: t.depends_on_refs } : {}),
            title: t.title,
            ...(t.description !== undefined ? { description: t.description } : {}),
            ...(t.status ? { status: t.status } : {}),
            ...(t.priority ? { priority: t.priority } : {}),
            ...(t.start_date ? { startDate: t.start_date } : {}),
            ...(t.due_date ? { dueDate: t.due_date } : {}),
            ...(t.idempotency_key ? { idempotencyKey: t.idempotency_key } : {}),
          })),
        });
        return formatSuccess(res);
      }

      case 'link_task_document': {
        const parsed = linkTaskDocumentArgs.parse(argsObj);
        const res = await ctx.runMutation(internal.domain.documents.linkTaskDocumentInternal, {
          serviceCtx: sCtx,
          action: parsed.action,
          taskRef: parsed.task_ref,
          documentId: parsed.document_id as Id<'documents'>,
        });
        return formatSuccess(res);
      }

      case 'add_task_comment': {
        const parsed = addTaskCommentInputSchema.parse(argsObj);
        const res = await ctx.runMutation(internal.domain.tasks.addTaskCommentInternal, {
          serviceCtx: sCtx,
          taskRef: parsed.task_ref,
          body: parsed.body,
        });
        return formatSuccess(res);
      }

      case 'post_project_update': {
        const parsed = postProjectUpdateArgs.parse(argsObj);
        const res = await ctx.runMutation(internal.domain.projects.postProjectUpdateInternal, {
          serviceCtx: sCtx,
          projectId: parsed.project_id as Id<'projects'>,
          health: parsed.health,
          summary: parsed.summary,
          ...(parsed.risk_note ? { riskNote: parsed.risk_note } : {}),
        });
        return formatSuccess(res);
      }

      default:
        return formatError('NOT_FOUND', `Unknown MCP tool '${toolName}'.`);
    }
  } catch (err) {
    if (err instanceof z.ZodError) {
      return formatError('VALIDATION_ERROR', 'Invalid tool arguments.', {
        issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    if (isAppError(err)) {
      return formatError(err.data.code, err.data.message, err.data.details);
    }
    return formatError('INTERNAL_ERROR', 'An unexpected error occurred while executing the tool.');
  }
}
