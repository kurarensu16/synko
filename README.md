<p align="left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/brand/synko-horizontal-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/brand/synko-horizontal-color.svg" />
    <img alt="Synko" src="./docs/brand/synko-horizontal-color.svg" height="48" />
  </picture>
</p>

**Real-time project management for engineering teams and AI coding agents.**

Synko is a TypeScript monorepo built on **Convex**, **React 19**, and **Chakra UI v3** with a built-in **Model Context Protocol (MCP)** server and **GitHub App** integration. Human teammates in the web app and AI agents in Cursor, Claude Code, VS Code, or Windsurf execute against the same `convex/domain/*` logic, RBAC checks, ACID mutations, and immutable audit trail—so agent updates appear live on your board without polling.

---

## What's Inside

### Projects & Per-Project Access
- **Private-by-default projects** with per-project membership (`admin`, `member`, `viewer`) and project-scoped invite links, layered alongside workspace roles (`owner`, `admin`, `member`, `viewer`).
- **Project lifecycle tracking:** lead assignment, health check-ins (`on_track`, `at_risk`, `off_track`), exit-criteria goals, and guided project closure with automatic retrospective generation.
- **Zero-friction kickoff:** optionally bootstrap Cycle 1 (1–4 weeks) and initial milestones directly inside the New Project modal.

### Tasks, Kanban & SSDLC Guardrails
- **Live Board, List, and Calendar views** with drag-and-drop lanes, status/priority/type filters, `My Tasks` view, sequential task keys (`SYNK-42`), subtasks, comments, labels, and bulk CSV / Markdown / JSON import.
- **Cycle-safe dependencies:** blocking prerequisite chains validated via BFS cycle detection inside ACID mutations.
- **SDLC / SSDLC controls:** task typing (`feature`, `bug`, `chore`, `security`) and acceptance/security checklists where **AI agents are blocked from signing off `security` items** (human-only sign-off enforced in domain code).

### Planning, Delivery Signals & Releases
- **Cycles (sprints) & Milestones** with unfinished-task carry-over, horizontal timeline roadmap, and member workload strip.
- **Deterministic delivery signals:** surfaces stale in-progress/in-review tasks, unassigned urgent items, overloaded members, and mid-cycle scope creep.
- **Release readiness & changelog:** computes `ready | warnings | blocked` gates per milestone (including open blockers, unapproved specs, and unfinished security checklists) and publishes grouped Markdown release notes.

### Living Documentation Studio
- **Versioned Markdown specs** (`requirement`, `technical_spec`, `architecture`, `meeting_notes`, `general`) with full line-by-line version diffs and one-click restore.
- **Interactive reading & editing:** clickable checkboxes in Read mode with progress tracking, auto-linked inline task key pills (`SYNK-42`), `.md` drag-and-drop import, checklist-to-tasks extraction, `Ctrl/Cmd+S` save, draft recovery, and Focus Mode.
- **Spec approval gate:** `draft → in_review → approved` workflow restricted to human project admins / workspace owners; editing an approved doc automatically resets it to `in_review`.
- **Built-in templates:** RFC, ADR, PRD, STRIDE Threat Model, Incident Post-Mortem, and Meeting Notes.

### Scoped MCP Server & Human-in-the-Loop Agents
- **20 MCP Tools · 6 Resources · 6 Prompts** served over stateless Streamable HTTP (`POST /mcp`, protocol `2025-03-26`) plus a local STDIO bridge (`apps/mcp-stdio`).
- **Project-scoped onboarding:** generate `sy_live_...` Bearer tokens inside **Project Settings → MCP & AI Agents** with copy-ready snippets for Cursor, Claude Code, VS Code, Claude Desktop (`npx mcp-remote`), and Windsurf—plus a live **Test Connection** check.
- **Agent Drafts queue:** grant agents `tasks:draft` so proposed tasks land in a human review queue (`Approve` / `Reject`) instead of mutating active boards directly.
- **Defense in depth:** effective agent permissions are always `intersection(liveUserRole, tokenScopes, allowedProjectIds)`. Tokens are stored only as SHA-256 hashes and rate-limited (`60 req/min` per token).

