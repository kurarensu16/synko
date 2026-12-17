<p align="left">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/brand/synko-horizontal-dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./docs/brand/synko-horizontal-color.svg" />
    <img alt="Synko" src="./docs/brand/synko-horizontal-color.svg" height="48" />
  </picture>
</p>

A real-time, AI-accessible software project management platform built on **Convex** (`@convex-dev/auth`) and **Chakra UI v3**, featuring a first-class **MCP server** (`POST /mcp` + local STDIO bridge) and **GitHub App** integration.

Both the web dashboard and external AI agents (Cursor, Claude Desktop, VS Code, Windsurf) operate over the exact same `convex/domain/*` business logic, permissions, ACID mutations, and immutable audit trail.

---

## Architecture Highlights

- **Single Source of Truth (`convex/domain/*`):** Reactive web queries/mutations (`convex/api/*`), MCP tools/resources (`convex/mcp/*`), and GitHub webhooks (`convex/http.ts`) all delegate strictly to `convex/domain/*`.
- **Real-Time Agent → Dashboard Sync:** When an MCP client creates tasks (`PO-1`, `PO-2`), adds dependencies, or updates Markdown specs, the web Kanban board, docs, and activity feed update live without polling.
- **Full MCP Surface (14 Tools · 6 Resources · 5 Prompts):** Hosted directly on Convex HTTP Actions (`POST https://<deployment>.convex.site/mcp`) with stateless Streamable HTTP JSON-RPC 2.0 + thin local STDIO bridge (`apps/mcp-stdio`).
- **Defense-in-Depth Security:**
  - `@convex-dev/auth` v2 (Argon2id password hashing + login rate limiting)
  - Workspace RBAC (`owner`, `admin`, `member`, `viewer`) + live-role re-checks on every MCP request
  - 192-bit CSPRNG Bearer tokens (`sy_live_...`), stored strictly as SHA-256 hashes, capped at 20 active tokens/user, rate-limited at `60 req/min` per token via `@convex-dev/rate-limiter`
  - Constant-time V8 Web Crypto HMAC-SHA256 verification and atomic delivery deduplication for GitHub webhooks
  - Cross-tenant queries always return `NOT_FOUND` (never `FORBIDDEN`) to prevent ID enumeration
- **One-Way GitHub Ownership:** Synko owns tasks, dependencies, and docs; GitHub owns repos, PRs, and commits. Merging a PR updates linked dev status and logs `pr.merged`—it **never** auto-completes a task.

---

## Local Development

### Prerequisites
- Node.js `>= 22`
- `pnpm` (`npm i -g pnpm`)
- A Convex account (`npx convex dev`)

### 1. Install & Link Convex
```bash
pnpm install
npx convex dev
```
This provisions your dev deployment, writes `CONVEX_URL` and `CONVEX_SITE_URL` to `.env.local`, and keeps `convex/_generated/*` up to date.

### 2. Run the Web Dashboard
```bash
pnpm --filter @synko/web dev
```
Open **http://localhost:5173/**, create an account, and switch freely between Dark Mode and Light Mode from the top bar.

### 3. Connect an MCP Client (Cursor / Claude Desktop / VS Code)
1. Open **MCP Connections** in Synko and click **Create Token**.
2. Copy the raw `sy_live_...` Bearer token (shown once).
3. Add the snippet to your MCP client config:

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

For STDIO-only clients, build and point at `apps/mcp-stdio`:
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

## GitHub App Setup (Optional)

Configure a GitHub App with read-only **Metadata**, **Pull Requests**, and **Contents** permissions, subscribed to `pull_request`, `pull_request_review`, `push`, and `installation`:
- **Setup URL:** `https://<your-deployment>.convex.site/github/callback`
- **Webhook URL:** `https://<your-deployment>.convex.site/webhooks/github`

Set secrets on Convex (use separate Dev and Prod GitHub Apps):
```bash
npx convex env set SITE_URL http://localhost:5173
npx convex env set APP_SIGNING_SECRET <32-byte-random-hex>
npx convex env set GITHUB_APP_ID <app-id>
npx convex env set GITHUB_APP_SLUG <app-slug>
npx convex env set GITHUB_APP_PRIVATE_KEY <base64-encoded-pem>
npx convex env set GITHUB_WEBHOOK_SECRET <webhook-secret>
```

---

## Production Deployment

1. **Convex Backend:**
   ```bash
   npx convex deploy
   npx convex env set --prod SITE_URL https://<your-app>.vercel.app
   # Set prod GitHub App & signing secrets via `npx convex env set --prod ...`
   ```
2. **Vercel Frontend (`apps/web`):**
   - Root Directory: `apps/web`
   - Build Command: `pnpm --filter @synko/web build`
   - Output Directory: `dist`
   - Environment Variable: `VITE_CONVEX_URL=https://<your-prod-deployment>.convex.cloud`

---

## Testing & Verification

```bash
pnpm test                                              # Vitest + convex-test security & domain suite
pnpm exec tsc --noEmit -p packages/shared/tsconfig.json
pnpm exec tsc --noEmit -p apps/mcp-stdio/tsconfig.json
pnpm exec tsc --noEmit -p apps/web/tsconfig.json
pnpm exec tsc --noEmit -p convex/tsconfig.json
pnpm --filter @synko/web build
```

## Documentation Index
- [docs/architecture.md](docs/architecture.md)
- [docs/database-schema.md](docs/database-schema.md)
- [docs/mcp-contract.md](docs/mcp-contract.md)
- [docs/api-contract.md](docs/api-contract.md)
- [docs/security-and-auth.md](docs/security-and-auth.md)
- [docs/github-integration.md](docs/github-integration.md)
- [docs/ui-spec.md](docs/ui-spec.md)
- [docs/implementation-plan.md](docs/implementation-plan.md)
