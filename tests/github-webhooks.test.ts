import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hmacSha256Hex } from '../convex/lib/crypto';
import {
  callMcpToolRpc,
  seedTwoTenantFixture,
  type TestBackend,
} from './helpers/securityFixture';

const TEST_WEBHOOK_SECRET = 'whsec_synko_test_secret';

async function sendGitHubWebhook(
  t: TestBackend,
  params: {
    event: string;
    deliveryId: string;
    payload: Record<string, unknown>;
    signatureOverride?: string;
  },
) {
  const rawBody = JSON.stringify(params.payload);
  const sig =
    params.signatureOverride ??
    `sha256=${await hmacSha256Hex(TEST_WEBHOOK_SECRET, rawBody)}`;

  const res = await t.fetch('/webhooks/github', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-github-event': params.event,
      'x-github-delivery': params.deliveryId,
      'x-hub-signature-256': sig,
    },
    body: rawBody,
  });

  return {
    status: res.status,
    json: (await res.json()) as Record<string, unknown>,
  };
}

describe('GitHub Webhooks, PO-123 Auto-Linking & link_github_pr MCP Tool', () => {
  const prevSecret = process.env.GITHUB_WEBHOOK_SECRET;

  beforeEach(() => {
    process.env.GITHUB_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
  });

  afterEach(() => {
    if (prevSecret === undefined) {
      delete process.env.GITHUB_WEBHOOK_SECRET;
    } else {
      process.env.GITHUB_WEBHOOK_SECRET = prevSecret;
    }
  });

  it('rejects bad signatures, deduplicates deliveries, auto-links PO-1, and NEVER auto-completes on PR merge', async () => {
    const { t, orgA } = await seedTwoTenantFixture();

    // Seed a connected repo and tasks PO-1 (in_review) & PO-2 (todo)
    const { githubRepoId } = await t.run(async (ctx) => {
      const ownerProfile = await ctx.db
        .query('profiles')
        .withIndex('by_user', (q) => q.eq('userId', orgA.ownerUserId))
        .unique();

      const instDocId = await ctx.db.insert('githubInstallations', {
        organizationId: orgA.id,
        installationId: 99001,
        accountLogin: 'acme',
        accountType: 'Organization',
        installedBy: ownerProfile!._id,
        updatedAt: Date.now(),
      });

      const repoNumericId = 77712345;
      await ctx.db.insert('githubRepositories', {
        organizationId: orgA.id,
        projectId: orgA.projectMainId,
        installationDocId: instDocId,
        githubRepoId: repoNumericId,
        fullName: 'acme/synko',
        defaultBranch: 'main',
        htmlUrl: 'https://github.com/acme/synko',
        isActive: true,
      });

      return { githubRepoId: repoNumericId };
    });

    // Create PO-1 and move to in_review via MCP
    await callMcpToolRpc(t, orgA.tokens.adminFull, 'create_task', {
      project_id: orgA.projectMainId,
      title: 'Implement password auth',
      status: 'in_review',
    });
    await callMcpToolRpc(t, orgA.tokens.adminFull, 'create_task', {
      project_id: orgA.projectMainId,
      title: 'Write auth docs',
      status: 'todo',
    });

    // 1. Invalid signature -> 401
    const badSig = await sendGitHubWebhook(t, {
      event: 'pull_request',
      deliveryId: 'deliv-bad-sig',
      payload: { action: 'opened' },
      signatureOverride: 'sha256=0000000000000000000000000000000000000000000000000000000000000000',
    });
    expect(badSig.status).toBe(401);

    // 2. Valid pull_request.opened referencing [PO-1]
    const openPayload = {
      action: 'opened',
      repository: { id: githubRepoId, full_name: 'acme/synko' },
      pull_request: {
        id: 50012,
        number: 12,
        title: '[PO-1] Implement password auth',
        state: 'open',
        draft: false,
        merged: false,
        head: { ref: 'feature/po-1-password-auth' },
        base: { ref: 'main' },
        html_url: 'https://github.com/acme/synko/pull/12',
        user: { login: 'octocat' },
        updated_at: '2026-05-01T10:00:00Z',
      },
    };

    const opened = await sendGitHubWebhook(t, {
      event: 'pull_request',
      deliveryId: 'deliv-pr-12-open',
      payload: openPayload,
    });
    expect(opened.status).toBe(200);
    expect(opened.json).toEqual({ deduplicated: false, status: 'processed' });

    // 3. Duplicate delivery -> deduplicated: true
    const duplicate = await sendGitHubWebhook(t, {
      event: 'pull_request',
      deliveryId: 'deliv-pr-12-open',
      payload: openPayload,
    });
    expect(duplicate.status).toBe(200);
    expect(duplicate.json).toEqual({ deduplicated: true, status: 'processed' });

    // 4. Push webhook with commit referencing PO-1
    const pushed = await sendGitHubWebhook(t, {
      event: 'push',
      deliveryId: 'deliv-push-1',
      payload: {
        ref: 'refs/heads/feature/po-1-password-auth',
        deleted: false,
        repository: { id: githubRepoId, full_name: 'acme/synko' },
        commits: [
          {
            id: 'a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2',
            message: 'feat(auth): hash tokens [PO-1]',
            url: 'https://github.com/acme/synko/commit/a1b2c3d4',
            timestamp: '2026-05-01T10:05:00Z',
            author: { name: 'Octo Cat', username: 'octocat' },
          },
        ],
      },
    });
    expect(pushed.status).toBe(200);

    // 5. Merge PR #12 -> PR state becomes 'merged', task PO-1 MUST STAY 'in_review' (never auto-done!)
    const merged = await sendGitHubWebhook(t, {
      event: 'pull_request',
      deliveryId: 'deliv-pr-12-merge',
      payload: {
        ...openPayload,
        action: 'closed',
        pull_request: {
          ...openPayload.pull_request,
          state: 'closed',
          merged: true,
          merged_at: '2026-05-01T12:00:00Z',
          closed_at: '2026-05-01T12:00:00Z',
        },
      },
    });
    expect(merged.status).toBe(200);

    const taskCtx = await callMcpToolRpc(t, orgA.tokens.adminFull, 'get_task_context', {
      task_ref: 'PO-1',
    });
    expect(taskCtx.isError).toBe(false);
    expect(taskCtx.payload.data.task.status).toBe('in_review'); // Crucial guardrail!
    expect(taskCtx.payload.data.linkedPullRequests).toHaveLength(1);
    expect(taskCtx.payload.data.linkedPullRequests[0].state).toBe('merged');
    expect(taskCtx.payload.data.linkedPullRequests[0].number).toBe(12);
    expect(taskCtx.payload.data.linkedCommits).toHaveLength(1);

    // 6. Unlinked PR #15 manually linked to PO-2 via link_github_pr MCP tool
    await sendGitHubWebhook(t, {
      event: 'pull_request',
      deliveryId: 'deliv-pr-15-open',
      payload: {
        action: 'opened',
        repository: { id: githubRepoId, full_name: 'acme/synko' },
        pull_request: {
          id: 50015,
          number: 15,
          title: 'Update readme and auth setup guide',
          state: 'open',
          draft: false,
          merged: false,
          head: { ref: 'docs/auth-guide' },
          base: { ref: 'main' },
          html_url: 'https://github.com/acme/synko/pull/15',
          user: { login: 'octocat' },
          updated_at: '2026-05-01T13:00:00Z',
        },
      },
    });

    const manualLink = await callMcpToolRpc(t, orgA.tokens.adminFull, 'link_github_pr', {
      task_ref: 'PO-2',
      repository_full_name: 'acme/synko',
      pr_number: 15,
    });
    expect(manualLink.isError).toBe(false);
    expect(manualLink.payload.data.linked).toBe(true);
    expect(manualLink.payload.data.taskKey).toBe('PO-2');
    expect(manualLink.payload.data.pullRequest.number).toBe(15);
  });

  it('prevents cross-tenant PR linking across organizations (returns NOT_FOUND)', async () => {
    const { t, orgA, orgB } = await seedTwoTenantFixture();

    const orgBPrId = await t.run(async (ctx) => {
      const ownerB = await ctx.db
        .query('profiles')
        .withIndex('by_email', (q) => q.eq('email', 'owner@orgb.dev'))
        .unique();
      const instB = await ctx.db.insert('githubInstallations', {
        organizationId: orgB.id,
        installationId: 88001,
        accountLogin: 'orgb',
        accountType: 'Organization',
        installedBy: ownerB!._id,
        updatedAt: Date.now(),
      });
      const repoB = await ctx.db.insert('githubRepositories', {
        organizationId: orgB.id,
        projectId: orgB.secretProjectId,
        installationDocId: instB,
        githubRepoId: 888999,
        fullName: 'orgb/secret-repo',
        defaultBranch: 'main',
        htmlUrl: 'https://github.com/orgb/secret-repo',
        isActive: true,
      });
      return await ctx.db.insert('githubPullRequests', {
        organizationId: orgB.id,
        projectId: orgB.secretProjectId,
        repositoryId: repoB,
        githubPrId: 9001,
        number: 1,
        title: 'Secret PR',
        state: 'open',
        draft: false,
        headBranch: 'secret',
        baseBranch: 'main',
        htmlUrl: 'https://github.com/orgb/secret-repo/pull/1',
        authorLogin: 'b-dev',
        updatedAt: Date.now(),
      });
    });

    await callMcpToolRpc(t, orgA.tokens.adminFull, 'create_task', {
      project_id: orgA.projectMainId,
      title: 'Org A task',
    });

    const crossLink = await callMcpToolRpc(t, orgA.tokens.adminFull, 'link_github_pr', {
      task_ref: 'PO-1',
      pull_request_id: orgBPrId,
    });
    expect(crossLink.isError).toBe(true);
    expect(crossLink.payload.error.code).toBe('NOT_FOUND');
  });
});
