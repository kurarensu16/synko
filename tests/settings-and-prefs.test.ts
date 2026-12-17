import { describe, expect, it } from 'vitest';
import { createLabelDomain, updateLabelDomain } from '../convex/domain/labels';
import { emitNotification, listInboxDomain } from '../convex/domain/notifications';
import {
  createOrganizationForUserDomain,
  leaveOrganizationDomain,
  updateProfileForUserDomain,
} from '../convex/domain/organizations';
import { isAppError } from '../convex/lib/errors';
import { seedTwoTenantFixture } from './helpers/securityFixture';

describe('Settings — Profile Preferences, Workspace Lifecycle & Labels', () => {
  it('updates display name & notificationPrefs and suppresses opted-out inbox notifications', async () => {
    const { t, orgA } = await seedTwoTenantFixture();

    await t.run(async (ctx) => {
      const updated = await updateProfileForUserDomain(ctx, orgA.memberUserId, {
        displayName: 'Alex Rivera',
        notificationPrefs: {
          taskAssigned: true,
          taskCommented: false,
          draftProposed: true,
          prMerged: true,
        },
      });
      expect(updated.displayName).toBe('Alex Rivera');
      expect(updated.notificationPrefs.taskCommented).toBe(false);

      // Opted-out comment notification is suppressed
      const suppressed = await emitNotification(ctx, {
        organizationId: orgA.id,
        recipientProfileId: updated.id,
        type: 'task_commented',
        actorType: 'agent',
        entityType: 'task',
        entityId: 'fake-1',
        title: 'Agent commented',
        body: 'Should be suppressed',
      });
      expect(suppressed).toBeNull();

      // Opted-in assignment notification is delivered
      const delivered = await emitNotification(ctx, {
        organizationId: orgA.id,
        recipientProfileId: updated.id,
        type: 'task_assigned',
        actorType: 'agent',
        entityType: 'task',
        entityId: 'fake-2',
        title: 'Assigned to PO-1',
        body: 'Should be delivered',
      });
      expect(delivered).not.toBeNull();

      const inbox = await listInboxDomain(ctx, {
        userId: orgA.memberUserId,
        profileId: updated.id,
        organizationId: orgA.id,
        role: 'member',
        actorType: 'user',
      });
      expect(inbox.unreadCount).toBe(1);
      expect(inbox.notifications[0]?.type).toBe('task_assigned');
    });
  });

  it('creates new workspaces, enforces last-owner leave guard, and updates labels safely', async () => {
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

      // Create second workspace
      const ws2 = await createOrganizationForUserDomain(ctx, orgA.ownerUserId, {
        name: 'Acme Engineering',
      });
      expect(ws2.role).toBe('owner');
      expect(ws2.slug).toBe('acme-engineering');

      // Last owner cannot leave Org A
      await expect(leaveOrganizationDomain(ctx, ownerCtx)).rejects.toSatisfy(
        (err: unknown) => isAppError(err) && err.data.code === 'CONFLICT',
      );

      // Member can leave Org A cleanly
      const left = await leaveOrganizationDomain(ctx, memberCtx);
      expect(left.left).toBe(true);

      // Label rename/recolor + duplicate name conflict
      const l1 = await createLabelDomain(ctx, ownerCtx, { name: 'bug', color: '#F43F5E' });
      await createLabelDomain(ctx, ownerCtx, { name: 'feature', color: '#3B82F6' });

      const renamed = await updateLabelDomain(ctx, ownerCtx, {
        labelId: l1.label.id,
        name: 'defect',
        color: '#F97316',
      });
      expect(renamed.label.name).toBe('defect');
      expect(renamed.label.color).toBe('#F97316');

      await expect(
        updateLabelDomain(ctx, ownerCtx, { labelId: l1.label.id, name: 'FEATURE' }),
      ).rejects.toSatisfy((err: unknown) => isAppError(err) && err.data.code === 'CONFLICT');
    });
  });
});
