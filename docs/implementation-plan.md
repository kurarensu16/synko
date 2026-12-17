# Synko — Phased Implementation Plan (Convex)

> **Target Timeline:** 5–6 weeks (MVP)  
> **Build Strategy:** **MCP-first vertical slices on Convex.** Prove schema → shared `convex/domain/*` logic → pure Convex `/mcp` endpoint → real AI client *before* building the full web dashboard UI.

---

## Phase 1: Monorepo, Convex Schema & Convex Auth Foundation (Week 1)

**Goal:** Bootable monorepo with `convex/` schema pushed to local/dev Convex, `@convex-dev/auth` working (Password + Google OAuth), and `convex-test` passing.

### Deliverables
- [ ] Initialize `pnpm` workspaces + Turborepo (`convex/`, `apps/web`, `apps/mcp-stdio`, `packages/shared`).
- [ ] Configure shared TypeScript, ESLint/Prettier, and Vitest + `convex-test`.
- [ ] Implement `packages/shared`:
  - Domain enums, canonical `AppError` codes, Zod schemas (using `entityIdSchema` for Convex IDs), RBAC matrix (`owner | admin | member | viewer`), MCP scope matrix, and `PO-123` task-key parser.
- [ ] Implement `convex/` foundation:
  - `convex/schema.ts` with `...authTables` + all 16 application tables, compound indexes, and `searchIndex` definitions (`search_tasks`, `search_documents`).
  - `convex/convex.config.ts` registering `@convex-dev/rate-limiter`.
  - `convex/auth.ts` & `convex/auth.config.ts` (`@convex-dev/auth` Password + Google providers) + `auth.addHttpRoutes(http)` in `convex/http.ts`.
  - `convex/lib/*`: `context.ts`, `permissions.ts`, `errors.ts`, `crypto.ts` (V8 Web Crypto SHA-256 & timing-safe HMAC), `activity.ts`.
  - `convex/domain/organizations.ts` + `convex/api/organizations.ts` (`bootstrapMe`, `getMe`, member management).
  - `GET /health` in `convex/http.ts` + dev seed internal mutation.

### Exit Gate
- `pnpm convex:dev` deploys schema cleanly with zero TypeScript errors.
- `GET https://<deployment>.convex.site/health` returns `{ status: "ok", runtime: "convex" }`.
- Signing in with `@convex-dev/auth` triggers `api.organizations.bootstrapMe` and creates `profiles` + default workspace (`owner`).

---

## Phase 2: Core Domain Layer & First MCP Vertical Slice (Week 2)

**Goal:** An external MCP client (MCP Inspector, Cursor, or Claude Desktop) reads and mutates real Convex data over `POST /mcp` and local STDIO with full RBAC, cycle detection, and audit logs.

### Deliverables
- [ ] Implement core domain modules in `convex/domain/*` (atomic Convex mutations & indexed queries):
  - `projects.ts` (CRUD, project key validation, atomic `nextTaskNumber`)
  - `tasks.ts` (CRUD, sequential `PO-123` keys, `idempotencyKey`, `search_tasks` full-text search, `getTaskContext`)
  - `dependencies.ts` (atomic BFS cycle detection, `getProjectBlockers`)
  - `mcpTokens.ts` (V8 Web Crypto CSPRNG `sy_live_...` generator, SHA-256 hashing, live-role token context lookup, revocation, throttled `lastUsedAt`)
  - `activity.ts` (append-only logger & paginated feeds)
- [ ] Implement `convex/mcp/*` + `POST /mcp` in `convex/http.ts`:
  - Stateless Streamable HTTP JSON-mode server (`WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })`) + CORS `OPTIONS /mcp` + `@convex-dev/rate-limiter` (`60 req/min` per token).
  - First 9 tools: `list_projects`, `get_project_brief`, `create_project`, `list_tasks`, `get_task_context`, `create_task`, `update_task`, `manage_task_dependency`, `get_project_blockers`.
  - First 4 resources: `synko://projects`, `synko://projects/{id}`, `synko://projects/{id}/tasks`, `synko://tasks/{task_ref}`.
- [ ] Implement `apps/mcp-stdio` thin STDIO-to-HTTP bridge (`SYNKO_MCP_URL` + `SYNKO_MCP_TOKEN`).
- [ ] Write Vitest + `convex-test` suite covering sequential `PO-N` keys, idempotency, circular dependency rejection, and cross-tenant `NOT_FOUND` isolation.

