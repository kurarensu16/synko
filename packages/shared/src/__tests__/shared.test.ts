import { describe, expect, it } from 'vitest';
import {
  SECURITY_LIMITS,
  createTaskInputSchema,
  deriveProjectKey,
  extractTaskKeys,
  findDisallowedScopes,
  getAllowedScopesForRole,
  hasMinRole,
  parseTaskKey,
  slugify,
} from '../index.js';

describe('task-key parser', () => {
  it('parses valid human-readable task keys case-insensitively', () => {
    expect(parseTaskKey('po-42')).toEqual({
      projectKey: 'PO',
      number: 42,
      normalized: 'PO-42',
    });
    expect(parseTaskKey('API2-999')).toEqual({
      projectKey: 'API2',
      number: 999,
      normalized: 'API2-999',
    });
    expect(parseTaskKey('invalid')).toBeNull();
    expect(parseTaskKey('PO-0')).toBeNull();
  });

  it('extracts unique task keys from branches, PR titles, and commits', () => {
    const keys = extractTaskKeys(
      'feature/po-12-password-reset fixes [PO-12] and relates to API-7 and PO-34',
    );
    expect(keys.map((k) => k.normalized)).toEqual(['PO-12', 'API-7', 'PO-34']);

    const filtered = extractTaskKeys(
      'feat(auth): implement reset [PO-12] (ref API-7)',
      'PO',
    );
    expect(filtered.map((k) => k.normalized)).toEqual(['PO-12']);
  });

  it('derives clean project keys and slugs', () => {
    expect(deriveProjectKey('Synko Platform')).toBe('SP');
    expect(deriveProjectKey('Backend')).toBe('BACK');
    expect(slugify('Student Portal v2!')).toBe('student-portal-v2');
  });
});

describe('RBAC & MCP scope enforcement', () => {
  it('enforces role hierarchy', () => {
    expect(hasMinRole('owner', 'admin')).toBe(true);
    expect(hasMinRole('admin', 'owner')).toBe(false);
    expect(hasMinRole('member', 'viewer')).toBe(true);
    expect(hasMinRole('viewer', 'member')).toBe(false);
  });

  it('prevents viewers and members from minting elevated MCP scopes', () => {
    expect(findDisallowedScopes('viewer', ['projects:read', 'tasks:read'])).toEqual([]);
    expect(findDisallowedScopes('viewer', ['tasks:write'])).toEqual(['tasks:write']);
    expect(findDisallowedScopes('member', ['tasks:write', 'projects:write'])).toEqual([
      'projects:write',
    ]);
    expect(getAllowedScopesForRole('admin')).toContain('projects:write');
  });
});

describe('Zod payload size guardrails', () => {
  it('rejects oversized task descriptions to guard against runaway agent loops', () => {
    const valid = createTaskInputSchema.safeParse({
      project_id: 'proj_123',
      title: 'Implement auth',
      description: 'a'.repeat(SECURITY_LIMITS.MAX_TASK_DESCRIPTION_LENGTH),
    });
    expect(valid.success).toBe(true);

    const tooLarge = createTaskInputSchema.safeParse({
      project_id: 'proj_123',
      title: 'Implement auth',
      description: 'a'.repeat(SECURITY_LIMITS.MAX_TASK_DESCRIPTION_LENGTH + 1),
    });
    expect(tooLarge.success).toBe(false);
  });
});
