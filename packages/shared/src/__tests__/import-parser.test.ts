import { describe, expect, it } from 'vitest';
import {
  SAMPLE_CSV_TEMPLATE,
  SAMPLE_JSON_TEMPLATE,
  SAMPLE_MARKDOWN_TEMPLATE,
  detectImportFormat,
  parseBulkTasks,
} from '../import-parser.js';

describe('Bulk Task Import Parsers (CSV, Markdown, JSON)', () => {
  it('auto-detects and parses CSV with quoted commas, Jira/Linear header aliases, and dependencies', () => {
    expect(detectImportFormat(SAMPLE_CSV_TEMPLATE)).toBe('csv');
    const res = parseBulkTasks(SAMPLE_CSV_TEMPLATE);
    expect(res.errors).toEqual([]);
    expect(res.tasks).toHaveLength(4);
    expect(res.tasks[0]).toMatchObject({
      title: 'Design password reset schema',
      status: 'todo',
      priority: 'high',
      dueDate: '2026-05-10',
      ref: 'auth-1',
    });
    expect(res.tasks[1]?.dependsOnRefs).toEqual(['auth-1']);

    // Jira-style headers ("Summary", "State")
    const jiraCsv = `Summary,State,Priority\n"Fix login, redirect bug",In Review,Critical`;
    const jiraRes = parseBulkTasks(jiraCsv, 'csv');
    expect(jiraRes.errors).toEqual([]);
    expect(jiraRes.tasks[0]).toMatchObject({
      title: 'Fix login, redirect bug',
      status: 'in_review',
      priority: 'urgent',
    });
  });

  it('parses Markdown checklists with section headings, priority tags, due dates, and indented subtasks', () => {
    expect(detectImportFormat(SAMPLE_MARKDOWN_TEMPLATE)).toBe('markdown');
    const res = parseBulkTasks(SAMPLE_MARKDOWN_TEMPLATE);
    expect(res.errors).toEqual([]);
    expect(res.tasks).toHaveLength(6);

    const parent = res.tasks[0]!;
    expect(parent).toMatchObject({
      title: 'Implement password reset API',
      status: 'todo',
      priority: 'high',
      dueDate: '2026-05-10',
    });

    // Indented bullets become subtasks pointing to parent's ref
    expect(res.tasks[1]?.parentRef).toBe(parent.ref);
    expect(res.tasks[2]?.parentRef).toBe(parent.ref);
    expect(res.tasks[3]?.parentRef).toBeUndefined();

    // Checked box in Done section -> status done
    expect(res.tasks[5]).toMatchObject({
      title: 'Wire Convex Auth v2',
      status: 'done',
    });
  });

  it('parses JSON task batches with dependencies and rejects oversized batches', () => {
    expect(detectImportFormat(SAMPLE_JSON_TEMPLATE)).toBe('json');
    const res = parseBulkTasks(SAMPLE_JSON_TEMPLATE);
    expect(res.errors).toEqual([]);
    expect(res.tasks).toHaveLength(2);
    expect(res.tasks[1]?.dependsOnRefs).toEqual(['auth-1']);

    const oversized = Array.from({ length: 101 }, (_, i) => ({ title: `Task ${i}` }));
    const overRes = parseBulkTasks(JSON.stringify(oversized), 'json');
    expect(overRes.errors.length).toBeGreaterThan(0);
  });
});
