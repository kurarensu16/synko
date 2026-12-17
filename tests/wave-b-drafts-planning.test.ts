import { describe, expect, it } from 'vitest';
import {
  completeCycleDomain,
  createCycleDomain,
  createMilestoneDomain,
} from '../convex/domain/planning';
import { reviewDraftTaskDomain } from '../convex/domain/tasks';
import { generateMcpToken } from '../convex/lib/crypto';
import { callMcpToolRpc, seedTwoTenantFixture } from './helpers/securityFixture';

describe('Wave B — Agent Drafts Queue & Milestones / Cycles Planning', () => {
  it('forces tasks:draft agents into Agent Drafts, blocks self-approval, and lets humans approve or decline', async () => {
    const { t, orgA } = await seedTwoTenantFixture();

    // Mint a Draft Agent token (only *:read + tasks:draft — no tasks:write)
    const draftTok = await generateMcpToken();
    const memberProfileId = await t.run(async (ctx) => {
      const memberProfile = await ctx.db
        .query('profiles')
        .withIndex('by_user', (q) => q.eq('userId', orgA.memberUserId))
        .unique();
      await ctx.db.insert('mcpTokens', {
        organizationId: orgA.id,
        userId: orgA.memberUserId,
        profileId: memberProfile!._id,
        name: 'Cursor Draft Agent',
        tokenPrefix: draftTok.tokenPrefix,
        tokenHash: draftTok.tokenHash,
        scopes: ['projects:read', 'tasks:read', 'tasks:draft'],
      });
      return memberProfile!._id;
    });

    // Draft agent attempts to create a task directly in "in_progress" -> forced to "draft"
    const proposed = await callMcpToolRpc(t, draftTok.rawToken, 'create_task', {
      project_id: orgA.projectMainId,
      title: 'Add WebAuthn passkey enrollment',
      status: 'in_progress',
      priority: 'high',
      draft_note: 'Derived from Auth v2 RFC section 4.',
    });
    expect(proposed.isError).toBe(false);
    expect(proposed.payload.data.task.key).toBe('PO-1');
    expect(proposed.payload.data.task.status).toBe('draft');

    // Draft agent calls bulk_create_tasks -> all tasks forced into "draft"
    const bulkDrafts = await callMcpToolRpc(t, draftTok.rawToken, 'bulk_create_tasks', {
      project_id: orgA.projectMainId,
      tasks: [
        { title: 'Build passkey registration UI', status: 'todo' },
        { title: 'Add passkey challenge table', status: 'backlog' },
      ],
    });
    expect(bulkDrafts.isError).toBe(false);
    expect(bulkDrafts.payload.data.tasks.every((x: { status: string }) => x.status === 'draft')).toBe(
      true,
    );

    // Default list_tasks hides unapproved drafts from live board!
    const liveBoard = await callMcpToolRpc(t, orgA.tokens.adminFull, 'list_tasks', {
      project_id: orgA.projectMainId,
    });
    expect(liveBoard.payload.data.tasks).toHaveLength(0);

    // Explicit draft query lists all 3 pending Agent Drafts with attribution
    const draftQueue = await callMcpToolRpc(t, orgA.tokens.adminFull, 'list_tasks', {
      project_id: orgA.projectMainId,
      status: ['draft'],
    });
    expect(draftQueue.payload.data.tasks).toHaveLength(3);
    expect(draftQueue.payload.data.tasks[0].draftTokenName).toBe('Cursor Draft Agent');

    // Draft agent CANNOT call update_task (no tasks:write)
    const draftAgentMutate = await callMcpToolRpc(t, draftTok.rawToken, 'update_task', {
      task_ref: 'PO-1',
      status: 'todo',
    });
    expect(draftAgentMutate.isError).toBe(true);
    expect(draftAgentMutate.payload.error.code).toBe('FORBIDDEN');

    // Even a full Coding Agent CANNOT self-approve an Agent Draft onto the live board!
    const agentSelfApprove = await callMcpToolRpc(t, orgA.tokens.adminFull, 'update_task', {
      task_ref: 'PO-1',
      status: 'todo',
    });
    expect(agentSelfApprove.isError).toBe(true);
    expect(agentSelfApprove.payload.error.code).toBe('FORBIDDEN');

    // Human member approves PO-1 -> Todo and declines PO-2
    const memberCtx = {
      userId: orgA.memberUserId,
      profileId: memberProfileId,
      organizationId: orgA.id,
      role: 'member' as const,
      actorType: 'user' as const,
    };

    const reviewResults = await t.run(async (ctx) => {
      const approved = await reviewDraftTaskDomain(ctx, memberCtx, {
        taskRef: 'PO-1',
        decision: 'approve_todo',
      });
      const declined = await reviewDraftTaskDomain(ctx, memberCtx, {
        taskRef: 'PO-2',
        decision: 'decline',
      });
      return { approved, declined };
    });
    expect(reviewResults.approved.status).toBe('todo');
    expect(reviewResults.declined.decision).toBe('decline');

    // Now live board has PO-1, and only PO-3 remains in Agent Drafts
    const liveAfter = await callMcpToolRpc(t, orgA.tokens.adminFull, 'list_tasks', {
      project_id: orgA.projectMainId,
    });
    expect(liveAfter.payload.data.tasks.map((x: { key: string }) => x.key)).toEqual(['PO-1']);

    const draftsAfter = await callMcpToolRpc(t, orgA.tokens.adminFull, 'list_tasks', {
      project_id: orgA.projectMainId,
      status: ['draft'],
    });
    expect(draftsAfter.payload.data.tasks.map((x: { key: string }) => x.key)).toEqual(['PO-3']);
  });

  it('tracks milestones and cycles, carries over unfinished tasks on cycle completion, and hydrates MCP reports', async () => {
    const { t, orgA } = await seedTwoTenantFixture();

    // Create a release milestone + Cycle 1 (active) + Cycle 2 (upcoming) as workspace owner
    const { ownerCtx, milestone, cycle1, cycle2 } = await t.run(async (ctx) => {
      const ownerProfile = await ctx.db
        .query('profiles')
        .withIndex('by_user', (q) => q.eq('userId', orgA.ownerUserId))
        .unique();
      const oCtx = {
        userId: orgA.ownerUserId,
        profileId: ownerProfile!._id,
        organizationId: orgA.id,
        role: 'owner' as const,
        actorType: 'user' as const,
      };
      const mRes = await createMilestoneDomain(ctx, oCtx, {
        projectId: orgA.projectMainId,
        name: 'v1.0 Launch',
        targetDate: '2026-12-31',
      });
      const c1Res = await createCycleDomain(ctx, oCtx, {
        projectId: orgA.projectMainId,
        name: 'Cycle 1',
        goal: 'Core auth & MCP',
        startDate: '2026-12-01',
        endDate: '2026-12-14',
      });
      const c2Res = await createCycleDomain(ctx, oCtx, {
        projectId: orgA.projectMainId,
        name: 'Cycle 2',
        goal: 'Polish & launch',
        startDate: '2026-12-15',
        endDate: '2026-12-28',
      });
      return {
        ownerCtx: oCtx,
        milestone: mRes.milestone,
        cycle1: c1Res.cycle,
        cycle2: c2Res.cycle,
      };
    });
    expect(cycle1.status).toBe('active');
    expect(cycle2.status).toBe('upcoming');

    // Create two tasks in Cycle 1 + Milestone v1.0 Launch via MCP
    const t1 = await callMcpToolRpc(t, orgA.tokens.adminFull, 'create_task', {
      project_id: orgA.projectMainId,
      title: 'Ship Argon2id auth',
      milestone_id: milestone.id,
      cycle_id: cycle1.id,
    });
    const t2 = await callMcpToolRpc(t, orgA.tokens.adminFull, 'create_task', {
      project_id: orgA.projectMainId,
      title: 'Ship webhook replay guard',
      milestone_id: milestone.id,
      cycle_id: cycle1.id,
    });
    expect(t1.isError).toBe(false);
    expect(t2.isError).toBe(false);

    // Mark PO-1 done; leave PO-2 todo
    await callMcpToolRpc(t, orgA.tokens.adminFull, 'update_task', {
      task_ref: 'PO-1',
      status: 'done',
    });

    // Verify MCP list_milestones, list_cycles, and get_project_report
    const mcpMilestones = await callMcpToolRpc(t, orgA.tokens.adminFull, 'list_milestones', {
      project_id: orgA.projectMainId,
    });
    expect(mcpMilestones.payload.data.milestones).toHaveLength(1);
    expect(mcpMilestones.payload.data.milestones[0].taskCounts).toMatchObject({
      total: 2,
      done: 1,
      completionRate: 0.5,
    });

    const mcpCycles = await callMcpToolRpc(t, orgA.tokens.adminFull, 'list_cycles', {
      project_id: orgA.projectMainId,
    });
    expect(mcpCycles.payload.data.cycles).toHaveLength(2);
    expect(mcpCycles.payload.data.cycles[0].name).toBe('Cycle 1');

    const report = await callMcpToolRpc(t, orgA.tokens.adminFull, 'get_project_report', {
      project_id: orgA.projectMainId,
      cycle_id: cycle1.id,
    });
    expect(report.isError).toBe(false);
    expect(report.payload.data.activeCycle.name).toBe('Cycle 1');
    expect(report.payload.data.totals.completionRate).toBe(0.5);

    // Complete Cycle 1 and carry unfinished PO-2 over to Cycle 2
    const completion = await t.run(async (ctx) =>
      completeCycleDomain(ctx, ownerCtx, {
        cycleId: cycle1.id,
        carryOverToCycleId: cycle2.id,
      }),
    );
    expect(completion.carriedOverCount).toBe(1);

    // Verify Cycle 2 is now active with PO-2, while done PO-1 remains on Cycle 1
    const c2Tasks = await callMcpToolRpc(t, orgA.tokens.adminFull, 'list_tasks', {
      project_id: orgA.projectMainId,
      cycle_id: cycle2.id,
    });
    expect(c2Tasks.payload.data.tasks.map((x: { key: string }) => x.key)).toEqual(['PO-2']);

    const cyclesAfter = await callMcpToolRpc(t, orgA.tokens.adminFull, 'list_cycles', {
      project_id: orgA.projectMainId,
      status: 'active',
    });
    expect(cyclesAfter.payload.data.cycles).toHaveLength(1);
    expect(cyclesAfter.payload.data.cycles[0].name).toBe('Cycle 2');
  });
});
