import { describe, expect, it } from 'vitest';
import {
  acceptInviteForUserDomain,
  createInviteDomain,
  previewInviteForUserDomain,
  revokeInviteDomain,
} from '../convex/domain/invites';
import {
  listInboxDomain,
  markAllNotificationsReadDomain,
  markNotificationReadDomain,
} from '../convex/domain/notifications';
import { generateMcpToken } from '../convex/lib/crypto';
import { isAppError } from '../convex/lib/errors';
import { callMcpToolRpc, seedTwoTenantFixture } from './helpers/securityFixture';

describe('Wave C — Team Invite Links & Personal Inbox Notifications', () => {
  it('creates hashed single-use invite links, enforces email/role/revocation, and joins workspace', async () => {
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

      // Non-admin cannot create invites
      await expect(
        createInviteDomain(ctx, memberCtx, { role: 'viewer' }),
      ).rejects.toSatisfy((err: unknown) => isAppError(err) && err.data.code === 'FORBIDDEN');

      // Owner creates an email-restricted invite for new teammate Sam
      const created = await createInviteDomain(ctx, ownerCtx, {
        role: 'member',
        email: 'sam@orga.dev',
        expiresInDays: 7,
      });
      expect(created.rawToken.startsWith('sy_inv_')).toBe(true);

      // Seed two external users: wrong@other.dev and sam@orga.dev
      const wrongUserId = await ctx.db.insert('users', { email: 'wrong@other.dev', name: 'Wrong' });
      await ctx.db.insert('profiles', {
        userId: wrongUserId,
        email: 'wrong@other.dev',
        displayName: 'Wrong User',
        updatedAt: Date.now(),
      });

      const samUserId = await ctx.db.insert('users', { email: 'sam@orga.dev', name: 'Sam' });
      await ctx.db.insert('profiles', {
        userId: samUserId,
        email: 'sam@orga.dev',
        displayName: 'Sam Dev',
        updatedAt: Date.now(),
      });

      // Wrong email is rejected on accept
      await expect(
        acceptInviteForUserDomain(ctx, wrongUserId, created.rawToken),
      ).rejects.toSatisfy((err: unknown) => isAppError(err) && err.data.code === 'FORBIDDEN');

      // Sam previews and accepts cleanly
      const preview = await previewInviteForUserDomain(ctx, samUserId, created.rawToken);
      expect(preview.valid).toBe(true);
      if (preview.valid) {
        expect(preview.organizationName).toBe('Org A');
        expect(preview.role).toBe('member');
        expect(preview.alreadyMember).toBe(false);
      }

      const accepted = await acceptInviteForUserDomain(ctx, samUserId, created.rawToken);
      expect(accepted.joined).toBe(true);
      expect(accepted.organizationId).toBe(orgA.id);

      // Single-use: second user cannot reuse accepted invite
      await expect(
        acceptInviteForUserDomain(ctx, wrongUserId, created.rawToken),
      ).rejects.toSatisfy((err: unknown) => isAppError(err) && err.data.code === 'CONFLICT');

      // Revoked invite previews as invalid
      const revocable = await createInviteDomain(ctx, ownerCtx, { role: 'viewer' });
      await revokeInviteDomain(ctx, ownerCtx, { inviteId: revocable.invite.id });
      const revokedPreview = await previewInviteForUserDomain(
        ctx,
        wrongUserId,
        revocable.rawToken,
      );
      expect(revokedPreview.valid).toBe(false);
    });
  });

  it('delivers actionable inbox notifications for assignments, agent comments, and Agent Drafts with strict recipient isolation', async () => {
    const { t, orgA } = await seedTwoTenantFixture();

    const { ownerProfileId, memberProfileId, draftRawToken } = await t.run(async (ctx) => {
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

      const tok = await generateMcpToken();
      await ctx.db.insert('mcpTokens', {
        organizationId: orgA.id,
        userId: orgA.memberUserId,
        profileId: memberProfile!._id,
        name: 'Draft Bot',
        tokenPrefix: tok.tokenPrefix,
        tokenHash: tok.tokenHash,
        scopes: ['projects:read', 'tasks:read', 'tasks:draft'],
      });

      return {
        ownerProfileId: ownerProfile!._id,
        memberProfileId: memberProfile!._id,
        draftRawToken: tok.rawToken,
      };
    });

    // 1. Create & assign task PO-1 to Member A via MCP -> notifies Member A (task_assigned)
    const taskRes = await callMcpToolRpc(t, orgA.tokens.adminFull, 'create_task', {
      project_id: orgA.projectMainId,
      title: 'Verify inbox notification delivery',
      assignee_id: memberProfileId,
    });
    expect(taskRes.payload.data.task.key).toBe('PO-1');

    // 2. MCP agent comments on PO-1 -> notifies Member A & Owner A (task_commented)
    await callMcpToolRpc(t, orgA.tokens.adminFull, 'add_task_comment', {
      task_ref: 'PO-1',
      body: 'Ready for human verification.',
    });

    // 3. Draft Agent proposes PO-2 -> notifies Owner A (draft_proposed)
    await callMcpToolRpc(t, draftRawToken, 'create_task', {
      project_id: orgA.projectMainId,
      title: 'Follow-up security hardening',
      draft_note: 'Suggested after audit.',
    });

    await t.run(async (ctx) => {
      const ownerCtx = {
        userId: orgA.ownerUserId,
        profileId: ownerProfileId,
        organizationId: orgA.id,
        role: 'owner' as const,
        actorType: 'user' as const,
      };
      const memberCtx = {
        userId: orgA.memberUserId,
        profileId: memberProfileId,
        organizationId: orgA.id,
        role: 'member' as const,
        actorType: 'user' as const,
      };

      const memberInbox = await listInboxDomain(ctx, memberCtx);
      expect(memberInbox.unreadCount).toBe(2);
      expect(memberInbox.notifications.map((n) => n.type).sort()).toEqual([
        'task_assigned',
        'task_commented',
      ]);

      const ownerInbox = await listInboxDomain(ctx, ownerCtx);
      expect(ownerInbox.notifications.some((n) => n.type === 'draft_proposed')).toBe(true);

      // Owner cannot mark Member A's private notification as read -> NOT_FOUND
      await expect(
        markNotificationReadDomain(ctx, ownerCtx, {
          notificationId: memberInbox.notifications[0]!.id,
          read: true,
        }),
      ).rejects.toSatisfy((err: unknown) => isAppError(err) && err.data.code === 'NOT_FOUND');

      // Member A marks all read
      const cleared = await markAllNotificationsReadDomain(ctx, memberCtx);
      expect(cleared.markedCount).toBe(2);

      const memberAfter = await listInboxDomain(ctx, memberCtx, { unreadOnly: true });
      expect(memberAfter.unreadCount).toBe(0);
      expect(memberAfter.notifications).toHaveLength(0);
    });
  });
});
