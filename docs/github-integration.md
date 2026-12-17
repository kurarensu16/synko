# Synko — GitHub Integration Specification

> **Integration Type:** GitHub App (`@octokit/app` + `@octokit/rest` isolated in `"use node"` Convex actions)  
> **Webhook Ingress:** Convex HTTP Action (`POST https://<deployment>.convex.site/webhooks/github`)  
> **Ownership Boundary:** Synko owns tasks, dependencies, and docs. GitHub owns repositories, branches, commits, and pull requests.

---

## 1. GitHub App Configuration

Register a single **Synko GitHub App** with least-privilege permissions:

### Repository Permissions
- **Metadata:** Read-only (required by GitHub)
- **Pull requests:** Read-only
- **Contents:** Read-only (for initial branch/commit metadata backfill)

### Subscribed Webhook Events
- `installation` (detect uninstall / suspend)
- `installation_repositories` (detect removed repo access)
- `pull_request` (`opened`, `edited`, `reopened`, `synchronize`, `closed`, `converted_to_draft`, `ready_for_review`)
- `pull_request_review` (`submitted`)
- `push`

### Callback & Webhook URLs
- **Setup URL (Callback):** `https://<deployment>.convex.site/github/callback`
- **Webhook URL:** `https://<deployment>.convex.site/webhooks/github`

> **Deferred (Post-MVP):** Bidirectional GitHub Issues sync and write permissions on repositories are intentionally excluded from MVP.

---

## 2. Convex Runtime Split (V8 vs. `"use node"`)

| Responsibility | Convex File & Runtime | Why |
|---|---|---|
| Webhook HMAC verification & payload routing | `convex/http.ts` (V8 `httpAction`) | Instant cold start; uses Web Crypto `crypto.subtle` for timing-safe HMAC-SHA256 |
| Deduplication, PR/commit upserts, `PO-123` linking, activity logs | `convex/domain/github.ts` (V8 `internalMutation`) | Automatically ACID transactional and pushes live updates to subscribed web clients |
| Minting GitHub App JWTs, listing accessible repos, initial PR/commit backfill | `convex/domain/githubNode.ts` (`"use node"` `internalAction`) | `@octokit/app` requires Node `crypto` for RS256 private-key signing |

---

## 3. Installation & Repository Connection Flow

```mermaid
sequenceDiagram
    participant U as Admin (Web UI)
    participant CVX as Convex (api + http.ts)
    participant NODE as Convex ("use node" githubNode.ts)
    participant GH as GitHub
    participant DB as Convex DB

    U->>CVX: api.github.getInstallUrl({ organizationId })
    CVX-->>U: { url: "https://github.com/apps/<slug>/installations/new?state=<hmac>" }
    U->>GH: Installs app & selects repositories
    GH->>CVX: GET /github/callback?installation_id=12345&state=<hmac>
    CVX->>CVX: Verify HMAC state (orgId, userId, profileId, exp <= 10m)
    CVX->>NODE: internal.domain.githubNode.fetchInstallation({ installationId })
    NODE->>GH: Fetch installation metadata via App JWT
    NODE-->>CVX: { accountLogin, accountType }
    CVX->>DB: internal.domain.github.upsertInstallation(...)
    CVX-->>U: 302 Redirect -> ${SITE_URL}/settings/integrations/github?connected=true
    U->>CVX: api.github.connectRepository({ projectId, installationDocId, githubRepoId })
    CVX->>NODE: Mint short-lived token -> fetch repo metadata + last 30 PRs & 30 commits
    NODE->>DB: internal.domain.github.saveRepoAndBackfill(...) + auto-link PO-123
    CVX-->>U: Live reactive UI updates immediately with synced PRs & commits
```

### Token Hygiene
- **Never** persist GitHub installation access tokens in Convex tables.
- Mint short-lived installation access tokens on demand inside `convex/domain/githubNode.ts` using `GITHUB_APP_ID` + base64-decoded `GITHUB_APP_PRIVATE_KEY`.

---

## 4. Webhook Ingestion Pipeline (`POST /webhooks/github`)

Implemented as an `httpAction` in `convex/http.ts`:

