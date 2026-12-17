import { SECURITY_LIMITS, type TaskPriority, type TaskStatus } from './constants.js';

export type ImportFormat = 'csv' | 'markdown' | 'json';

export interface ParsedImportTask {
  ref?: string;
  parentRef?: string;
  dependsOnRefs?: string[];
  title: string;
  description: string;
  status: TaskStatus;
  priority: TaskPriority;
  startDate?: string;
  dueDate?: string;
  idempotencyKey?: string;
}

export interface ImportParseIssue {
  line: number;
  message: string;
}

export interface BulkParseResult {
  format: ImportFormat;
  tasks: ParsedImportTask[];
  errors: ImportParseIssue[];
  warnings: ImportParseIssue[];
}

export const SAMPLE_CSV_TEMPLATE = `title,description,status,priority,due_date,ref,depends_on
"Design password reset schema","Add reset tokens table with expiry",todo,high,2026-05-10,auth-1,
"Implement password reset endpoint","Verify token and rotate password",todo,high,2026-05-12,auth-2,auth-1
"Add rate limiting to /mcp","Enforce 60 req/min per token",in_progress,urgent,2026-05-08,mcp-1,
"Write RBAC unit tests","Cover viewer, member, admin, owner",backlog,medium,,qa-1,auth-2`;

export const SAMPLE_MARKDOWN_TEMPLATE = `## Todo
- [ ] Implement password reset API [high] (due: 2026-05-10)
  - [ ] Add reset token storage
  - [ ] Write rate-limit tests
- [ ] Add CSV export button [low]

## In Progress
- [ ] Polish Kanban board lanes [medium]

## Done
- [x] Wire Convex Auth v2`;

export const SAMPLE_JSON_TEMPLATE = JSON.stringify(
  {
    tasks: [
      {
        ref: 'auth-1',
        title: 'Design password reset schema',
        description: 'Add reset tokens table with expiry.',
        status: 'todo',
        priority: 'high',
        due_date: '2026-05-10',
      },
      {
        ref: 'auth-2',
        title: 'Implement reset endpoint',
        description: 'Validate token and update password hash.',
        status: 'todo',
        priority: 'urgent',
        depends_on_refs: ['auth-1'],
      },
    ],
  },
  null,
  2,
);

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function normalizeTaskStatus(raw?: string): TaskStatus | null {
  if (!raw) return null;
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

  switch (cleaned) {
    case 'backlog':
    case 'triage':
    case 'icebox':
      return 'backlog';
    case 'todo':
    case 'to_do':
    case 'open':
    case 'ready':
    case 'unstarted':
      return 'todo';
    case 'in_progress':
    case 'doing':
    case 'started':
    case 'active':
    case 'wip':
      return 'in_progress';
    case 'in_review':
    case 'review':
    case 'qa':
    case 'testing':
      return 'in_review';
    case 'done':
    case 'completed':
    case 'complete':
    case 'closed':
      return 'done';
    case 'cancelled':
    case 'canceled':
    case 'wontfix':
    case 'dropped':
      return 'cancelled';
    default:
      return null;
  }
}

export function normalizeTaskPriority(raw?: string): TaskPriority | null {
  if (!raw) return null;
  const cleaned = raw.trim().toLowerCase();
  switch (cleaned) {
    case 'low':
    case 'p3':
    case 'minor':
      return 'low';
    case 'medium':
    case 'med':
    case 'normal':
    case 'p2':
      return 'medium';
    case 'high':
    case 'p1':
    case 'major':
      return 'high';
    case 'urgent':
    case 'critical':
    case 'blocker':
    case 'p0':
      return 'urgent';
    default:
      return null;
  }
}

export function detectImportFormat(input: string, fileName?: string): ImportFormat {
  const lowerFile = fileName?.toLowerCase() ?? '';
  if (lowerFile.endsWith('.json')) return 'json';
  if (lowerFile.endsWith('.csv')) return 'csv';
  if (lowerFile.endsWith('.md') || lowerFile.endsWith('.markdown')) return 'markdown';

  const trimmed = input.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) return 'json';

  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const firstLine = lines[0] ?? '';
  if (/^\s*([-*+]|\d+\.)\s+\[/.test(firstLine) || /^\s*#{1,4}\s+/.test(firstLine)) {
    return 'markdown';
  }
  if (firstLine.includes(',') && /(title|summary|name|task)/i.test(firstLine)) {
    return 'csv';
  }
  return 'markdown';
}

