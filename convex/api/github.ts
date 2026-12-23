import { v } from 'convex/values';
import { internal } from '../_generated/api';
import type { Id } from '../_generated/dataModel';
import { action, mutation, query } from '../_generated/server';
import {
  disconnectRepositoryDomain,
  linkPullRequestToTaskDomain,
  listInstallationsDomain,
  listProjectCommitsDomain,
  listProjectPullRequestsDomain,
  listProjectReposDomain,
  unlinkGithubLinkDomain,
} from '../domain/github';
import { requireUserContext } from '../lib/context';
import { signStateToken } from '../lib/crypto';
import { appError } from '../lib/errors';
import { assertPermission } from '../lib/permissions';
import { prStateValidator } from '../lib/validators';

export const getInstallUrl = action({
  args: {
    organizationId: v.optional(v.id('organizations')),
  },
  handler: async (ctx, args): Promise<{ url: string }> => {
    const serviceCtx = await ctx.runQuery(
      internal.domain.organizations.resolveUserContextForActionInternal,
      { organizationId: args.organizationId },
    );
    assertPermission(serviceCtx, { minRole: 'admin' });

    const signingSecret = process.env.APP_SIGNING_SECRET;
    const appSlug = process.env.GITHUB_APP_SLUG;
    if (!signingSecret || !appSlug) {
      throw appError('INTERNAL_ERROR', 'GitHub App installation is not configured.');
    }

    const state = await signStateToken(signingSecret, {
      organizationId: serviceCtx.organizationId,
      userId: serviceCtx.userId,
      profileId: serviceCtx.profileId,
    });

    return {
      url: `https://github.com/apps/${encodeURIComponent(appSlug)}/installations/new?state=${encodeURIComponent(state)}`,
    };
  },
});

export const listInstallations = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await listInstallationsDomain(ctx, serviceCtx);
  },
});

export const listAvailableRepos = action({
  args: {
    organizationId: v.optional(v.id('organizations')),
    installationDocId: v.id('githubInstallations'),
  },
  handler: async (ctx, args): Promise<
    Array<{
      githubRepoId: number;
      fullName: string;
      defaultBranch: string;
      htmlUrl: string;
      isPrivate: boolean;
    }>
  > => {
    const serviceCtx = await ctx.runQuery(
      internal.domain.organizations.resolveUserContextForActionInternal,
      { organizationId: args.organizationId },
    );
    assertPermission(serviceCtx, { minRole: 'admin' });

    const installation = await ctx.runQuery(
      internal.domain.github.getInstallationForActionInternal,
      {
        organizationId: serviceCtx.organizationId,
        installationDocId: args.installationDocId,
      },
    );

    return await ctx.runAction(internal.domain.githubNode.listInstallationReposInternal, {
      installationId: installation.installationId,
    });
  },
});

export const connectRepository = action({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
    installationDocId: v.id('githubInstallations'),
    fullName: v.string(),
  },
  handler: async (ctx, args): Promise<{
    repositoryId: string;
    fullName: string;
    syncedPrs: number;
    syncedCommits: number;
  }> => {
    const serviceCtx = await ctx.runQuery(
      internal.domain.organizations.resolveUserContextForActionInternal,
      { organizationId: args.organizationId },
    );
    assertPermission(serviceCtx, { minRole: 'admin', projectId: args.projectId });

    const installation = await ctx.runQuery(
      internal.domain.github.getInstallationForActionInternal,
      {
        organizationId: serviceCtx.organizationId,
        installationDocId: args.installationDocId,
      },
    );

    return await ctx.runAction(internal.domain.githubNode.connectAndBackfillRepoInternal, {
      serviceCtx: {
        userId: serviceCtx.userId,
        profileId: serviceCtx.profileId,
        organizationId: serviceCtx.organizationId,
        role: serviceCtx.role,
        actorType: serviceCtx.actorType,
        ...(serviceCtx.allowedProjectIds !== undefined
          ? {
              allowedProjectIds: serviceCtx.allowedProjectIds
                ? [...serviceCtx.allowedProjectIds]
                : null,
            }
          : {}),
        ...(serviceCtx.projectRoles ? { projectRoles: { ...serviceCtx.projectRoles } } : {}),
      },
      projectId: args.projectId,
      installationDocId: args.installationDocId,
      installationId: installation.installationId,
      fullName: args.fullName,
    });
  },
});

export const listProjectRepos = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await listProjectReposDomain(ctx, serviceCtx, args.projectId);
  },
});

export const disconnectRepository = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    repoId: v.id('githubRepositories'),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await disconnectRepositoryDomain(ctx, serviceCtx, args.repoId);
  },
});

export const listProjectPullRequests = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
    state: v.optional(prStateValidator),
    repositoryId: v.optional(v.id('githubRepositories')),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { organizationId, ...input } = args;
    const serviceCtx = await requireUserContext(ctx, organizationId);
    return await listProjectPullRequestsDomain(ctx, serviceCtx, input);
  },
});

export const listProjectCommits = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.id('projects'),
    repositoryId: v.optional(v.id('githubRepositories')),
    branch: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { organizationId, ...input } = args;
    const serviceCtx = await requireUserContext(ctx, organizationId);
    return await listProjectCommitsDomain(ctx, serviceCtx, input);
  },
});

export const linkPullRequest = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    taskRef: v.string(),
    pullRequestId: v.optional(v.id('githubPullRequests')),
    repositoryFullName: v.optional(v.string()),
    prNumber: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { organizationId, ...input } = args;
    const serviceCtx = await requireUserContext(ctx, organizationId);
    return await linkPullRequestToTaskDomain(ctx, serviceCtx, input);
  },
});

export const unlinkGithubLink = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    linkId: v.id('taskGithubLinks'),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await unlinkGithubLinkDomain(ctx, serviceCtx, args.linkId as Id<'taskGithubLinks'>);
  },
});
