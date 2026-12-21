import { describe, expect, it } from 'vitest';
import {
  getDocumentDomain,
  linkTaskDocumentDomain,
  setDocumentApprovalDomain,
  upsertDocumentDomain,
} from '../convex/domain/documents';
import {
  createMilestoneDomain,
  getMilestoneReleaseReadinessDomain,
  publishMilestoneChangelogDomain,
} from '../convex/domain/planning';
import {
  createTaskDomain,
  getTaskContextDomain,
  listTasksDomain,
  updateTaskChecklistDomain,
  updateTaskDomain,
} from '../convex/domain/tasks';
import { isAppError } from '../convex/lib/errors';
import { getMcpPrompt, MCP_PROMPTS } from '../convex/mcp/prompts';
import { seedTwoTenantFixture } from './helpers/securityFixture';

describe('Slice D — SDLC & SSDLC Engineering Guardrails', () => {
  it('supports taskType filtering, acceptance/security checklists, and blocks AI agents from signing off security items', async () => {
    const { t, orgA } = await seedTwoTenantFixture();

    await t.run(async (ctx) => {
      const [ownerProfile, memberProfile] = await Promise.all([
        ctx.db
          .query('profiles')
          .withIndex('by_user', (q) => q.eq('userId', orgA.ownerUserId))
          .unique(),
        ctx.db
          .query('profiles')
          .withIndex('by_user', (q) => q.eq('userId', orgA.memberUserId))
          .unique(),
      ]);

      const memberCtx = {
        userId: orgA.memberUserId,
        profileId: memberProfile!._id,
        organizationId: orgA.id,
        role: 'member' as const,
        actorType: 'user' as const,
      };

      const agentCtx = {
        userId: orgA.ownerUserId,
        profileId: ownerProfile!._id,
        organizationId: orgA.id,
        role: 'owner' as const,
        actorType: 'agent' as const,
        tokenScopes: ['tasks:read', 'tasks:write'] as Array<'tasks:read' | 'tasks:write'>,
      };

      const secTask = await createTaskDomain(ctx, memberCtx, {
        projectId: orgA.projectMainId,
        title: 'Harden webhook HMAC validation',
        taskType: 'security',
        checklist: [
          { id: 'c1', text: 'Reject missing signature header', done: false, kind: 'acceptance' },
          { id: 'c2', text: 'Timing-safe comparison verified', done: false, kind: 'security' },
        ],
      });

      await createTaskDomain(ctx, memberCtx, {
        projectId: orgA.projectMainId,
        title: 'Fix Safari date picker layout',
        taskType: 'bug',
      });

      // Filter by taskType
      const onlySecurity = await listTasksDomain(ctx, memberCtx, {
        projectId: orgA.projectMainId,
        taskType: ['security'],
      });
      expect(onlySecurity.tasks).toHaveLength(1);
      expect(onlySecurity.tasks[0]!.key).toBe(secTask.task.key);
      expect(onlySecurity.tasks[0]!.checklistSummary).toEqual({
        total: 2,
        done: 0,
        securityTotal: 1,
        securityDone: 0,
      });

      // Agent CAN check off acceptance item and add an unchecked security item
      await updateTaskChecklistDomain(ctx, agentCtx, {
        taskRef: secTask.task.key,
        checklist: [
          { id: 'c1', text: 'Reject missing signature header', done: true, kind: 'acceptance' },
          { id: 'c2', text: 'Timing-safe comparison verified', done: false, kind: 'security' },
          { id: 'c3', text: 'Replay window checked', done: false, kind: 'security' },
        ],
      });

      // Agent CANNOT sign off a security checklist item
      let agentErr: unknown = null;
      try {
        await updateTaskChecklistDomain(ctx, agentCtx, {
          taskRef: secTask.task.key,
          checklist: [
            { id: 'c1', text: 'Reject missing signature header', done: true, kind: 'acceptance' },
            { id: 'c2', text: 'Timing-safe comparison verified', done: true, kind: 'security' },
            { id: 'c3', text: 'Replay window checked', done: false, kind: 'security' },
          ],
        });
      } catch (err) {
        agentErr = err;
      }
      expect(isAppError(agentErr, 'FORBIDDEN')).toBe(true);

      // Human member CAN sign off security checklist items
      const updated = await updateTaskChecklistDomain(ctx, memberCtx, {
        taskRef: secTask.task.key,
        checklist: [
          { id: 'c1', text: 'Reject missing signature header', done: true, kind: 'acceptance' },
          { id: 'c2', text: 'Timing-safe comparison verified', done: true, kind: 'security' },
          { id: 'c3', text: 'Replay window checked', done: true, kind: 'security' },
        ],
      });
      expect(updated.checklistSummary).toEqual({
        total: 3,
        done: 3,
        securityTotal: 2,
        securityDone: 2,
      });

      const context = await getTaskContextDomain(ctx, memberCtx, secTask.task.key);
      expect(context.task.taskType).toBe('security');
      expect(context.task.checklist).toHaveLength(3);
    });
  });

  it('enforces human-admin document approval gate and auto-resets approval when content changes', async () => {
    const { t, orgA } = await seedTwoTenantFixture();

    await t.run(async (ctx) => {
      const [ownerProfile, memberProfile] = await Promise.all([
        ctx.db
          .query('profiles')
          .withIndex('by_user', (q) => q.eq('userId', orgA.ownerUserId))
          .unique(),
        ctx.db
          .query('profiles')
          .withIndex('by_user', (q) => q.eq('userId', orgA.memberUserId))
          .unique(),
      ]);

      const ownerCtx = {
        userId: orgA.ownerUserId,
        profileId: ownerProfile!._id,
        organizationId: orgA.id,
        role: 'owner' as const,
        actorType: 'user' as const,
      };
      const memberCtx = {
        userId: orgA.memberUserId,
        profileId: memberProfile!._id,
        organizationId: orgA.id,
        role: 'member' as const,
        actorType: 'user' as const,
      };
      const agentOwnerCtx = {
        userId: orgA.ownerUserId,
        profileId: ownerProfile!._id,
        organizationId: orgA.id,
        role: 'owner' as const,
        actorType: 'agent' as const,
        tokenScopes: ['documents:read', 'documents:write'] as Array<
          'documents:read' | 'documents:write'
        >,
      };

      const created = await upsertDocumentDomain(ctx, memberCtx, {
        projectId: orgA.projectMainId,
        title: 'Auth STRIDE Threat Model',
        content: '# Threat Model\n\nInitial scope.',
        documentType: 'architecture',
      });
      expect(created.document.approvalStatus).toBe('draft');

      // Member moves draft -> in_review
      await setDocumentApprovalDomain(ctx, memberCtx, {
        documentId: created.document.id,
        approvalStatus: 'in_review',
      });

      // Member CANNOT approve
      let memberApproveErr: unknown = null;
      try {
        await setDocumentApprovalDomain(ctx, memberCtx, {
          documentId: created.document.id,
          approvalStatus: 'approved',
        });
      } catch (err) {
        memberApproveErr = err;
      }
      expect(isAppError(memberApproveErr, 'FORBIDDEN')).toBe(true);

      // Agent CANNOT approve even on an owner token
      let agentApproveErr: unknown = null;
      try {
        await setDocumentApprovalDomain(ctx, agentOwnerCtx, {
          documentId: created.document.id,
          approvalStatus: 'approved',
        });
      } catch (err) {
        agentApproveErr = err;
      }
      expect(isAppError(agentApproveErr, 'FORBIDDEN')).toBe(true);

      // Human owner approves
      await setDocumentApprovalDomain(ctx, ownerCtx, {
        documentId: created.document.id,
        approvalStatus: 'approved',
      });
      const approvedDoc = await getDocumentDomain(ctx, ownerCtx, {
        documentId: created.document.id,
      });
      expect(approvedDoc.approvalStatus).toBe('approved');
      expect(approvedDoc.approvedBy?.id).toBe(ownerProfile!._id);

      // Editing an approved doc resets approvalStatus -> in_review
      const edited = await upsertDocumentDomain(ctx, memberCtx, {
        projectId: orgA.projectMainId,
        documentId: created.document.id,
        title: 'Auth STRIDE Threat Model',
        content: '# Threat Model\n\nAdded OAuth section.',
        documentType: 'architecture',
      });
      expect(edited.document.approvalStatus).toBe('in_review');
      expect(edited.document.approvalReset).toBe(true);

      const postEditDoc = await getDocumentDomain(ctx, ownerCtx, {
        documentId: created.document.id,
      });
      expect(postEditDoc.approvalStatus).toBe('in_review');
      expect(postEditDoc.approvedBy).toBeNull();
    });
  });

  it('computes milestone release readiness (blocked -> warnings -> ready) and publishes grouped changelog doc', async () => {
    const { t, orgA, orgB } = await seedTwoTenantFixture();

    await t.run(async (ctx) => {
      const [ownerProfile, orgBMembers] = await Promise.all([
        ctx.db
          .query('profiles')
          .withIndex('by_user', (q) => q.eq('userId', orgA.ownerUserId))
          .unique(),
        ctx.db
          .query('organizationMembers')
          .withIndex('by_org', (q) => q.eq('organizationId', orgB.id))
          .collect(),
      ]);

      const ownerCtx = {
        userId: orgA.ownerUserId,
        profileId: ownerProfile!._id,
        organizationId: orgA.id,
        role: 'owner' as const,
        actorType: 'user' as const,
      };
      const orgBMember = orgBMembers[0]!;
      const orgBCtx = {
        userId: orgBMember.userId,
        profileId: orgBMember.profileId,
        organizationId: orgB.id,
        role: 'owner' as const,
        actorType: 'user' as const,
      };

      const { milestone } = await createMilestoneDomain(ctx, ownerCtx, {
        projectId: orgA.projectMainId,
        name: 'v1.3 Release',
        targetDate: '2027-01-15',
      });

      const spec = await upsertDocumentDomain(ctx, ownerCtx, {
        projectId: orgA.projectMainId,
        title: 'v1.3 Spec',
        content: '# Spec',
        documentType: 'technical_spec',
      });

      const secTask = await createTaskDomain(ctx, ownerCtx, {
        projectId: orgA.projectMainId,
        title: 'Enforce strict RBAC on approvals',
        taskType: 'security',
        milestoneId: milestone.id,
        checklist: [
          { id: 's1', text: 'Negative RBAC tests added', done: false, kind: 'security' },
        ],
      });

      const featTask = await createTaskDomain(ctx, ownerCtx, {
        projectId: orgA.projectMainId,
        title: 'Add milestone release check UI',
        taskType: 'feature',
        milestoneId: milestone.id,
      });

      await linkTaskDocumentDomain(ctx, ownerCtx, {
        action: 'add',
        taskRef: featTask.task.key,
        documentId: spec.document.id,
      });

      // Cross-tenant isolation check -> NOT_FOUND
      let crossTenantErr: unknown = null;
      try {
        await getMilestoneReleaseReadinessDomain(ctx, orgBCtx, { milestoneId: milestone.id });
      } catch (err) {
        crossTenantErr = err;
      }
      expect(isAppError(crossTenantErr, 'NOT_FOUND')).toBe(true);

      // Stage 1: Blocked (open security task + incomplete SSDLC check)
      const stage1 = await getMilestoneReleaseReadinessDomain(ctx, ownerCtx, {
        milestoneId: milestone.id,
      });
      expect(stage1.readinessStatus).toBe('blocked');
      expect(stage1.checks.openSecurityTasks).toHaveLength(1);
      expect(stage1.checks.incompleteSecurityChecks).toHaveLength(1);
      expect(stage1.checks.unapprovedLinkedDocs).toHaveLength(1);

      // Clear security task & security checklist -> Stage 2: Warnings (open feature + unapproved spec)
      await updateTaskChecklistDomain(ctx, ownerCtx, {
        taskRef: secTask.task.key,
        checklist: [
          { id: 's1', text: 'Negative RBAC tests added', done: true, kind: 'security' },
        ],
      });
      await updateTaskDomain(ctx, ownerCtx, { taskRef: secTask.task.key, status: 'done' });

      const stage2 = await getMilestoneReleaseReadinessDomain(ctx, ownerCtx, {
        milestoneId: milestone.id,
      });
      expect(stage2.readinessStatus).toBe('warnings');
      expect(stage2.checks.openSecurityTasks).toHaveLength(0);
      expect(stage2.checks.incompleteSecurityChecks).toHaveLength(0);

      // Complete feature task + approve linked spec -> Stage 3: Ready
      await updateTaskDomain(ctx, ownerCtx, { taskRef: featTask.task.key, status: 'done' });
      await setDocumentApprovalDomain(ctx, ownerCtx, {
        documentId: spec.document.id,
        approvalStatus: 'approved',
      });

      const stage3 = await getMilestoneReleaseReadinessDomain(ctx, ownerCtx, {
        milestoneId: milestone.id,
      });
      expect(stage3.readinessStatus).toBe('ready');
      expect(stage3.changelogMarkdown).toContain('## Features');
      expect(stage3.changelogMarkdown).toContain(featTask.task.key);
      expect(stage3.changelogMarkdown).toContain('## Security');
      expect(stage3.changelogMarkdown).toContain(secTask.task.key);

      // Publish changelog doc
      const published = await publishMilestoneChangelogDomain(ctx, ownerCtx, {
        milestoneId: milestone.id,
      });
      expect(published.title).toBe('Release Notes — v1.3 Release');
      const doc = await getDocumentDomain(ctx, ownerCtx, { documentId: published.documentId });
      expect(doc.content).toContain(featTask.task.key);
    });

    // Verify 6th MCP prompt exists & builds instructions
    expect(MCP_PROMPTS.some((p) => p.name === 'security_review_context')).toBe(true);
    const prompt = getMcpPrompt('security_review_context', { task_ref: 'SYNK-1' });
    expect(prompt.messages[0]!.content.text).toContain('SSDLC');
  });
});