/**
 * RFC-4180 compliant CSV parser supporting quoted fields, escaped quotes (""), and embedded newlines.
 */
function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim().length > 0));
}

function parseCsvTasks(input: string): BulkParseResult {
  const errors: ImportParseIssue[] = [];
  const warnings: ImportParseIssue[] = [];
  const tasks: ParsedImportTask[] = [];

  const rows = parseCsvRows(input);
  if (rows.length < 2) {
    errors.push({ line: 1, message: 'CSV must include a header row and at least one task row.' });
    return { format: 'csv', tasks, errors, warnings };
  }

  const headers = rows[0]!.map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, '_'));
  const colIndex = (candidates: string[]): number =>
    headers.findIndex((h) => candidates.includes(h));

  const titleIdx = colIndex(['title', 'summary', 'name', 'task', 'issue_title']);
  const descIdx = colIndex(['description', 'body', 'notes', 'details', 'issue_description']);
  const statusIdx = colIndex(['status', 'state', 'column', 'stage']);
  const priorityIdx = colIndex(['priority', 'severity', 'urgency']);
  const dueIdx = colIndex(['due_date', 'due', 'deadline', 'target_date']);
  const startIdx = colIndex(['start_date', 'start']);
  const refIdx = colIndex(['ref', 'id', 'key', 'issue_key']);
  const parentIdx = colIndex(['parent_ref', 'parent', 'parent_id', 'parent_key']);
  const depsIdx = colIndex(['depends_on', 'depends_on_refs', 'blocked_by', 'blockers']);
  const idemIdx = colIndex(['idempotency_key', 'external_id']);

  if (titleIdx === -1) {
    errors.push({
      line: 1,
      message: "CSV header must include a 'title' (or 'summary' / 'name') column.",
    });
    return { format: 'csv', tasks, errors, warnings };
  }

  for (let r = 1; r < rows.length; r++) {
    const row = rows[r]!;
    const line = r + 1;
    const title = (row[titleIdx] ?? '').trim();
    if (!title) {
      errors.push({ line, message: 'Row is missing a task title.' });
      continue;
    }

    const description = descIdx >= 0 ? (row[descIdx] ?? '').trim() : '';
    const rawStatus = statusIdx >= 0 ? (row[statusIdx] ?? '').trim() : '';
    const status = rawStatus ? normalizeTaskStatus(rawStatus) : 'todo';
    if (!status) {
      warnings.push({ line, message: `Unknown status '${rawStatus}' defaulted to 'todo'.` });
    }

    const rawPriority = priorityIdx >= 0 ? (row[priorityIdx] ?? '').trim() : '';
    const priority = rawPriority ? normalizeTaskPriority(rawPriority) : 'medium';
    if (!priority) {
      warnings.push({ line, message: `Unknown priority '${rawPriority}' defaulted to 'medium'.` });
    }

    const dueDateRaw = dueIdx >= 0 ? (row[dueIdx] ?? '').trim() : '';
    const startDateRaw = startIdx >= 0 ? (row[startIdx] ?? '').trim() : '';
    const dueDate = dueDateRaw && ISO_DATE_RE.test(dueDateRaw) ? dueDateRaw : undefined;
    const startDate = startDateRaw && ISO_DATE_RE.test(startDateRaw) ? startDateRaw : undefined;

    if (dueDateRaw && !dueDate) {
      warnings.push({ line, message: `Ignored invalid due_date '${dueDateRaw}' (expected YYYY-MM-DD).` });
    }

    const ref = refIdx >= 0 ? (row[refIdx] ?? '').trim() || undefined : undefined;
    const parentRef = parentIdx >= 0 ? (row[parentIdx] ?? '').trim() || undefined : undefined;
    const rawDeps = depsIdx >= 0 ? (row[depsIdx] ?? '').trim() : '';
    const dependsOnRefs = rawDeps
      ? rawDeps
          .split(/[;|]/)
          .map((d) => d.trim())
          .filter(Boolean)
      : undefined;
    const idempotencyKey = idemIdx >= 0 ? (row[idemIdx] ?? '').trim() || undefined : undefined;

    tasks.push({
      ...(ref ? { ref } : {}),
      ...(parentRef ? { parentRef } : {}),
      ...(dependsOnRefs && dependsOnRefs.length > 0 ? { dependsOnRefs } : {}),
      title: title.slice(0, SECURITY_LIMITS.MAX_TASK_TITLE_LENGTH),
      description: description.slice(0, SECURITY_LIMITS.MAX_TASK_DESCRIPTION_LENGTH),
      status: status ?? 'todo',
      priority: priority ?? 'medium',
      ...(startDate ? { startDate } : {}),
      ...(dueDate ? { dueDate } : {}),
      ...(idempotencyKey ? { idempotencyKey } : {}),
    });
  }

  return { format: 'csv', tasks, errors, warnings };
}