### Exit Gate
- **Milestone 1:** Connect MCP Inspector and Cursor/Claude Desktop via both `POST /mcp` and `apps/mcp-stdio`; list projects, create a task (`PO-1`), add a dependency, reject a circular dependency, and verify `activityLogs` rows stamped with `actorType: 'agent'`.

---

## Phase 3: Documentation, Reporting, Full MCP & Public Convex API (Week 3)

**Goal:** Complete all 14 MCP tools, 6 resources, and 5 prompts, plus expose all `convex/api/*` public queries/mutations for the web dashboard.

### Deliverables
- [ ] Implement `convex/domain/documents.ts`:
  - `search_documents` full-text search, Markdown CRUD, atomic `documentVersions` snapshots, version listing, and version restore.
- [ ] Implement `convex/domain/reporting.ts`:
  - `getProjectBrief` and `getProjectReport` (status totals, date-window created/completed/merged counts, overdue/unassigned/blocked counts, recent activity).
- [ ] Finish remaining MCP primitives in `convex/mcp/*`:
  - Tools: `search_documents`, `read_document`, `upsert_document`, `get_project_report` (+ `link_github_pr` ready for Phase 4).
  - Resources: `synko://projects/{id}/documents`, `synko://projects/{id}/activity`.
  - Prompts: `project_overview`, `breakdown_feature`, `sprint_planning`, `project_health_review`, `code_review_context`.
- [ ] Implement public thin adapters in `convex/api/*`: `projects.ts`, `tasks.ts`, `dependencies.ts`, `documents.ts`, `mcpTokens.ts`, `reporting.ts`, `activity.ts`.

### Exit Gate
- Run `breakdown_feature` end-to-end in a real MCP client: reads project docs → checks existing tasks → proposes breakdown → creates approved tasks + dependencies → updates a technical spec doc (creating `v2` in `documentVersions`).
- Revoking a token immediately causes the next `POST /mcp` call to return `401 Unauthorized`.

---

## Phase 4: GitHub App & Webhook Synchronization (Week 4)

**Goal:** Connect GitHub repositories to Synko projects, backfill PRs/commits via `"use node"` Octokit actions, ingest real-time webhooks in `convex/http.ts`, and auto-link `PO-123` references.

### Deliverables
- [ ] Register Synko GitHub App (read-only Metadata, Pull Requests, Contents; webhooks pointing to `https://<deployment>.convex.site/webhooks/github`; callback pointing to `/github/callback`).
- [ ] Implement `convex/domain/githubNode.ts` (`"use node"`):
  - On-demand short-lived installation access token minting via `@octokit/app` (never persisted).
  - Fetch installation metadata, list available repos, and initial backfill of last 30 PRs & 30 commits.
- [ ] Implement `convex/domain/github.ts` + `convex/api/github.ts` + `convex/http.ts` routes:
  - Signed `state` install URL (`api.github.getInstallUrl`) and `GET /github/callback`.
  - `POST /webhooks/github` with V8 Web Crypto HMAC-SHA256 verification and atomic `githubWebhookDeliveries` deduplication.
  - `PO-123` regex extraction from PR titles, head branches, and commit messages → `taskGithubLinks` (`auto_detected`).
  - Manual PR linking/unlinking via `api.github.linkPullRequest` and `link_github_pr` MCP tool.
- [ ] Hydrate `linkedPullRequests` and `linkedCommits` in `tasks.getTaskContext` and `reporting.getProjectBrief`.
- [ ] Write `convex-test` integration tests with recorded GitHub webhook fixtures (valid signature, bad signature, duplicate delivery, PR merge verifying task stays `in_review` and is **not** marked `done`).

### Exit Gate
- Opening a PR titled `[PO-1] Add auth` automatically links to `PO-1`; merging it updates PR state to `merged` and writes `pr.merged` to `activityLogs` without completing `PO-1`.
- Calling `get_task_context("PO-1")` via MCP returns the linked PR and commits.

---

## Phase 5: Live Reactive Web Dashboard (Week 5)

**Goal:** Build the developer-oriented React + Vite + Chakra UI v3 dashboard wired directly to live Convex `useQuery` / `useMutation` hooks (strictly following `docs/ui-spec.md`).

