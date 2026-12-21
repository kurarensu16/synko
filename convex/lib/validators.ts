import { v } from 'convex/values';

export const orgRoleValidator = v.union(
  v.literal('owner'),
  v.literal('admin'),
  v.literal('member'),
  v.literal('viewer'),
);

export const projectStatusValidator = v.union(
  v.literal('planning'),
  v.literal('active'),
  v.literal('on_hold'),
  v.literal('completed'),
  v.literal('archived'),
);

export const projectVisibilityValidator = v.union(
  v.literal('private'),
  v.literal('workspace'),
);

export const projectRoleValidator = v.union(
  v.literal('admin'),
  v.literal('member'),
  v.literal('viewer'),
);

export const projectHealthValidator = v.union(
  v.literal('on_track'),
  v.literal('at_risk'),
  v.literal('off_track'),
);

export const projectTemplateValidator = v.union(
  v.literal('blank'),
  v.literal('software_feature'),
  v.literal('school_group'),
);

export const projectGoalValidator = v.object({
  id: v.string(),
  title: v.string(),
  done: v.boolean(),
});

export const taskStatusValidator = v.union(
  v.literal('draft'),
  v.literal('backlog'),
  v.literal('todo'),
  v.literal('in_progress'),
  v.literal('in_review'),
  v.literal('done'),
  v.literal('cancelled'),
);

export const milestoneStatusValidator = v.union(
  v.literal('open'),
  v.literal('completed'),
);

export const cycleStatusValidator = v.union(
  v.literal('upcoming'),
  v.literal('active'),
  v.literal('completed'),
);

export const taskPriorityValidator = v.union(
  v.literal('low'),
  v.literal('medium'),
  v.literal('high'),
  v.literal('urgent'),
);

export const taskTypeValidator = v.union(
  v.literal('feature'),
  v.literal('bug'),
  v.literal('chore'),
  v.literal('security'),
);

export const taskChecklistKindValidator = v.union(
  v.literal('acceptance'),
  v.literal('security'),
);

export const taskChecklistItemValidator = v.object({
  id: v.string(),
  text: v.string(),
  done: v.boolean(),
  kind: v.optional(taskChecklistKindValidator),
});

export const documentTypeValidator = v.union(
  v.literal('requirement'),
  v.literal('technical_spec'),
  v.literal('architecture'),
  v.literal('meeting_notes'),
  v.literal('general'),
);

export const documentApprovalStatusValidator = v.union(
  v.literal('draft'),
  v.literal('in_review'),
  v.literal('approved'),
);

export const actorTypeValidator = v.union(
  v.literal('user'),
  v.literal('agent'),
  v.literal('system'),
);

export const prStateValidator = v.union(
  v.literal('open'),
  v.literal('closed'),
  v.literal('merged'),
);

export const githubLinkSourceValidator = v.union(
  v.literal('manual'),
  v.literal('auto_detected'),
);

export const mcpTokenScopeValidator = v.union(
  v.literal('projects:read'),
  v.literal('projects:write'),
  v.literal('tasks:read'),
  v.literal('tasks:draft'),
  v.literal('tasks:write'),
  v.literal('documents:read'),
  v.literal('documents:write'),
  v.literal('github:read'),
  v.literal('github:write'),
);

export const webhookDeliveryStatusValidator = v.union(
  v.literal('received'),
  v.literal('processed'),
  v.literal('ignored'),
  v.literal('failed'),
);

export const notificationTypeValidator = v.union(
  v.literal('task_assigned'),
  v.literal('task_commented'),
  v.literal('draft_proposed'),
  v.literal('pr_merged'),
);

export const inviteRoleValidator = v.union(
  v.literal('admin'),
  v.literal('member'),
  v.literal('viewer'),
);

export const serviceCtxValidator = v.object({
  userId: v.id('users'),
  profileId: v.id('profiles'),
  organizationId: v.id('organizations'),
  role: orgRoleValidator,
  actorType: actorTypeValidator,
  mcpTokenId: v.optional(v.id('mcpTokens')),
  tokenScopes: v.optional(v.array(mcpTokenScopeValidator)),
  allowedProjectIds: v.optional(v.union(v.array(v.id('projects')), v.null())),
  projectRoles: v.optional(v.record(v.string(), orgRoleValidator)),
});

