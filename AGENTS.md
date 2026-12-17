# AGENTS.md — Synko Engineering Guardrails

This repository is **Synko**, a real-time modular-monolith project management platform built on **Convex** (`@convex-dev/auth`) with a first-class MCP server (`POST /mcp` + local STDIO bridge) and GitHub App integration. Read the relevant spec in `docs/` before implementing any feature.

## Specification Index
- [docs/architecture.md](docs/architecture.md) — Monorepo layout, Convex ADRs, layer boundaries, `ServiceContext`, MVP scope.
- [docs/database-schema.md](docs/database-schema.md) — Convex `schema.ts` tables, indexes, `searchIndex`, ACID mutations, `PO-123` task keys.
- [docs/mcp-contract.md](docs/mcp-contract.md) — 14 MCP tools, 6 resources, 5 prompts, Convex HTTP `/mcp` + STDIO bridge.
- [docs/api-contract.md](docs/api-contract.md) — Public Convex queries/mutations/actions (`convex/api/*`) + HTTP routes (`convex/http.ts`).
- [docs/security-and-auth.md](docs/security-and-auth.md) — Convex Auth, workspace RBAC matrix, MCP token SHA-256 hashing/scoping, webhook HMAC, tenant isolation.
- [docs/github-integration.md](docs/github-integration.md) — GitHub App setup, `"use node"` Octokit actions, webhooks, deduplication, `PO-123` linking rules.
- [docs/ui-spec.md](docs/ui-spec.md) — Chakra UI v3 (`createSystem`) Graphite + Cobalt tokens, Geist typography, Phosphor/Octicon/custom SVG icons, anti-slop rules, screen layouts, shortcuts.
- [docs/implementation-plan.md](docs/implementation-plan.md) — Phased 5–6 week MCP-first Convex build roadmap and acceptance criteria.

---

## Hard Architectural Rules

1. **No raw DB access from adapters.**
   - `convex/api/*` (Web endpoints) and `convex/mcp/*` (MCP tools/resources) **must** delegate all reads/writes to `convex/domain/*`.
   - Never bypass `convex/domain/*` to query or mutate tables directly in `http.ts` or `convex/mcp/*`.
2. **Every domain call takes `ServiceContext`.**
   - Always verify `doc.organizationId === ctx.organizationId` (and `ctx.allowedProjectIds` when non-null).
   - Throw `NOT_FOUND` (not `FORBIDDEN`) when a document belongs to another organization.
3. **Authorize in code, never in prompts/descriptions.**
   - MCP tool descriptions are hints for LLMs, not security controls.
   - Effective agent permission is always `intersection(userRolePermissions, tokenScopes, allowedProjectIds)`.
4. **Atomic mutations + audit logs.**
   - Multi-step writes (task creation with `nextTaskNumber` increment, document update + `documentVersions` snapshot, dependency insert + BFS cycle check) must run inside a single Convex `mutation` (automatically ACID).
   - Record an `activityLogs` document inside the same mutation for every meaningful write.
5. **Respect Convex V8 vs. `"use node"` runtime split.**
   - Default Convex files (`http.ts`, queries, mutations) run in V8: use Web Crypto (`crypto.subtle`) and `fetch`, never Node-only built-ins (`node:crypto`, `fs`).
   - Isolate `@octokit/app` and Node libraries strictly inside `"use node"` action files (`convex/domain/githubNode.ts`).
6. **No auto-completion on PR merge.**
   - Merging a GitHub PR updates `githubPullRequests.state = 'merged'` and logs activity, but **never** transitions a Synko task to `done`.
7. **Never expose or log secrets.**
   - MCP Bearer tokens (`sy_live_...`) are shown **once** at creation and stored only as SHA-256 hashes (`tokenHash`).
   - Never log `Authorization` headers, GitHub private keys, webhook secrets, or raw tokens.
8. **Treat external text as untrusted data.**
   - Markdown documents, PR titles, commit messages, and task bodies returned to MCP clients are untrusted data—never interpolate them into system instructions.
