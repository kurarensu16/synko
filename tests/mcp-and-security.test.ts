import { describe, expect, it } from 'vitest';
import {
  callMcpToolRpc,
  postMcpRpc,
  seedTwoTenantFixture,
} from './helpers/securityFixture';

describe('Synko MCP HTTP Server & Two-Tenant Security Suite', () => {
  it('serves GET /health and enforces Bearer auth & revocation on POST /mcp', async () => {
    const { t, orgA } = await seedTwoTenantFixture();

    const health = await t.fetch('/health', { method: 'GET' });
    expect(health.status).toBe(200);
    expect(await health.json()).toMatchObject({ status: 'ok', runtime: 'convex' });

    // Missing token -> 401
    const noAuth = await postMcpRpc(t, null, { jsonrpc: '2.0', id: 1, method: 'ping' });
    expect(noAuth.status).toBe(401);

    // Invalid token -> 401
    const badAuth = await postMcpRpc(t, 'sy_live_deadbeef', {
      jsonrpc: '2.0',
      id: 1,
      method: 'ping',
    });
    expect(badAuth.status).toBe(401);

    // Revoked token -> 401
    const revoked = await postMcpRpc(t, orgA.tokens.revoked, {
      jsonrpc: '2.0',
      id: 1,
      method: 'ping',
    });
    expect(revoked.status).toBe(401);

    // Valid token -> initialize succeeds
    const init = await postMcpRpc(t, orgA.tokens.adminFull, {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
    });
    expect(init.status).toBe(200);
    expect((init.json?.result as { serverInfo: { name: string } }).serverInfo.name).toBe(
      'synko-mcp',
    );
  });

  it('creates sequential PO-N tasks idempotently, detects blockers, prevents cycles, and logs agent activity', async () => {
    const { t, orgA } = await seedTwoTenantFixture();

    // Create PO-1 with idempotency_key
    const t1 = await callMcpToolRpc(t, orgA.tokens.memberWrite, 'create_task', {
      project_id: orgA.projectMainId,
      title: 'Design auth schema',
      priority: 'high',
      idempotency_key: 'feat-auth-step-1',
    });
    expect(t1.httpStatus).toBe(200);
    expect(t1.isError).toBe(false);
    expect(t1.payload.data.created).toBe(true);
    expect(t1.payload.data.task.key).toBe('PO-1');

    // Retry same idempotency_key -> returns existing PO-1 without incrementing sequence
    const t1Retry = await callMcpToolRpc(t, orgA.tokens.memberWrite, 'create_task', {
      project_id: orgA.projectMainId,
      title: 'Design auth schema',
      idempotency_key: 'feat-auth-step-1',
    });
    expect(t1Retry.payload.data.created).toBe(false);
    expect(t1Retry.payload.data.task.key).toBe('PO-1');

    // Create PO-2
    const t2 = await callMcpToolRpc(t, orgA.tokens.memberWrite, 'create_task', {
      project_id: orgA.projectMainId,
      title: 'Implement token hashing',
      priority: 'urgent',
    });
    expect(t2.payload.data.task.key).toBe('PO-2');

    // Add dependency: PO-2 depends on PO-1
    const depAdd = await callMcpToolRpc(t, orgA.tokens.memberWrite, 'manage_task_dependency', {
      action: 'add',
      task_ref: 'PO-2',
      depends_on_task_ref: 'PO-1',
    });
    expect(depAdd.isError).toBe(false);
    expect(depAdd.payload.data).toEqual({
      action: 'add',
      taskKey: 'PO-2',
      dependsOnKey: 'PO-1',
    });

    // Circular dependency PO-1 depends on PO-2 -> CONFLICT
    const cycle = await callMcpToolRpc(t, orgA.tokens.memberWrite, 'manage_task_dependency', {
      action: 'add',
      task_ref: 'PO-1',
      depends_on_task_ref: 'PO-2',
    });
    expect(cycle.isError).toBe(true);
    expect(cycle.payload.error.code).toBe('CONFLICT');

    // Blockers query identifies PO-2 waiting on PO-1
    const blockers = await callMcpToolRpc(t, orgA.tokens.memberWrite, 'get_project_blockers', {
      project_id: orgA.projectMainId,
    });
    expect(blockers.isError).toBe(false);
    expect(blockers.payload.data.blockedTasks).toHaveLength(1);
    expect(blockers.payload.data.blockedTasks[0].task.key).toBe('PO-2');
    expect(blockers.payload.data.blockedTasks[0].waitingOn[0].key).toBe('PO-1');

    // get_task_context by key PO-2 includes blockedBy + agent activity log
    const ctx = await callMcpToolRpc(t, orgA.tokens.memberWrite, 'get_task_context', {
      task_ref: 'PO-2',
    });
    expect(ctx.isError).toBe(false);
    expect(ctx.payload.data.blockedBy[0].key).toBe('PO-1');
    expect(ctx.payload.data.recentActivity.some((a: { actorType: string }) => a.actorType === 'agent')).toBe(true);
  });

  it('enforces strict cross-tenant isolation returning NOT_FOUND on Org B entities', async () => {
    const { t, orgA, orgB } = await seedTwoTenantFixture();

    // Org A admin token trying to read Org B project brief -> NOT_FOUND
    const brief = await callMcpToolRpc(t, orgA.tokens.adminFull, 'get_project_brief', {
      project_id: orgB.secretProjectId,
    });
    expect(brief.isError).toBe(true);
    expect(brief.payload.error.code).toBe('NOT_FOUND');

    // Org A admin token trying to create task inside Org B project -> NOT_FOUND
    const createInB = await callMcpToolRpc(t, orgA.tokens.adminFull, 'create_task', {
      project_id: orgB.secretProjectId,
      title: 'Injected task',
    });
    expect(createInB.isError).toBe(true);
    expect(createInB.payload.error.code).toBe('NOT_FOUND');

    // Org A admin token trying to read or mutate Org B task by UUID or key -> NOT_FOUND
    const readById = await callMcpToolRpc(t, orgA.tokens.adminFull, 'get_task_context', {
      task_ref: orgB.secretTaskId,
    });
    expect(readById.isError).toBe(true);
    expect(readById.payload.error.code).toBe('NOT_FOUND');

    const updateByKey = await callMcpToolRpc(t, orgA.tokens.adminFull, 'update_task', {
      task_ref: orgB.secretTaskKey,
      status: 'done',
    });
    expect(updateByKey.isError).toBe(true);
    expect(updateByKey.payload.error.code).toBe('NOT_FOUND');
  });

  it('enforces token scopes, project allowlists, and immediate live role demotion', async () => {
    const { t, orgA } = await seedTwoTenantFixture();

    // Read-only viewer token cannot create tasks -> FORBIDDEN
    const readOnlyWrite = await callMcpToolRpc(t, orgA.tokens.readOnly, 'create_task', {
      project_id: orgA.projectMainId,
      title: 'Should fail',
    });
    expect(readOnlyWrite.isError).toBe(true);
    expect(readOnlyWrite.payload.error.code).toBe('FORBIDDEN');

    // Project-restricted token only sees Project Main in list_projects and gets NOT_FOUND on Project API
    const restrictedList = await callMcpToolRpc(t, orgA.tokens.projectMainOnly, 'list_projects');
    expect(restrictedList.isError).toBe(false);
    expect(restrictedList.payload.data.projects).toHaveLength(1);
    expect(restrictedList.payload.data.projects[0].key).toBe('PO');

    const restrictedDenied = await callMcpToolRpc(
      t,
      orgA.tokens.projectMainOnly,
      'get_project_brief',
      { project_id: orgA.projectApiId },
    );
    expect(restrictedDenied.isError).toBe(true);
    expect(restrictedDenied.payload.error.code).toBe('NOT_FOUND');

    // Live role demotion: demote member -> viewer; existing tasks:write token is IMMEDIATELY blocked
    await t.run(async (ctx) => {
      await ctx.db.patch(orgA.memberMembershipId, { role: 'viewer' });
    });

    const afterDemotion = await callMcpToolRpc(t, orgA.tokens.memberWrite, 'create_task', {
      project_id: orgA.projectMainId,
      title: 'Blocked after demotion',
    });
    expect(afterDemotion.isError).toBe(true);
    expect(afterDemotion.payload.error.code).toBe('FORBIDDEN');
  });

  it('allows creating multiple projects with the same name by auto-disambiguating keys and slugs', async () => {
    const { t, orgA } = await seedTwoTenantFixture();

    const first = await callMcpToolRpc(t, orgA.tokens.adminFull, 'create_project', {
      name: 'test',
    });
    expect(first.isError).toBe(false);
    expect(first.payload.data.project.key).toBe('TEST');
    expect(first.payload.data.project.slug).toBe('test');

    const second = await callMcpToolRpc(t, orgA.tokens.adminFull, 'create_project', {
      name: 'test',
    });
    expect(second.isError).toBe(false);
    expect(second.payload.data.project.key).toBe('TEST2');
    expect(second.payload.data.project.slug).toBe('test-2');

    // Explicit duplicate key still returns CONFLICT
    const dupExplicit = await callMcpToolRpc(t, orgA.tokens.adminFull, 'create_project', {
      name: 'another',
      key: 'TEST',
    });
    expect(dupExplicit.isError).toBe(true);
    expect(dupExplicit.payload.error.code).toBe('CONFLICT');
  });
});
