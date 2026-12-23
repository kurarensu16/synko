import { LABEL_COLOR_PALETTE, SECURITY_LIMITS } from '@synko/shared';
import type { Doc, Id } from '../_generated/dataModel';
import type { MutationCtx, QueryCtx } from '../_generated/server';
import { recordActivity } from '../lib/activity';
import { appError } from '../lib/errors';
import { assertOrgOwnership, assertPermission, type ServiceContext } from '../lib/permissions';
import { resolveTaskRef } from './tasks';

function pickDeterministicColor(nameLower: string): string {
  let hash = 0;
  for (let i = 0; i < nameLower.length; i++) {
    hash = (hash * 31 + nameLower.charCodeAt(i)) >>> 0;
  }
  return LABEL_COLOR_PALETTE[hash % LABEL_COLOR_PALETTE.length]!;
}

function normalizeLabelColor(color?: string, fallbackSeed = 'label'): string {
  if (!color) return pickDeterministicColor(fallbackSeed);
  const trimmed = color.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  return pickDeterministicColor(fallbackSeed);
}

export async function getLabelsForTask(ctx: QueryCtx, taskId: Id<'tasks'>) {
  const joins = await ctx.db
    .query('taskLabels')
    .withIndex('by_task', (q) => q.eq('taskId', taskId))
    .collect();

  const resolved = (
    await Promise.all(
      joins.map(async (j) => {
        const label = await ctx.db.get(j.labelId);
        return label ? { id: label._id, name: label.name, color: label.color } : null;
      }),
    )
  ).filter((x): x is NonNullable<typeof x> => x !== null);

  return resolved.sort((a, b) => a.name.localeCompare(b.name));
}

export async function listLabelsDomain(
  ctx: QueryCtx,
  serviceCtx: ServiceContext,
  input: { projectId?: Id<'projects'> },
) {
  assertPermission(serviceCtx, {
    minRole: 'viewer',
    scope: 'tasks:read',
    ...(input.projectId ? { projectId: input.projectId } : {}),
  });

  if (input.projectId) {
    assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');
  }

  const all = await ctx.db
    .query('labels')
    .withIndex('by_org', (q) => q.eq('organizationId', serviceCtx.organizationId))
    .collect();

  const visible = input.projectId
    ? all.filter((l) => l.projectId === undefined || l.projectId === input.projectId)
    : all;

  return visible
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((l) => ({
      id: l._id,
      name: l.name,
      color: l.color,
      projectId: l.projectId ?? null,
    }));
}

export async function createLabelDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    projectId?: Id<'projects'>;
    name: string;
    color?: string;
  },
) {
  assertPermission(serviceCtx, {
    minRole: 'member',
    scope: 'tasks:write',
    ...(input.projectId ? { projectId: input.projectId } : {}),
  });

  if (input.projectId) {
    assertOrgOwnership(await ctx.db.get(input.projectId), serviceCtx, 'Project');
  }

  const name = input.name.trim();
  if (!name || name.length > SECURITY_LIMITS.MAX_LABEL_NAME_LENGTH) {
    throw appError(
      'VALIDATION_ERROR',
      `Label name must be 1-${SECURITY_LIMITS.MAX_LABEL_NAME_LENGTH} characters.`,
    );
  }
  const nameLower = name.toLowerCase();

  const existing = await ctx.db
    .query('labels')
    .withIndex('by_org_name_lower', (q) =>
      q.eq('organizationId', serviceCtx.organizationId).eq('nameLower', nameLower),
    )
    .first();

  if (existing) {
    return {
      created: false,
      label: {
        id: existing._id,
        name: existing.name,
        color: existing.color,
        projectId: existing.projectId ?? null,
      },
    };
  }

  const color = normalizeLabelColor(input.color, nameLower);
  const labelId = await ctx.db.insert('labels', {
    organizationId: serviceCtx.organizationId,
    ...(input.projectId ? { projectId: input.projectId } : {}),
    name,
    nameLower,
    color,
    createdBy: serviceCtx.profileId,
  });

  await recordActivity(ctx, serviceCtx, {
    ...(input.projectId ? { projectId: input.projectId } : {}),
    action: 'label.created',
    entityType: 'label',
    entityId: labelId,
    metadata: { name, color },
  });

  return {
    created: true,
    label: {
      id: labelId,
      name,
      color,
      projectId: input.projectId ?? null,
    },
  };
}

