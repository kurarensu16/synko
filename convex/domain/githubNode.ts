'use node';

import { createSign } from 'node:crypto';
import { v } from 'convex/values';
import { internal } from '../_generated/api';
import { internalAction } from '../_generated/server';
import { appError } from '../lib/errors';
import { serviceCtxValidator } from '../lib/validators';

const GITHUB_API_BASE = 'https://api.github.com';

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Signs a short-lived RS256 GitHub App JWT (9 min lifetime) using GITHUB_APP_ID & GITHUB_APP_PRIVATE_KEY.
 * Runs exclusively in Convex's "use node" runtime.
 */
function signGitHubAppJwt(): string {
  const appId = process.env.GITHUB_APP_ID;
  const rawKey = process.env.GITHUB_APP_PRIVATE_KEY;
  if (!appId || !rawKey) {
    throw appError('INTERNAL_ERROR', 'GitHub App credentials are not configured.');
  }

  const privateKeyPem = rawKey.includes('BEGIN')
    ? rawKey
    : Buffer.from(rawKey, 'base64').toString('utf8');

  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      iat: now - 60,
      exp: now + 9 * 60,
      iss: appId,
    }),
  );

  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${payload}`);
  const signature = base64UrlEncode(signer.sign(privateKeyPem));
  return `${header}.${payload}.${signature}`;
}

async function githubRequest<T>(path: string, token: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${GITHUB_API_BASE}${path}`, {
    ...init,
    headers: {
      accept: 'application/vnd.github+json',
      authorization: `Bearer ${token}`,
      'x-github-api-version': '2022-11-28',
      'user-agent': 'Synko-GitHub-App',
      ...(init.headers ?? {}),
    },
  });

  if (!res.ok) {
    const text = await res.text();
    throw appError('INTERNAL_ERROR', `GitHub API error (${res.status}): ${text.slice(0, 200)}`);
  }

  return (await res.json()) as T;
}

/**
 * Mints a short-lived installation access token on demand (never persisted in Convex DB).
 */
async function mintInstallationToken(installationId: number): Promise<string> {
  const jwt = signGitHubAppJwt();
  const data = await githubRequest<{ token: string }>(
    `/app/installations/${installationId}/access_tokens`,
    jwt,
    { method: 'POST' },
  );
  return data.token;
}

export const fetchInstallationMetadataInternal = internalAction({
  args: { installationId: v.number() },
  handler: async (_ctx, args) => {
    const jwt = signGitHubAppJwt();
    const inst = await githubRequest<{
      id: number;
      account?: { login?: string; type?: string };
    }>(`/app/installations/${args.installationId}`, jwt);

    return {
      installationId: inst.id,
      accountLogin: inst.account?.login ?? `installation-${inst.id}`,
      accountType: inst.account?.type ?? 'Organization',
    };
  },
});

export const listInstallationReposInternal = internalAction({
  args: { installationId: v.number() },
  handler: async (_ctx, args) => {
    const token = await mintInstallationToken(args.installationId);
    const res = await githubRequest<{
      repositories: Array<{
        id: number;
        full_name: string;
        default_branch: string;
        html_url: string;
        private: boolean;
      }>;
    }>('/installation/repositories?per_page=100', token);

    return res.repositories.map((r) => ({
      githubRepoId: r.id,
      fullName: r.full_name,
      defaultBranch: r.default_branch,
      htmlUrl: r.html_url,
      isPrivate: r.private,
    }));
  },
});

export const connectAndBackfillRepoInternal = internalAction({
  args: {
    serviceCtx: serviceCtxValidator,
    projectId: v.id('projects'),
    installationDocId: v.id('githubInstallations'),
    installationId: v.number(),
    fullName: v.string(),
  },
  handler: async (ctx, args): Promise<{
    repositoryId: string;
    fullName: string;
    syncedPrs: number;
    syncedCommits: number;
  }> => {
    const token = await mintInstallationToken(args.installationId);

    const repoData = await githubRequest<{
      id: number;
      full_name: string;
      default_branch: string;
      html_url: string;
    }>(`/repos/${args.fullName}`, token);

    const [rawPrs, rawCommits] = await Promise.all([
      githubRequest<
        Array<{
          id: number;
          number: number;
          title: string;
          state: string;
          draft?: boolean;
          head: { ref: string };
          base: { ref: string };
          html_url: string;
          user?: { login?: string };
          merged_at?: string | null;
          closed_at?: string | null;
          updated_at: string;
        }>
      >(`/repos/${args.fullName}/pulls?state=all&per_page=30&sort=updated&direction=desc`, token),
      githubRequest<
        Array<{
          sha: string;
          html_url: string;
          author?: { login?: string } | null;
          commit: {
            message: string;
            author?: { name?: string; date?: string };
          };
        }>
      >(`/repos/${args.fullName}/commits?per_page=30`, token),
    ]);

    const pullRequests = rawPrs.map((pr) => ({
      githubPrId: pr.id,
      number: pr.number,
      title: pr.title,
      state: (pr.state === 'open' ? 'open' : pr.merged_at ? 'merged' : 'closed') as
        | 'open'
        | 'closed'
        | 'merged',
      draft: Boolean(pr.draft),
      headBranch: pr.head.ref,
      baseBranch: pr.base.ref,
      htmlUrl: pr.html_url,
      authorLogin: pr.user?.login ?? 'unknown',
      ...(pr.merged_at ? { mergedAt: Date.parse(pr.merged_at) } : {}),
      ...(pr.closed_at ? { closedAt: Date.parse(pr.closed_at) } : {}),
      updatedAt: Date.parse(pr.updated_at),
    }));

    const commits = rawCommits.map((c) => ({
      sha: c.sha,
      branch: repoData.default_branch,
      message: c.commit.message.slice(0, 4000),
      authorName: c.commit.author?.name ?? 'Unknown',
      ...(c.author?.login ? { authorLogin: c.author.login } : {}),
      htmlUrl: c.html_url,
      committedAt: c.commit.author?.date ? Date.parse(c.commit.author.date) : Date.now(),
    }));

    return await ctx.runMutation(internal.domain.github.saveRepoAndBackfillInternal, {
      serviceCtx: args.serviceCtx,
      projectId: args.projectId,
      installationDocId: args.installationDocId,
      repo: {
        githubRepoId: repoData.id,
        fullName: repoData.full_name,
        defaultBranch: repoData.default_branch,
        htmlUrl: repoData.html_url,
      },
      pullRequests,
      commits,
    });
  },
});
