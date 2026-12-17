# Synko — Convex Database Schema Specification

> **Database:** Convex Document Database (`convex/schema.ts`)  
> **Auth Tables:** Included via `...authTables` from `@convex-dev/auth/server` (`users`, `authSessions`, `authAccounts`, `authRefreshTokens`, `authVerificationCodes`, `authRateLimits`)  
> **Conventions:** Every table automatically has `_id: Id<"tableName">` and `_creationTime: number`. Application timestamps are stored as UTC epoch milliseconds (`v.number()`). Calendar dates use `YYYY-MM-DD` strings (`v.string()`).

---

## 1. Entity Relationship Diagram

```mermaid
erDiagram
    USERS ||--|| PROFILES : has
    PROFILES ||--o{ ORGANIZATION_MEMBERS : joins
    ORGANIZATIONS ||--o{ ORGANIZATION_MEMBERS : has
    ORGANIZATIONS ||--o{ PROJECTS : owns
    ORGANIZATIONS ||--o{ GITHUB_INSTALLATIONS : connects
    ORGANIZATIONS ||--o{ MCP_TOKENS : scopes
    ORGANIZATIONS ||--o{ ACTIVITY_LOGS : records

    PROJECTS ||--o{ TASKS : contains
    PROJECTS ||--o{ DOCUMENTS : contains
    PROJECTS ||--o{ GITHUB_REPOSITORIES : connects

    TASKS ||--o{ TASKS : subtasks
    TASKS ||--o{ TASK_DEPENDENCIES : blocked_by
    TASKS ||--o{ TASK_GITHUB_LINKS : linked_to
    PROFILES ||--o{ TASKS : assigned_to

    DOCUMENTS ||--o{ DOCUMENT_VERSIONS : versions

    GITHUB_INSTALLATIONS ||--o{ GITHUB_REPOSITORIES : authorizes
    GITHUB_REPOSITORIES ||--o{ GITHUB_PULL_REQUESTS : contains
    GITHUB_REPOSITORIES ||--o{ GITHUB_COMMITS : contains
    GITHUB_PULL_REQUESTS ||--o{ TASK_GITHUB_LINKS : referenced_by
    GITHUB_COMMITS ||--o{ TASK_GITHUB_LINKS : referenced_by
```

---

## 2. Reusable Convex Union Validators

Defined in `convex/lib/validators.ts` and mirrored as Zod enums in `packages/shared`:

```ts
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

export const taskStatusValidator = v.union(
  v.literal('backlog'),
  v.literal('todo'),
  v.literal('in_progress'),
  v.literal('in_review'),
  v.literal('done'),
  v.literal('cancelled'),
);

export const taskPriorityValidator = v.union(
  v.literal('low'),
  v.literal('medium'),
  v.literal('high'),
  v.literal('urgent'),
);

export const documentTypeValidator = v.union(
  v.literal('requirement'),
  v.literal('technical_spec'),
  v.literal('architecture'),
  v.literal('meeting_notes'),
  v.literal('general'),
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
  v.literal('tasks:write'),
  v.literal('documents:read'),
  v.literal('documents:write'),
  v.literal('github:read'),
  v.literal('github:write'),
);
```

---

## 3. Application Tables (16 Tables + `...authTables`)

### 3.1 Identity & Workspaces

#### `profiles`
App-level profile linked 1:1 to Convex Auth `users._id`. Created lazily on first `organizations.bootstrapMe` mutation.

| Field | Validator | Notes |
|---|---|---|
| `userId` | `v.id("users")` | Links to `@convex-dev/auth` user |
| `email` | `v.string()` | Lowercased email |
| `displayName` | `v.string()` | Derived from OAuth name or email prefix |
| `avatarUrl` | `v.optional(v.string())` | |
| `updatedAt` | `v.number()` | Epoch ms |

**Indexes:**
- `.index("by_user", ["userId"])`
- `.index("by_email", ["email"])`

#### `organizations`

| Field | Validator | Notes |
|---|---|---|
| `name` | `v.string()` | 1–100 chars |
| `slug` | `v.string()` | Unique lowercase slug (enforced via index lookup in mutation) |
| `createdBy` | `v.id("profiles")` | |
| `updatedAt` | `v.number()` | |

**Indexes:**
- `.index("by_slug", ["slug"])`

