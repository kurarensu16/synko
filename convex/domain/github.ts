import {
  extractTaskKeys,
  type PrState,
} from '@synko/shared';
import { v } from 'convex/values';
import type { Id } from '../_generated/dataModel';
import {
  internalMutation,
  internalQuery,
  type MutationCtx,
  type QueryCtx,
} from '../_generated/server';
import { recordActivity } from '../lib/activity';
import { appError } from '../lib/errors';
import {
  assertOrgOwnership,
  assertPermission,
  assertProjectAccess,
  type ServiceContext,
} from '../lib/permissions';
import { prStateValidator, serviceCtxValidator } from '../lib/validators';
import { emitNotification } from './notifications';
import { resolveTaskRef } from './tasks';

async function autoLinkKeysForPr(
  ctx: MutationCtx,
  params: {
    organizationId: Id<'organizations'>;
    projectId: Id<'projects'>;
    projectKey: string;
    pullRequestId: Id<'githubPullRequests'>;
    prNumber: number;
    textToScan: string;
  },
) {
  const keys = extractTaskKeys(params.textToScan, params.projectKey);
  for (const parsed of keys) {
    const task = await ctx.db
      .query('tasks')
      .withIndex('by_org_key', (q) =>
        q.eq('organizationId', params.organizationId).eq('key', parsed.normalized),
      )
      .unique();
    if (!task || task.projectId !== params.projectId) continue;

    const existing = await ctx.db
      .query('taskGithubLinks')
      .withIndex('by_task_pr', (q) =>
        q.eq('taskId', task._id).eq('pullRequestId', params.pullRequestId),
      )
      .unique();
    if (existing) continue;

    await ctx.db.insert('taskGithubLinks', {
      organizationId: params.organizationId,
      projectId: params.projectId,
      taskId: task._id,
      pullRequestId: params.pullRequestId,
      linkSource: 'auto_detected',
    });

    await ctx.db.insert('activityLogs', {
      organizationId: params.organizationId,
      projectId: params.projectId,
      actorType: 'system',
      action: 'task.pr_linked',
      entityType: 'task',
      entityId: task._id,
      metadata: {
        taskKey: task.key,
        prNumber: params.prNumber,
        linkSource: 'auto_detected',
      },
    });
  }
}

async function autoLinkKeysForCommit(
  ctx: MutationCtx,
  params: {
    organizationId: Id<'organizations'>;
    projectId: Id<'projects'>;
    projectKey: string;
    commitId: Id<'githubCommits'>;
    sha: string;
    textToScan: string;
  },
) {
  const keys = extractTaskKeys(params.textToScan, params.projectKey);
  for (const parsed of keys) {
    const task = await ctx.db
      .query('tasks')
      .withIndex('by_org_key', (q) =>
        q.eq('organizationId', params.organizationId).eq('key', parsed.normalized),
      )
      .unique();
    if (!task || task.projectId !== params.projectId) continue;

    const existing = await ctx.db
      .query('taskGithubLinks')
      .withIndex('by_task_commit', (q) =>
        q.eq('taskId', task._id).eq('commitId', params.commitId),
      )
      .unique();
    if (existing) continue;

    await ctx.db.insert('taskGithubLinks', {
      organizationId: params.organizationId,
      projectId: params.projectId,
      taskId: task._id,
      commitId: params.commitId,
      linkSource: 'auto_detected',
    });

    await ctx.db.insert('activityLogs', {
      organizationId: params.organizationId,
      projectId: params.projectId,
      actorType: 'system',
      action: 'task.commit_linked',
      entityType: 'task',
      entityId: task._id,
      metadata: {
        taskKey: task.key,
        sha: params.sha.slice(0, 7),
        linkSource: 'auto_detected',
      },
    });
  }
}

export async function listInstallationsDomain(ctx: QueryCtx, serviceCtx: ServiceContext) {
  assertPermission(serviceCtx, { minRole: 'viewer', scope: 'github:read' });
  const rows = await ctx.db
    .query('githubInstallations')
    .withIndex('by_org', (q) => q.eq('organizationId', serviceCtx.organizationId))
    .collect();

  return rows.map((r) => ({
    id: r._id,
    installationId: r.installationId,
    accountLogin: r.accountLogin,
    accountType: r.accountType,
    createdAt: r._creationTime,
    updatedAt: r.updatedAt,
  }));
}

