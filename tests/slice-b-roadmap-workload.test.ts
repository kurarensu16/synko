import { describe, expect, it } from 'vitest';
import { addProjectMemberDomain } from '../convex/domain/projectMembers';
import { createProjectDomain } from '../convex/domain/projects';
import { getProjectReportDomain, getProjectWorkloadDomain } from '../convex/domain/reporting';
import { createTaskDomain, updateTaskDomain } from '../convex/domain/tasks';
import { resolveUserProjectAccess } from '../convex/lib/context';
import { isAppError } from '../convex/lib/errors';
import { seedTwoTenantFixture } from './helpers/securityFixture';

describe('Slice B — Starter IT Labels & Member Workload Bandwidth', () => {
  it('auto-seeds feature/bug/chore/infra labels on project creation and allows opting out', async () => {
    const { t, orgA } = await seedTwoTenantFixture();

    await t.run(async (ctx) => {
      const ownerProfile = await ctx.db
        .query('profiles')
        .withIndex('by_user', (q) => q.eq('userId', orgA.ownerUserId))
        .unique();
      const ownerCtx = {
        userId: orgA.ownerUserId,
        profileId: ownerProfile!._id,
        organizationId: orgA.id,
        role: 'owner' as const,
        actorType: 'user' as const,
      };

      const withLabels = await createProjectDomain(ctx, ownerCtx, {
        name: 'IT Platform',
        key: 'ITP',
      });
      const seeded = await ctx.db
        .query('labels')
        .withIndex('by_project', (q) => q.eq('projectId', withLabels.id))
        .collect();
      expect(seeded.map((l) => l.name).sort()).toEqual(['bug', 'chore', 'feature', 'infra']);

      const withoutLabels = await createProjectDomain(ctx, ownerCtx, {
        name: 'Bare Project',
        key: 'BARE',
        seedDefaultLabels: false,
      });
      const bare = await ctx.db
        .query('labels')
        .withIndex('by_project', (q) => q.eq('projectId', withoutLabels.id))
        .collect();
      expect(bare).toHaveLength(0);
    });
  });

  it('computes per-member workload, flags overloaded teammates, and enforces private project isolation', async () => {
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
        name: 'Infra Migration',
        key: 'INF',
      });

      // Add memberA to this private project (viewerA is NOT added)
      await addProjectMemberDomain(ctx, ownerCtx, {
        projectId: project.id,
        targetUserId: orgA.memberUserId,
        role: 'member',
      });

      // Assign 3 active in_progress urgent tasks to memberA -> overloaded
      for (let i = 0; i < 3; i++) {
        const res = await createTaskDomain(ctx, ownerCtx, {
          projectId: project.id,
          title: `Urgent infra task ${i + 1}`,
          status: 'in_progress',
          priority: 'urgent',
          assigneeId: memberProfile!._id,
          dueDate: '2020-01-01', // overdue
        });
        expect(res.task.key).toBe(`INF-${i + 1}`);
      }

      // One unassigned high-priority task + one completed task for ownerA
      await createTaskDomain(ctx, ownerCtx, {
        projectId: project.id,
        title: 'Unassigned DB audit',
        priority: 'high',
      });
      const doneRes = await createTaskDomain(ctx, ownerCtx, {
        projectId: project.id,
        title: 'Provision cluster',
        assigneeId: ownerProfile!._id,
      });
      await updateTaskDomain(ctx, ownerCtx, {
        taskRef: doneRes.task.key,
        status: 'done',
      });

      const workload = await getProjectWorkloadDomain(ctx, ownerCtx, project.id);
      expect(workload.unassignedOpenCount).toBe(1);
      expect(workload.unassignedUrgentHighCount).toBe(1);

      const memberEntry = workload.members.find((m) => m.profileId === memberProfile!._id);
      const ownerEntry = workload.members.find((m) => m.profileId === ownerProfile!._id);
      expect(memberEntry?.openCount).toBe(3);
      expect(memberEntry?.inProgressCount).toBe(3);
      expect(memberEntry?.overdueCount).toBe(3);
      expect(memberEntry?.loadLevel).toBe('overloaded');
      expect(ownerEntry?.openCount).toBe(0);
      expect(ownerEntry?.doneLast14DaysCount).toBe(1);
      expect(ownerEntry?.loadLevel).toBe('light');

      // Also hydrated into getProjectReportDomain
      const report = await getProjectReportDomain(ctx, ownerCtx, { projectId: project.id });
      expect(report.memberWorkload.some((m) => m.loadLevel === 'overloaded')).toBe(true);

      // Viewer who is NOT in this private project gets NOT_FOUND
      const viewerAccess = await resolveUserProjectAccess(ctx, orgA.id, orgA.viewerUserId, 'viewer');
      const viewerCtx = {
        userId: orgA.viewerUserId,
        profileId: viewerProfile!._id,
        organizationId: orgA.id,
        role: 'viewer' as const,
        actorType: 'user' as const,
        allowedProjectIds: viewerAccess.allowedProjectIds,
      };
      await expect(
        getProjectWorkloadDomain(ctx, viewerCtx, project.id),
      ).rejects.toSatisfy((err: unknown) => isAppError(err) && err.data.code === 'NOT_FOUND');
    });
  });
});