#### `organizationMembers`
Single-layer workspace RBAC for MVP.

| Field | Validator | Notes |
|---|---|---|
| `organizationId` | `v.id("organizations")` | |
| `profileId` | `v.id("profiles")` | |
| `userId` | `v.id("users")` | Denormalized for 1-hop auth lookup |
| `role` | `orgRoleValidator` | `owner`, `admin`, `member`, `viewer` |
| `joinedAt` | `v.number()` | |

**Indexes:**
- `.index("by_org_user", ["organizationId", "userId"])`
- `.index("by_user", ["userId"])`
- `.index("by_org", ["organizationId"])`

---

### 3.2 Projects

#### `projects`

| Field | Validator | Notes |
|---|---|---|
| `organizationId` | `v.id("organizations")` | |
| `key` | `v.string()` | Uppercase `/^[A-Z][A-Z0-9]{1,9}$/` (e.g. `PO`, `API`), unique per org |
| `name` | `v.string()` | 1–120 chars |
| `slug` | `v.string()` | Lowercase URL slug, unique per org |
| `description` | `v.string()` | Markdown summary |
| `status` | `projectStatusValidator` | Default `'active'` |
| `nextTaskNumber` | `v.number()` | Starts at `1`, atomically incremented on task creation |
| `startDate` | `v.optional(v.string())` | `YYYY-MM-DD` |
| `targetDate` | `v.optional(v.string())` | `YYYY-MM-DD` |
| `createdBy` | `v.id("profiles")` | |
| `updatedAt` | `v.number()` | |

**Indexes:**
- `.index("by_org_status", ["organizationId", "status"])`
- `.index("by_org_key", ["organizationId", "key"])`
- `.index("by_org_slug", ["organizationId", "slug"])`

---

### 3.3 Tasks & Dependencies

#### `tasks`
Human-readable key is stored in `key` (`"${project.key}-${number}"`, e.g. `"PO-42"`) for instant O(1) lookup by key!

| Field | Validator | Notes |
|---|---|---|
| `organizationId` | `v.id("organizations")` | Denormalized for fast tenant verification |
| `projectId` | `v.id("projects")` | |
| `number` | `v.number()` | Sequential integer per project (`1, 2, 3...`) |
| `key` | `v.string()` | Uppercase `"PO-42"` — indexed for direct lookup |
| `parentTaskId` | `v.optional(v.id("tasks"))` | Optional subtask parent (must share `projectId`) |
| `title` | `v.string()` | 1–200 chars |
| `description` | `v.string()` | Markdown body |
| `searchText` | `v.string()` | Concatenation of `"${key} ${title}\n${description}"` for `searchIndex` |
| `status` | `taskStatusValidator` | Default `'todo'` |
| `priority` | `taskPriorityValidator` | Default `'medium'` |
| `assigneeId` | `v.optional(v.id("profiles"))` | Must be member of `organizationId` |
| `reporterId` | `v.id("profiles")` | |
| `startDate` | `v.optional(v.string())` | `YYYY-MM-DD` |
| `dueDate` | `v.optional(v.string())` | `YYYY-MM-DD` |
| `position` | `v.number()` | Kanban sort order (`1000` gap spacing) |
| `idempotencyKey` | `v.optional(v.string())` | Prevents duplicate AI-created tasks |
| `completedAt` | `v.optional(v.number())` | Set when entering `done`; cleared if reopened |
| `updatedAt` | `v.number()` | |

**Indexes:**
- `.index("by_project_status_pos", ["projectId", "status", "position"])`
- `.index("by_project_number", ["projectId", "number"])`
- `.index("by_org_key", ["organizationId", "key"])`
- `.index("by_org_assignee", ["organizationId", "assigneeId"])`
- `.index("by_project_parent", ["projectId", "parentTaskId"])`
- `.index("by_project_idempotency", ["projectId", "idempotencyKey"])`
- `.index("by_project_updated", ["projectId", "updatedAt"])`

**Search Index:**
- `.searchIndex("search_tasks", { searchField: "searchText", filterFields: ["projectId", "status", "priority"] })`

#### `taskDependencies`
Represents "`taskId` is blocked by `dependsOnTaskId`".