export async function listProjectReposDomain(
  ctx: QueryCtx,
  serviceCtx: ServiceContext,
  projectId: Id<'projects'>,
) {
  assertPermission(serviceCtx, { minRole: 'viewer', scope: 'github:read', projectId });
  assertOrgOwnership(await ctx.db.get(projectId), serviceCtx, 'Project');

  const repos = await ctx.db
    .query('githubRepositories')
    .withIndex('by_project', (q) => q.eq('projectId', projectId))
    .collect();

  return repos
    .filter((r) => r.isActive)
    .map((r) => ({
      id: r._id,
      projectId: r.projectId,
      githubRepoId: r.githubRepoId,
      fullName: r.fullName,
      defaultBranch: r.defaultBranch,
      htmlUrl: r.htmlUrl,
      lastSyncedAt: r.lastSyncedAt ?? null,
      createdAt: r._creationTime,
    }));
}

export async function disconnectRepositoryDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  repoId: Id<'githubRepositories'>,
) {
  const repo = assertOrgOwnership(await ctx.db.get(repoId), serviceCtx, 'Repository');
  assertPermission(serviceCtx, {
    minRole: 'admin',
    scope: 'github:write',
    projectId: repo.projectId,
  });

  await ctx.db.patch(repo._id, { isActive: false });
  await recordActivity(ctx, serviceCtx, {
    projectId: repo.projectId,
    action: 'github.repo_disconnected',
    entityType: 'github_repo',
    entityId: repo._id,
    metadata: { fullName: repo.fullName },
  });

  return { disconnected: true, fullName: repo.fullName };
}

export async function listProjectPullRequestsDomain(
  ctx: QueryCtx,
  serviceCtx: ServiceContext,
  input: {
    projectId: Id<'projects'>;
    state?: PrState;
    repositoryId?: Id<'githubRepositories'>;
    limit?: number;
  },
) {
  assertPermission(serviceCtx, {
    minRole: 'viewer',
    scope: 'github:read',
    projectId: input.projectId,
  });
  assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');

  if (input.repositoryId) {
    const repo = assertOrgOwnership(
      await ctx.db.get(input.repositoryId),
      serviceCtx,
      'Repository',
    );
    if (repo.projectId !== input.projectId) {
      throw appError('NOT_FOUND', 'Repository not found.');
    }
  }

  const limit = Math.min(Math.max(input.limit ?? 50, 1), 100);
  const prs = input.repositoryId
    ? input.state
      ? await ctx.db
          .query('githubPullRequests')
          .withIndex('by_repo_state', (q) =>
            q.eq('repositoryId', input.repositoryId!).eq('state', input.state!),
          )
          .order('desc')
          .take(limit)
      : await ctx.db
          .query('githubPullRequests')
          .withIndex('by_repo_state', (q) => q.eq('repositoryId', input.repositoryId!))
          .order('desc')
          .take(limit)
    : input.state
      ? await ctx.db
          .query('githubPullRequests')
          .withIndex('by_project_state', (q) =>
            q.eq('projectId', input.projectId).eq('state', input.state!),
          )
          .order('desc')
          .take(limit)
      : await ctx.db
          .query('githubPullRequests')
          .withIndex('by_project_state', (q) => q.eq('projectId', input.projectId))
          .order('desc')
          .take(limit);

  return await Promise.all(
    prs.map(async (pr) => {
      const [repo, links] = await Promise.all([
        ctx.db.get(pr.repositoryId),
        ctx.db
          .query('taskGithubLinks')
          .withIndex('by_pr', (q) => q.eq('pullRequestId', pr._id))
          .collect(),
      ]);

      const linkedTasks = (
        await Promise.all(
          links.map(async (l) => {
            const t = await ctx.db.get(l.taskId);
            return t ? { id: t._id, key: t.key, title: t.title, status: t.status } : null;
          }),
        )
      ).filter((x): x is NonNullable<typeof x> => x !== null);

      return {
        id: pr._id,
        repositoryId: pr.repositoryId,
        repository: repo?.fullName ?? 'unknown',
        number: pr.number,
        title: pr.title,
        state: pr.state,
        draft: pr.draft,
        headBranch: pr.headBranch,
        baseBranch: pr.baseBranch,
        htmlUrl: pr.htmlUrl,
        authorLogin: pr.authorLogin,
        mergedAt: pr.mergedAt ?? null,
        closedAt: pr.closedAt ?? null,
        updatedAt: pr.updatedAt,
        linkedTasks,
      };
    }),
  );
}

