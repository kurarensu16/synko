# Synko — System Architecture

> **Status:** Locked for MVP  
> **Scope:** Full-stack, real-time software project management platform built on **Convex** with a first-class MCP server and GitHub App integration.

## 1. Product Vision & Core Principles

Synko is an AI-accessible project management platform that connects **planning, technical documentation, tasks, and GitHub development activity** in one live reactive backend usable by both humans and external MCP clients (Claude Desktop, Cursor, Windsurf, VS Code, etc.).

### Non-Negotiable Principles
1. **Single source of truth:** The web dashboard (`convex/api/*`), the MCP server (`convex/mcp/*` via `POST /mcp`), and GitHub webhooks (`POST /webhooks/github`) all invoke the exact same domain logic in `convex/domain/*`.
2. **Real-time by default:** Because the web dashboard subscribes to Convex queries directly (`useQuery`), every task creation, status transition, document edit, or GitHub PR sync performed by an AI agent appears live in the browser without polling or custom WebSockets.
3. **MCP is an adapter, not the app:** Business rules, validation, authorization, dependency cycle checks, and audit logging live strictly in `convex/domain/*`. MCP tool handlers never bypass `convex/domain/*` or touch `ctx.db` directly.
4. **Human-controlled & traceable:** Every mutation writes an immutable row to `activityLogs` inside the same ACID Convex transaction, stamped with `actorType` (`user | agent | system`) and optional `mcpTokenId`. Document edits snapshot prior versions in `documentVersions`.
5. **One-way GitHub boundary:** Synko owns tasks, dependencies, and documentation. GitHub owns repositories, branches, commits, and pull requests. Merging a PR updates linked development status—it **never** automatically marks a task `done`.
6. **No built-in AI orchestration:** External MCP clients supply the LLM and reasoning loop. Synko provides structured context, safe mutations, and reusable workflow prompts.

---

## 2. Locked Technical Decisions (ADRs)

| Decision | Choice | Rationale |
|---|---|---|
| Architecture | Serverless modular monolith on **Convex** (`pnpm` + Turborepo) | Eliminates separate REST API server, ORM migrations, WebSocket infra, and Railway hosting |
| Database & Realtime | **Convex** (TypeScript schema, ACID mutations, reactive queries, built-in `searchIndex`) | Atomic transactions for `PO-123` numbering & doc versioning + live agent-to-dashboard UI updates |
| Web Authentication | **Convex Auth** (`@convex-dev/auth` — Password + Google OAuth) | Open-source, built directly into Convex, zero third-party auth vendor |
| MCP Auth (MVP) | Scoped, revocable Bearer API keys (`sy_live_...`, SHA-256 hashed via Web Crypto) | Works across every MCP client in 1–2 days; OAuth 2.1 deferred to v1.1 |
| Remote MCP Transport | **Convex HTTP Action** (`POST /mcp`, stateless Streamable HTTP JSON mode) | Zero extra backend servers; scales and deploys atomically with Convex |
| Local MCP Transport | Thin STDIO bridge (`apps/mcp-stdio`) forwarding to `POST /mcp` | Zero duplicated tool code; needs only `SYNKO_MCP_URL` + `SYNKO_MCP_TOKEN` |
| Authorization (MVP) | Workspace-level RBAC (`owner`, `admin`, `member`, `viewer`) | Simple, auditable, enforced in code inside `convex/domain/*`; `organizationId` scoped on all entities |
| Frontend | React + TypeScript + Vite + **Chakra UI v3** + `convex/react` | Fast developer-centric SPA with custom Graphite/Cobalt semantic tokens and live Convex subscriptions |
| Validation | Zod (`packages/shared`) + Convex `v.*` validators | Shared schemas across React forms, MCP tools, and Convex boundaries |
| GitHub Integration | GitHub App + `@octokit/app` (in `"use node"` actions) + HMAC webhooks (`http.ts`) | Scoped repo access, short-lived installation tokens, verified & deduplicated webhooks |
| Testing | Vitest + `convex-test` (unit/domain/MCP/isolation) + Playwright (E2E) | Fast in-memory Convex transaction testing + real browser verification |
| Deployment | **Vercel** (`apps/web`) + **Convex Cloud** (`convex/`) | Two-piece zero-ops deployment; no database pool or container management |

---

## 3. Logical Architecture