| Field | Validator | Notes |
|---|---|---|
| `organizationId` | `v.id("organizations")` | |
| `projectId` | `v.id("projects")` | Both tasks must share `projectId` |
| `taskId` | `v.id("tasks")` | Blocked task |
| `dependsOnTaskId` | `v.id("tasks")` | Blocking prerequisite task |
| `createdBy` | `v.id("profiles")` | |

**Indexes:**
- `.index("by_task", ["taskId"])`
- `.index("by_depends_on", ["dependsOnTaskId"])`
- `.index("by_pair", ["taskId", "dependsOnTaskId"])`
- `.index("by_project", ["projectId"])`

---

### 3.4 Documentation

#### `documents`

| Field | Validator | Notes |
|---|---|---|
| `organizationId` | `v.id("organizations")` | |
| `projectId` | `v.id("projects")` | |
| `title` | `v.string()` | 1–200 chars |
| `slug` | `v.string()` | Unique per project |
| `content` | `v.string()` | Current Markdown content (max 200KB) |
| `searchText` | `v.string()` | `"${title}\n${content}"` indexed by `searchIndex` |
| `documentType` | `documentTypeValidator` | Default `'general'` |
| `currentVersion` | `v.number()` | Starts at `1`, incremented on every edit |
| `createdBy` | `v.id("profiles")` | |
| `updatedBy` | `v.id("profiles")` | |
| `updatedAt` | `v.number()` | |

**Indexes:**
- `.index("by_project_slug", ["projectId", "slug"])`
- `.index("by_project_type", ["projectId", "documentType"])`
- `.index("by_project_updated", ["projectId", "updatedAt"])`

**Search Index:**
- `.searchIndex("search_documents", { searchField: "searchText", filterFields: ["projectId", "documentType"] })`

#### `documentVersions`
Immutable snapshots created on creation (`v1`) and on every subsequent update.

| Field | Validator | Notes |
|---|---|---|
| `organizationId` | `v.id("organizations")` | |
| `documentId` | `v.id("documents")` | |
| `versionNumber` | `v.number()` | `1, 2, 3...` |
| `title` | `v.string()` | Snapshot of title |
| `content` | `v.string()` | Snapshot of Markdown content |
| `changeSummary` | `v.string()` | Optional edit summary |
| `actorType` | `actorTypeValidator` | `user`, `agent`, or `system` |
| `createdBy` | `v.optional(v.id("profiles"))` | |

**Indexes:**
- `.index("by_document_version", ["documentId", "versionNumber"])`

---

### 3.5 GitHub Integration

#### `githubInstallations`

| Field | Validator | Notes |
|---|---|---|
| `organizationId` | `v.id("organizations")` | |
| `installationId` | `v.number()` | GitHub App installation ID (unique) |
| `accountLogin` | `v.string()` | GitHub org or user handle |
| `accountType` | `v.string()` | `'Organization'` or `'User'` |
| `installedBy` | `v.id("profiles")` | |
| `updatedAt` | `v.number()` | |

**Indexes:**
- `.index("by_installation_id", ["installationId"])`
- `.index("by_org", ["organizationId"])`

#### `githubRepositories`

| Field | Validator | Notes |
|---|---|---|
| `organizationId` | `v.id("organizations")` | |
| `projectId` | `v.id("projects")` | |
| `installationDocId` | `v.id("githubInstallations")` | |
| `githubRepoId` | `v.number()` | Stable numeric GitHub repo ID |
| `fullName` | `v.string()` | e.g. `acme/student-portal` |
| `defaultBranch` | `v.string()` | |
| `htmlUrl` | `v.string()` | |
| `isActive` | `v.boolean()` | Soft-disconnect toggle |
| `lastSyncedAt` | `v.optional(v.number())` | |

**Indexes:**
- `.index("by_project", ["projectId"])`
- `.index("by_project_repo", ["projectId", "githubRepoId"])`
- `.index("by_github_repo_active", ["githubRepoId", "isActive"])`
- `.index("by_org_fullname", ["organizationId", "fullName"])`

#### `githubPullRequests`

| Field | Validator | Notes |
|---|---|---|
| `organizationId` | `v.id("organizations")` | |
| `projectId` | `v.id("projects")` | |
| `repositoryId` | `v.id("githubRepositories")` | |
| `githubPrId` | `v.number()` | |
| `number` | `v.number()` | PR `#` within repo |
| `title` | `v.string()` | |
| `state` | `prStateValidator` | `open`, `closed`, `merged` |
| `draft` | `v.boolean()` | |
| `headBranch` | `v.string()` | Scanned for `PO-123` |
| `baseBranch` | `v.string()` | |
| `htmlUrl` | `v.string()` | |
| `authorLogin` | `v.string()` | |
| `mergedAt` | `v.optional(v.number())` | |
| `closedAt` | `v.optional(v.number())` | |
| `updatedAt` | `v.number()` | |

