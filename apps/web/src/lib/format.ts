import type { CSSProperties } from 'react';

export const nativeSelectStyle: CSSProperties = {
  width: '100%',
  height: '36px',
  background: 'var(--chakra-colors-bg-input)',
  color: 'var(--chakra-colors-fg-default)',
  border: '1px solid var(--chakra-colors-border-default)',
  borderRadius: '6px',
  padding: '0 10px',
  fontSize: '13.5px',
  outline: 'none',
};

export function formatConvexError(err: unknown, fallback: string): string {
  if (err && typeof err === 'object' && 'data' in err) {
    const data = (err as { data?: unknown }).data;
    if (data && typeof data === 'object' && 'message' in data) {
      const msg = (data as { message?: unknown }).message;
      if (typeof msg === 'string' && msg.trim()) return msg;
    }
  }
  if (err instanceof Error && err.message) {
    const match = /"message":"([^"]+)"/.exec(err.message);
    if (match?.[1]) return match[1];
    return err.message;
  }
  return fallback;
}

export function formatRelativeTime(timestampMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 45) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(timestampMs).toISOString().slice(0, 10);
}

/**
 * Turns raw canonical activity log action strings (e.g. "task.updated") and metadata
 * into crisp, human-readable workbench sentences with optional clickable task key.
 */