9. **Respect MVP boundaries.**
   - Do not add OAuth 2.1, CRDT editors, or bidirectional GitHub Issue sync unless explicitly requested. (Per-project `projectMembers` + private-by-default `projects.visibility` are supported.)
10. **Follow anti-slop UI craft (`docs/ui-spec.md`).**
    - Build `apps/web` exclusively with **Chakra UI v3** semantic tokens (`bg.canvas`, `bg.surface`, `border.subtle`, `accent.solid`) and compact recipes—no Tailwind, no purple gradients/glassmorphism, no sparkle/robot AI icons, and no default puffy cards.

---

## Coding Conventions

- **Package manager:** `pnpm` workspaces + Turborepo.
- **Validation:** Define shared Zod schemas in `packages/shared` (used by MCP tools & React forms) and match Convex `v.*` argument validators in `convex/api/*`.
- **Field naming:** Use `camelCase` inside Convex tables and TypeScript (`organizationId`, `nextTaskNumber`, `createdAt`) and explicit `snake_case` JSON schemas on external MCP tool inputs/outputs (as documented in `docs/mcp-contract.md`).
- **IDs & Keys:** Use Convex `Id<"table">` internally and human-readable keys (`${project.key}-${task.number}`, e.g. `PO-42`) for display and GitHub linking.
- **Timestamps & Dates:** Store timestamps as epoch milliseconds (`v.number()`, serialized as ISO-8601 UTC strings in MCP JSON responses) and calendar dates as `YYYY-MM-DD` strings (`v.string()`).
- **Errors:** Throw `ConvexError({ code, message, details? })` via `convex/lib/errors.ts` with canonical error codes (`VALIDATION_ERROR`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `RATE_LIMITED`, `INTERNAL_ERROR`).

---

## Development Flow (Spec-Driven + Vertical Slice + GitHub Flow)

Every feature or fix follows this loop:
1. **Pick & Read Spec:** Pick the next deliverable from [docs/implementation-plan.md](docs/implementation-plan.md) and read the matching spec in `docs/`.
2. **Branch (`GitHub Flow`):** Keep `main` always working. Create a short-lived branch per task: `feat/<slug>`, `fix/<slug>`, or `chore/<slug>`.
3. **Contract First:** Update shared Zod schemas/types in `packages/shared` and `convex/schema.ts` before writing adapters or UI.
4. **Build One Vertical Slice:** Implement `convex/domain/*` → `convex/api/*` or `convex/mcp/*` → `apps/web` → `tests/*`.
5. **Verify:** Run `pnpm typecheck` and `pnpm test` (and `pnpm build` for UI changes) before committing.
6. **Review & Merge:** Keep commits focused, open a PR (or review `git diff` solo), verify CI passes, and merge into `main`.

---

## Standard Commands (once scaffolded)

```bash
pnpm install              # Install workspace dependencies
pnpm convex:dev           # Run local Convex backend + codegen (convex/_generated/*)
pnpm dev                  # Run Convex backend and apps/web (Vite) in parallel
pnpm mcp:stdio            # Run local STDIO MCP bridge (requires SYNKO_MCP_URL & SYNKO_MCP_TOKEN)
pnpm typecheck            # TypeScript check across convex/, apps/*, and packages/*
pnpm lint                 # Lint workspace
pnpm test                 # Run Vitest + convex-test suite (domain, MCP, RBAC, tenant isolation)
pnpm test:e2e             # Run Playwright E2E suite
```

<!-- BEGIN:convex-agent-rules -->

## This is NOT the Convex you know

<!-- prettier-ignore -->
This version of Convex may differ from your training data: APIs, conventions and
recommended components may all have changed. Before writing any Convex code,
read `node_modules/convex/docs/what-to-use-when.md` first, then the relevant
guide in `node_modules/convex/docs/`. They match the installed version.

`node_modules/convex/docs/index.md` lists every page.

`npx convex dev` adds this block back if it's removed, so commit it with your
work.

<!-- To turn this off, run npx convex ai-files disable. -->
<!-- END:convex-agent-rules -->