**Indexes:**
- `.index("by_repo_number", ["repositoryId", "number"])`
- `.index("by_project_state", ["projectId", "state", "updatedAt"])`
- `.index("by_repo_state", ["repositoryId", "state", "updatedAt"])`

#### `githubCommits`

| Field | Validator | Notes |
|---|---|---|
| `organizationId` | `v.id("organizations")` | |
| `projectId` | `v.id("projects")` | |
| `repositoryId` | `v.id("githubRepositories")` | |
| `sha` | `v.string()` | 40-char git SHA |
| `branch` | `v.string()` | Branch name (e.g. `main`, `feature/PO-12-auth`) |
| `message` | `v.string()` | Truncated to 4,000 chars |
| `authorName` | `v.string()` | |
| `authorLogin` | `v.optional(v.string())` | |
| `htmlUrl` | `v.string()` | |
| `committedAt` | `v.number()` | |

**Indexes:**
- `.index("by_repo_sha", ["repositoryId", "sha"])`
- `.index("by_project_committed", ["projectId", "committedAt"])`
- `.index("by_repo_committed", ["repositoryId", "committedAt"])`

#### `taskGithubLinks`

| Field | Validator | Notes |
|---|---|---|
| `organizationId` | `v.id("organizations")` | |
| `projectId` | `v.id("projects")` | |
| `taskId` | `v.id("tasks")` | |
| `pullRequestId` | `v.optional(v.id("githubPullRequests"))` | Exactly one of `pullRequestId` or `commitId` is set |
| `commitId` | `v.optional(v.id("githubCommits"))` | |
| `linkSource` | `githubLinkSourceValidator` | `manual` or `auto_detected` |
| `createdBy` | `v.optional(v.id("profiles"))` | Omitted for webhook auto-links |

**Indexes:**
- `.index("by_task", ["taskId"])`
- `.index("by_task_pr", ["taskId", "pullRequestId"])`
- `.index("by_task_commit", ["taskId", "commitId"])`
- `.index("by_pr", ["pullRequestId"])`

#### `githubWebhookDeliveries`
Idempotency ledger for GitHub `X-GitHub-Delivery` UUIDs.

| Field | Validator | Notes |
|---|---|---|
| `deliveryId` | `v.string()` | From `X-GitHub-Delivery` header |
| `eventName` | `v.string()` | From `X-GitHub-Event` header |
| `installationId` | `v.optional(v.number())` | |
| `status` | `v.union(v.literal("received"), v.literal("processed"), v.literal("ignored"), v.literal("failed"))` | |
| `errorMessage` | `v.optional(v.string())` | |
| `processedAt` | `v.optional(v.number())` | |

**Indexes:**
- `.index("by_delivery_id", ["deliveryId"])`

---

### 3.6 MCP Tokens & Activity Audit Trail

#### `mcpTokens`

| Field | Validator | Notes |
|---|---|---|
| `organizationId` | `v.id("organizations")` | |
| `userId` | `v.id("users")` | Token owner |
| `profileId` | `v.id("profiles")` | |
| `name` | `v.string()` | Human label (e.g. `"Cursor - Work Laptop"`) |
| `tokenPrefix` | `v.string()` | First 14 chars (e.g. `sy_live_9f3a1c`) |
| `tokenHash` | `v.string()` | Hex-encoded SHA-256 hash of raw token |
| `scopes` | `v.array(mcpTokenScopeValidator)` | Allowed scopes |
| `projectIds` | `v.optional(v.array(v.id("projects")))` | Omitted = all org projects; present = allowlist |
| `expiresAt` | `v.optional(v.number())` | Optional epoch ms expiry |
| `lastUsedAt` | `v.optional(v.number())` | Throttled update (at most once per 60s) |
| `revokedAt` | `v.optional(v.number())` | Non-undefined immediately invalidates token |

**Indexes:**
- `.index("by_token_hash", ["tokenHash"])`
- `.index("by_org", ["organizationId"])`
- `.index("by_org_user", ["organizationId", "userId"])`