export async function updateLabelDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    labelId: Id<'labels'>;
    name?: string;
    color?: string;
  },
) {
  const label = assertOrgOwnership(await ctx.db.get(input.labelId), serviceCtx, 'Label');
  assertPermission(serviceCtx, {
    minRole: 'member',
    scope: 'tasks:write',
    ...(label.projectId ? { projectId: label.projectId } : {}),
  });

  const patch: Record<string, unknown> = {};
  if (input.name !== undefined) {
    const trimmed = input.name.trim();
    if (!trimmed || trimmed.length > SECURITY_LIMITS.MAX_LABEL_NAME_LENGTH) {
      throw appError(
        'VALIDATION_ERROR',
        `Label name must be 1-${SECURITY_LIMITS.MAX_LABEL_NAME_LENGTH} characters.`,
      );
    }
    const nameLower = trimmed.toLowerCase();
    if (nameLower !== label.nameLower) {
      const collision = await ctx.db
        .query('labels')
        .withIndex('by_org_name_lower', (q) =>
          q.eq('organizationId', serviceCtx.organizationId).eq('nameLower', nameLower),
        )
        .first();
      if (collision && collision._id !== label._id) {
        throw appError('CONFLICT', `Label '${trimmed}' already exists in this workspace.`);
      }
    }
    patch.name = trimmed;
    patch.nameLower = nameLower;
  }

  if (input.color !== undefined) {
    patch.color = normalizeLabelColor(input.color, label.nameLower);
  }

  await ctx.db.patch(label._id, patch);
  const updated = (await ctx.db.get(label._id))!;
  return {
    label: {
      id: updated._id,
      name: updated.name,
      color: updated.color,
      projectId: updated.projectId ?? null,
    },
  };
}

export async function deleteLabelDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: { labelId: Id<'labels'> },
) {
  if (serviceCtx.actorType === 'agent') {
    throw appError('FORBIDDEN', 'Label deletion is not permitted for MCP agents.');
  }
  const label = assertOrgOwnership(await ctx.db.get(input.labelId), serviceCtx, 'Label');
  assertPermission(serviceCtx, {
    minRole: 'admin',
    ...(label.projectId ? { projectId: label.projectId } : {}),
  });

  const joins = await ctx.db
    .query('taskLabels')
    .withIndex('by_label', (q) => q.eq('labelId', label._id))
    .collect();
  for (const j of joins) await ctx.db.delete(j._id);
  await ctx.db.delete(label._id);

  return { deleted: true, id: label._id, name: label.name };
}