```mermaid
flowchart TD
    subgraph Clients
        WEB["Web Dashboard<br/>React + Vite + convex/react"]
        MCP_HTTP["Remote MCP Clients<br/>Streamable HTTP (JSON mode)"]
        MCP_STDIO["Local MCP Clients<br/>apps/mcp-stdio Bridge"]
        GH_WH["GitHub Webhooks"]
    end

    subgraph ConvexBackend["Convex Backend (convex/)"]
        PUBLIC_API["Public Convex API<br/>convex/api/*<br/>(Queries, Mutations, Actions)"]
        HTTP_ROUTER["Convex HTTP Router<br/>convex/http.ts"]
        MCP_ADAPTER["MCP Adapter<br/>convex/mcp/*<br/>(Tools, Resources, Prompts)"]
        AUTH_LAYER["Auth & Context Layer<br/>Convex Auth / MCP Token / HMAC"]
        DOMAIN["Shared Domain Layer<br/>convex/domain/*<br/>(RBAC, Cycle Check, Audit)"]
        NODE_ACT["Node Actions ('use node')<br/>convex/domain/githubNode.ts"]
        CONVEX_DB[("Convex Document DB<br/>ACID + Reactive + searchIndex")]
    end

    subgraph External
        GH_API["GitHub REST API<br/>(Octokit)"]
    end

    WEB -->|WebSocket reactive| AUTH_LAYER --> PUBLIC_API --> DOMAIN
    MCP_STDIO -->|HTTPS JSON-RPC| MCP_HTTP
    MCP_HTTP -->|POST /mcp| HTTP_ROUTER --> AUTH_LAYER --> MCP_ADAPTER --> DOMAIN
    GH_WH -->|POST /webhooks/github| HTTP_ROUTER --> AUTH_LAYER --> DOMAIN

    DOMAIN --> CONVEX_DB
    DOMAIN -. schedules/calls .-> NODE_ACT --> GH_API
```

---

## 4. Repository Structure

```text
Synko/
├── convex/                        # Convex backend (schema, auth, domain, public API, HTTP/MCP)
│   ├── schema.ts                  # authTables + 16 application tables, indexes, searchIndexes
│   ├── auth.ts                    # @convex-dev/auth config (Password + Google OAuth)
│   ├── auth.config.ts
│   ├── http.ts                    # HTTP routes: /health, /mcp, /github/callback, /webhooks/github
│   ├── lib/
│   │   ├── context.ts             # ServiceContext builder (Convex Auth or MCP Bearer token)
│   │   ├── permissions.ts         # RBAC & MCP scope enforcement (assertPermission)
│   │   ├── errors.ts              # Canonical AppError / ConvexError helpers
│   │   ├── crypto.ts              # V8 Web Crypto SHA-256 & timing-safe HMAC-SHA256
│   │   └── activity.ts            # Transactional activityLogs writer
│   ├── domain/                    # Single source of truth for all business logic
│   │   ├── organizations.ts
│   │   ├── projects.ts
│   │   ├── tasks.ts
│   │   ├── dependencies.ts
│   │   ├── documents.ts
│   │   ├── github.ts
│   │   ├── githubNode.ts          # "use node" actions for @octokit/app & repo backfill
│   │   ├── mcpTokens.ts
│   │   ├── reporting.ts
│   │   └── activity.ts
│   ├── api/                       # Public queries/mutations/actions called by apps/web
│   │   ├── organizations.ts
│   │   ├── projects.ts
│   │   ├── tasks.ts
│   │   ├── dependencies.ts
│   │   ├── documents.ts
│   │   ├── github.ts
│   │   ├── mcpTokens.ts
│   │   ├── reporting.ts
│   │   └── activity.ts
│   └── mcp/                       # MCP server adapter (called by http.ts /mcp)
│       ├── server.ts              # Stateless Streamable HTTP JSON-RPC handler
│       ├── tools.ts               # 14 MCP tools calling convex/domain/*
│       ├── resources.ts           # 6 synko:// resources
│       └── prompts.ts             # 5 reusable workflow prompts
├── apps/
│   ├── web/                       # React + Vite + Chakra UI v3 SPA
│   │   ├── src/
│   │   │   ├── theme/             # Chakra v3 createSystem tokens, semanticTokens & compact recipes
│   │   │   ├── components/        # Reusable UI primitives + StatusIcon, PriorityIcon, GitHubIcons
│   │   │   ├── features/          # overview, tasks, documents, github, activity, mcp-settings
│   │   │   ├── layouts/           # App shell + workspace/project sidebar
│   │   │   └── routes/            # Route definitions & Convex Auth guards
│   │   └── package.json
│   └── mcp-stdio/                 # Thin local STDIO-to-HTTP bridge for desktop MCP clients
│       ├── src/index.ts
│       └── package.json
├── packages/
│   └── shared/                    # Zod schemas, domain enums, error codes, RBAC matrix, PO-123 parser
├── docs/                          # Technical specifications (this folder)
├── AGENTS.md                      # Coding guardrails & commands for AI agents
├── convex.json
├── package.json
├── pnpm-workspace.yaml
└── turbo.json
```