#### `activityLogs`
Append-only audit trail for human, agent, and GitHub operations.

| Field | Validator | Notes |
|---|---|---|
| `organizationId` | `v.id("organizations")` | |
| `projectId` | `v.optional(v.id("projects"))` | Omitted for org-level events (e.g. token created) |
| `actorType` | `actorTypeValidator` | `user`, `agent`, or `system` |
| `actorProfileId` | `v.optional(v.id("profiles"))` | |
| `mcpTokenId` | `v.optional(v.id("mcpTokens"))` | Identifies which MCP token performed the write |
| `action` | `v.string()` | e.g. `task.created`, `document.updated`, `pr.merged` |
| `entityType` | `v.string()` | `project`, `task`, `document`, `github_pr`, `github_repo`, `mcp_token` |
| `entityId` | `v.string()` | Target Convex ID |
| `metadata` | `v.any()` | Changed fields, task key (`PO-12`), PR number, etc. |

**Indexes:**
- `.index("by_org", ["organizationId"])` *(ordered desc by `_creationTime`)*
- `.index("by_project", ["projectId"])`
- `.index("by_org_actor", ["organizationId", "actorType"])`
- `.index("by_project_actor", ["projectId", "actorType"])`
- `.index("by_entity", ["entityType", "entityId"])`

> **Rate Limiting:** Use the official `@convex-dev/rate-limiter` component (configured in `convex/convex.config.ts`) to enforce `60 req/min` per `mcpTokenId` on `/mcp` without polluting application tables.

---

## 4. ACID Transactional Invariants in Convex Mutations

Every Convex `mutation` runs under **serializable OCC (Optimistic Concurrency Control)** automatically—no manual `BEGIN/COMMIT` or `SELECT ... FOR UPDATE` needed:

### 4.1 Race-Free Sequential Task Keys (`PO-123`)
Inside `convex/domain/tasks.ts` (`createTaskDomain`):
1. If `idempotencyKey` is provided, query `tasks.withIndex("by_project_idempotency", ...)`. If found, return `{ created: false, task }` immediately.
2. Read `project = await ctx.db.get(projectId)` and verify `project.organizationId === serviceCtx.organizationId`.
3. Allocate `const allocatedNumber = project.nextTaskNumber` and patch `projects` with `{ nextTaskNumber: allocatedNumber + 1, updatedAt: Date.now() }`.
4. Insert task with `number: allocatedNumber`, `key: "${project.key}-${allocatedNumber}"`.
5. Insert `activityLogs` entry in the same mutation.
*(If two concurrent calls read the same `nextTaskNumber`, Convex automatically retries the conflicting mutation transparently.)*

### 4.2 Circular Dependency Prevention (BFS in Mutation)
Inside `convex/domain/dependencies.ts` (`addDependencyDomain`):
1. Verify `taskId !== dependsOnTaskId` and both tasks share `projectId` and `organizationId`.
2. Check `by_pair` index to reject duplicates (`CONFLICT`).
3. Perform an in-mutation BFS starting from `dependsOnTaskId`:
   ```ts
   const visited = new Set<string>();
   const queue: Id<'tasks'>[] = [dependsOnTaskId];
   while (queue.length > 0) {
     const current = queue.shift()!;
     if (current === taskId) {
       throw appError('CONFLICT', 'Circular task dependency detected.');
     }
     if (visited.has(current)) continue;
     visited.add(current);
     const edges = await ctx.db
       .query('taskDependencies')
       .withIndex('by_task', (q) => q.eq('taskId', current))
       .collect();
     for (const edge of edges) queue.push(edge.dependsOnTaskId);
   }
   ```
4. Insert edge into `taskDependencies` and write `activityLogs`. Because Convex serializes overlapping reads/writes, concurrent cycle-creating edges are impossible.

### 4.3 Document Versioning
Inside `convex/domain/documents.ts` (`upsertDocumentDomain`):
- **Create:** Insert into `documents` (`currentVersion: 1`) → insert `documentVersions` (`versionNumber: 1`) → insert `activityLogs`.
- **Update:** Read existing `document`, compute `nextVersion = document.currentVersion + 1`, patch `documents`, insert new `documentVersions` snapshot with `actorType: serviceCtx.actorType`, and insert `activityLogs`.
