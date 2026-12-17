# Synko — Security, Authentication & Authorization Specification

> **Security Boundaries:**  
> 1. Web Dashboard (`@convex-dev/auth` JWT → `convex/api/*`)  
> 2. MCP Clients (`Scoped Bearer API Key` → `POST /mcp` & `apps/mcp-stdio`)  
> 3. GitHub Ingress (`GitHub App Private Key` in `"use node"` actions + `HMAC-SHA256` in `convex/http.ts`)

---

## 1. Authentication Boundaries

### 1.1 Web Dashboard (`@convex-dev/auth`)
- **Providers configured in `convex/auth.ts`:**
  - `Password` (email + password sign-up/sign-in with minimum `10`-character password enforcement and generic `"Invalid email or password"` error messages to prevent account enumeration)
  - `Google` (OAuth 2.0 via `AUTH_GOOGLE_ID` + `AUTH_GOOGLE_SECRET`, whitelisting exact redirect URIs only—no wildcards)
- **Session Verification in Convex:**
  - Every public function in `convex/api/*` calls `getAuthUserId(ctx)` from `@convex-dev/auth/server`.
  - If `userId === null`, immediately throw `UNAUTHORIZED`.
  - Resolve the caller's `profiles` row (`by_user`) and active `organizationMembers` row (`by_org_user` or primary workspace).
  - Build `ServiceContext` with `actorType: 'user'`.
- **No Raw Table Access:** Clients can only call explicitly exported public functions in `convex/api/*`. All domain logic in `convex/domain/*` uses `internalQuery`, `internalMutation`, and `internalAction` (or pure helper functions not exported as public endpoints), so clients can never bypass `ServiceContext` checks.

### 1.2 MCP Authentication (MVP: Scoped Bearer API Keys)
- **Format:** `sy_live_<48 hex chars>` (192 bits of entropy generated via Web Crypto `crypto.getRandomValues(new Uint8Array(24))`).
- **Caps & Defaults:** Maximum **20 active (non-revoked) MCP tokens per user per workspace**. The dashboard creation modal defaults to a **90-day expiration** (non-expiring tokens require explicit opt-in).
- **Prefix:** First 14 characters (e.g. `sy_live_9f3a1c`) stored in `mcpTokens.tokenPrefix` for UI identification.
- **Storage:** Only `SHA-256(rawToken)` (64-char lowercase hex computed via `crypto.subtle.digest('SHA-256', ...)`) is stored in `mcpTokens.tokenHash`. Raw tokens are returned **once** at creation time and never retrievable again.
- **Validation on Every `/mcp` Request:**
  1. Extract `Authorization: Bearer <rawToken>` in `convex/http.ts`. Return `401 Unauthorized` if missing or malformed.
  2. Hash `<rawToken>` with `crypto.subtle.digest('SHA-256', ...)` in V8.
  3. Call internal query `internal.domain.mcpTokens.resolveTokenContext({ tokenHash })`:
     - Look up `mcpTokens` via `by_token_hash`.
     - Reject (`401`) if missing, `revokedAt !== undefined`, or `expiresAt !== undefined && expiresAt <= Date.now()`.
     - Look up `organizationMembers` via `by_org_user` to fetch the token owner's **live role**. Reject (`401`) if user is no longer a workspace member.
  4. Construct `ServiceContext`:
     - `actorType: 'agent'`
     - `userId`, `profileId`, `organizationId`
     - `role: membership.role` (live role, so demoting a member immediately narrows their existing tokens!)
     - `mcpTokenId: token._id`
     - `tokenScopes: token.scopes`
     - `allowedProjectIds: token.projectIds ?? null`
  5. Enforce per-token rate limit (`60 req/min`) via `@convex-dev/rate-limiter`.
  6. If `token.lastUsedAt` is undefined or `> 60_000ms` old, schedule `ctx.scheduler.runAfter(0, internal.domain.mcpTokens.touchLastUsed, { tokenId })`.