function parseMarkdownTasks(input: string): BulkParseResult {
  const errors: ImportParseIssue[] = [];
  const warnings: ImportParseIssue[] = [];
  const tasks: ParsedImportTask[] = [];

  const lines = input.split(/\r?\n/);
  let currentHeadingStatus: TaskStatus = 'todo';
  let lastRootRef: string | undefined;
  let seq = 0;

  for (let idx = 0; idx < lines.length; idx++) {
    const rawLine = lines[idx]!;
    const lineNum = idx + 1;
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    // Heading sets column status (e.g. "## In Progress")
    const headingMatch = /^#{1,4}\s+(.+)$/.exec(trimmed);
    if (headingMatch?.[1]) {
      const normalized = normalizeTaskStatus(headingMatch[1]);
      if (normalized) {
        currentHeadingStatus = normalized;
      }
      lastRootRef = undefined;
      continue;
    }

    // Bullet item: "- [ ] Title [high] (due: 2026-05-10)" or "- Title"
    const bulletMatch = /^(\s*)(?:[-*+]|\d+\.)\s+(?:\[([ xX])\]\s+)?(.+)$/.exec(rawLine);
    if (!bulletMatch) continue;

    const indent = bulletMatch[1]?.length ?? 0;
    const checkbox = bulletMatch[2];
    let text = (bulletMatch[3] ?? '').trim();
    if (!text) continue;

    let priority: TaskPriority = 'medium';
    const prioMatch = /\[(low|medium|med|high|urgent|p0|p1|p2|p3)\]/i.exec(text);
    if (prioMatch?.[1]) {
      priority = normalizeTaskPriority(prioMatch[1]) ?? 'medium';
      text = text.replace(prioMatch[0], '').trim();
    }

    let dueDate: string | undefined;
    const dueMatch = /\(\s*due:\s*(\d{4}-\d{2}-\d{2})\s*\)/i.exec(text);
    if (dueMatch?.[1]) {
      dueDate = dueMatch[1];
      text = text.replace(dueMatch[0], '').trim();
    }

    const title = text.replace(/\s{2,}/g, ' ').trim();
    if (!title) {
      errors.push({ line: lineNum, message: 'Bullet item has no title.' });
      continue;
    }

    seq++;
    const ref = `md-${seq}`;
    const isSubtask = indent >= 2 && lastRootRef !== undefined;
    const status: TaskStatus =
      checkbox && checkbox.toLowerCase() === 'x' ? 'done' : currentHeadingStatus;

    tasks.push({
      ref,
      ...(isSubtask ? { parentRef: lastRootRef } : {}),
      title: title.slice(0, SECURITY_LIMITS.MAX_TASK_TITLE_LENGTH),
      description: '',
      status,
      priority,
      ...(dueDate ? { dueDate } : {}),
    });

    if (!isSubtask) {
      lastRootRef = ref;
    }
  }

  if (tasks.length === 0) {
    errors.push({
      line: 1,
      message: 'No Markdown checklist or bullet items found (use lines like "- [ ] Task title").',
    });
  }

  return { format: 'markdown', tasks, errors, warnings };
}