export async function listProjectCommitsDomain(
  ctx: QueryCtx,
  serviceCtx: ServiceContext,
  input: {
    projectId: Id<'projects'>;
    repositoryId?: Id<'githubRepositories'>;
    branch?: string;
    limit?: number;
  },
) {
  assertPermission(serviceCtx, {
    minRole: 'viewer',
    scope: 'github:read',
    projectId: input.projectId,
  });
  assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');

  if (input.repositoryId) {
    const repo = assertOrgOwnership(
      await ctx.db.get(input.repositoryId),
      serviceCtx,
      'Repository',
    );
    if (repo.projectId !== input.projectId) {
      throw appError('NOT_FOUND', 'Repository not found.');
    }
  }

  const limit = Math.min(Math.max(input.limit ?? 30, 1), 100);
  const commits = input.repositoryId
    ? await ctx.db
        .query('githubCommits')
        .withIndex('by_repo_committed', (q) => q.eq('repositoryId', input.repositoryId!))
        .order('desc')
        .take(limit)
    : await ctx.db
        .query('githubCommits')
        .withIndex('by_project_committed', (q) => q.eq('projectId', input.projectId))
        .order('desc')
        .take(limit);

  const filtered = input.branch
    ? commits.filter((c) => c.branch === input.branch)
    : commits;

  return await Promise.all(
    filtered.map(async (c) => {
      const repo = await ctx.db.get(c.repositoryId);
      return {
        id: c._id,
        repository: repo?.fullName ?? 'unknown',
        sha: c.sha,
        branch: c.branch,
        message: c.message,
        authorName: c.authorName,
        authorLogin: c.authorLogin ?? null,
        htmlUrl: c.htmlUrl,
        committedAt: c.committedAt,
      };
    }),
  );
}

export async function linkPullRequestToTaskDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    taskRef: string;
    pullRequestId?: Id<'githubPullRequests'>;
    repositoryFullName?: string;
    prNumber?: number;
  },
) {
  const task = await resolveTaskRef(ctx, serviceCtx, input.taskRef);
  assertPermission(serviceCtx, {
    minRole: 'member',
    scope: 'github:write',
    projectId: task.projectId,
  });

  let pr = null;
  if (input.pullRequestId) {
    pr = await ctx.db.get(input.pullRequestId);
  } else if (input.repositoryFullName && input.prNumber !== undefined) {
    const repos = await ctx.db
      .query('githubRepositories')
      .withIndex('by_org_fullname', (q) =>
        q
          .eq('organizationId', serviceCtx.organizationId)
          .eq('fullName', input.repositoryFullName!.trim()),
      )
      .collect();
    const projectRepo = repos.find((r) => r.projectId === task.projectId && r.isActive);
    if (projectRepo) {
      pr = await ctx.db
        .query('githubPullRequests')
        .withIndex('by_repo_number', (q) =>
          q.eq('repositoryId', projectRepo._id).eq('number', input.prNumber!),
        )
        .unique();
    }
  } else {
    throw appError(
      'VALIDATION_ERROR',
      'Provide either pull_request_id or both repository_full_name and pr_number.',
    );
  }

  const ownedPr = assertOrgOwnership(pr, serviceCtx, 'Pull request');
  if (ownedPr.projectId !== task.projectId) {
    throw appError('NOT_FOUND', 'Pull request not found in this task project.');
  }

  const existing = await ctx.db
    .query('taskGithubLinks')
    .withIndex('by_task_pr', (q) =>
      q.eq('taskId', task._id).eq('pullRequestId', ownedPr._id),
    )
    .unique();

  if (!existing) {
    await ctx.db.insert('taskGithubLinks', {
      organizationId: serviceCtx.organizationId,
      projectId: task.projectId,
      taskId: task._id,
      pullRequestId: ownedPr._id,
      linkSource: 'manual',
      createdBy: serviceCtx.profileId,
    });

    await recordActivity(ctx, serviceCtx, {
      projectId: task.projectId,
      action: 'task.pr_linked',
      entityType: 'task',
      entityId: task._id,
      metadata: {
        taskKey: task.key,
        prNumber: ownedPr.number,
        linkSource: 'manual',
      },
    });
  }

  const repo = await ctx.db.get(ownedPr.repositoryId);
  return {
    linked: true,
    taskKey: task.key,
    pullRequest: {
      id: ownedPr._id,
      repository: repo?.fullName ?? 'unknown',
      number: ownedPr.number,
      title: ownedPr.title,
      state: ownedPr.state,
      htmlUrl: ownedPr.htmlUrl,
    },
  };
}

