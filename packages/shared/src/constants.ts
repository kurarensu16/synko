export const ORG_ROLES = ['owner', 'admin', 'member', 'viewer'] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

export const PROJECT_VISIBILITIES = ['private', 'workspace'] as const;
export type ProjectVisibility = (typeof PROJECT_VISIBILITIES)[number];

export const PROJECT_ROLES = ['admin', 'member', 'viewer'] as const;
export type ProjectRole = (typeof PROJECT_ROLES)[number];

export const PROJECT_HEALTH_STATUSES = ['on_track', 'at_risk', 'off_track'] as const;
export type ProjectHealth = (typeof PROJECT_HEALTH_STATUSES)[number];

export const PROJECT_TEMPLATES = ['blank', 'software_feature', 'school_group'] as const;
export type ProjectTemplate = (typeof PROJECT_TEMPLATES)[number];

export const PROJECT_STATUSES = [
  'planning',
  'active',
  'on_hold',
  'completed',
  'archived',
] as const;
export type ProjectStatus = (typeof PROJECT_STATUSES)[number];

export const TASK_STATUSES = [
  'draft',
  'backlog',
  'todo',
  'in_progress',
  'in_review',
  'done',
  'cancelled',
] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const MILESTONE_STATUSES = ['open', 'completed'] as const;
export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number];

export const CYCLE_STATUSES = ['upcoming', 'active', 'completed'] as const;
export type CycleStatus = (typeof CYCLE_STATUSES)[number];

export const TASK_PRIORITIES = ['low', 'medium', 'high', 'urgent'] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

export const TASK_TYPES = ['feature', 'bug', 'chore', 'security'] as const;
export type TaskType = (typeof TASK_TYPES)[number];

export const TASK_CHECKLIST_KINDS = ['acceptance', 'security'] as const;
export type TaskChecklistKind = (typeof TASK_CHECKLIST_KINDS)[number];

export const DOCUMENT_TYPES = [
  'requirement',
  'technical_spec',
  'architecture',
  'meeting_notes',
  'general',
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];

export const DOCUMENT_APPROVAL_STATUSES = ['draft', 'in_review', 'approved'] as const;
export type DocumentApprovalStatus = (typeof DOCUMENT_APPROVAL_STATUSES)[number];

export const ACTOR_TYPES = ['user', 'agent', 'system'] as const;
export type ActorType = (typeof ACTOR_TYPES)[number];

export const PR_STATES = ['open', 'closed', 'merged'] as const;
export type PrState = (typeof PR_STATES)[number];

export const GITHUB_LINK_SOURCES = ['manual', 'auto_detected'] as const;
export type GithubLinkSource = (typeof GITHUB_LINK_SOURCES)[number];

export const MCP_TOKEN_SCOPES = [
  'projects:read',
  'projects:write',
  'tasks:read',
  'tasks:draft',
  'tasks:write',
  'documents:read',
  'documents:write',
  'github:read',
  'github:write',
] as const;
export type McpTokenScope = (typeof MCP_TOKEN_SCOPES)[number];

export const LABEL_COLOR_PALETTE = [
  '#64748B', // slate
  '#3B82F6', // blue
  '#14B8A6', // teal
  '#10B981', // emerald
  '#F59E0B', // amber
  '#F97316', // orange
  '#F43F5E', // rose
  '#6366F1', // indigo
] as const;

export const SECURITY_LIMITS = {
  MIN_PASSWORD_LENGTH: 10,
  MAX_ACTIVE_MCP_TOKENS_PER_USER: 20,
  DEFAULT_MCP_TOKEN_EXPIRY_DAYS: 90,
  MCP_RATE_LIMIT_PER_MINUTE: 60,
  MAX_TASK_TITLE_LENGTH: 200,
  MAX_TASK_DESCRIPTION_LENGTH: 20_000,
  MAX_DRAFT_NOTE_LENGTH: 1_000,
  MAX_COMMENT_BODY_LENGTH: 10_000,
  MAX_LABEL_NAME_LENGTH: 32,
  MAX_LABELS_PER_TASK: 10,
  MAX_MILESTONE_NAME_LENGTH: 120,
  MAX_CYCLE_NAME_LENGTH: 120,
  MAX_DOCUMENT_TITLE_LENGTH: 200,
  MAX_DOCUMENT_CONTENT_LENGTH: 200_000,
  MAX_PROJECT_NAME_LENGTH: 120,
  MAX_PROJECT_DESCRIPTION_LENGTH: 10_000,
  MAX_PROJECT_GOALS: 15,
  MAX_GOAL_TITLE_LENGTH: 160,
  MAX_TASK_CHECKLIST_ITEMS: 20,
  MAX_CHECKLIST_ITEM_LENGTH: 200,
  MAX_STATUS_UPDATE_SUMMARY_LENGTH: 2_000,
  MAX_STATUS_UPDATE_RISK_LENGTH: 1_000,
  MAX_PAGE_LIMIT: 100,
  MAX_BULK_IMPORT_TASKS: 100,
  MAX_MCP_BULK_CREATE_TASKS: 50,
  MCP_TOKEN_PREFIX_STRING: 'sy_live_',
  MCP_TOKEN_DISPLAY_PREFIX_LENGTH: 14,
} as const;
