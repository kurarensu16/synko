# Synko — MCP Server Contract

> **SDK:** Official `@modelcontextprotocol/sdk` (TypeScript, version pinned)  
> **Remote Transport:** Pure Convex HTTP Action (`POST https://<deployment>.convex.site/mcp`) using stateless Streamable HTTP JSON mode (`enableJsonResponse: true`)  
> **Local Transport:** Thin STDIO bridge (`apps/mcp-stdio`) forwarding JSON-RPC over HTTPS to `SYNKO_MCP_URL`  
> **Auth (MVP):** Scoped Bearer API keys (`Authorization: Bearer sy_live_...` over HTTP; `SYNKO_MCP_TOKEN` env var in STDIO)

---

## 1. Design Philosophy

1. **High-signal, coarse-grained surface (14 tools):** Avoid 30+ micro-tools that bloat LLM context and duplicate the official GitHub MCP server. Prioritize cross-domain context (`get_project_brief`, `get_task_context`) combining tasks, dependencies, docs, and linked GitHub PRs/commits in one call.
2. **Tools work everywhere; Resources & Prompts enhance:** Because client support for MCP Resources and Prompts varies across IDEs, every critical read capability is also reachable through Tools.
3. **Zero direct DB access:** Every MCP tool and resource invokes internal functions in `convex/domain/*` through `ctx.runQuery` / `ctx.runMutation` / `ctx.runAction` with a verified `ServiceContext` (`actorType: 'agent'`, `mcpTokenId`).
4. **Safe by default:** Hard-delete operations (`delete_project`, `delete_task`, `delete_document`) are **not exposed** as MCP tools in MVP. Agents can mark tasks `cancelled` or create new `documentVersions` snapshots, keeping all changes reversible and auditable.
5. **Convex ID compatibility:** Convex document IDs are opaque alphanumeric strings (not RFC-4122 UUIDs), so `packages/shared` defines `entityIdSchema = z.string().min(1).max(64)` and Convex validates exact table ownership via `ctx.db.normalizeId(...)`.
6. **Untrusted content hygiene:** Returned Markdown documents, commit messages, and PR titles are structured JSON data fields—never raw system instructions.

---

## 2. Response & Error Envelope

All MCP tools return structured JSON inside a `text` content block (and `structuredContent` where supported by the pinned SDK version):

### Success Payload
```json
{
  "ok": true,
  "data": { "...": "..." }
}
```

### Error Payload (`isError: true`)
```json
{
  "ok": false,
  "error": {
    "code": "CONFLICT",
    "message": "Cannot add dependency: PO-14 already depends on PO-12 (circular dependency).",
    "details": { "task_key": "PO-12", "depends_on_key": "PO-14" }
  }
}
```

---

## 3. MCP Tools (14 MVP Tools)

### A. Projects & Briefings

| # | Tool Name | Required Scope | Min Role | Domain Handler (`convex/domain/*`) |
|---|---|---|---|---|
| 1 | `list_projects` | `projects:read` | `viewer` | `projects.listProjects` |
| 2 | `get_project_brief` | `projects:read` | `viewer` | `reporting.getProjectBrief` |
| 3 | `create_project` | `projects:write` | `admin` | `projects.createProject` |

#### 1. `list_projects`
- **Description:** List accessible projects in the authenticated workspace along with high-level task counts.
- **Input (Zod):**
  ```ts
  {
    status: z.enum(['planning', 'active', 'on_hold', 'completed', 'archived']).optional(),
  }
  ```
- **Output (`data`):** `{ projects: Array<{ id, key, name, slug, status, description, task_counts: { total, todo, in_progress, in_review, done } }> }`

#### 2. `get_project_brief`
- **Description:** Retrieve a comprehensive project snapshot in a single call: project metadata, task status counts, active blocker count, documentation index, connected GitHub repos, and latest 10 activity events.
- **Input (Zod):**
  ```ts
  {
    project_id: entityIdSchema,
  }
  ```
- **Output (`data`):** `{ project, statistics, blocked_task_count, documents: [{ id, title, slug, document_type, current_version, updated_at }], repositories: [{ id, full_name, default_branch, open_pr_count }], recent_activity: [...] }`

#### 3. `create_project`
- **Description:** Create a new project in the active workspace. Requires `admin` or `owner` role.
- **Input (Zod):**
  ```ts
  {
    name: z.string().min(1).max(120),
    key: z.string().regex(/^[A-Z][A-Z0-9]{1,9}$/).optional(), // Auto-derived if omitted
    description: z.string().max(10_000).optional(),
    status: z.enum(['planning', 'active', 'on_hold']).default('active'),
    start_date: z.string().date().optional(),
    target_date: z.string().date().optional(),
  }
  ```
- **Output (`data`):** `{ project: { id, key, name, slug, status, created_at } }`

---

