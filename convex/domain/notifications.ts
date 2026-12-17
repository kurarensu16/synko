import type { ActorType } from '@synko/shared';
import type { Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { appError } from '../lib/errors';
import { assertPermission, type ServiceContext } from '../lib/permissions';

export type NotificationType =
  | 'task_assigned'
  | 'task_commented'
  | 'draft_proposed'
  | 'pr_merged';

export async function emitNotification(
  ctx: MutationCtx,
  input: {
    organizationId: Id<'organizations'>;
    projectId?: Id<'projects'>;
    recipientProfileId: Id<'profiles'>;
    type: NotificationType;
    actorType: ActorType;
    actorProfileId?: Id<'profiles'>;
    actorLabel?: string;
    entityType: string;
    entityId: string;
    taskKey?: string;
    title: string;
    body: string;
  },
) {
  // Never notify a human about their own direct UI action; always notify for agent/system events
  if (
    input.actorType === 'user' &&
    input.actorProfileId &&
    input.actorProfileId === input.recipientProfileId
  ) {
    return null;
  }

  // Respect recipient's personal Inbox notification preferences (all enabled by default)
  const recipient = await ctx.db.get(input.recipientProfileId);
  const prefs = recipient?.notificationPrefs;
  if (prefs) {
    if (input.type === 'task_assigned' && !prefs.taskAssigned) return null;
    if (input.type === 'task_commented' && !prefs.taskCommented) return null;
    if (input.type === 'draft_proposed' && !prefs.draftProposed) return null;
    if (input.type === 'pr_merged' && !prefs.prMerged) return null;
  }

  return await ctx.db.insert('notifications', {
    organizationId: input.organizationId,
    ...(input.projectId ? { projectId: input.projectId } : {}),
    recipientProfileId: input.recipientProfileId,
    type: input.type,
    actorType: input.actorType,
    ...(input.actorLabel ? { actorLabel: input.actorLabel } : {}),
    entityType: input.entityType,
    entityId: input.entityId,
    ...(input.taskKey ? { taskKey: input.taskKey } : {}),
    title: input.title,
    body: input.body,
  });
}

export async function listInboxDomain(
  ctx: QueryCtx,
  serviceCtx: ServiceContext,
  input?: { unreadOnly?: boolean; limit?: number },
) {
  assertPermission(serviceCtx, { minRole: 'viewer' });
  const limit = Math.min(Math.max(input?.limit ?? 40, 1), 100);

  const [allRecent, unreadRows] = await Promise.all([
    input?.unreadOnly
      ? ctx.db
          .query('notifications')
          .withIndex('by_recipient_unread', (q) =>
            q
              .eq('recipientProfileId', serviceCtx.profileId)
              .eq('organizationId', serviceCtx.organizationId)
              .eq('readAt', undefined),
          )
          .order('desc')
          .take(limit)
      : ctx.db
          .query('notifications')
          .withIndex('by_recipient_org', (q) =>
            q
              .eq('recipientProfileId', serviceCtx.profileId)
              .eq('organizationId', serviceCtx.organizationId),
          )
          .order('desc')
          .take(limit),
    ctx.db
      .query('notifications')
      .withIndex('by_recipient_unread', (q) =>
        q
          .eq('recipientProfileId', serviceCtx.profileId)
          .eq('organizationId', serviceCtx.organizationId)
          .eq('readAt', undefined),
      )
      .collect(),
  ]);

  return {
    unreadCount: unreadRows.length,
    notifications: allRecent.map((n) => ({
      id: n._id,
      organizationId: n.organizationId,
      projectId: n.projectId ?? null,
      type: n.type,
      actorType: n.actorType,
      actorLabel: n.actorLabel ?? null,
      entityType: n.entityType,
      entityId: n.entityId,
      taskKey: n.taskKey ?? null,
      title: n.title,
      body: n.body,
      readAt: n.readAt ?? null,
      createdAt: n._creationTime,
    })),
  };
}

export async function markNotificationReadDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: { notificationId: Id<'notifications'>; read: boolean },
) {
  assertPermission(serviceCtx, { minRole: 'viewer' });
  const notif = await ctx.db.get(input.notificationId);
  if (
    !notif ||
    notif.organizationId !== serviceCtx.organizationId ||
    notif.recipientProfileId !== serviceCtx.profileId
  ) {
    throw appError('NOT_FOUND', 'Notification not found.');
  }

  await ctx.db.patch(notif._id, {
    readAt: input.read ? Date.now() : undefined,
  });

  return { id: notif._id, read: input.read };
}

export async function markAllNotificationsReadDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
) {
  assertPermission(serviceCtx, { minRole: 'viewer' });
  const unread = await ctx.db
    .query('notifications')
    .withIndex('by_recipient_unread', (q) =>
      q
        .eq('recipientProfileId', serviceCtx.profileId)
        .eq('organizationId', serviceCtx.organizationId)
        .eq('readAt', undefined),
    )
    .collect();

  const now = Date.now();
  for (const n of unread) {
    await ctx.db.patch(n._id, { readAt: now });
  }

  return { markedCount: unread.length };
}