export async function unlinkGithubLinkDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  linkId: Id<'taskGithubLinks'>,
) {
  const link = assertOrgOwnership(await ctx.db.get(linkId), serviceCtx, 'GitHub link');
  assertPermission(serviceCtx, {
    minRole: 'member',
    scope: 'github:write',
    projectId: link.projectId,
  });

  await ctx.db.delete(link._id);
  await recordActivity(ctx, serviceCtx, {
    projectId: link.projectId,
    action: 'task.github_unlinked',
    entityType: 'task',
    entityId: link.taskId,
    metadata: { linkId: link._id },
  });

  return { unlinked: true };
}

export const upsertInstallationInternal = internalMutation({
  args: {
    organizationId: v.id('organizations'),
    installedBy: v.id('profiles'),
    installationId: v.number(),
    accountLogin: v.string(),
    accountType: v.string(),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const existing = await ctx.db
      .query('githubInstallations')
      .withIndex('by_installation_id', (q) => q.eq('installationId', args.installationId))
      .unique();

    if (existing) {
      if (existing.organizationId !== args.organizationId) {
        throw appError(
          'CONFLICT',
          'This GitHub App installation is already connected to another workspace.',
        );
      }
      await ctx.db.patch(existing._id, {
        accountLogin: args.accountLogin,
        accountType: args.accountType,
        updatedAt: now,
      });
      return existing._id;
    }

    const id = await ctx.db.insert('githubInstallations', {
      organizationId: args.organizationId,
      installationId: args.installationId,
      accountLogin: args.accountLogin,
      accountType: args.accountType,
      installedBy: args.installedBy,
      updatedAt: now,
    });

    await ctx.db.insert('activityLogs', {
      organizationId: args.organizationId,
      actorType: 'user',
      actorProfileId: args.installedBy,
      action: 'github.installation_connected',
      entityType: 'github_installation',
      entityId: id,
      metadata: { accountLogin: args.accountLogin, installationId: args.installationId },
    });

    return id;
  },
});

export const getInstallationForActionInternal = internalQuery({
  args: {
    organizationId: v.id('organizations'),
    installationDocId: v.id('githubInstallations'),
  },
  handler: async (ctx, args) => {
    const inst = await ctx.db.get(args.installationDocId);
    if (!inst || inst.organizationId !== args.organizationId) {
      throw appError('NOT_FOUND', 'GitHub installation not found.');
    }
    return inst;
  },
});