### B. Tasks & Deep Context

| # | Tool Name | Required Scope | Min Role | Domain Handler (`convex/domain/*`) |
|---|---|---|---|---|
| 4 | `list_tasks` | `tasks:read` | `viewer` | `tasks.listTasks` |
| 5 | `get_task_context` | `tasks:read` | `viewer` | `tasks.getTaskContext` |
| 6 | `create_task` | `tasks:write` | `member` | `tasks.createTask` |
| 7 | `update_task` | `tasks:write` | `member` | `tasks.updateTask` |

#### 4. `list_tasks`
- **Description:** List, filter, and full-text search tasks in a project (uses Convex `searchIndex` when `search` is supplied; also covers overdue and unassigned queries).
- **Input (Zod):**
  ```ts
  {
    project_id: entityIdSchema,
    status: z.array(z.enum(['backlog', 'todo', 'in_progress', 'in_review', 'done', 'cancelled'])).optional(),
    priority: z.array(z.enum(['low', 'medium', 'high', 'urgent'])).optional(),
    assignee_id: entityIdSchema.optional(),
    search: z.string().min(1).max(200).optional(),
    overdue_only: z.boolean().default(false),
    unassigned_only: z.boolean().default(false),
    limit: z.number().int().min(1).max(100).default(50),
    cursor: z.string().optional(),
  }
  ```
- **Output (`data`):** `{ tasks: Array<{ id, key, title, status, priority, assignee, due_date, is_blocked, linked_pr_count, updated_at }>, next_cursor: string | null }`

#### 5. `get_task_context`
- **Description:** Retrieve complete context for a task in one call: full task fields, parent/subtasks, blocking & blocked-by dependencies, linked GitHub PRs and commits, and latest 10 task activity logs. Accepts either Convex task ID or human-readable key (e.g. `PO-42`).
- **Input (Zod):**
  ```ts
  {
    task_ref: z.string().min(1), // Convex ID or "PO-42"
  }
  ```
- **Output (`data`):**
  ```json
  {
    "task": { "id": "...", "key": "PO-42", "title": "...", "description": "...", "status": "in_progress", "priority": "high", "assignee": { "id": "...", "display_name": "..." }, "due_date": "2026-05-01" },
    "parent_task": null,
    "subtasks": [],
    "blocked_by": [{ "id": "...", "key": "PO-39", "title": "...", "status": "in_progress" }],
    "blocks": [{ "id": "...", "key": "PO-45", "title": "...", "status": "todo" }],
    "linked_pull_requests": [{ "id": "...", "repository": "acme/app", "number": 88, "title": "[PO-42] Auth token refresh", "state": "open", "html_url": "..." }],
    "linked_commits": [{ "sha": "a1b2c3d", "message": "feat: ...", "branch": "feature/PO-42-auth", "committed_at": "..." }],
    "recent_activity": []
  }
  ```

#### 6. `create_task`
- **Description:** Create a new task in a project (appears live on the web Kanban board). Pass `idempotency_key` to prevent duplicates if retrying a tool call.
- **Input (Zod):**
  ```ts
  {
    project_id: entityIdSchema,
    title: z.string().min(1).max(200),
    description: z.string().max(20_000).optional(),
    status: z.enum(['backlog', 'todo', 'in_progress', 'in_review']).default('todo'),
    priority: z.enum(['low', 'medium', 'high', 'urgent']).default('medium'),
    assignee_id: entityIdSchema.optional(),
    parent_task_id: entityIdSchema.optional(),
    start_date: z.string().date().optional(),
    due_date: z.string().date().optional(),
    idempotency_key: z.string().min(1).max(128).optional(),
  }
  ```
- **Output (`data`):** `{ created: boolean, task: { id, key, title, status, priority, project_id, created_at } }`

#### 7. `update_task`
- **Description:** Update one or more fields on an existing task (including status transitions such as `in_progress`, `in_review`, `done`, or `cancelled`). Accepts Convex task ID or key (`PO-42`).
- **Input (Zod):**
  ```ts
  {
    task_ref: z.string().min(1),
    title: z.string().min(1).max(200).optional(),
    description: z.string().max(20_000).optional(),
    status: z.enum(['backlog', 'todo', 'in_progress', 'in_review', 'done', 'cancelled']).optional(),
    priority: z.enum(['low', 'medium', 'high', 'urgent']).optional(),
    assignee_id: entityIdSchema.nullable().optional(),
    start_date: z.string().date().nullable().optional(),
    due_date: z.string().date().nullable().optional(),
  }
  ```
- **Output (`data`):** `{ task: { id, key, title, status, priority, assignee_id, completed_at, updated_at } }`

---

### C. Dependencies & Blockers

