import { describe, expect, it } from 'vitest';
import { callMcpToolRpc, seedTwoTenantFixture } from './helpers/securityFixture';

describe('Task <-> Document Spec Linking & MCP Context Hydration', () => {
  it('links and unlinks a spec doc to a task via MCP and hydrates both get_task_context and read_document', async () => {
    const { t, orgA, orgB } = await seedTwoTenantFixture();

    // Create task PO-1 and architecture spec doc
    const taskRes = await callMcpToolRpc(t, orgA.tokens.adminFull, 'create_task', {
      project_id: orgA.projectMainId,
      title: 'Implement OAuth callback state verification',
      priority: 'high',
    });
    expect(taskRes.payload.data.task.key).toBe('PO-1');

    const docRes = await callMcpToolRpc(t, orgA.tokens.adminFull, 'upsert_document', {
      project_id: orgA.projectMainId,
      title: 'Security Spec',
      content: '# Security Spec\n\nVerify HMAC-SHA256 state token with 10m TTL.',
      document_type: 'architecture',
    });
    const docId = docRes.payload.data.document.id;

    // Link PO-1 <-> Security Spec via link_task_document
    const linkRes = await callMcpToolRpc(t, orgA.tokens.adminFull, 'link_task_document', {
      action: 'add',
      task_ref: 'PO-1',
      document_id: docId,
    });
    expect(linkRes.isError).toBe(false);
    expect(linkRes.payload.data.taskKey).toBe('PO-1');
    expect(linkRes.payload.data.document.title).toBe('Security Spec');

    // get_task_context hydrates linkedDocuments automatically!
    const taskCtx = await callMcpToolRpc(t, orgA.tokens.adminFull, 'get_task_context', {
      task_ref: 'PO-1',
    });
    expect(taskCtx.isError).toBe(false);
    expect(taskCtx.payload.data.linkedDocuments).toHaveLength(1);
    expect(taskCtx.payload.data.linkedDocuments[0]).toMatchObject({
      id: docId,
      title: 'Security Spec',
      documentType: 'architecture',
      currentVersion: 1,
    });

    // read_document hydrates linkedTasks automatically!
    const readDoc = await callMcpToolRpc(t, orgA.tokens.adminFull, 'read_document', {
      document_id: docId,
    });
    expect(readDoc.payload.data.document.linkedTasks).toHaveLength(1);
    expect(readDoc.payload.data.document.linkedTasks[0].key).toBe('PO-1');

    // Cross-tenant linking (Org B task -> Org A doc) -> NOT_FOUND
    const crossTenant = await callMcpToolRpc(t, orgA.tokens.adminFull, 'link_task_document', {
      action: 'add',
      task_ref: orgB.secretTaskId,
      document_id: docId,
    });
    expect(crossTenant.isError).toBe(true);
    expect(crossTenant.payload.error.code).toBe('NOT_FOUND');

    // Unlink cleanly
    const unlinkRes = await callMcpToolRpc(t, orgA.tokens.adminFull, 'link_task_document', {
      action: 'remove',
      task_ref: 'PO-1',
      document_id: docId,
    });
    expect(unlinkRes.isError).toBe(false);

    const afterUnlink = await callMcpToolRpc(t, orgA.tokens.adminFull, 'get_task_context', {
      task_ref: 'PO-1',
    });
    expect(afterUnlink.payload.data.linkedDocuments).toHaveLength(0);
  });
});