function parseJsonTasks(input: string): BulkParseResult {
  const errors: ImportParseIssue[] = [];
  const warnings: ImportParseIssue[] = [];
  const tasks: ParsedImportTask[] = [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(input);
  } catch (err) {
    errors.push({
      line: 1,
      message: `Invalid JSON: ${err instanceof Error ? err.message : 'syntax error'}`,
    });
    return { format: 'json', tasks, errors, warnings };
  }

  const rawItems = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { tasks?: unknown }).tasks)
      ? (parsed as { tasks: unknown[] }).tasks
      : null;

  if (!rawItems) {
    errors.push({
      line: 1,
      message: 'JSON must be an array of task objects or an object with a "tasks" array.',
    });
    return { format: 'json', tasks, errors, warnings };
  }

  rawItems.forEach((item, index) => {
    const line = index + 1;
    if (!item || typeof item !== 'object') {
      errors.push({ line, message: `Item #${line} must be an object.` });
      return;
    }
    const obj = item as Record<string, unknown>;
    const title = typeof obj.title === 'string' ? obj.title.trim() : '';
    if (!title) {
      errors.push({ line, message: `Item #${line} is missing a string "title".` });
      return;
    }

    const description = typeof obj.description === 'string' ? obj.description : '';
    const rawStatus = typeof obj.status === 'string' ? obj.status : undefined;
    const status = rawStatus ? normalizeTaskStatus(rawStatus) : 'todo';
    if (rawStatus && !status) {
      warnings.push({ line, message: `Item #${line}: unknown status '${rawStatus}', defaulted to 'todo'.` });
    }

    const rawPriority = typeof obj.priority === 'string' ? obj.priority : undefined;
    const priority = rawPriority ? normalizeTaskPriority(rawPriority) : 'medium';
    if (rawPriority && !priority) {
      warnings.push({
        line,
        message: `Item #${line}: unknown priority '${rawPriority}', defaulted to 'medium'.`,
      });
    }

    const dueRaw =
      typeof obj.due_date === 'string'
        ? obj.due_date
        : typeof obj.dueDate === 'string'
          ? obj.dueDate
          : undefined;
    const startRaw =
      typeof obj.start_date === 'string'
        ? obj.start_date
        : typeof obj.startDate === 'string'
          ? obj.startDate
          : undefined;

    const ref = typeof obj.ref === 'string' && obj.ref.trim() ? obj.ref.trim() : undefined;
    const parentRefRaw = obj.parent_ref ?? obj.parentRef;
    const parentRef =
      typeof parentRefRaw === 'string' && parentRefRaw.trim() ? parentRefRaw.trim() : undefined;

    const depsRaw = obj.depends_on_refs ?? obj.dependsOnRefs;
    const dependsOnRefs = Array.isArray(depsRaw)
      ? depsRaw.filter((d): d is string => typeof d === 'string' && d.trim().length > 0)
      : undefined;

    const idemRaw = obj.idempotency_key ?? obj.idempotencyKey;
    const idempotencyKey =
      typeof idemRaw === 'string' && idemRaw.trim() ? idemRaw.trim() : undefined;

    tasks.push({
      ...(ref ? { ref } : {}),
      ...(parentRef ? { parentRef } : {}),
      ...(dependsOnRefs && dependsOnRefs.length > 0 ? { dependsOnRefs } : {}),
      title: title.slice(0, SECURITY_LIMITS.MAX_TASK_TITLE_LENGTH),
      description: description.slice(0, SECURITY_LIMITS.MAX_TASK_DESCRIPTION_LENGTH),
      status: status ?? 'todo',
      priority: priority ?? 'medium',
      ...(startRaw && ISO_DATE_RE.test(startRaw) ? { startDate: startRaw } : {}),
      ...(dueRaw && ISO_DATE_RE.test(dueRaw) ? { dueDate: dueRaw } : {}),
      ...(idempotencyKey ? { idempotencyKey } : {}),
    });
  });

  return { format: 'json', tasks, errors, warnings };
}

export function parseBulkTasks(
  input: string,
  explicitFormat?: ImportFormat,
  fileName?: string,
): BulkParseResult {
  const format = explicitFormat ?? detectImportFormat(input, fileName);
  const result =
    format === 'csv'
      ? parseCsvTasks(input)
      : format === 'json'
        ? parseJsonTasks(input)
        : parseMarkdownTasks(input);

  if (result.tasks.length > SECURITY_LIMITS.MAX_BULK_IMPORT_TASKS) {
    result.errors.push({
      line: 1,
      message: `Batch exceeds maximum limit of ${SECURITY_LIMITS.MAX_BULK_IMPORT_TASKS} tasks per import (found ${result.tasks.length}). Split into smaller batches.`,
    });
  }

  return result;
}