- **v1.1 Upgrade Path (OAuth 2.1):** Because `ServiceContext` already abstracts `actorType`, `tokenScopes`, and `allowedProjectIds`, adding OAuth 2.1 + Protected Resource Metadata in v1.1 only extends the bearer resolver in `convex/http.ts`—zero changes to `convex/domain/*` or `convex/mcp/*`.

---

## 2. Workspace RBAC Permission Matrix (MVP)

Single-layer workspace roles (`organizationMembers.role`):

| Capability | `owner` | `admin` | `member` | `viewer` |
|---|---|---|---|---|
| View workspace, projects, tasks, docs, GitHub activity, reports | Yes | Yes | Yes | Yes |
| Delete projects & transfer workspace ownership | Yes | No | No | No |
| Manage workspace settings & members/roles | Yes | Yes* | No | No |
| Create, update, and archive projects | Yes | Yes | No | No |
| Connect/disconnect GitHub App & repositories | Yes | Yes | No | No |
| Create & update tasks, dependencies, and PR links | Yes | Yes | Yes | No |
| Hard-delete tasks or documents (Web UI only) | Yes | Yes | No | No |
| Create, edit, and restore document versions | Yes | Yes | Yes | No |
| Create & revoke **own** MCP tokens (within role ceiling) | Yes | Yes | Yes | Yes (`*:read` only) |
| View & revoke **any** workspace member's MCP tokens | Yes | Yes | No | No |

*\*Admins cannot demote or remove an `owner`, and the last `owner` of a workspace cannot be removed or demoted.*

---

## 3. MCP Token Scopes & Enforcement

### Available Scopes
| Scope | Grants Access To | Minimum User Role Required |
|---|---|---|
| `projects:read` | `list_projects`, `get_project_brief`, `get_project_report`, project/activity resources | `viewer` |
| `projects:write` | `create_project` | `admin` |
| `tasks:read` | `list_tasks`, `get_task_context`, `get_project_blockers`, task resources | `viewer` |
| `tasks:write` | `create_task`, `update_task`, `manage_task_dependency` | `member` |
| `documents:read` | `search_documents`, `read_document`, document resources | `viewer` |
| `documents:write` | `upsert_document` | `member` |
| `github:read` | Linked PR/commit visibility inside task context & project brief | `viewer` |
| `github:write` | `link_github_pr` | `member` |

### Effective Permission Rule (`convex/lib/permissions.ts`)
Every domain handler calls `assertPermission(serviceCtx, { minRole, scope, projectId? })`:
1. **Role check:** `roleRank(serviceCtx.role) >= roleRank(minRole)` else throw `FORBIDDEN`.
2. **Scope check (when `serviceCtx.actorType === 'agent'`):** `serviceCtx.tokenScopes.includes(scope)` else throw `FORBIDDEN`.
3. **Project allowlist check (when `serviceCtx.allowedProjectIds !== null` and `projectId` is given):** `serviceCtx.allowedProjectIds.includes(projectId)` else throw `NOT_FOUND`.
4. **Tenant check:** After loading any document by ID, verify `doc.organizationId === serviceCtx.organizationId`. If mismatched, throw `NOT_FOUND` (never `FORBIDDEN`) to prevent cross-tenant ID enumeration.

---

## 4. Threat Model & Mitigations

