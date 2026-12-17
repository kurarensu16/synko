import { describe, expect, it } from 'vitest';
import { callMcpToolRpc, seedTwoTenantFixture } from './helpers/securityFixture';

describe('Bulk Task Import (MCP bulk_create_tasks & Atomic Invariants)', () => {
  it('atomically creates tasks, links subtasks & within-batch dependencies, and deduplicates idempotently', async () => {
    const { t, orgA } = await seedTwoTenantFixture();

    const batchPayload = {
      project_id: orgA.projectMainId,
      tasks: [
        {
          ref: 'auth-1',
          title: 'Design auth schema',
          priority: 'high',
          status: 'todo',
          idempotency_key: 'bulk-auth-1',
        },
        {
          ref: 'auth-2',
          title: 'Implement auth endpoint',
          priority: 'urgent',
          status: 'todo',
          depends_on_refs: ['auth-1'],
          idempotency_key: 'bulk-auth-2',
        },
        {
          ref: 'auth-1-sub',
          parent_ref: 'auth-1',
          title: 'Add indexes for token hash lookup',
          priority: 'medium',
          status: 'todo',
          idempotency_key: 'bulk-auth-1-sub',
        },
      ],
    };

    const first = await callMcpToolRpc(t, orgA.tokens.memberWrite, 'bulk_create_tasks', batchPayload);
    expect(first.httpStatus).toBe(200);
    expect(first.isError).toBe(false);
    expect(first.payload.data.createdCount).toBe(3);
    expect(first.payload.data.skippedCount).toBe(0);
    expect(first.payload.data.dependenciesLinked).toBe(1);
    expect(first.payload.data.tasks.map((x: { key: string }) => x.key)).toEqual([
      'PO-1',
      'PO-2',
      'PO-3',
    ]);

    // Verify subtask & dependency linkage via get_task_context
    const po1Ctx = await callMcpToolRpc(t, orgA.tokens.memberWrite, 'get_task_context', {
      task_ref: 'PO-1',
    });
    expect(po1Ctx.payload.data.subtasks).toHaveLength(1);
    expect(po1Ctx.payload.data.subtasks[0].key).toBe('PO-3');

    const po2Ctx = await callMcpToolRpc(t, orgA.tokens.memberWrite, 'get_task_context', {
      task_ref: 'PO-2',
    });
    expect(po2Ctx.payload.data.blockedBy).toHaveLength(1);
    expect(po2Ctx.payload.data.blockedBy[0].key).toBe('PO-1');

    // Retrying exact same batch skips all 3 via idempotency_key
    const retry = await callMcpToolRpc(t, orgA.tokens.memberWrite, 'bulk_create_tasks', batchPayload);
    expect(retry.isError).toBe(false);
    expect(retry.payload.data.createdCount).toBe(0);
    expect(retry.payload.data.skippedCount).toBe(3);
  });

  it('rejects circular batch dependencies, missing write scope, and cross-tenant imports', async () => {
    const { t, orgA, orgB } = await seedTwoTenantFixture();

    // Circular batch dependency -> CONFLICT (entire Convex mutation rolls back atomically!)
    const cyclic = await callMcpToolRpc(t, orgA.tokens.memberWrite, 'bulk_create_tasks', {
      project_id: orgA.projectMainId,
      tasks: [
        { ref: 'a', title: 'Task A', depends_on_refs: ['b'] },
        { ref: 'b', title: 'Task B', depends_on_refs: ['a'] },
      ],
    });
    expect(cyclic.isError).toBe(true);
    expect(cyclic.payload.error.code).toBe('CONFLICT');

    // Verify rollback left 0 tasks in project
    const listAfterRollback = await callMcpToolRpc(t, orgA.tokens.memberWrite, 'list_tasks', {
      project_id: orgA.projectMainId,
    });
    expect(listAfterRollback.payload.data.tasks).toHaveLength(0);

    // Read-only viewer token -> FORBIDDEN
    const readOnlyRes = await callMcpToolRpc(t, orgA.tokens.readOnly, 'bulk_create_tasks', {
      project_id: orgA.projectMainId,
      tasks: [{ title: 'Blocked' }],
    });
    expect(readOnlyRes.isError).toBe(true);
    expect(readOnlyRes.payload.error.code).toBe('FORBIDDEN');

    // Cross-tenant import into Org B -> NOT_FOUND
    const crossTenant = await callMcpToolRpc(t, orgA.tokens.adminFull, 'bulk_create_tasks', {
      project_id: orgB.secretProjectId,
      tasks: [{ title: 'Cross tenant injection' }],
    });
    expect(crossTenant.isError).toBe(true);
    expect(crossTenant.payload.error.code).toBe('NOT_FOUND');
  });
});