| # | Tool Name | Required Scope | Min Role | Domain Handler (`convex/domain/*`) |
|---|---|---|---|---|
| 8 | `manage_task_dependency` | `tasks:write` | `member` | `dependencies.addDependency` / `removeDependency` |
| 9 | `get_project_blockers` | `tasks:read` | `viewer` | `dependencies.getProjectBlockers` |

#### 8. `manage_task_dependency`
- **Description:** Add or remove a blocking relationship (`task_ref` depends on `depends_on_task_ref`). Automatically rejects self-dependencies, cross-project links, and circular chains.
- **Input (Zod):**
  ```ts
  {
    action: z.enum(['add', 'remove']),
    task_ref: z.string().min(1),            // Blocked task (ID or "PO-42")
    depends_on_task_ref: z.string().min(1), // Prerequisite task (ID or "PO-39")
  }
  ```
- **Output (`data`):** `{ action, task_key, depends_on_key }`

#### 9. `get_project_blockers`
- **Description:** List all non-completed tasks in a project that have at least one incomplete (`status NOT IN ('done', 'cancelled')`) prerequisite dependency.
- **Input (Zod):**
  ```ts
  {
    project_id: entityIdSchema,
  }
  ```
- **Output (`data`):** `{ blocked_tasks: Array<{ task: { id, key, title, status, priority }, waiting_on: Array<{ id, key, title, status, assignee }> }> }`

---

### D. Documentation

| # | Tool Name | Required Scope | Min Role | Domain Handler (`convex/domain/*`) |
|---|---|---|---|---|
| 10 | `search_documents` | `documents:read` | `viewer` | `documents.searchDocuments` |
| 11 | `read_document` | `documents:read` | `viewer` | `documents.getDocument` |
| 12 | `upsert_document` | `documents:write` | `member` | `documents.upsertDocument` |

#### 10. `search_documents`
- **Description:** List or full-text search project documentation (requirements, technical specs, architecture notes) using Convex `searchIndex`.
- **Input (Zod):**
  ```ts
  {
    project_id: entityIdSchema,
    query: z.string().min(1).max(200).optional(),
    document_type: z.enum(['requirement', 'technical_spec', 'architecture', 'meeting_notes', 'general']).optional(),
    limit: z.number().int().min(1).max(50).default(25),
  }
  ```
- **Output (`data`):** `{ documents: Array<{ id, title, slug, document_type, current_version, excerpt, updated_at }> }`

#### 11. `read_document`
- **Description:** Retrieve the full Markdown content and version metadata of a document by ID or `(project_id + slug)`.
- **Input (Zod):**
  ```ts
  {
    document_id: entityIdSchema.optional(),
    project_id: entityIdSchema.optional(),
    slug: z.string().min(1).optional(),
  } // Refined: either document_id OR (project_id AND slug) must be provided
  ```
- **Output (`data`):** `{ document: { id, project_id, title, slug, document_type, current_version, content, updated_at } }`

#### 12. `upsert_document`
- **Description:** Create a new Markdown document or update an existing one by `document_id`. Every update increments `current_version` and records an immutable snapshot in `documentVersions`.
- **Input (Zod):**
  ```ts
  {
    project_id: entityIdSchema,
    document_id: entityIdSchema.optional(), // Omit to create; include to update
    title: z.string().min(1).max(200),
    content: z.string().max(200_000),
    document_type: z.enum(['requirement', 'technical_spec', 'architecture', 'meeting_notes', 'general']).default('general'),
    change_summary: z.string().max(500).default('Updated via MCP'),
  }
  ```
- **Output (`data`):** `{ created: boolean, document: { id, title, slug, document_type, current_version, updated_at } }`

---

### E. GitHub Linking & Reporting

| # | Tool Name | Required Scope | Min Role | Domain Handler (`convex/domain/*`) |
|---|---|---|---|---|
| 13 | `link_github_pr` | `github:write` | `member` | `github.linkPullRequestToTask` |
| 14 | `get_project_report` | `projects:read` | `viewer` | `reporting.getProjectReport` |

