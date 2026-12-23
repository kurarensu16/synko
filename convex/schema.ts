import { defineSchema, defineTable } from 'convex/server';
import { v } from 'convex/values';
import {
  actorTypeValidator,
  cycleStatusValidator,
  documentApprovalStatusValidator,
  documentTypeValidator,
  githubLinkSourceValidator,
  inviteRoleValidator,
  mcpTokenScopeValidator,
  milestoneStatusValidator,
  notificationTypeValidator,
  orgRoleValidator,
  prStateValidator,
  projectGoalValidator,
  projectHealthValidator,
  projectRoleValidator,
  projectStatusValidator,
  projectVisibilityValidator,
  taskChecklistItemValidator,
  taskPriorityValidator,
  taskStatusValidator,
  taskTypeValidator,
  webhookDeliveryStatusValidator,
} from './lib/validators';

export default defineSchema({
  users: defineTable({
    email: v.optional(v.string()),
    name: v.optional(v.string()),
    image: v.optional(v.string()),
  }).index('by_email', ['email']),

  profiles: defineTable({
    userId: v.id('users'),
    email: v.string(),
    displayName: v.string(),
    avatarUrl: v.optional(v.string()),
    notificationPrefs: v.optional(
      v.object({
        taskAssigned: v.boolean(),
        taskCommented: v.boolean(),
        draftProposed: v.boolean(),
        prMerged: v.boolean(),
      }),
    ),
    updatedAt: v.number(),
  })
    .index('by_user', ['userId'])
    .index('by_email', ['email']),

  organizations: defineTable({
    name: v.string(),
    slug: v.string(),
    createdBy: v.id('profiles'),
    updatedAt: v.number(),
  }).index('by_slug', ['slug']),

  organizationMembers: defineTable({
    organizationId: v.id('organizations'),
    profileId: v.id('profiles'),
    userId: v.id('users'),
    role: orgRoleValidator,
    joinedAt: v.number(),
  })
    .index('by_org_user', ['organizationId', 'userId'])
    .index('by_user', ['userId'])
    .index('by_org', ['organizationId']),

  organizationInvites: defineTable({
    organizationId: v.id('organizations'),
    role: inviteRoleValidator,
    projectId: v.optional(v.id('projects')),
    projectRole: v.optional(projectRoleValidator),
    email: v.optional(v.string()),
    tokenPrefix: v.string(),
    tokenHash: v.string(),
    createdBy: v.id('profiles'),
    expiresAt: v.number(),
    revokedAt: v.optional(v.number()),
    acceptedBy: v.optional(v.id('profiles')),
    acceptedAt: v.optional(v.number()),
  })
    .index('by_token_hash', ['tokenHash'])
    .index('by_org', ['organizationId']),

  notifications: defineTable({
    organizationId: v.id('organizations'),
    projectId: v.optional(v.id('projects')),
    recipientProfileId: v.id('profiles'),
    type: notificationTypeValidator,
    actorType: actorTypeValidator,
    actorLabel: v.optional(v.string()),
    entityType: v.string(),
    entityId: v.string(),
    taskKey: v.optional(v.string()),
    title: v.string(),
    body: v.string(),
    readAt: v.optional(v.number()),
  })
    .index('by_recipient_org', ['recipientProfileId', 'organizationId'])
    .index('by_recipient_unread', ['recipientProfileId', 'organizationId', 'readAt']),

  projects: defineTable({
    organizationId: v.id('organizations'),
    key: v.string(),
    name: v.string(),
    slug: v.string(),
    description: v.string(),
    status: projectStatusValidator,
    visibility: v.optional(projectVisibilityValidator),
    leadId: v.optional(v.id('profiles')),
    health: v.optional(projectHealthValidator),
    goals: v.optional(v.array(projectGoalValidator)),
    closedAt: v.optional(v.number()),
    retrospectiveDocId: v.optional(v.id('documents')),
    nextTaskNumber: v.number(),
    startDate: v.optional(v.string()),
    targetDate: v.optional(v.string()),
    createdBy: v.id('profiles'),
    updatedAt: v.number(),
  })
    .index('by_org_status', ['organizationId', 'status'])
    .index('by_org_key', ['organizationId', 'key'])
    .index('by_org_slug', ['organizationId', 'slug']),

  projectStatusUpdates: defineTable({
    organizationId: v.id('organizations'),
    projectId: v.id('projects'),
    health: projectHealthValidator,
    summary: v.string(),
    riskNote: v.optional(v.string()),
    authorProfileId: v.id('profiles'),
    actorType: actorTypeValidator,
    mcpTokenId: v.optional(v.id('mcpTokens')),
  })
    .index('by_project', ['projectId'])
    .index('by_org', ['organizationId']),

  projectMembers: defineTable({
    organizationId: v.id('organizations'),
    projectId: v.id('projects'),
    profileId: v.id('profiles'),
    userId: v.id('users'),
    role: projectRoleValidator,
    joinedAt: v.number(),
  })
    .index('by_project_user', ['projectId', 'userId'])
    .index('by_project', ['projectId'])
    .index('by_org_user', ['organizationId', 'userId']),

  tasks: defineTable({
    organizationId: v.id('organizations'),
    projectId: v.id('projects'),
    number: v.number(),
    key: v.string(),
    parentTaskId: v.optional(v.id('tasks')),
    title: v.string(),
    description: v.string(),
    searchText: v.string(),
    status: taskStatusValidator,
    priority: taskPriorityValidator,
    taskType: v.optional(taskTypeValidator),
    checklist: v.optional(v.array(taskChecklistItemValidator)),
    assigneeId: v.optional(v.id('profiles')),
    reporterId: v.id('profiles'),
    milestoneId: v.optional(v.id('milestones')),
    cycleId: v.optional(v.id('cycles')),
    draftNote: v.optional(v.string()),
    draftSource: v.optional(actorTypeValidator),
    draftTokenName: v.optional(v.string()),
    startDate: v.optional(v.string()),
    dueDate: v.optional(v.string()),
    position: v.number(),
    idempotencyKey: v.optional(v.string()),
    completedAt: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index('by_project_status_pos', ['projectId', 'status', 'position'])
    .index('by_project_number', ['projectId', 'number'])
    .index('by_org_key', ['organizationId', 'key'])
    .index('by_org_assignee', ['organizationId', 'assigneeId'])
    .index('by_project_parent', ['projectId', 'parentTaskId'])
    .index('by_milestone', ['milestoneId'])
    .index('by_cycle', ['cycleId'])
    .index('by_project_idempotency', ['projectId', 'idempotencyKey'])
    .index('by_project_updated', ['projectId', 'updatedAt'])
    .searchIndex('search_tasks', {
      searchField: 'searchText',
      filterFields: ['projectId', 'status', 'priority'],
    }),

  taskDependencies: defineTable({
    organizationId: v.id('organizations'),
    projectId: v.id('projects'),
    taskId: v.id('tasks'),
    dependsOnTaskId: v.id('tasks'),
    createdBy: v.id('profiles'),
  })
    .index('by_task', ['taskId'])
    .index('by_depends_on', ['dependsOnTaskId'])
    .index('by_pair', ['taskId', 'dependsOnTaskId'])
    .index('by_project', ['projectId']),

  documents: defineTable({
    organizationId: v.id('organizations'),
    projectId: v.id('projects'),
    title: v.string(),
    slug: v.string(),
    content: v.string(),
    searchText: v.string(),
    documentType: documentTypeValidator,
    approvalStatus: v.optional(documentApprovalStatusValidator),
    approvedBy: v.optional(v.id('profiles')),
    approvedAt: v.optional(v.number()),
    currentVersion: v.number(),
    createdBy: v.id('profiles'),
    updatedBy: v.id('profiles'),
    updatedAt: v.number(),
  })
    .index('by_project_slug', ['projectId', 'slug'])
    .index('by_project_type', ['projectId', 'documentType'])
    .index('by_project_updated', ['projectId', 'updatedAt'])
    .searchIndex('search_documents', {
      searchField: 'searchText',
      filterFields: ['projectId', 'documentType'],
    }),

  documentVersions: defineTable({
    organizationId: v.id('organizations'),
    documentId: v.id('documents'),
    versionNumber: v.number(),
    title: v.string(),
    content: v.string(),
    changeSummary: v.string(),
    actorType: actorTypeValidator,
    createdBy: v.optional(v.id('profiles')),
  }).index('by_document_version', ['documentId', 'versionNumber']),

  taskDocumentLinks: defineTable({
    organizationId: v.id('organizations'),
    projectId: v.id('projects'),
    taskId: v.id('tasks'),
    documentId: v.id('documents'),
    createdBy: v.id('profiles'),
  })
    .index('by_task', ['taskId'])
    .index('by_document', ['documentId'])
    .index('by_pair', ['taskId', 'documentId']),

  taskComments: defineTable({
    organizationId: v.id('organizations'),
    projectId: v.id('projects'),
    taskId: v.id('tasks'),
    body: v.string(),
    actorType: actorTypeValidator,
    authorProfileId: v.optional(v.id('profiles')),
    mcpTokenId: v.optional(v.id('mcpTokens')),
    updatedAt: v.number(),
  })
    .index('by_task', ['taskId'])
    .index('by_project', ['projectId']),

  labels: defineTable({
    organizationId: v.id('organizations'),
    projectId: v.optional(v.id('projects')),
    name: v.string(),
    nameLower: v.string(),
    color: v.string(),
    createdBy: v.id('profiles'),
  })
    .index('by_org', ['organizationId'])
    .index('by_org_name_lower', ['organizationId', 'nameLower'])
    .index('by_project', ['projectId']),

  milestones: defineTable({
    organizationId: v.id('organizations'),
    projectId: v.id('projects'),
    name: v.string(),
    description: v.string(),
    targetDate: v.optional(v.string()),
    status: milestoneStatusValidator,
    createdBy: v.id('profiles'),
    updatedAt: v.number(),
  })
    .index('by_project', ['projectId'])
    .index('by_project_status', ['projectId', 'status']),

  cycles: defineTable({
    organizationId: v.id('organizations'),
    projectId: v.id('projects'),
    number: v.number(),
    name: v.string(),
    goal: v.string(),
    startDate: v.string(),
    endDate: v.string(),
    status: cycleStatusValidator,
    createdBy: v.id('profiles'),
    updatedAt: v.number(),
  })
    .index('by_project', ['projectId'])
    .index('by_project_status', ['projectId', 'status']),

  taskLabels: defineTable({
    organizationId: v.id('organizations'),
    projectId: v.id('projects'),
    taskId: v.id('tasks'),
    labelId: v.id('labels'),
    createdBy: v.id('profiles'),
  })
    .index('by_task', ['taskId'])
    .index('by_label', ['labelId'])
    .index('by_pair', ['taskId', 'labelId'])
    .index('by_project', ['projectId']),

  githubInstallations: defineTable({
    organizationId: v.id('organizations'),
    installationId: v.number(),
    accountLogin: v.string(),
    accountType: v.string(),
    installedBy: v.id('profiles'),
    updatedAt: v.number(),
  })
    .index('by_installation_id', ['installationId'])
    .index('by_org', ['organizationId']),

  githubRepositories: defineTable({
    organizationId: v.id('organizations'),
    projectId: v.id('projects'),
    installationDocId: v.id('githubInstallations'),
    githubRepoId: v.number(),
    fullName: v.string(),
    defaultBranch: v.string(),
    htmlUrl: v.string(),
    isActive: v.boolean(),
    lastSyncedAt: v.optional(v.number()),
  })
    .index('by_project', ['projectId'])
    .index('by_project_repo', ['projectId', 'githubRepoId'])
    .index('by_github_repo_active', ['githubRepoId', 'isActive'])
    .index('by_org_fullname', ['organizationId', 'fullName'])
    .index('by_installation', ['installationDocId']),

  githubPullRequests: defineTable({
    organizationId: v.id('organizations'),
    projectId: v.id('projects'),
    repositoryId: v.id('githubRepositories'),
    githubPrId: v.number(),
    number: v.number(),
    title: v.string(),
    state: prStateValidator,
    draft: v.boolean(),
    headBranch: v.string(),
    baseBranch: v.string(),
    htmlUrl: v.string(),
    authorLogin: v.string(),
    mergedAt: v.optional(v.number()),
    closedAt: v.optional(v.number()),
    updatedAt: v.number(),
  })
    .index('by_repo_number', ['repositoryId', 'number'])
    .index('by_project_state', ['projectId', 'state', 'updatedAt'])
    .index('by_repo_state', ['repositoryId', 'state', 'updatedAt']),

  githubCommits: defineTable({
    organizationId: v.id('organizations'),
    projectId: v.id('projects'),
    repositoryId: v.id('githubRepositories'),
    sha: v.string(),
    branch: v.string(),
    message: v.string(),
    authorName: v.string(),
    authorLogin: v.optional(v.string()),
    htmlUrl: v.string(),
    committedAt: v.number(),
  })
    .index('by_repo_sha', ['repositoryId', 'sha'])
    .index('by_project_committed', ['projectId', 'committedAt'])
    .index('by_repo_committed', ['repositoryId', 'committedAt']),

  taskGithubLinks: defineTable({
    organizationId: v.id('organizations'),
    projectId: v.id('projects'),
    taskId: v.id('tasks'),
    pullRequestId: v.optional(v.id('githubPullRequests')),
    commitId: v.optional(v.id('githubCommits')),
    linkSource: githubLinkSourceValidator,
    createdBy: v.optional(v.id('profiles')),
  })
    .index('by_task', ['taskId'])
    .index('by_task_pr', ['taskId', 'pullRequestId'])
    .index('by_task_commit', ['taskId', 'commitId'])
    .index('by_pr', ['pullRequestId']),

  githubWebhookDeliveries: defineTable({
    deliveryId: v.string(),
    eventName: v.string(),
    installationId: v.optional(v.number()),
    status: webhookDeliveryStatusValidator,
    errorMessage: v.optional(v.string()),
    processedAt: v.optional(v.number()),
  }).index('by_delivery_id', ['deliveryId']),

  mcpTokens: defineTable({
    organizationId: v.id('organizations'),
    userId: v.id('users'),
    profileId: v.id('profiles'),
    name: v.string(),
    tokenPrefix: v.string(),
    tokenHash: v.string(),
    scopes: v.array(mcpTokenScopeValidator),
    projectIds: v.optional(v.array(v.id('projects'))),
    expiresAt: v.optional(v.number()),
    lastUsedAt: v.optional(v.number()),
    revokedAt: v.optional(v.number()),
  })
    .index('by_token_hash', ['tokenHash'])
    .index('by_org', ['organizationId'])
    .index('by_org_user', ['organizationId', 'userId']),

  activityLogs: defineTable({
    organizationId: v.id('organizations'),
    projectId: v.optional(v.id('projects')),
    actorType: actorTypeValidator,
    actorProfileId: v.optional(v.id('profiles')),
    mcpTokenId: v.optional(v.id('mcpTokens')),
    action: v.string(),
    entityType: v.string(),
    entityId: v.string(),
    metadata: v.any(),
  })
    .index('by_org', ['organizationId'])
    .index('by_project', ['projectId'])
    .index('by_org_actor', ['organizationId', 'actorType'])
    .index('by_project_actor', ['projectId', 'actorType'])
    .index('by_entity', ['entityType', 'entityId']),
});
