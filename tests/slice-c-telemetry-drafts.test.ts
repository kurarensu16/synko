import { describe, expect, it } from 'vitest';
import { createCycleDomain } from '../convex/domain/planning';
import { createProjectDomain } from '../convex/domain/projects';
import { getProjectReportDomain } from '../convex/domain/reporting';
import { batchReviewDraftsDomain, createTaskDomain } from '../convex/domain/tasks';
import { isAppError } from '../convex/lib/errors';
import { getMcpPrompt } from '../convex/mcp/prompts';
import { seedTwoTenantFixture } from './helpers/securityFixture';

describe('Slice C — Automated Bottleneck Telemetry, Cycle Pace & Selective Draft Batching', () => {
  it('computes stale tasks, unassigned urgent items, and active cycle pace + mid-cycle scope', async () => {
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

      const project = await createProjectDomain(ctx, ownerCtx, {
        name: 'Telemetry Project',
        key: 'TEL',
      });

      const DAY_MS = 86_400_000;
      const startIso = new Date(Date.now() - 8 * DAY_MS).toISOString().slice(0, 10);
      const endIso = new Date(Date.now() + 2 * DAY_MS).toISOString().slice(0, 10);
      const { cycle } = await createCycleDomain(ctx, ownerCtx, {
        projectId: project.id,
        name: 'Cycle 1',
        startDate: startIso,
        endDate: endIso,
        status: 'active',
      });

      // Create stale in_progress (7 days old), stale in_review (4 days old), and unassigned urgent
      const t1 = await createTaskDomain(ctx, ownerCtx, {
        projectId: project.id,
        title: 'Stale API migration',
        status: 'in_progress',
        priority: 'medium',
        assigneeId: ownerProfile!._id,
        cycleId: cycle.id,
      });
      await ctx.db.patch(t1.task.id, { updatedAt: Date.now() - 7 * DAY_MS });

      const t2 = await createTaskDomain(ctx, ownerCtx, {
        projectId: project.id,
        title: 'Stale PR review',
        status: 'in_review',
        priority: 'medium',
        assigneeId: ownerProfile!._id,
        cycleId: cycle.id,
      });
      await ctx.db.patch(t2.task.id, { updatedAt: Date.now() - 4 * DAY_MS });

      await createTaskDomain(ctx, ownerCtx, {
        projectId: project.id,
        title: 'Unassigned critical bug',
        status: 'todo',
        priority: 'urgent',
        cycleId: cycle.id,
      });

      const report = await getProjectReportDomain(ctx, ownerCtx, { projectId: project.id });

      expect(report.riskSignals.staleInProgress).toHaveLength(1);
      expect(report.riskSignals.staleInProgress[0]!.key).toBe('TEL-1');
      expect(report.riskSignals.staleInProgress[0]!.daysStale).toBeGreaterThanOrEqual(7);

      expect(report.riskSignals.staleInReview).toHaveLength(1);
      expect(report.riskSignals.staleInReview[0]!.key).toBe('TEL-2');

      expect(report.riskSignals.unassignedUrgent).toHaveLength(1);
      expect(report.riskSignals.unassignedUrgent[0]!.key).toBe('TEL-3');

      expect(report.cyclePace).not.toBeNull();
      expect(report.cyclePace!.totalTasks).toBe(3);
      expect(report.cyclePace!.doneTasks).toBe(0);
      expect(report.cyclePace!.addedMidCycleCount).toBe(3);
      expect(report.cyclePace!.paceStatus).toBe('behind');
    });

    // Verify upgraded MCP prompts reference the new telemetry fields
    const healthPrompt = getMcpPrompt('project_health_review', { project_id: 'proj-1' });
    expect(healthPrompt.messages[0]!.content.text).toContain('riskSignals');
    expect(healthPrompt.messages[0]!.content.text).toContain('cyclePace');

    const sprintPrompt = getMcpPrompt('sprint_planning', { project_id: 'proj-1' });
    expect(sprintPrompt.messages[0]!.content.text).toContain('memberWorkload');
  });

  it('supports selective batch approve and decline on Agent Drafts while blocking agent self-review', async () => {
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
      const draftAgentCtx = {
        ...ownerCtx,
        actorType: 'agent' as const,
        tokenScopes: ['projects:read' as const, 'tasks:read' as const, 'tasks:draft' as const],
      };

      const project = await createProjectDomain(ctx, ownerCtx, {
        name: 'Draft Batching',
        key: 'DRF',
      });

      const d1 = await createTaskDomain(ctx, draftAgentCtx, {
        projectId: project.id,
        title: 'Agent proposal 1',
      });
      const d2 = await createTaskDomain(ctx, draftAgentCtx, {
        projectId: project.id,
        title: 'Agent proposal 2',
      });
      const d3 = await createTaskDomain(ctx, draftAgentCtx, {
        projectId: project.id,
        title: 'Agent proposal 3 (decline)',
      });

      // Agent cannot self-approve via batchReviewDraftsDomain
      await expect(
        batchReviewDraftsDomain(ctx, draftAgentCtx, {
          projectId: project.id,
          taskRefs: [d1.task.key],
          decision: 'approve_todo',
        }),
      ).rejects.toSatisfy((err: unknown) => isAppError(err) && err.data.code === 'FORBIDDEN');

      // Human approves d1 + d2 selectively to 'todo'
      const approved = await batchReviewDraftsDomain(ctx, ownerCtx, {
        projectId: project.id,
        taskRefs: [d1.task.key, d2.task.key],
        decision: 'approve_todo',
      });
      expect(approved.processedCount).toBe(2);

      // Human declines d3 selectively
      const declined = await batchReviewDraftsDomain(ctx, ownerCtx, {
        projectId: project.id,
        taskRefs: [d3.task.key],
        decision: 'decline',
      });
      expect(declined.processedCount).toBe(1);

      const remaining = await ctx.db
        .query('tasks')
        .withIndex('by_project_number', (q) => q.eq('projectId', project.id))
        .collect();
      expect(remaining).toHaveLength(2);
      expect(remaining.every((r) => r.status === 'todo')).toBe(true);
    });
  });
});