export const saveRepoAndBackfillInternal = internalMutation({
  args: {
    serviceCtx: serviceCtxValidator,
    projectId: v.id('projects'),
    installationDocId: v.id('githubInstallations'),
    repo: v.object({
      githubRepoId: v.number(),
      fullName: v.string(),
      defaultBranch: v.string(),
      htmlUrl: v.string(),
    }),
    pullRequests: v.array(
      v.object({
        githubPrId: v.number(),
        number: v.number(),
        title: v.string(),
        state: prStateValidator,
        draft: v.boolean(),
        headBranch: v.string(),
        baseBranch: v.string(),
        htmlUrl: v.string(),
        authorLogin: v.string(),
        mergedAt: v.optional(v.number()),
        closedAt: v.optional(v.number()),
        updatedAt: v.number(),
      }),
    ),
    commits: v.array(
      v.object({
        sha: v.string(),
        branch: v.string(),
        message: v.string(),
        authorName: v.string(),
        authorLogin: v.optional(v.string()),
        htmlUrl: v.string(),
        committedAt: v.number(),
      }),
    ),
  },
  handler: async (ctx, args) => {
    assertPermission(args.serviceCtx, {
      minRole: 'admin',
      scope: 'github:write',
      projectId: args.projectId,
    });
    const project = assertOrgOwnership(await ctx.db.get(args.projectId), args.serviceCtx, 'Project');
    const now = Date.now();

    let repoDoc = await ctx.db
      .query('githubRepositories')
      .withIndex('by_project_repo', (q) =>
        q.eq('projectId', project._id).eq('githubRepoId', args.repo.githubRepoId),
      )
      .unique();

    if (repoDoc) {
      await ctx.db.patch(repoDoc._id, {
        fullName: args.repo.fullName,
        defaultBranch: args.repo.defaultBranch,
        htmlUrl: args.repo.htmlUrl,
        isActive: true,
        lastSyncedAt: now,
      });
    } else {
      const repoId = await ctx.db.insert('githubRepositories', {
        organizationId: args.serviceCtx.organizationId,
        projectId: project._id,
        installationDocId: args.installationDocId,
        githubRepoId: args.repo.githubRepoId,
        fullName: args.repo.fullName,
        defaultBranch: args.repo.defaultBranch,
        htmlUrl: args.repo.htmlUrl,
        isActive: true,
        lastSyncedAt: now,
      });
      repoDoc = (await ctx.db.get(repoId))!;
    }

    for (const pr of args.pullRequests) {
      const existingPr = await ctx.db
        .query('githubPullRequests')
        .withIndex('by_repo_number', (q) =>
          q.eq('repositoryId', repoDoc!._id).eq('number', pr.number),
        )
        .unique();

      let prDocId: Id<'githubPullRequests'>;
      if (existingPr) {
        await ctx.db.patch(existingPr._id, pr);
        prDocId = existingPr._id;
      } else {
        prDocId = await ctx.db.insert('githubPullRequests', {
          organizationId: args.serviceCtx.organizationId,
          projectId: project._id,
          repositoryId: repoDoc._id,
          ...pr,
        });
      }

      await autoLinkKeysForPr(ctx, {
        organizationId: args.serviceCtx.organizationId,
        projectId: project._id,
        projectKey: project.key,
        pullRequestId: prDocId,
        prNumber: pr.number,
        textToScan: `${pr.headBranch} ${pr.title}`,
      });
    }

    for (const commit of args.commits) {
      const existingCommit = await ctx.db
        .query('githubCommits')
        .withIndex('by_repo_sha', (q) =>
          q.eq('repositoryId', repoDoc!._id).eq('sha', commit.sha),
        )
        .unique();

      let commitDocId: Id<'githubCommits'>;
      if (existingCommit) {
        commitDocId = existingCommit._id;
      } else {
        commitDocId = await ctx.db.insert('githubCommits', {
          organizationId: args.serviceCtx.organizationId,
          projectId: project._id,
          repositoryId: repoDoc._id,
          ...commit,
          message: commit.message.slice(0, 4000),
        });
      }

      await autoLinkKeysForCommit(ctx, {
        organizationId: args.serviceCtx.organizationId,
        projectId: project._id,
        projectKey: project.key,
        commitId: commitDocId,
        sha: commit.sha,
        textToScan: `${commit.branch} ${commit.message}`,
      });
    }

    await recordActivity(ctx, args.serviceCtx, {
      projectId: project._id,
      action: 'github.repo_connected',
      entityType: 'github_repo',
      entityId: repoDoc._id,
      metadata: {
        fullName: args.repo.fullName,
        syncedPrs: args.pullRequests.length,
        syncedCommits: args.commits.length,
      },
    });

    return {
      repositoryId: repoDoc._id,
      fullName: args.repo.fullName,
      syncedPrs: args.pullRequests.length,
      syncedCommits: args.commits.length,
    };
  },
});

/**
 * Atomic GitHub webhook processor.
 * Deduplicates deliveries via githubWebhookDeliveries, upserts PRs/commits, auto-links PO-123,
 * and STRICTLY NEVER transitions a linked Synko task to 'done' on PR merge.
 */