### One-Way GitHub App Integration
- **Automatic `KEY-123` linking** for pull requests and commits via HMAC-SHA256 verified, deduplicated webhooks.
- **Strict ownership boundary:** Synko owns tasks and specs; GitHub owns code and PRs. Merging a PR updates dev status and logs `pr.merged`, but **never auto-completes a task**.

---

## Architecture

All adapters delegate strictly to `convex/domain/*`. No adapter queries or mutates tables directly.

```text
Web App (React 19 / Vite) ──▶ convex/api/*  ──┐
AI Agents (MCP HTTP/STDIO) ─▶ convex/mcp/*  ──┼──▶ convex/domain/* ──▶ Convex DB
GitHub Webhooks ────────────▶ convex/http.ts ─┘         │
                                                        └─▶ convex/domain/githubNode.ts ("use node")
```

### Monorepo Layout

```text
synko/
├── apps/
│   ├── web/              # React 19 + Vite + Chakra UI v3 dashboard (Light/Dark theme)
│   └── mcp-stdio/        # Thin STDIO-to-HTTP JSON-RPC bridge for STDIO-only MCP clients
├── convex/
│   ├── schema.ts         # Tables, indexes, and full-text search indexes
│   ├── domain/           # Core business logic, RBAC, ACID mutations, audit logging
│   ├── api/              # Public Convex queries, mutations, and actions for apps/web
│   ├── mcp/              # MCP Streamable HTTP handler, 20 tools, 6 resources, 6 prompts
│   ├── lib/              # Errors, permissions, validators, rate limiting, crypto helpers
│   └── http.ts           # /mcp, /health, /webhooks/github, /github/callback
├── packages/
│   └── shared/           # Shared Zod schemas, enums, limits, bulk task parsers
├── tests/                # Vitest + convex-test suites (domain, MCP, RBAC, tenant isolation)
└── docs/                 # Architecture, schema, API, MCP, security, UI specs & brand assets
```

### Tech Stack

