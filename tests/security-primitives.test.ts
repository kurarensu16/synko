import { describe, expect, it } from 'vitest';
import {
  generateMcpToken,
  hmacSha256Hex,
  sha256Hex,
  signStateToken,
  timingSafeEqualString,
  verifyGithubWebhookSignature,
  verifyStateToken,
} from '../convex/lib/crypto';
import { isAppError } from '../convex/lib/errors';
import {
  assertOrgOwnership,
  assertPermission,
  type ServiceContext,
} from '../convex/lib/permissions';
import type { Id } from '../convex/_generated/dataModel';

const ORG_A = 'org_a' as Id<'organizations'>;
const ORG_B = 'org_b' as Id<'organizations'>;
const PROJ_1 = 'proj_1' as Id<'projects'>;
const PROJ_2 = 'proj_2' as Id<'projects'>;
const USER_1 = 'user_1' as Id<'users'>;
const PROFILE_1 = 'profile_1' as Id<'profiles'>;
const TOKEN_1 = 'token_1' as Id<'mcpTokens'>;

describe('V8 Web Crypto security primitives', () => {
  it('generates high-entropy sy_live_ MCP tokens with deterministic SHA-256 hash', async () => {
    const token = await generateMcpToken();
    expect(token.rawToken.startsWith('sy_live_')).toBe(true);
    expect(token.rawToken.length).toBe('sy_live_'.length + 48);
    expect(token.tokenPrefix).toBe(token.rawToken.slice(0, 14));
    expect(token.tokenHash).toBe(await sha256Hex(token.rawToken));
    expect(token.tokenHash).toHaveLength(64);
  });

  it('compares strings in constant time and verifies GitHub HMAC-SHA256 signatures', async () => {
    expect(timingSafeEqualString('abc123', 'abc123')).toBe(true);
    expect(timingSafeEqualString('abc123', 'abc124')).toBe(false);
    expect(timingSafeEqualString('short', 'much-longer')).toBe(false);

    const secret = 'whsec_test_secret';
    const body = JSON.stringify({ action: 'opened', number: 42 });
    const sig = `sha256=${await hmacSha256Hex(secret, body)}`;

    expect(await verifyGithubWebhookSignature(secret, body, sig)).toBe(true);
    expect(await verifyGithubWebhookSignature(secret, `${body} `, sig)).toBe(false);
    expect(await verifyGithubWebhookSignature(secret, body, 'md5=deadbeef')).toBe(false);
  });

  it('signs and verifies short-lived GitHub OAuth state tokens and rejects tampered/expired ones', async () => {
    const secret = 'app_signing_secret_32_bytes_min';
    const state = await signStateToken(
      secret,
      { organizationId: 'org_a', userId: 'user_1', profileId: 'profile_1' },
      5_000,
    );

    const verified = await verifyStateToken(secret, state, Date.now());
    expect(verified?.organizationId).toBe('org_a');
    expect(verified?.userId).toBe('user_1');

    // Tampered signature must fail
    expect(await verifyStateToken(secret, `${state}x`, Date.now())).toBeNull();
    // Expired token must fail
    expect(await verifyStateToken(secret, state, Date.now() + 10_000)).toBeNull();
  });
});

describe('ServiceContext RBAC, MCP scope, and cross-tenant isolation', () => {
  const agentReadOnlyCtx: ServiceContext = {
    userId: USER_1,
    profileId: PROFILE_1,
    organizationId: ORG_A,
    role: 'admin',
    actorType: 'agent',
    mcpTokenId: TOKEN_1,
    tokenScopes: ['projects:read', 'tasks:read'],
    allowedProjectIds: [PROJ_1],
  };

  it('enforces intersection of user role, MCP token scopes, and project allowlist', () => {
    expect(() =>
      assertPermission(agentReadOnlyCtx, {
        minRole: 'viewer',
        scope: 'tasks:read',
        projectId: PROJ_1,
      }),
    ).not.toThrow();

    // Missing scope -> FORBIDDEN even though owning user is admin
    try {
      assertPermission(agentReadOnlyCtx, {
        minRole: 'member',
        scope: 'tasks:write',
        projectId: PROJ_1,
      });
      expect.unreachable('Should have thrown FORBIDDEN');
    } catch (err) {
      expect(isAppError(err)).toBe(true);
      if (isAppError(err)) expect(err.data.code).toBe('FORBIDDEN');
    }

    // Unlisted project -> NOT_FOUND (never FORBIDDEN, prevents enumeration)
    try {
      assertPermission(agentReadOnlyCtx, {
        minRole: 'viewer',
        scope: 'tasks:read',
        projectId: PROJ_2,
      });
      expect.unreachable('Should have thrown NOT_FOUND');
    } catch (err) {
      expect(isAppError(err)).toBe(true);
      if (isAppError(err)) expect(err.data.code).toBe('NOT_FOUND');
    }
  });

  it('returns NOT_FOUND when accessing another organization document', () => {
    const orgBDoc = { _id: 'task_99', organizationId: ORG_B };
    try {
      assertOrgOwnership(orgBDoc, agentReadOnlyCtx, 'Task');
      expect.unreachable('Should have thrown NOT_FOUND');
    } catch (err) {
      expect(isAppError(err)).toBe(true);
      if (isAppError(err)) expect(err.data.code).toBe('NOT_FOUND');
    }
  });
});
