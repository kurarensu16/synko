# Synko — Convex API & HTTP Endpoints Contract

> **Web Client Interface:** Public Convex Queries, Mutations, and Actions (`convex/api/*`) invoked directly from React via `convex/react` (`useQuery`, `useMutation`, `useAction`)  
> **HTTP Endpoints:** Convex HTTP Router (`convex/http.ts`) at `https://<deployment>.convex.site`  
> **Auth:** Automatic via `@convex-dev/auth` (`ConvexAuthProvider`) for all `convex/api/*` calls

---

## 1. Conventions

- **Real-time by default:** Every `query` below is automatically reactive—when an AI agent mutates data via `/mcp` or a GitHub webhook arrives, subscribed React components re-render live without refetching or cache invalidation.
- **Active Workspace:** Functions that operate at the workspace level accept an optional `organizationId: v.optional(v.id("organizations"))` (defaulting to the caller's primary workspace when omitted).
- **Thin Adapters:** Every function in `convex/api/*` validates arguments with `v.*`, resolves `ServiceContext` (`actorType: 'user'`) via `requireUserContext(ctx, args.organizationId)`, and immediately delegates to `convex/domain/*`.
- **Errors:** Failures throw `ConvexError({ code, message, details? })` using canonical error codes (`VALIDATION_ERROR`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `RATE_LIMITED`, `INTERNAL_ERROR`).

---

## 2. Public Convex Functions (`convex/api/*`)

### 2.1 Auth Bootstrap & Organizations (`convex/api/organizations.ts`)

| Function | Type | Min Role | Purpose |
|---|---|---|---|
| `api.organizations.getMe` | `query` | Authenticated | Returns current user's `profile` and `memberships` (with workspace names & roles) |
| `api.organizations.bootstrapMe` | `mutation` | Authenticated | Idempotently creates `profiles` row + default workspace (`owner`) on first sign-in |
| `api.organizations.update` | `mutation` | `admin` | Update workspace `name` |
| `api.organizations.listMembers` | `query` | `viewer` | Reactive list of workspace members (`profile`, `role`, `joinedAt`) |
| `api.organizations.addMemberByEmail` | `mutation` | `admin` | Add existing user (by email) to workspace with specified role |
| `api.organizations.updateMemberRole` | `mutation` | `admin` | Change member role (cannot demote last `owner` or modify `owner` as `admin`) |
| `api.organizations.removeMember` | `mutation` | `admin` | Remove member from workspace (cannot remove last `owner`) |

---

### 2.2 Projects & Reporting (`convex/api/projects.ts`, `convex/api/reporting.ts`)

| Function | Type | Min Role | Purpose |
|---|---|---|---|
| `api.projects.list` | `query` | `viewer` | Reactive list of workspace projects (`status?`) with live task status counts |
| `api.projects.create` | `mutation` | `admin` | Create project (`name`, `key?`, `description?`, `status?`, `startDate?`, `targetDate?`) |
| `api.projects.update` | `mutation` | `admin` | Update project metadata, status, or target dates |
| `api.projects.archive` | `mutation` | `admin` | Set project `status = 'archived'` |
| `api.projects.remove` | `mutation` | `owner` | Human-only hard delete requiring `{ projectId, confirmKey }` |
| `api.reporting.getProjectBrief` | `query` | `viewer` | Live project overview (stats, blockers count, docs index, repos, recent activity) |
| `api.reporting.getProjectReport` | `query` | `viewer` | Progress metrics & date-window summary (`startDate?`, `endDate?`) |

---

### 2.3 Tasks & Dependencies (`convex/api/tasks.ts`, `convex/api/dependencies.ts`)

| Function | Type | Min Role | Purpose |
|---|---|---|---|
| `api.tasks.listMine` | `query` | `viewer` | Reactive list of tasks assigned to current user across workspace projects |
| `api.tasks.listByProject` | `query` | `viewer` | Reactive task list / Kanban columns with optional `status`, `priority`, `assigneeId`, `search`, `overdueOnly`, `unassignedOnly` |
| `api.tasks.getContext` | `query` | `viewer` | Full live task detail by ID or `PO-42`: task + subtasks + deps + linked PRs/commits + recent activity |
| `api.tasks.create` | `mutation` | `member` | Atomic task creation with sequential `PO-N` key allocation & optional `idempotencyKey` |
| `api.tasks.update` | `mutation` | `member` | Update title, description, status, priority, assignee, dates, or Kanban `position` |
| `api.tasks.moveCard` | `mutation` | `member` | Optimistic Kanban drag-and-drop (`taskId`, `status`, `position`); auto-rebalances column if gap `<= 1` |
| `api.tasks.remove` | `mutation` | `admin` | Human-only hard delete (cascades `taskDependencies` & `taskGithubLinks`) |
| `api.dependencies.listBlockers` | `query` | `viewer` | Live list of blocked tasks and their unfinished prerequisite tasks |
| `api.dependencies.add` | `mutation` | `member` | Add blocking link with atomic BFS circular-dependency check (`CONFLICT` on cycle) |
| `api.dependencies.remove` | `mutation` | `member` | Remove blocking link |

---

### 2.4 Documentation & Revisions (`convex/api/documents.ts`)

| Function | Type | Min Role | Purpose |
|---|---|---|---|
| `api.documents.list` | `query` | `viewer` | Reactive doc list or `searchIndex` full-text search (`projectId`, `query?`, `documentType?`) |
| `api.documents.get` | `query` | `viewer` | Live document content + version metadata (`documentId` or `projectId + slug`) |
| `api.documents.upsert` | `mutation` | `member` | Create (`v1`) or update (`currentVersion + 1`) Markdown doc + append `documentVersions` row |
| `api.documents.remove` | `mutation` | `admin` | Human-only hard delete (cascades `documentVersions`) |
| `api.documents.listVersions` | `query` | `viewer` | Version history list (`versionNumber`, `actorType`, `changeSummary`, `_creationTime`) |
| `api.documents.getVersion` | `query` | `viewer` | Read historical snapshot content |
| `api.documents.restoreVersion` | `mutation` | `member` | Copies historical snapshot into a new head version (`currentVersion + 1`) |

---

### 2.5 GitHub Integration (`convex/api/github.ts`)

| Function | Type | Min Role | Purpose |
|---|---|---|---|
| `api.github.getInstallUrl` | `action` | `admin` | Generates HMAC-signed `state` token + GitHub App installation URL |
| `api.github.listInstallations` | `query` | `viewer` | Reactive list of workspace GitHub App installations |
| `api.github.listAvailableRepos` | `action` | `admin` | Fetches accessible repos for an installation via `"use node"` Octokit action |
| `api.github.listProjectRepos` | `query` | `viewer` | Reactive list of repos connected to a project |
| `api.github.connectRepository` | `action` | `admin` | Connects repo + runs initial backfill of last 30 PRs & 30 commits + `PO-123` auto-linking |
| `api.github.disconnectRepository` | `mutation` | `admin` | Sets `isActive = false` on repo |
| `api.github.listProjectPullRequests` | `query` | `viewer` | Live PR list for project (`state?`, `repositoryId?`) |
| `api.github.listProjectCommits` | `query` | `viewer` | Live recent commits list for project (`repositoryId?`, `branch?`, `limit?`) |
| `api.github.linkPullRequest` | `mutation` | `member` | Manually link synced PR to a Synko task |
| `api.github.unlinkGithubLink` | `mutation` | `member` | Remove PR/commit link from a task |

---

### 2.6 MCP Connections & Tokens (`convex/api/mcpTokens.ts`)

| Function | Type | Min Role | Purpose |
|---|---|---|---|
| `api.mcpTokens.list` | `query` | `viewer` | Reactive list of tokens (own tokens for `member`/`viewer`; all org tokens for `admin`/`owner`). Never exposes `tokenHash` or raw token. |
| `api.mcpTokens.create` | `mutation` | `viewer` | Generates CSPRNG `sy_live_...` token, validates requested scopes against caller's role, stores SHA-256 `tokenHash`, returns raw `token` **once** |
| `api.mcpTokens.revoke` | `mutation` | `viewer` (own) / `admin` (any) | Sets `revokedAt = Date.now()`, immediately blocking future MCP requests |
| `api.mcpTokens.getConnectionInfo` | `query` | `viewer` | Returns deployment's `CONVEX_SITE_URL + "/mcp"`, supported tools/resources/prompts, and copyable client snippets |

---

### 2.7 Activity Feed (`convex/api/activity.ts`)

| Function | Type | Min Role | Purpose |
|---|---|---|---|
| `api.activity.listWorkspace` | `query` | `viewer` | Reactive paginated workspace activity (`actorType?`, `paginationOpts`) |
| `api.activity.listByProject` | `query` | `viewer` | Reactive paginated project activity (`projectId`, `actorType?`, `paginationOpts`) |

---

## 3. Convex HTTP Router Endpoints (`convex/http.ts`)

Hosted automatically at `https://<deployment>.convex.site`:

| Method | Path | Auth | Handler | Notes |
|---|---|---|---|---|
| `GET` | `/health` | Public | Inline `httpAction` | Returns `200 OK { status: "ok", runtime: "convex" }` |
| `POST` | `/mcp` | `Bearer sy_live_...` | `convex/mcp/server.ts` | Stateless MCP Streamable HTTP (JSON mode); rate-limited `60 req/min` per token |
| `OPTIONS` | `/mcp` | Public | CORS preflight | Supports browser MCP Inspector |
| `GET` | `/github/callback` | Signed `state` param | `convex/domain/githubNode.ts` | Verifies HMAC `state`, fetches installation metadata, upserts `githubInstallations`, redirects to `${APP_URL}/settings/integrations/github?connected=true` |
| `POST` | `/webhooks/github` | `X-Hub-Signature-256` | `convex/domain/github.ts` | V8 Web Crypto HMAC verification, `githubWebhookDeliveries` deduplication, atomic PR/commit upsert & `PO-123` linking |
| `*` | `/api/auth/*` | Convex Auth | `auth.addHttpRoutes(http)` | Required OAuth callback & JWKS routes mounted by `@convex-dev/auth` |