### Step-by-Step Processing
1. **Header check:** Read raw text via `await request.text()`. Require `x-github-event`, `x-github-delivery`, and `x-hub-signature-256`. Return `400` if missing.
2. **Signature verification (V8 Web Crypto):**
   - Compute `HMAC-SHA256(GITHUB_WEBHOOK_SECRET, rawBody)` using `crypto.subtle.importKey` + `crypto.subtle.sign`.
   - Compare `sha256=<hex>` against `x-hub-signature-256` using a constant-time byte comparison helper in `convex/lib/crypto.ts`. Return `401` on mismatch.
3. **Atomic Deduplication & Domain Ingestion:**
   - Call `ctx.runMutation(internal.domain.github.processWebhookEvent, { deliveryId, eventName, payload })`.
   - Inside that single ACID mutation:
     1. Query `githubWebhookDeliveries` with `by_delivery_id`. If already present, return `{ deduplicated: true }` immediately (`200 OK`).
     2. Insert `githubWebhookDeliveries` with `status: 'received'`.
     3. Find active `githubRepositories` matching `payload.repository.id` (`by_github_repo_active` where `isActive: true`). If none, patch delivery to `status: 'ignored'` and return `200 OK`.
     4. Execute the event handler (Section 5) and patch delivery to `status: 'processed'`, `processedAt: Date.now()`.
   - If an unexpected error occurs, log delivery failure and return `500` so GitHub retries with backoff.

---

## 5. Event Handling Matrix

| Webhook Event | Action in `convex/domain/github.ts` |
|---|---|
| `pull_request` (`opened`, `edited`, `reopened`, `synchronize`, `ready_for_review`, `converted_to_draft`) | Upsert `githubPullRequests` (`state: 'open'`). Scan `pr.title` and `pr.head.ref` for task keys (`PO-123`) and insert `taskGithubLinks` (`linkSource: 'auto_detected'`). Record `activityLogs` (`actorType: 'system'`, `action: 'pr.opened'` / `'pr.updated'`). |
| `pull_request` (`closed`) | Patch `state: pr.merged ? 'merged' : 'closed'`, `mergedAt`, `closedAt`. Record `activityLogs` (`action: 'pr.merged'` or `'pr.closed'`). **Never change linked task status.** |
| `pull_request_review` (`submitted`) | Record `activityLogs` (`actorType: 'system'`, `action: 'pr.reviewed'`, metadata: `{ prNumber, reviewer, reviewState }`) on connected project(s). |
| `push` | Ignore deleted branches (`payload.deleted === true`). Upsert up to 20 most recent commits into `githubCommits`. Scan branch name and each commit message for task keys (`PO-123`) and insert `taskGithubLinks` (`linkSource: 'auto_detected'`). Record one summary `activityLogs` row (`action: 'repo.pushed'`). |
| `installation` (`deleted`) | Delete `githubInstallations` row, deactivate connected `githubRepositories` (`isActive: false`), and log `github.installation_removed`. |

---

## 6. Task Key Detection (`PO-123` Auto-Linking)

### Parser Rules (`packages/shared/src/task-key.ts`)
- **Regex:** `/\b([A-Z][A-Z0-9]{1,9})-(\d{1,7})\b/g` (normalized to uppercase before scanning, so `feature/po-42-password-reset` matches `PO-42`).
- **Scanned Sources:**
  - Pull Request: `headBranch` + `title`
  - Commit: `branch` + `message`
- **Matching Logic:**
  1. Extract unique keys (e.g. `["PO-42", "PO-43"]`) whose prefix matches the connected repository's `project.key`.
  2. Look up matching `tasks` using `tasks.withIndex("by_org_key", ...)` and verify `task.projectId === repo.projectId`.
  3. Check `taskGithubLinks` via `by_task_pr` or `by_task_commit`; insert with `linkSource: 'auto_detected'` only if not already linked.
  4. Write `task.pr_linked` or `task.commit_linked` to `activityLogs` only when a new link is created.

### Non-Negotiable Business Rule
> **Merging a PR never marks a task `done`.**  
> Code merge != task completion (QA, deployment, or docs may still remain). The dashboard and `get_task_context` highlight `"Merged PR #88 — task still in_review"` so humans or agents deliberately decide when to close the task.

---

## 7. Manual Linking & Unlinking

- **Dashboard:** `api.github.linkPullRequest` / `api.github.unlinkGithubLink`
- **MCP:** `link_github_pr` tool
- **Validation:** Both the task and the target pull request must belong to the **same `projectId`** and `serviceCtx.organizationId`. Cross-project or cross-tenant linking throws `NOT_FOUND`.
