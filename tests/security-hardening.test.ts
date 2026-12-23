import { describe, expect, it } from 'vitest';
import { addTaskCommentDomain, deleteTaskCommentDomain } from '../convex/domain/comments';
import { addDependencyDomain, removeDependencyDomain } from '../convex/domain/dependencies';
import {
  listProjectCommitsDomain,
  listProjectPullRequestsDomain,
} from '../convex/domain/github';
import { createMilestoneDomain, updateMilestoneDomain } from '../convex/domain/planning';
import { addProjectMemberDomain } from '../convex/domain/projectMembers';
import { createProjectDomain } from '../convex/domain/projects';
import {
  createTaskDomain,
  deleteTaskDomain,
  updateTaskChecklistDomain,
  updateTaskDomain,
} from '../convex/domain/tasks';
import { resolveUserProjectAccess } from '../convex/lib/context';
import { isAppError } from '../convex/lib/errors';
import { seedTwoTenantFixture } from './helpers/securityFixture';

describe('Pre-Launch Security Hardening — Per-Project RBAC & GitHub IDOR Isolation', () => {
  it('enforces per-project roles across entity-scoped mutations (collaborator writes succeed, project-demoted viewer blocked)', async () => {
    const { t, orgA } = await seedTwoTenantFixture();

    await t.run(async (ctx) => {
      const [ownerProfile, memberProfile, viewerProfile] = await Promise.all([
        ctx.db
          .query('profiles')
          .withIndex('by_user', (q) => q.eq('userId', orgA.ownerUserId))
          .unique(),
        ctx.db
          .query('profiles')
          .withIndex('by_user', (q) => q.eq('userId', orgA.memberUserId))
          .unique(),
        ctx.db
          .query('profiles')
          .withIndex('by_user', (q) => q.eq('userId', orgA.viewerUserId))
          .unique(),
      ]);

      const ownerCtx = {
        userId: orgA.ownerUserId,
        profileId: ownerProfile!._id,
        organizationId: orgA.id,
        role: 'owner' as const,
        actorType: 'user' as const,
      };

      const project = await createProjectDomain(ctx, ownerCtx, {
        name: 'Hardened Project',
        key: 'HRD',
        visibility: 'private',
      });

      const task1 = await createTaskDomain(ctx, ownerCtx, {
        projectId: project.id,
        title: 'Task 1',
      });
      const task2 = await createTaskDomain(ctx, ownerCtx, {
        projectId: project.id,
        title: 'Task 2',
      });
      const milestone = await createMilestoneDomain(ctx, ownerCtx, {
        projectId: project.id,
        name: 'v1.0',
      });

      // Workspace viewer gets project role 'member' on HRD
      await addProjectMemberDomain(ctx, ownerCtx, {
        projectId: project.id,
        targetUserId: orgA.viewerUserId,
        role: 'member',
      });
      // Workspace member gets explicitly restricted to project role 'viewer' on HRD
      await addProjectMemberDomain(ctx, ownerCtx, {
        projectId: project.id,
        targetUserId: orgA.memberUserId,
        role: 'viewer',
      });

      const [collabAccess, restrictedAccess] = await Promise.all([
        resolveUserProjectAccess(ctx, orgA.id, orgA.viewerUserId, 'viewer'),
        resolveUserProjectAccess(ctx, orgA.id, orgA.memberUserId, 'member'),
      ]);

      const collabCtx = {
        userId: orgA.viewerUserId,
        profileId: viewerProfile!._id,
        organizationId: orgA.id,
        role: 'viewer' as const,
        actorType: 'user' as const,
        allowedProjectIds: collabAccess.allowedProjectIds,
        ...(collabAccess.projectRoles ? { projectRoles: collabAccess.projectRoles } : {}),
      };

      const restrictedCtx = {
        userId: orgA.memberUserId,
        profileId: memberProfile!._id,
        organizationId: orgA.id,
        role: 'member' as const,
        actorType: 'user' as const,
        allowedProjectIds: restrictedAccess.allowedProjectIds,
        ...(restrictedAccess.projectRoles ? { projectRoles: restrictedAccess.projectRoles } : {}),
      };

      // 1. Project-only collaborator (workspace viewer, project member) CAN update tasks, checklists, comments, dependencies, milestones
      const updated = await updateTaskDomain(ctx, collabCtx, {
        taskRef: task1.task.key,
        status: 'in_progress',
      });
      expect(updated.status).toBe('in_progress');

      await updateTaskChecklistDomain(ctx, collabCtx, {
        taskRef: task1.task.key,
        checklist: [{ id: 'c1', text: 'Unit tests pass', done: true, kind: 'acceptance' }],
      });

      const comment = await addTaskCommentDomain(ctx, collabCtx, {
        taskRef: task1.task.key,
        body: 'Working on this now',
      });
      await deleteTaskCommentDomain(ctx, collabCtx, { commentId: comment.comment.id });

      await addDependencyDomain(ctx, collabCtx, {
        taskRef: task2.task.key,
        dependsOnTaskRef: task1.task.key,
      });
      await removeDependencyDomain(ctx, collabCtx, {
        taskRef: task2.task.key,
        dependsOnTaskRef: task1.task.key,
      });

      await updateMilestoneDomain(ctx, collabCtx, {
        milestoneId: milestone.milestone.id,
        description: 'Updated by project member',
      });

      // Project member still cannot delete tasks (requires project admin)
      let delErr: unknown = null;
      try {
        await deleteTaskDomain(ctx, collabCtx, task2.task.key);
      } catch (err) {
        delErr = err;
      }
      expect(isAppError(delErr, 'FORBIDDEN')).toBe(true);

      // 2. Workspace member demoted to project 'viewer' is BLOCKED from mutating HRD tasks/comments/deps
      for (const op of [
        () => updateTaskDomain(ctx, restrictedCtx, { taskRef: task1.task.key, title: 'Hijack' }),
        () => addTaskCommentDomain(ctx, restrictedCtx, { taskRef: task1.task.key, body: 'Blocked' }),
        () =>
          addDependencyDomain(ctx, restrictedCtx, {
            taskRef: task2.task.key,
            dependsOnTaskRef: task1.task.key,
          }),
        () =>
          updateMilestoneDomain(ctx, restrictedCtx, {
            milestoneId: milestone.milestone.id,
            name: 'Hijack',
          }),
      ]) {
        let caught: unknown = null;
        try {
          await op();
        } catch (err) {
          caught = err;
        }
        expect(isAppError(caught, 'FORBIDDEN')).toBe(true);
      }
    });
  });

  it('blocks cross-tenant and cross-project repositoryId IDOR on listProjectPullRequests and listProjectCommits', async () => {
    const { t, orgA, orgB } = await seedTwoTenantFixture();

    await t.run(async (ctx) => {
      const [ownerAProfile, orgBMember] = await Promise.all([
        ctx.db
          .query('profiles')
          .withIndex('by_user', (q) => q.eq('userId', orgA.ownerUserId))
          .unique(),
        ctx.db
          .query('organizationMembers')
          .withIndex('by_org', (q) => q.eq('organizationId', orgB.id))
          .first(),
      ]);

      // Seed a GitHub installation, repo, PR, and commit in Org B
      const instB = await ctx.db.insert('githubInstallations', {
        organizationId: orgB.id,
        installationId: 99001,
        accountLogin: 'org-b-gh',
        accountType: 'Organization',
        installedBy: orgBMember!.profileId,
        updatedAt: Date.now(),
      });
      const repoB = await ctx.db.insert('githubRepositories', {
        organizationId: orgB.id,
        projectId: orgB.secretProjectId,
        installationDocId: instB,
        githubRepoId: 88001,
        fullName: 'org-b/secret-repo',
        defaultBranch: 'main',
        htmlUrl: 'https://github.com/org-b/secret-repo',
        isActive: true,
      });
      await ctx.db.insert('githubPullRequests', {
        organizationId: orgB.id,
        projectId: orgB.secretProjectId,
        repositoryId: repoB,
        githubPrId: 77001,
        number: 1,
        title: 'Secret Org B PR',
        state: 'open',
        draft: false,
        headBranch: 'secret',
        baseBranch: 'main',
        htmlUrl: 'https://github.com/org-b/secret-repo/pull/1',
        authorLogin: 'bob',
        updatedAt: Date.now(),
      });
      await ctx.db.insert('githubCommits', {
        organizationId: orgB.id,
        projectId: orgB.secretProjectId,
        repositoryId: repoB,
        sha: 'abc1234',
        branch: 'main',
        message: 'Secret Org B commit',
        authorName: 'Bob',
        htmlUrl: 'https://github.com/org-b/secret-repo/commit/abc1234',
        committedAt: Date.now(),
      });

      const ownerACtx = {
        userId: orgA.ownerUserId,
        profileId: ownerAProfile!._id,
        organizationId: orgA.id,
        role: 'owner' as const,
        actorType: 'user' as const,
      };

      // Org A owner passes their own projectId + Org B's repositoryId -> MUST return NOT_FOUND
      let prErr: unknown = null;
      try {
        await listProjectPullRequestsDomain(ctx, ownerACtx, {
          projectId: orgA.projectMainId,
          repositoryId: repoB,
        });
      } catch (err) {
        prErr = err;
      }
      expect(isAppError(prErr, 'NOT_FOUND')).toBe(true);

      let commitErr: unknown = null;
      try {
        await listProjectCommitsDomain(ctx, ownerACtx, {
          projectId: orgA.projectMainId,
          repositoryId: repoB,
        });
      } catch (err) {
        commitErr = err;
      }
      expect(isAppError(commitErr, 'NOT_FOUND')).toBe(true);
    });
  });
});
