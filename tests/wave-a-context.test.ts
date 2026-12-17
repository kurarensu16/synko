import { describe, expect, it } from 'vitest';
import { callMcpToolRpc, seedTwoTenantFixture } from './helpers/securityFixture';

describe('Wave A — Comments, Labels, Subtask Counts & Strict Read Redaction', () => {
  it('supports MCP add_task_comment, labels CRUD/filtering, and subtask counts', async () => {
    const { t, orgA, orgB } = await seedTwoTenantFixture();

    // Create parent task with labels
    const parentRes = await callMcpToolRpc(t, orgA.tokens.adminFull, 'create_task', {
      project_id: orgA.projectMainId,
      title: 'Harden webhook signature pipeline',
      priority: 'high',
      labels: ['security', 'backend'],
    });
    expect(parentRes.isError).toBe(false);
    const parentId = parentRes.payload.data.task.id;
    expect(parentRes.payload.data.task.key).toBe('PO-1');
    expect(parentRes.payload.data.task.labels.map((l: { name: string }) => l.name)).toEqual([
      'backend',
      'security',
    ]);

    // Create two subtasks (one done, one todo)
    const sub1 = await callMcpToolRpc(t, orgA.tokens.adminFull, 'create_task', {
      project_id: orgA.projectMainId,
      parent_task_id: parentId,
      title: 'Add constant-time HMAC comparator',
      labels: ['security'],
    });
    expect(sub1.isError).toBe(false);

    const sub2 = await callMcpToolRpc(t, orgA.tokens.adminFull, 'create_task', {
      project_id: orgA.projectMainId,
      parent_task_id: parentId,
      title: 'Add replay delivery deduplication test',
      labels: ['testing'],
    });
    expect(sub2.isError).toBe(false);

    await callMcpToolRpc(t, orgA.tokens.adminFull, 'update_task', {
      task_ref: sub1.payload.data.task.key,
      status: 'done',
    });

    // Post agent handoff comment via add_task_comment
    const commentRes = await callMcpToolRpc(t, orgA.tokens.memberWrite, 'add_task_comment', {
      task_ref: 'PO-1',
      body: 'Completed HMAC verification.\n\n- All 5 crypto unit tests passing.',
    });
    expect(commentRes.isError).toBe(false);
    expect(commentRes.payload.data.comment.actorType).toBe('agent');

    // Cross-tenant comment attempt -> NOT_FOUND
    const crossTenant = await callMcpToolRpc(t, orgA.tokens.adminFull, 'add_task_comment', {
      task_ref: orgB.secretTaskId,
      body: 'Should never be accepted',
    });
    expect(crossTenant.isError).toBe(true);
    expect(crossTenant.payload.error.code).toBe('NOT_FOUND');

    // Read-only token cannot comment -> FORBIDDEN
    const readOnlyComment = await callMcpToolRpc(t, orgA.tokens.readOnly, 'add_task_comment', {
      task_ref: 'PO-1',
      body: 'Unauthorized comment',
    });
    expect(readOnlyComment.isError).toBe(true);
    expect(readOnlyComment.payload.error.code).toBe('FORBIDDEN');

    // Filter list_tasks by label (case-insensitive) & verify subtask + comment counts
    const filtered = await callMcpToolRpc(t, orgA.tokens.adminFull, 'list_tasks', {
      project_id: orgA.projectMainId,
      label: 'SECURITY',
    });
    expect(filtered.isError).toBe(false);
    expect(filtered.payload.data.tasks).toHaveLength(2);
    const parentRow = filtered.payload.data.tasks.find((task: { key: string }) => task.key === 'PO-1');
    expect(parentRow.subtaskCount).toBe(2);
    expect(parentRow.subtaskDoneCount).toBe(1);
    expect(parentRow.commentCount).toBe(1);

    // Replace labels via update_task
    const updated = await callMcpToolRpc(t, orgA.tokens.adminFull, 'update_task', {
      task_ref: 'PO-1',
      labels: ['p0-release'],
    });
    expect(updated.isError).toBe(false);
    expect(updated.payload.data.task.labels.map((l: { name: string }) => l.name)).toEqual([
      'p0-release',
    ]);

    // Verify get_task_context hydrates comments, labels, and subtasks
    const taskCtx = await callMcpToolRpc(t, orgA.tokens.adminFull, 'get_task_context', {
      task_ref: 'PO-1',
    });
    expect(taskCtx.isError).toBe(false);
    expect(taskCtx.payload.data.comments).toHaveLength(1);
    expect(taskCtx.payload.data.comments[0].actorType).toBe('agent');
    expect(taskCtx.payload.data.comments[0].mcpTokenName).toBe('Member Cursor');
    expect(taskCtx.payload.data.subtasks).toHaveLength(2);
    expect(taskCtx.payload.data.labels.map((l: { name: string }) => l.name)).toEqual(['p0-release']);
  });

  it('strictly redacts documents and github sections when MCP token lacks those read scopes', async () => {
    const { t, orgA } = await seedTwoTenantFixture();

    const taskRes = await callMcpToolRpc(t, orgA.tokens.adminFull, 'create_task', {
      project_id: orgA.projectMainId,
      title: 'Audit auth token redaction',
    });
    expect(taskRes.payload.data.task.key).toBe('PO-1');

    const docRes = await callMcpToolRpc(t, orgA.tokens.adminFull, 'upsert_document', {
      project_id: orgA.projectMainId,
      title: 'Confidential Architecture Doc',
      content: 'Internal threat model details.',
      document_type: 'architecture',
    });
    const docId = docRes.payload.data.document.id;

    await callMcpToolRpc(t, orgA.tokens.adminFull, 'link_task_document', {
      action: 'add',
      task_ref: 'PO-1',
      document_id: docId,
    });

    // Seed a GitHub repository + PR linked to PO-1
    await t.run(async (ctx) => {
      const ownerProfile = await ctx.db
        .query('profiles')
        .withIndex('by_user', (q) => q.eq('userId', orgA.ownerUserId))
        .unique();
      const instId = await ctx.db.insert('githubInstallations', {
        organizationId: orgA.id,
        installationId: 777111,
        accountLogin: 'orga-gh',
        accountType: 'Organization',
        installedBy: ownerProfile!._id,
        updatedAt: Date.now(),
      });
      const repoId = await ctx.db.insert('githubRepositories', {
        organizationId: orgA.id,
        projectId: orgA.projectMainId,
        installationDocId: instId,
        githubRepoId: 888222,
        fullName: 'orga-gh/private-core',
        defaultBranch: 'main',
        htmlUrl: 'https://github.com/orga-gh/private-core',
        isActive: true,
      });
      const prId = await ctx.db.insert('githubPullRequests', {
        organizationId: orgA.id,
        projectId: orgA.projectMainId,
        repositoryId: repoId,
        githubPrId: 999333,
        number: 42,
        title: '[PO-1] Secret PR',
        state: 'open',
        draft: false,
        headBranch: 'feat/PO-1',
        baseBranch: 'main',
        htmlUrl: 'https://github.com/orga-gh/private-core/pull/42',
        authorLogin: 'alice',
        updatedAt: Date.now(),
      });
      await ctx.db.insert('taskGithubLinks', {
        organizationId: orgA.id,
        projectId: orgA.projectMainId,
        taskId: taskRes.payload.data.task.id,
        pullRequestId: prId,
        linkSource: 'auto_detected',
      });
    });

    // Full-scope token sees both linked spec doc and linked PR
    const fullTaskCtx = await callMcpToolRpc(t, orgA.tokens.adminFull, 'get_task_context', {
      task_ref: 'PO-1',
    });
    expect(fullTaskCtx.payload.data.linkedDocuments).toHaveLength(1);
    expect(fullTaskCtx.payload.data.linkedPullRequests).toHaveLength(1);
    expect(fullTaskCtx.payload.data.redactedSections).toEqual([]);

    // Read-only token (only projects:read + tasks:read) has docs & github strictly redacted
    const restrictedTaskCtx = await callMcpToolRpc(t, orgA.tokens.readOnly, 'get_task_context', {
      task_ref: 'PO-1',
    });
    expect(restrictedTaskCtx.isError).toBe(false);
    expect(restrictedTaskCtx.payload.data.linkedDocuments).toEqual([]);
    expect(restrictedTaskCtx.payload.data.linkedPullRequests).toEqual([]);
    expect(restrictedTaskCtx.payload.data.redactedSections).toEqual(['github', 'documents']);

    // Same strict redaction on get_project_brief
    const fullBrief = await callMcpToolRpc(t, orgA.tokens.adminFull, 'get_project_brief', {
      project_id: orgA.projectMainId,
    });
    expect(fullBrief.payload.data.documents).toHaveLength(1);
    expect(fullBrief.payload.data.repositories).toHaveLength(1);
    expect(fullBrief.payload.data.redactedSections).toEqual([]);

    const restrictedBrief = await callMcpToolRpc(t, orgA.tokens.readOnly, 'get_project_brief', {
      project_id: orgA.projectMainId,
    });
    expect(restrictedBrief.isError).toBe(false);
    expect(restrictedBrief.payload.data.documents).toEqual([]);
    expect(restrictedBrief.payload.data.repositories).toEqual([]);
    expect(restrictedBrief.payload.data.redactedSections).toEqual(['documents', 'github']);
  });
});
