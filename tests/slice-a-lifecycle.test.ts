import { describe, expect, it } from 'vitest';
import {
  closeProjectDomain,
  listProjectUpdatesDomain,
  postProjectUpdateDomain,
  updateProjectGoalsDomain,
} from '../convex/domain/projectLifecycle';
import { createProjectDomain, updateProjectDomain } from '../convex/domain/projects';
import { getProjectBriefDomain, getProjectReportDomain } from '../convex/domain/reporting';
import { createTaskDomain, updateTaskDomain } from '../convex/domain/tasks';
import { isAppError } from '../convex/lib/errors';
import { callMcpToolRpc, seedTwoTenantFixture } from './helpers/securityFixture';

describe('Slice A — Project Lifecycle (Templates, Lead, Goals, Health Updates & Guided Closure)', () => {
  it('seeds starter milestones, goals, brief doc, and lead from kickoff templates', async () => {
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
        name: 'Capstone App',
        key: 'CAP',
        template: 'school_group',
      });

      expect(project.health).toBe('on_track');
      expect(project.leadId).toBe(ownerProfile!._id);
      expect(project.goalsCount).toBe(3);

      const milestones = await ctx.db
        .query('milestones')
        .withIndex('by_project', (q) => q.eq('projectId', project.id))
        .collect();
      expect(milestones.map((m) => m.name)).toEqual([
        'Research & Scope',
        'Build & Prototype',
        'Report & Presentation',
      ]);

      const docs = await ctx.db
        .query('documents')
        .withIndex('by_project_updated', (q) => q.eq('projectId', project.id))
        .collect();
      expect(docs).toHaveLength(1);
      expect(docs[0]!.title).toBe('Group Project Charter');

      const brief = await getProjectBriefDomain(ctx, ownerCtx, project.id);
      expect(brief.project.lead?.profileId).toBe(ownerProfile!._id);
      expect(brief.project.goalsSummary).toEqual({ completed: 0, total: 3 });
    });
  });

  it('tracks goals, health updates (Web + MCP), lead updates, and guided closure with retrospective doc', async () => {
    const { t, orgA } = await seedTwoTenantFixture();

    let projectId!: string;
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
      const viewerCtx = {
        userId: orgA.viewerUserId,
        profileId: viewerProfile!._id,
        organizationId: orgA.id,
        role: 'viewer' as const,
        actorType: 'user' as const,
      };

      const project = await createProjectDomain(ctx, ownerCtx, {
        name: 'Checkout V2',
        key: 'CHK',
        visibility: 'workspace',
        template: 'software_feature',
      });
      projectId = project.id;

      // Reassign project lead to workspace member
      await updateProjectDomain(ctx, ownerCtx, {
        projectId: project.id,
        leadId: memberProfile!._id,
      });

      // Viewer cannot mutate goals or post status updates
      await expect(
        updateProjectGoalsDomain(ctx, viewerCtx, {
          projectId: project.id,
          goals: [{ id: 'g1', title: 'Unauthorized', done: true }],
        }),
      ).rejects.toSatisfy((err: unknown) => isAppError(err) && err.data.code === 'FORBIDDEN');

      await expect(
        postProjectUpdateDomain(ctx, viewerCtx, {
          projectId: project.id,
          health: 'at_risk',
          summary: 'Nope',
        }),
      ).rejects.toSatisfy((err: unknown) => isAppError(err) && err.data.code === 'FORBIDDEN');

      // Owner updates goals (2 of 2 met)
      const goalsRes = await updateProjectGoalsDomain(ctx, ownerCtx, {
        projectId: project.id,
        goals: [
          { id: 'g1', title: 'Stripe webhook verified', done: true },
          { id: 'g2', title: 'E2E checkout passing', done: true },
        ],
      });
      expect(goalsRes.completedCount).toBe(2);

      // Owner posts an 'at_risk' status update with risk note
      await postProjectUpdateDomain(ctx, ownerCtx, {
        projectId: project.id,
        health: 'at_risk',
        summary: 'Waiting on bank sandbox keys.',
        riskNote: 'May slip QA by 2 days if keys arrive Friday.',
      });

      const updates = await listProjectUpdatesDomain(ctx, ownerCtx, { projectId: project.id });
      expect(updates).toHaveLength(1);
      expect(updates[0]!.health).toBe('at_risk');
      expect(updates[0]!.riskNote).toContain('QA');

      // Ship one task to verify retrospective counts
      const createdTask = await createTaskDomain(ctx, ownerCtx, {
        projectId: project.id,
        title: 'Implement payment intent',
      });
      await updateTaskDomain(ctx, ownerCtx, {
        taskRef: createdTask.task.key,
        status: 'done',
      });
    });

    // MCP agent posts an 'on_track' health update via post_project_update tool
    const mcpUpdate = await callMcpToolRpc(t, orgA.tokens.adminFull, 'post_project_update', {
      project_id: projectId,
      health: 'on_track',
      summary: 'Sandbox keys arrived and integration tests are green.',
    });
    expect(mcpUpdate.isError).toBe(false);

    // Guided closure generates Retrospective doc & sets status='completed'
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
      const agentCtx = { ...ownerCtx, actorType: 'agent' as const };

      // Agents cannot close projects
      await expect(
        closeProjectDomain(ctx, agentCtx, { projectId: projectId as any }),
      ).rejects.toSatisfy((err: unknown) => isAppError(err) && err.data.code === 'FORBIDDEN');

      const closed = await closeProjectDomain(ctx, ownerCtx, {
        projectId: projectId as any,
        generateRetrospective: true,
        lessonsLearned: 'Request vendor sandbox keys in week 1 next time.',
      });

      expect(closed.closed).toBe(true);
      expect(closed.summary.doneCount).toBe(1);
      expect(closed.summary.goalsDone).toBe(2);
      expect(closed.retrospectiveDocId).not.toBeNull();

      const retroDoc = await ctx.db.get(closed.retrospectiveDocId!);
      expect(retroDoc?.content).toContain('Request vendor sandbox keys in week 1 next time.');
      expect(retroDoc?.content).toContain('Tasks Completed:** 1 / 1');

      const report = await getProjectReportDomain(ctx, ownerCtx, { projectId: projectId as any });
      expect(report.project.status).toBe('completed');
      expect(report.project.health).toBe('on_track');
      expect(report.project.goalsSummary).toEqual({ completed: 2, total: 2 });
    });
  });
});