### Dependency & Layer Boundaries (Strictly Enforced)
- `packages/shared` depends on nothing internal (pure TypeScript + Zod; safe in V8, Node, and browser).
- `convex/domain/*` is the **only** layer that reads/writes application tables via `ctx.db`.
- `convex/api/*` (Web adapter) validates auth via `@convex-dev/auth`, builds `ServiceContext`, and delegates immediately to `convex/domain/*`.
- `convex/mcp/*` (MCP adapter) authenticates Bearer tokens via `convex/domain/mcpTokens`, builds `ServiceContext`, and delegates strictly to `convex/domain/*` (via internal queries/mutations/actions)—**never** touching raw tables directly.
- `apps/web` talks exclusively to `convex/api/*` through `convex/react` hooks and imports shared types/schemas from `packages/shared`.
- `apps/mcp-stdio` talks exclusively to `POST <CONVEX_SITE_URL>/mcp` over HTTPS with `Authorization: Bearer <SYNKO_MCP_TOKEN>`.

---

## 5. Request Context & Execution Model

Every domain function in `convex/domain/*` receives a mandatory `ServiceContext`:

```ts
export interface ServiceContext {
  userId: Id<'users'>;                 // Convex Auth user ID
  profileId: Id<'profiles'>;           // profiles._id
  organizationId: Id<'organizations'>; // Active workspace scope
  role: OrgRole;                       // 'owner' | 'admin' | 'member' | 'viewer'
  actorType: 'user' | 'agent' | 'system';
  mcpTokenId?: Id<'mcpTokens'>;        // Present when actorType === 'agent'
  tokenScopes?: McpTokenScope[];       // Present when actorType === 'agent'
  allowedProjectIds?: Id<'projects'>[] | null; // null = all org projects; array = subset
}
```

### Why this matters
1. **No ambient trust:** Every indexed query scopes explicitly by `ctx.organizationId` (and checks `allowedProjectIds` when non-null).
2. **Unified permission checks:** Effective permissions for an MCP agent are `intersection(userRolePermissions, tokenScopes, allowedProjectIds)`. An MCP token can **never** escalate beyond its owning user's live workspace role.
3. **Automatic audit trails:** Every domain mutation writes to `activityLogs` inside the **same Convex mutation transaction**, guaranteeing zero drift between data changes and audit history.

---

## 6. Standardized Error Handling

Domain functions throw structured `ConvexError` payloads using canonical error codes from `packages/shared`:

| Error Code | HTTP Status (`/mcp` / webhooks) | Meaning |
|---|---|---|
| `VALIDATION_ERROR` | `400` | Invalid Zod input or domain invariant violation |
| `UNAUTHORIZED` | `401` | Missing, expired, or revoked Convex Auth session or MCP token |
| `FORBIDDEN` | `403` | Role, token scope, or project scope denies action |
| `NOT_FOUND` | `404` | Resource missing or outside caller's organization |
| `CONFLICT` | `409` | Duplicate slug/key, circular dependency, or state conflict |
| `RATE_LIMITED` | `429` | Per-token rate limit exceeded |
| `INTERNAL_ERROR` | `500` | Unexpected failure (sanitized message) |

> **Tenant-isolation rule:** Accessing a document belonging to another organization returns `NOT_FOUND` (never `FORBIDDEN`) so document IDs cannot be enumerated across tenants.

---

## 7. MVP Scope & Explicit Non-Goals

### Included in MVP
- **Auth & Workspace:** Convex Auth (email/password + Google OAuth), automatic default workspace & profile bootstrap on first sign-in, workspace-level RBAC (`owner | admin | member | viewer`).
- **Projects:** CRUD, project key (`PO`), status lifecycle (`planning | active | on_hold | completed | archived`), live task status counters.
- **Tasks & Dependencies:** CRUD, sequential keys (`PO-123`), real-time Kanban board & list view, priority/assignee/dates, subtasks (`parentTaskId`), dependency links with cycle prevention, blocker detection.
- **Documentation:** Markdown documents, immutable version history (`documentVersions`) with one-click restore, Convex full-text `searchIndex`.
- **GitHub Integration:** GitHub App installation, repo linking, PR & commit ingestion via webhooks + `"use node"` Octokit backfill, `PO-123` auto-detection and manual PR-to-task linking.
- **MCP Server:** 14 tools, 6 resources, 5 prompts over stateless Streamable HTTP (`POST /mcp` on Convex) + local STDIO bridge (`apps/mcp-stdio`), backed by scoped revocable Bearer API keys.
- **Activity & Settings:** Real-time human/agent activity timeline + dedicated **MCP Connections** settings screen.

### Explicitly Deferred (Post-MVP)
- Milestones & sprint velocity analytics
- Per-project RBAC overrides (`projectMembers`)
- OAuth 2.1 + Dynamic Client Registration for remote MCP (planned for v1.1)
- Collaborative CRDT text editing inside Markdown docs (real-time whole-doc refresh is included via Convex, not Google-Docs character-by-character cursors)
- Bidirectional GitHub Issues sync
- Vector search / RAG / built-in LLM chat inside Synko
- Jira / Linear / GitLab integrations
- Time tracking, billing, and native mobile apps