export const processWebhookEventInternal = internalMutation({
  args: {
    deliveryId: v.string(),
    eventName: v.string(),
    payload: v.any(),
  },
  handler: async (ctx, args) => {
    const existingDelivery = await ctx.db
      .query('githubWebhookDeliveries')
      .withIndex('by_delivery_id', (q) => q.eq('deliveryId', args.deliveryId))
      .unique();

    if (existingDelivery) {
      return { deduplicated: true, status: existingDelivery.status };
    }

    const payload = (args.payload ?? {}) as Record<string, any>;
    const installationId =
      typeof payload.installation?.id === 'number' ? payload.installation.id : undefined;

    const deliveryDocId = await ctx.db.insert('githubWebhookDeliveries', {
      deliveryId: args.deliveryId,
      eventName: args.eventName,
      ...(installationId !== undefined ? { installationId } : {}),
      status: 'received',
    });

    try {
      if (args.eventName === 'installation' && payload.action === 'deleted' && installationId) {
        const inst = await ctx.db
          .query('githubInstallations')
          .withIndex('by_installation_id', (q) => q.eq('installationId', installationId))
          .unique();

        if (inst) {
          const allRepos = await ctx.db
            .query('githubRepositories')
            .withIndex('by_installation', (q) => q.eq('installationDocId', inst._id))
            .collect();
          for (const repo of allRepos) {
            await ctx.db.patch(repo._id, { isActive: false });
          }
          await ctx.db.insert('activityLogs', {
            organizationId: inst.organizationId,
            actorType: 'system',
            action: 'github.installation_removed',
            entityType: 'github_installation',
            entityId: inst._id,
            metadata: { accountLogin: inst.accountLogin, installationId },
          });
          await ctx.db.delete(inst._id);
        }

        await ctx.db.patch(deliveryDocId, { status: 'processed', processedAt: Date.now() });
        return { deduplicated: false, status: 'processed' };
      }

      const githubRepoId = typeof payload.repository?.id === 'number' ? payload.repository.id : null;
      if (!githubRepoId) {
        await ctx.db.patch(deliveryDocId, { status: 'ignored', processedAt: Date.now() });
        return { deduplicated: false, status: 'ignored' };
      }

      const connectedRepos = await ctx.db
        .query('githubRepositories')
        .withIndex('by_github_repo_active', (q) =>
          q.eq('githubRepoId', githubRepoId).eq('isActive', true),
        )
        .collect();

      if (connectedRepos.length === 0) {
        await ctx.db.patch(deliveryDocId, { status: 'ignored', processedAt: Date.now() });
        return { deduplicated: false, status: 'ignored' };
      }

      const now = Date.now();

      for (const repo of connectedRepos) {
        const project = await ctx.db.get(repo.projectId);
        if (!project) continue;

        if (args.eventName === 'pull_request' && payload.pull_request) {
          const pr = payload.pull_request;
          const isMerged = Boolean(pr.merged || pr.merged_at);
          const state: PrState =
            pr.state === 'open' ? 'open' : isMerged ? 'merged' : 'closed';

          const existingPr = await ctx.db
            .query('githubPullRequests')
            .withIndex('by_repo_number', (q) =>
              q.eq('repositoryId', repo._id).eq('number', Number(pr.number)),
            )
            .unique();

          const prFields = {
            githubPrId: Number(pr.id),
            number: Number(pr.number),
            title: String(pr.title ?? ''),
            state,
            draft: Boolean(pr.draft),
            headBranch: String(pr.head?.ref ?? ''),
            baseBranch: String(pr.base?.ref ?? ''),
            htmlUrl: String(pr.html_url ?? ''),
            authorLogin: String(pr.user?.login ?? 'unknown'),
            ...(pr.merged_at ? { mergedAt: Date.parse(String(pr.merged_at)) } : {}),
            ...(pr.closed_at ? { closedAt: Date.parse(String(pr.closed_at)) } : {}),
            updatedAt: pr.updated_at ? Date.parse(String(pr.updated_at)) : now,
          };

          let prDocId: Id<'githubPullRequests'>;
          if (existingPr) {
            await ctx.db.patch(existingPr._id, prFields);
            prDocId = existingPr._id;
          } else {
            prDocId = await ctx.db.insert('githubPullRequests', {
              organizationId: repo.organizationId,
              projectId: repo.projectId,
              repositoryId: repo._id,
              ...prFields,
            });
          }

          await autoLinkKeysForPr(ctx, {
            organizationId: repo.organizationId,
            projectId: repo.projectId,
            projectKey: project.key,
            pullRequestId: prDocId,
            prNumber: prFields.number,
            textToScan: `${prFields.headBranch} ${prFields.title}`,
          });

          const actionName =
            payload.action === 'closed'
              ? isMerged
                ? 'pr.merged'
                : 'pr.closed'
              : payload.action === 'opened'
                ? 'pr.opened'
                : 'pr.updated';

          await ctx.db.insert('activityLogs', {
            organizationId: repo.organizationId,
            projectId: repo.projectId,
            actorType: 'system',
            action: actionName,
            entityType: 'github_pr',
            entityId: prDocId,
            metadata: {
              repository: repo.fullName,
              number: prFields.number,
              title: prFields.title,
              state,
              authorLogin: prFields.authorLogin,
            },
          });

          // Remind owners/assignees when a PR merges on a still-open task (never auto-completes!)
          if (actionName === 'pr.merged') {
            const linkedTasks = await ctx.db
              .query('taskGithubLinks')
              .withIndex('by_pr', (q) => q.eq('pullRequestId', prDocId))
              .collect();
            for (const link of linkedTasks) {
              const linkedTask = await ctx.db.get(link.taskId);
              if (
                linkedTask &&
                linkedTask.status !== 'done' &&
                linkedTask.status !== 'cancelled' &&
                linkedTask.status !== 'draft'
              ) {
                const recipientId = linkedTask.assigneeId ?? linkedTask.reporterId;
                await emitNotification(ctx, {
                  organizationId: repo.organizationId,
                  projectId: repo.projectId,
                  recipientProfileId: recipientId,
                  type: 'pr_merged',
                  actorType: 'system',
                  actorLabel: repo.fullName,
                  entityType: 'task',
                  entityId: linkedTask._id,
                  taskKey: linkedTask.key,
                  title: `PR #${prFields.number} merged on ${linkedTask.key}`,
                  body: `${prFields.title} — task is still ${linkedTask.status}; review & mark done when ready.`,
                });
              }
            }
          }
        } else if (args.eventName === 'pull_request_review' && payload.action === 'submitted') {
          await ctx.db.insert('activityLogs', {
            organizationId: repo.organizationId,
            projectId: repo.projectId,
            actorType: 'system',
            action: 'pr.reviewed',
            entityType: 'github_pr',
            entityId: String(payload.pull_request?.id ?? repo._id),
            metadata: {
              repository: repo.fullName,
              prNumber: payload.pull_request?.number,
              reviewer: payload.review?.user?.login ?? 'unknown',
              reviewState: payload.review?.state ?? 'commented',
            },
          });
        } else if (args.eventName === 'push' && !payload.deleted && Array.isArray(payload.commits)) {
          const ref = String(payload.ref ?? '');
          const branch = ref.replace(/^refs\/heads\//, '');
          const commitsSlice = payload.commits.slice(-20);

          for (const c of commitsSlice) {
            const sha = String(c.id ?? '');
            if (!sha) continue;
            const existingCommit = await ctx.db
              .query('githubCommits')
              .withIndex('by_repo_sha', (q) => q.eq('repositoryId', repo._id).eq('sha', sha))
              .unique();

            let commitDocId: Id<'githubCommits'>;
            if (existingCommit) {
              commitDocId = existingCommit._id;
            } else {
              commitDocId = await ctx.db.insert('githubCommits', {
                organizationId: repo.organizationId,
                projectId: repo.projectId,
                repositoryId: repo._id,
                sha,
                branch,
                message: String(c.message ?? '').slice(0, 4000),
                authorName: String(c.author?.name ?? 'Unknown'),
                ...(c.author?.username ? { authorLogin: String(c.author.username) } : {}),
                htmlUrl: String(c.url ?? repo.htmlUrl),
                committedAt: c.timestamp ? Date.parse(String(c.timestamp)) : now,
              });
            }

            await autoLinkKeysForCommit(ctx, {
              organizationId: repo.organizationId,
              projectId: repo.projectId,
              projectKey: project.key,
              commitId: commitDocId,
              sha,
              textToScan: `${branch} ${String(c.message ?? '')}`,
            });
          }

          await ctx.db.insert('activityLogs', {
            organizationId: repo.organizationId,
            projectId: repo.projectId,
            actorType: 'system',
            action: 'repo.pushed',
            entityType: 'github_repo',
            entityId: repo._id,
            metadata: {
              repository: repo.fullName,
              branch,
              commitCount: commitsSlice.length,
            },
          });
        }

        await ctx.db.patch(repo._id, { lastSyncedAt: now });
      }

      await ctx.db.patch(deliveryDocId, { status: 'processed', processedAt: Date.now() });
      return { deduplicated: false, status: 'processed' };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      await ctx.db.patch(deliveryDocId, {
        status: 'failed',
        errorMessage: msg.slice(0, 500),
        processedAt: Date.now(),
      });
      throw err;
    }
  },
});

export const linkPullRequestInternal = internalMutation({
  args: {
    serviceCtx: serviceCtxValidator,
    taskRef: v.string(),
    pullRequestId: v.optional(v.id('githubPullRequests')),
    repositoryFullName: v.optional(v.string()),
    prNumber: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { serviceCtx, ...input } = args;
    return await linkPullRequestToTaskDomain(ctx, serviceCtx, input);
  },
});