export function formatActivitySummary(
  action: string,
  metadata: unknown,
): { text: string; taskKey?: string } {
  const m =
    metadata && typeof metadata === 'object' ? (metadata as Record<string, unknown>) : {};
  const str = (k: string) => (typeof m[k] === 'string' && m[k] ? (m[k] as string) : undefined);
  const num = (k: string) => (typeof m[k] === 'number' ? (m[k] as number) : undefined);
  const key = str('key') ?? str('taskKey');
  const title = str('title');
  const name = str('name');
  const label = title ? `“${title}”` : name ? `“${name}”` : '';

  switch (action) {
    case 'task.created':
      return { text: `created ${label || 'a task'}`, taskKey: key };
    case 'task.draft_proposed':
      return { text: `proposed Agent Draft ${label}`, taskKey: key };
    case 'task.draft_approved':
      return {
        text: `approved draft → ${str('targetStatus') ?? 'board'}`,
        taskKey: key,
      };
    case 'task.draft_declined':
      return { text: `declined draft ${label}`, taskKey: key };
    case 'task.completed':
      return { text: `marked complete`, taskKey: key };
    case 'task.updated': {
      const toStatus = str('toStatus');
      const fields = Array.isArray(m.changedFields) ? (m.changedFields as string[]) : [];
      if (toStatus) return { text: `moved to ${toStatus.replace('_', ' ')}`, taskKey: key };
      if (fields.length > 0) return { text: `updated ${fields.join(', ')}`, taskKey: key };
      return { text: 'updated task', taskKey: key };
    }
    case 'task.deleted':
      return { text: `deleted ${key ?? ''} ${label}`.trim() };
    case 'task.commented':
      return { text: `commented on`, taskKey: key };
    case 'task.comment_deleted':
      return { text: `removed a comment on`, taskKey: key };
    case 'task.checklist_updated':
      return {
        text: `updated checklist (${num('done') ?? 0}/${num('total') ?? 0}) on`,
        taskKey: key,
      };
    case 'tasks.bulk_imported':
      return { text: `imported ${num('createdCount') ?? ''} tasks`.trim() };
    case 'tasks.drafts_bulk_approved':
      return {
        text: `approved ${num('count') ?? ''} drafts → ${str('targetStatus') ?? 'board'}`,
      };
    case 'task.pr_linked':
      return { text: `linked PR #${num('prNumber') ?? ''} to`, taskKey: key };
    case 'task.commit_linked':
      return { text: `linked commit to`, taskKey: key };
    case 'document.created':
      return { text: `created doc ${label}`.trim() };
    case 'document.updated':
      return { text: `updated doc ${label} (v${num('version') ?? ''})`.replace(' (v)', '').trim() };
    case 'document.restored':
      return { text: `restored doc ${label}`.trim() };
    case 'document.deleted':
      return { text: `deleted doc ${label}`.trim() };
    case 'document.task_linked':
      return { text: `linked spec to`, taskKey: key };
    case 'document.approval_updated': {
      const toStatus = str('toStatus');
      return {
        text: toStatus
          ? `marked doc ${label} ${toStatus.replace('_', ' ')}`.trim()
          : `updated approval on ${label}`.trim(),
      };
    }
    case 'milestone.created':
      return { text: `created milestone ${label}`.trim() };
    case 'milestone.updated': {
      const st = str('status');
      return {
        text: st ? `marked milestone ${label} ${st}` : `updated milestone ${label}`.trim(),
      };
    }
    case 'milestone.deleted':
      return { text: `deleted milestone ${label}`.trim() };
    case 'cycle.created':
      return { text: `created ${label || 'cycle'}`.trim() };
    case 'cycle.completed':
      return {
        text: `completed ${label || 'cycle'}${num('carriedOverCount') ? ` (${num('carriedOverCount')} carried over)` : ''}`,
      };
    case 'cycle.deleted':
      return { text: `deleted ${label || 'cycle'}`.trim() };
    case 'project.created':
      return { text: `created project ${label}`.trim() };
    case 'project.updated':
      return { text: 'updated project settings' };
    case 'project.status_update_posted':
      return { text: `posted health update (${str('health') || 'on_track'})` };
    case 'project.goals_updated':
      return {
        text: `updated project goals (${num('completedCount') ?? 0}/${num('totalCount') ?? 0} met)`,
      };
    case 'project.closed':
      return { text: 'closed project and captured final metrics' };
    case 'pr.opened':
      return { text: `opened PR #${num('number') ?? ''} ${label}`.trim() };
    case 'pr.merged':
      return { text: `merged PR #${num('number') ?? ''} ${label}`.trim() };
    case 'pr.closed':
      return { text: `closed PR #${num('number') ?? ''} ${label}`.trim() };
    case 'label.created':
      return { text: `created label ${label}`.trim() };
    case 'organization.created':
      return { text: `created workspace ${label}`.trim() };
    case 'organization.updated':
      return { text: 'updated workspace settings' };
    case 'organization.invite_created': {
      const inviteRole = str('role');
      return {
        text: inviteRole
          ? `created a ${inviteRole} invite link`
          : 'created a workspace invite link',
      };
    }
    case 'organization.invite_revoked':
      return { text: 'revoked a workspace invite link' };
    case 'member.joined_via_invite': {
      const joinedRole = str('role');
      return {
        text: joinedRole
          ? `joined the workspace as ${joinedRole}`
          : 'joined the workspace via invite',
      };
    }
    case 'member.role_updated': {
      const toRole = str('toRole') ?? str('role');
      return {
        text: toRole ? `changed a member role to ${toRole}` : 'updated a member role',
      };
    }
    case 'member.removed':
      return { text: 'removed a workspace member' };
    case 'member.left':
      return { text: 'left the workspace' };
    case 'mcp_token.created':
      return { text: `created MCP token ${label}`.trim() };
    case 'mcp_token.revoked':
      return { text: `revoked MCP token ${label}`.trim() };
    default:
      return { text: action.replace(/[._]/g, ' '), taskKey: key };
  }
}

export interface DiffLine {
  type: 'same' | 'add' | 'remove';
  text: string;
}

/**
 * Lightweight LCS line-by-line unified diff for comparing DocumentVersion snapshots.
 */
export function computeLineDiff(oldText: string, newText: string): DiffLine[] {
  const a = oldText.split('\n');
  const b = newText.split('\n');
  const m = a.length;
  const n = b.length;

  // Guard against huge docs (fallback to simple block diff above 400 lines)
  if (m * n > 160_000) {
    return [
      ...a.map((text) => ({ type: 'remove' as const, text })),
      ...b.map((text) => ({ type: 'add' as const, text })),
    ];
  }

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i]![j] = dp[i + 1]![j + 1]! + 1;
      } else {
        dp[i]![j] = Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
      }
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ type: 'same', text: a[i]! });
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) {
      out.push({ type: 'remove', text: a[i]! });
      i++;
    } else {
      out.push({ type: 'add', text: b[j]! });
      j++;
    }
  }
  while (i < m) {
    out.push({ type: 'remove', text: a[i]! });
    i++;
  }
  while (j < n) {
    out.push({ type: 'add', text: b[j]! });
    j++;
  }
  return out;
}