| Threat | Concrete Mitigation |
|---|---|
| **Cross-tenant data leakage** | Mandatory `organizationId` verification on every document read/write in `convex/domain/*` + automated `convex-test` cross-tenant suite asserting `NOT_FOUND` across every public function and all 14 MCP tools |
| **Bypassing domain layer** | All domain functions are `internal*` or unexported TS helpers; only `convex/api/*` (Web) and `convex/http.ts` (HTTP) are exposed externally |
| **Token privilege escalation** | `mcpTokens.create` rejects scopes exceeding caller's role; `/mcp` re-checks live `organizationMembers.role` on every request |
| **Leaked MCP token** | Stored as SHA-256 hash only; never logged; instant revocation (`revokedAt`) from MCP Connections screen; optional `projectIds` allowlist and `expiresAt` |
| **Prompt injection via docs / GitHub PRs** | Markdown docs, PR titles, and commit messages are returned strictly as JSON string fields; MCP server has no shell/code-exec or arbitrary outbound fetch tools; destructive deletes are omitted from MCP tools |
| **Runaway agent loops / abuse** | `@convex-dev/rate-limiter` (`60 req/min` per `mcpTokenId` on `/mcp`), `idempotencyKey` support on `create_task`, max payload sizes (`20KB` task description, `200KB` document content), pagination cap (`limit <= 100`) |
| **AI-corrupted specs or tasks** | Every document edit appends an immutable `documentVersions` snapshot with one-click restore; every mutation writes an `activityLogs` row stamped with `actorType: 'agent'` and `mcpTokenId` |
| **Forged or replayed GitHub webhooks** | Raw-body HMAC-SHA256 verification using Web Crypto `crypto.subtle` + constant-time comparison against `X-Hub-Signature-256`; delivery deduplication via `githubWebhookDeliveries.by_delivery_id` |
| **GitHub App callback CSRF & open redirects** | `api.github.getInstallUrl` mints an HMAC-signed, 10-minute `state` payload binding `{ organizationId, userId, profileId, nonce, exp }` verified on `GET /github/callback`; post-callback redirect is hardcoded to `${SITE_URL}/settings/integrations/github` (never accepts a user-supplied `redirect_to`) |
| **Supply-chain drift** | `@modelcontextprotocol/sdk` pinned to an exact version (no `^`); GitHub Actions runs `pnpm audit --audit-level=high` on every PR |
| **Unsafe runtime leaks** | Never log `Authorization` headers, `X-Hub-Signature-256`, `GITHUB_APP_PRIVATE_KEY`, `GITHUB_WEBHOOK_SECRET`, or raw `sy_live_...` tokens in `console.log`/`console.error` |

---

## 5. Secrets & Environment Variables

Configured via `npx convex env set <KEY> <VALUE>` (Convex Dashboard for prod) and Vite `.env.local` for `apps/web`:

| Variable | Where Set | Purpose |
|---|---|---|
| `SITE_URL` | Convex env | Frontend origin (e.g. `https://synko.vercel.app`) for OAuth & GitHub redirects |
| `CONVEX_SITE_URL` | Built-in Convex env | Public HTTP Actions origin (`https://<deployment>.convex.site`) |
| `JWT_PRIVATE_KEY` & `JWKS` | Convex env | Auto-generated by `@convex-dev/auth` CLI setup |
| `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET` | Convex env | Google OAuth provider for Convex Auth |
| `APP_SIGNING_SECRET` | Convex env | HMAC key for short-lived GitHub install `state` tokens |
| `GITHUB_APP_ID` | Convex env | GitHub App numeric ID |
| `GITHUB_APP_SLUG` | Convex env | GitHub App slug for install URL (`https://github.com/apps/<slug>/installations/new`) |
| `GITHUB_APP_PRIVATE_KEY` | Convex env | PEM private key (base64-encoded) used only inside `"use node"` `githubNode.ts` |
| `GITHUB_WEBHOOK_SECRET` | Convex env | HMAC-SHA256 verification of `POST /webhooks/github` |
| `VITE_CONVEX_URL` | `apps/web` (Vercel) | Public Convex deployment URL (`https://<deployment>.convex.cloud`) |
| `SYNKO_MCP_URL` | Local env (`apps/mcp-stdio`) | `https://<deployment>.convex.site/mcp` |
| `SYNKO_MCP_TOKEN` | Local env (`apps/mcp-stdio`) | Scoped `sy_live_...` Bearer token (never passed as CLI arg) |