### Deliverables
- [ ] Chakra UI v3 theme (`apps/web/src/theme/system.ts` with Graphite + Cobalt semantic tokens, Geist Sans/Mono, compact recipes), custom `StatusIcon`/`PriorityIcon`/`GitHubIcons`, `@convex-dev/auth/react` auth screens, `bootstrapMe` flow, `cmdk` (`Cmd+K`), and `224px` collapsible sidebar (`Workspace` / `Projects` / `Integrations` / `Settings`).
- [ ] **Workspace Overview & My Tasks:** Live active projects, assigned tasks, recent workspace activity.
- [ ] **Project Overview:** Live task stats, blockers list, connected repos, recent activity feed.
- [ ] **Tasks (Live Kanban + List View):**
  - Drag-and-drop Kanban columns (`backlog`, `todo`, `in_progress`, `in_review`, `done`) calling `api.tasks.moveCard`—cards created by MCP agents pop onto the board live!
  - Filterable list view (status, priority, assignee, search, overdue, unassigned).
  - Task detail drawer/page: Markdown description, assignee/priority/dates, subtasks, dependency/blocker editor, linked GitHub PRs & commits, and live task activity feed.
- [ ] **Documentation:** Live doc list + type filter + `searchIndex` search, Markdown editor with preview, version history drawer (`user` vs. `agent` badges), and one-click restore.
- [ ] **Development:** Connected GitHub repos, live open/merged PR table with linked task pills (`PO-12`), recent commits list, and GitHub App installation settings.
- [ ] **MCP Connections Settings (Flagship Settings Screen):**
  - Live `CONVEX_SITE_URL + "/mcp"` endpoint + copyable config snippets (Cursor, Claude Desktop, VS Code, local STDIO).
  - Create scoped token modal (name, scopes, optional project allowlist, optional expiry) displaying raw `sy_live_...` token **once**.
  - Active tokens table (`tokenPrefix`, scopes, `lastUsedAt`, one-click **Revoke**) + live `actorType: 'agent'` activity feed.
- [ ] **Activity Timeline:** Real-time feed filterable by `All / Humans / AI Agents / GitHub`.

### Exit Gate
- Open the Kanban board in a browser, ask an AI agent (Cursor / Claude Desktop) to break down a feature via MCP, and watch the new tasks, dependencies, and activity rows stream live onto the dashboard without refreshing.

---

## Phase 6: Security Hardening, E2E Testing & Production Deploy (Week 6)

**Goal:** Verify all security invariants, pass Playwright E2E flows, and ship to Convex Cloud + Vercel.

### Deliverables
- [ ] **Security & Tenant-Isolation Suite (`convex-test`):**
  - Cross-tenant isolation across every `convex/api/*` function and all 14 MCP tools (Org A always gets `NOT_FOUND` on Org B data).
  - Role enforcement (`viewer` cannot write; `member` cannot create projects, delete tasks, or connect GitHub; `admin` cannot delete projects or demote `owner`).
  - Scope & allowlist enforcement (`tasks:read` token rejected on `create_task`; `projectIds`-restricted token gets `NOT_FOUND` on unlisted project).
  - Live role demotion immediately restricts existing MCP tokens.
- [ ] **E2E Tests (Playwright):**
  - Sign in → create project → create & drag Kanban task → edit doc & restore version → generate & revoke MCP token → verify MCP-created task appears live in the UI.
- [ ] **Deployment & CI/CD:**
  - GitHub Actions workflow (`typecheck` + `lint` + `test` on PRs).
  - Deploy production Convex backend (`npx convex deploy`) with production env vars (`npx convex env set --prod ...`).
  - Deploy `apps/web` to Vercel (`VITE_CONVEX_URL`).
  - Verify live HTTPS `POST https://<prod>.convex.site/mcp` from an external MCP client.
  - Write root `README.md` with local setup, `.env.example`, and MCP connection guide.

---

## MVP Definition of Done (Acceptance Checklist)

MVP is complete when all 10 scenarios pass in production:
1. An authenticated MCP client lists projects belonging to its workspace.
2. An authenticated MCP client creates and updates tasks (`PO-N`) with idempotency support, and cards appear **live** on the web Kanban board.
3. An MCP client from Org A receives `NOT_FOUND` when targeting any Org B project, task, or document.
4. An MCP client searches, reads, and updates Markdown docs while preserving prior revisions in `documentVersions`.
5. An MCP client identifies blocked tasks and rejects circular dependencies.
6. A GitHub PR referencing `PO-N` auto-links to that task via webhook (and deduplicates retried deliveries).
7. Merging a linked PR updates PR state to `merged` without auto-completing the task.
8. Every human, agent, and GitHub mutation appears live in `activityLogs` with accurate `actorType`.
9. Revoking an MCP token in the dashboard immediately invalidates subsequent MCP requests (`401`).
10. Human edits in the web dashboard and AI edits via MCP stay seamlessly synchronized through one shared `convex/domain/*` layer.