export async function toggleTaskLabelDomain(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  input: {
    taskRef: string;
    labelId: Id<'labels'>;
    action: 'add' | 'remove';
  },
) {
  const task = await resolveTaskRef(ctx, serviceCtx, input.taskRef);
  assertPermission(serviceCtx, {
    minRole: 'member',
    scope: 'tasks:write',
    projectId: task.projectId,
  });
  const label = assertOrgOwnership(await ctx.db.get(input.labelId), serviceCtx, 'Label');
  if (label.projectId && label.projectId !== task.projectId) {
    throw appError('VALIDATION_ERROR', 'Label does not belong to this project.');
  }

  const existing = await ctx.db
    .query('taskLabels')
    .withIndex('by_pair', (q) => q.eq('taskId', task._id).eq('labelId', label._id))
    .unique();

  if (input.action === 'add') {
    if (!existing) {
      const current = await ctx.db
        .query('taskLabels')
        .withIndex('by_task', (q) => q.eq('taskId', task._id))
        .collect();
      if (current.length >= SECURITY_LIMITS.MAX_LABELS_PER_TASK) {
        throw appError(
          'VALIDATION_ERROR',
          `Tasks can have at most ${SECURITY_LIMITS.MAX_LABELS_PER_TASK} labels.`,
        );
      }
      await ctx.db.insert('taskLabels', {
        organizationId: serviceCtx.organizationId,
        projectId: task.projectId,
        taskId: task._id,
        labelId: label._id,
        createdBy: serviceCtx.profileId,
      });
    }
    return { action: 'add' as const, taskKey: task.key, label: { id: label._id, name: label.name, color: label.color } };
  }

  if (existing) {
    await ctx.db.delete(existing._id);
  }
  return { action: 'remove' as const, taskKey: task.key, label: { id: label._id, name: label.name, color: label.color } };
}

/**
 * Replaces the full set of labels on a task using label names (case-insensitive).
 * Missing labels are automatically created at the workspace level with a deterministic color.
 */
export async function syncTaskLabelsByName(
  ctx: MutationCtx,
  serviceCtx: ServiceContext,
  task: Pick<Doc<'tasks'>, '_id' | 'projectId'>,
  labelNames: string[],
): Promise<Array<{ id: Id<'labels'>; name: string; color: string }>> {
  const uniqueNames: string[] = [];
  const seen = new Set<string>();
  for (const raw of labelNames) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (trimmed.length > SECURITY_LIMITS.MAX_LABEL_NAME_LENGTH) {
      throw appError(
        'VALIDATION_ERROR',
        `Label name '${trimmed}' exceeds ${SECURITY_LIMITS.MAX_LABEL_NAME_LENGTH} characters.`,
      );
    }
    const lower = trimmed.toLowerCase();
    if (seen.has(lower)) continue;
    seen.add(lower);
    uniqueNames.push(trimmed);
  }

  if (uniqueNames.length > SECURITY_LIMITS.MAX_LABELS_PER_TASK) {
    throw appError(
      'VALIDATION_ERROR',
      `Tasks can have at most ${SECURITY_LIMITS.MAX_LABELS_PER_TASK} labels.`,
    );
  }

  const resolvedLabels: Array<{ id: Id<'labels'>; name: string; color: string }> = [];
  for (const name of uniqueNames) {
    const nameLower = name.toLowerCase();
    let label = await ctx.db
      .query('labels')
      .withIndex('by_org_name_lower', (q) =>
        q.eq('organizationId', serviceCtx.organizationId).eq('nameLower', nameLower),
      )
      .first();
    if (!label) {
      const color = pickDeterministicColor(nameLower);
      const id = await ctx.db.insert('labels', {
        organizationId: serviceCtx.organizationId,
        name,
        nameLower,
        color,
        createdBy: serviceCtx.profileId,
      });
      resolvedLabels.push({ id, name, color });
    } else {
      resolvedLabels.push({ id: label._id, name: label.name, color: label.color });
    }
  }

  const existingJoins = await ctx.db
    .query('taskLabels')
    .withIndex('by_task', (q) => q.eq('taskId', task._id))
    .collect();

  const desiredIds = new Set(resolvedLabels.map((l) => l.id));
  const existingIds = new Set(existingJoins.map((j) => j.labelId));

  for (const join of existingJoins) {
    if (!desiredIds.has(join.labelId)) {
      await ctx.db.delete(join._id);
    }
  }

  for (const label of resolvedLabels) {
    if (!existingIds.has(label.id)) {
      await ctx.db.insert('taskLabels', {
        organizationId: serviceCtx.organizationId,
        projectId: task.projectId,
        taskId: task._id,
        labelId: label.id,
        createdBy: serviceCtx.profileId,
      });
    }
  }

  return resolvedLabels.sort((a, b) => a.name.localeCompare(b.name));
}