#### 13. `link_github_pr`
- **Description:** Link a synced GitHub pull request (from a repository connected to the task's project) to a Synko task.
- **Input (Zod):**
  ```ts
  {
    task_ref: z.string().min(1),                 // Convex ID or "PO-42"
    pull_request_id: entityIdSchema.optional(),
    repository_full_name: z.string().optional(), // e.g. "acme/student-portal"
    pr_number: z.number().int().positive().optional(),
  } // Refined: either pull_request_id OR (repository_full_name AND pr_number)
  ```
- **Output (`data`):** `{ linked: true, task_key, pull_request: { id, repository, number, title, state, html_url } }`

#### 14. `get_project_report`
- **Description:** Generate a structured progress and health report for a project, optionally scoped to a date window (`start_date`..`end_date`).
- **Input (Zod):**
  ```ts
  {
    project_id: entityIdSchema,
    start_date: z.string().date().optional(),
    end_date: z.string().date().optional(),
    activity_limit: z.number().int().min(1).max(50).default(20),
  }
  ```
- **Output (`data`):**
  ```json
  {
    "project": { "id": "...", "key": "PO", "name": "...", "status": "active" },
    "window": { "start_date": "2026-04-01", "end_date": "2026-04-14" },
    "totals": { "total": 42, "backlog": 6, "todo": 10, "in_progress": 8, "in_review": 4, "done": 13, "cancelled": 1, "completion_rate": 0.317 },
    "window_activity": { "tasks_created": 9, "tasks_completed": 7, "prs_merged": 5 },
    "attention_needed": { "overdue_count": 2, "unassigned_count": 4, "blocked_count": 3 },
    "recent_activity": []
  }
  ```

---

## 4. MCP Resources (6 Read-Only URIs)

All resources enforce the caller's `ServiceContext` (`organizationId`, `allowedProjectIds`, `*:read` scopes) and return `application/json`.

| URI Template | Required Scope | Content |
|---|---|---|
| `synko://projects` | `projects:read` | Accessible projects with task status counts |
| `synko://projects/{project_id}` | `projects:read` | Same payload as `get_project_brief` |
| `synko://projects/{project_id}/tasks` | `tasks:read` | Active tasks summary list (up to 100) |
| `synko://projects/{project_id}/documents` | `documents:read` | Documentation index (`id`, `title`, `slug`, `type`, `version`) |
| `synko://projects/{project_id}/activity` | `projects:read` | Latest 30 human & agent activity events |
| `synko://tasks/{task_ref}` | `tasks:read` | Same payload as `get_task_context` (supports Convex ID or `PO-42`) |

---

## 5. MCP Prompts (5 Reusable Workflows)

| Prompt Name | Arguments | Guided Workflow |
|---|---|---|
| `project_overview` | `project_id` | Call `get_project_brief` + `get_project_blockers` → summarize health, active work, blockers, and recent agent/human changes |
| `breakdown_feature` | `project_id`, `feature_description` | Call `get_project_brief` → `search_documents` / `read_document` for architecture specs → `list_tasks` to avoid duplicates → propose structured tasks + dependencies → **ask user for approval** before calling `create_task` & `manage_task_dependency` |
| `sprint_planning` | `project_id`, `goal?` | Call `list_tasks` (backlog/todo), `get_project_blockers`, and `get_project_report` → recommend prioritized sprint scope and flag unassigned/blocked items |
| `project_health_review` | `project_id` | Call `get_project_report` + `get_project_blockers` + `list_tasks(overdue_only=true)` → output risks, stalled PRs, and concrete unblocking actions |
| `code_review_context` | `task_ref` | Call `get_task_context(task_ref)` → read relevant architecture/requirement docs via `search_documents` → produce review checklist verifying acceptance criteria against linked PRs |

---

## 6. Transport Configuration

### 6.1 Remote Streamable HTTP (`POST /mcp` on Convex HTTP Actions)
- **Endpoint:** `https://<deployment>.convex.site/mcp`
- **Headers:** `Authorization: Bearer sy_live_<token>`, `Content-Type: application/json`, `Accept: application/json, text/event-stream`
- **Implementation:** Stateless per-request handling in `convex/mcp/server.ts` using `@modelcontextprotocol/sdk`'s `WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })` (returning `application/json` directly—no long-lived SSE sockets needed in Convex HTTP Actions).
  - `GET /mcp` and `DELETE /mcp` return `405 Method Not Allowed` (per MCP Streamable HTTP stateless server spec).
  - `OPTIONS /mcp` returns standard CORS headers for browser-based MCP Inspector.
- **Auth & Rate Limit:** Missing/invalid/revoked token returns `401 Unauthorized`; exceeding `60 req/min` per `mcpTokenId` returns `429 Too Many Requests`.

### 6.2 Local STDIO Bridge (`apps/mcp-stdio`)
- **Purpose:** Lets STDIO-only MCP clients (e.g. older Claude Desktop configs) connect without running any local database.
- **Behavior:** Reads newline-delimited JSON-RPC messages from `stdin`, forwards each request via `fetch` to `SYNKO_MCP_URL` with `Authorization: Bearer ${SYNKO_MCP_TOKEN}`, and writes JSON-RPC responses to `stdout` (logs strictly to `stderr`).
- **Environment variables:**
  - `SYNKO_MCP_URL` — e.g. `https://<deployment>.convex.site/mcp`
  - `SYNKO_MCP_TOKEN` — Scoped `sy_live_...` token

### 6.3 Example Remote Client Config (Cursor / Claude Desktop / VS Code)
```json
{
  "mcpServers": {
    "synko": {
      "url": "https://<deployment>.convex.site/mcp",
      "headers": {
        "Authorization": "Bearer sy_live_..."
      }
    }
  }
}
```