| Layer | Technology |
| --- | --- |
| Backend & Realtime DB | [Convex](https://www.convex.dev/) (`convex`, `@convex-dev/auth`, `@convex-dev/rate-limiter`) |
| Frontend | React 19, Vite 6, TypeScript 5.8, Chakra UI v3, Phosphor Icons |
| Validation & Shared Types | Zod (`@synko/shared`) + Convex `v.*` validators |
| Agent Protocol | MCP Streamable HTTP (`2025-03-26`) + local STDIO bridge |
| GitHub Integration | GitHub App + Octokit (`"use node"` action isolation) |
| Monorepo & Testing | `pnpm` workspaces, Turborepo, Vitest, `convex-test` |

---

## Quick Start

### Prerequisites
- **Node.js** `>= 22`
- **pnpm** `10+` (`npm i -g pnpm`)
- A **Convex** account (free dev deployment via `npx convex dev`)

### 1. Clone and install
```bash
git clone https://github.com/kurarensu16/synko.git
cd synko
pnpm install
```

### 2. Start Convex dev backend
```bash
pnpm convex:dev
```
This links or provisions your Convex dev deployment, writes `CONVEX_URL` / `CONVEX_SITE_URL` to `.env.local`, and generates `convex/_generated/*`.

### 3. Configure frontend env
Copy the Convex URL from `.env.local` into `apps/web/.env.local` (see [`.env.example`](./.env.example)):
```env
VITE_CONVEX_URL=https://<your-deployment>.convex.cloud
```

### 4. Start the web app
In a second terminal:
```bash
pnpm dev
```
Open **http://localhost:5173/** and create an account. The first user gets a personal workspace automatically.

---

## Connecting an AI Client (MCP)

The fastest way to connect Cursor, Claude Code, VS Code, Claude Desktop, or Windsurf is directly inside Synko:

1. Open any project → **Settings → MCP & AI Agents**.
2. Create a token (starts locked to the current project; pick **Read-only**, **Safe Drafts**, or **Full Editor**).
3. Copy the auto-filled client config snippet and click **Test Connection** to verify live reachability.

### Streamable HTTP (Cursor, VS Code, Windsurf, Claude Code)
```json
{
  "mcpServers": {
    "synko": {
      "url": "https://<your-deployment>.convex.site/mcp",
      "headers": {
        "Authorization": "Bearer sy_live_YOUR_TOKEN"
      }
    }
  }
}
```

### Local STDIO Bridge (STDIO-only clients)
```bash
pnpm --filter @synko/mcp-stdio build
```
```json
{
  "mcpServers": {
    "synko": {
      "command": "node",
      "args": ["apps/mcp-stdio/dist/index.js"],
      "env": {
        "SYNKO_MCP_URL": "https://<your-deployment>.convex.site/mcp",
        "SYNKO_MCP_TOKEN": "sy_live_YOUR_TOKEN"
      }
    }
  }
}
```

---

## Optional Integrations

### GitHub App
Create a GitHub App with read-only **Metadata**, **Pull Requests**, and **Contents** permissions, subscribed to `pull_request`, `pull_request_review`, `push`, and `installation`:
- **Setup URL:** `https://<your-deployment>.convex.site/github/callback`
- **Webhook URL:** `https://<your-deployment>.convex.site/webhooks/github`

Configure backend secrets in Convex (use separate Dev and Prod GitHub Apps):
```bash
npx convex env set SITE_URL http://localhost:5173
npx convex env set APP_SIGNING_SECRET <32-byte-random-hex>
npx convex env set GITHUB_APP_ID <app-id>
npx convex env set GITHUB_APP_SLUG <app-slug>
npx convex env set GITHUB_APP_PRIVATE_KEY <base64-encoded-pem>
npx convex env set GITHUB_WEBHOOK_SECRET <webhook-secret>
```

---

## Scripts & Verification

```bash
pnpm convex:dev      # Run Convex dev backend + codegen
pnpm dev             # Run apps/web Vite dev server (http://localhost:5173)
pnpm test            # Run Vitest + convex-test suite (domain, MCP, RBAC, tenant isolation)
pnpm test:watch      # Run Vitest in watch mode
pnpm typecheck       # Type-check packages/shared, apps/*, and convex/
pnpm build           # Production TypeScript + Vite build for apps/web
pnpm mcp:stdio       # Start local STDIO MCP bridge
```

> Cross-tenant isolation tests verify that accessing another organization's documents always returns `NOT_FOUND` (never `FORBIDDEN`) to prevent ID enumeration.

---

## Production Deployment

1. **Deploy Convex backend:**
   ```bash
   npx convex deploy
   npx convex env set --prod SITE_URL https://<your-app>.vercel.app
   # Set prod GitHub App & signing secrets via `npx convex env set --prod ...`
   ```
2. **Deploy frontend (`apps/web`) on Vercel:**
   - **Root Directory:** `apps/web`
   - **Build Command:** `pnpm --filter @synko/web build`
   - **Output Directory:** `dist`
   - **Environment Variable:** `VITE_CONVEX_URL=https://<your-prod-deployment>.convex.cloud`

---

## Documentation

Read the relevant spec before changing core contracts or adding features:

| Document | Scope |
| --- | --- |
| [AGENTS.md](./AGENTS.md) | Engineering guardrails, layer boundaries, and development workflow |
| [docs/architecture.md](./docs/architecture.md) | Monorepo design, Convex ADRs, `ServiceContext`, runtime split |
| [docs/database-schema.md](./docs/database-schema.md) | Convex tables, indexes, search indexes, and task key counters |
| [docs/mcp-contract.md](./docs/mcp-contract.md) | MCP tools, resources, prompts, JSON-RPC framing, error mapping |
| [docs/api-contract.md](./docs/api-contract.md) | Public `convex/api/*` surface and `convex/http.ts` endpoints |
| [docs/security-and-auth.md](./docs/security-and-auth.md) | Auth, workspace & project RBAC, token hashing, webhook HMAC |
| [docs/github-integration.md](./docs/github-integration.md) | GitHub App OAuth flow, Octokit actions, webhook deduplication |
| [docs/ui-spec.md](./docs/ui-spec.md) | Chakra UI v3 tokens, typography, layout rules, keyboard shortcuts |
| [docs/implementation-plan.md](./docs/implementation-plan.md) | Phased roadmap and acceptance criteria |
