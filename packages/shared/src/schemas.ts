import { z } from 'zod';
import {
  CYCLE_STATUSES,
  DOCUMENT_APPROVAL_STATUSES,
  DOCUMENT_TYPES,
  MCP_TOKEN_SCOPES,
  MILESTONE_STATUSES,
  ORG_ROLES,
  PROJECT_STATUSES,
  SECURITY_LIMITS,
  TASK_CHECKLIST_KINDS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  TASK_TYPES,
} from './constants.js';

export const entityIdSchema = z.string().min(1).max(64);
export const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');

export const orgRoleSchema = z.enum(ORG_ROLES);
export const projectStatusSchema = z.enum(PROJECT_STATUSES);
export const taskStatusSchema = z.enum(TASK_STATUSES);
export const taskPrioritySchema = z.enum(TASK_PRIORITIES);
export const taskTypeSchema = z.enum(TASK_TYPES);
export const taskChecklistKindSchema = z.enum(TASK_CHECKLIST_KINDS);
export const taskChecklistItemSchema = z.object({
  id: z.string().trim().min(1).max(64),
  text: z.string().trim().min(1).max(SECURITY_LIMITS.MAX_CHECKLIST_ITEM_LENGTH),
  done: z.boolean(),
  kind: taskChecklistKindSchema.optional(),
});
export const milestoneStatusSchema = z.enum(MILESTONE_STATUSES);
export const cycleStatusSchema = z.enum(CYCLE_STATUSES);
export const documentTypeSchema = z.enum(DOCUMENT_TYPES);
export const documentApprovalStatusSchema = z.enum(DOCUMENT_APPROVAL_STATUSES);
export const mcpTokenScopeSchema = z.enum(MCP_TOKEN_SCOPES);

export const projectKeySchema = z
  .string()
  .regex(/^[A-Z][A-Z0-9]{1,9}$/, 'Project key must be 2-10 uppercase alphanumeric chars starting with a letter');

export const createProjectInputSchema = z.object({
  name: z.string().trim().min(1).max(SECURITY_LIMITS.MAX_PROJECT_NAME_LENGTH),
  key: projectKeySchema.optional(),
  description: z.string().max(SECURITY_LIMITS.MAX_PROJECT_DESCRIPTION_LENGTH).default(''),
  status: z.enum(['planning', 'active', 'on_hold']).default('active'),
  start_date: isoDateSchema.optional(),
  target_date: isoDateSchema.optional(),
});

export const labelNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(SECURITY_LIMITS.MAX_LABEL_NAME_LENGTH);

export const createTaskInputSchema = z.object({
  project_id: entityIdSchema,
  title: z.string().trim().min(1).max(SECURITY_LIMITS.MAX_TASK_TITLE_LENGTH),
  description: z.string().max(SECURITY_LIMITS.MAX_TASK_DESCRIPTION_LENGTH).default(''),
  status: z.enum(['draft', 'backlog', 'todo', 'in_progress', 'in_review']).default('todo'),
  priority: taskPrioritySchema.default('medium'),
  task_type: taskTypeSchema.optional(),
  checklist: z.array(taskChecklistItemSchema).max(SECURITY_LIMITS.MAX_TASK_CHECKLIST_ITEMS).optional(),
  assignee_id: entityIdSchema.optional(),
  parent_task_id: entityIdSchema.optional(),
  milestone_id: entityIdSchema.optional(),
  cycle_id: entityIdSchema.optional(),
  start_date: isoDateSchema.optional(),
  due_date: isoDateSchema.optional(),
  draft_note: z.string().trim().max(SECURITY_LIMITS.MAX_DRAFT_NOTE_LENGTH).optional(),
  labels: z.array(labelNameSchema).max(SECURITY_LIMITS.MAX_LABELS_PER_TASK).optional(),
  idempotency_key: z.string().min(1).max(128).optional(),
});

export const updateTaskInputSchema = z.object({
  task_ref: z.string().trim().min(1).max(64),
  title: z.string().trim().min(1).max(SECURITY_LIMITS.MAX_TASK_TITLE_LENGTH).optional(),
  description: z.string().max(SECURITY_LIMITS.MAX_TASK_DESCRIPTION_LENGTH).optional(),
  status: taskStatusSchema.optional(),
  priority: taskPrioritySchema.optional(),
  task_type: taskTypeSchema.optional(),
  checklist: z.array(taskChecklistItemSchema).max(SECURITY_LIMITS.MAX_TASK_CHECKLIST_ITEMS).optional(),
  assignee_id: entityIdSchema.nullable().optional(),
  milestone_id: entityIdSchema.nullable().optional(),
  cycle_id: entityIdSchema.nullable().optional(),
  start_date: isoDateSchema.nullable().optional(),
  due_date: isoDateSchema.nullable().optional(),
  labels: z.array(labelNameSchema).max(SECURITY_LIMITS.MAX_LABELS_PER_TASK).optional(),
});

export const listTasksInputSchema = z.object({
  project_id: entityIdSchema,
  status: z.array(taskStatusSchema).optional(),
  priority: z.array(taskPrioritySchema).optional(),
  task_type: z.array(taskTypeSchema).optional(),
  assignee_id: entityIdSchema.optional(),
  milestone_id: entityIdSchema.optional(),
  cycle_id: entityIdSchema.optional(),
  label: labelNameSchema.optional(),
  search: z.string().trim().min(1).max(200).optional(),
  include_drafts: z.boolean().optional(),
  overdue_only: z.boolean().default(false),
  unassigned_only: z.boolean().default(false),
  limit: z.number().int().min(1).max(SECURITY_LIMITS.MAX_PAGE_LIMIT).default(50),
  cursor: z.string().optional(),
});

export const addTaskCommentInputSchema = z.object({
  task_ref: z.string().trim().min(1).max(64),
  body: z.string().trim().min(1).max(SECURITY_LIMITS.MAX_COMMENT_BODY_LENGTH),
});

export const upsertDocumentInputSchema = z.object({
  project_id: entityIdSchema,
  document_id: entityIdSchema.optional(),
  title: z.string().trim().min(1).max(SECURITY_LIMITS.MAX_DOCUMENT_TITLE_LENGTH),
  content: z.string().max(SECURITY_LIMITS.MAX_DOCUMENT_CONTENT_LENGTH),
  document_type: documentTypeSchema.default('general'),
  change_summary: z.string().max(500).default('Updated document'),
});

export const createMcpTokenInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
  scopes: z.array(mcpTokenScopeSchema).min(1),
  project_ids: z.array(entityIdSchema).min(1).optional(),
  expires_at: z.number().int().positive().optional(),
});
