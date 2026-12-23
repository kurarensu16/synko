import { SECURITY_LIMITS } from '@synko/shared';
import { describe, expect, it } from 'vitest';
import {
  createMcpTokenDomain,
  revokeMcpTokenDomain,
} from '../convex/domain/mcpTokens';
import {
  removeMemberDomain,
  updateMemberRoleDomain,
} from '../convex/domain/organizations';
import { deleteProjectDomain } from '../convex/domain/projects';
import {
  deleteTaskDomain,
  createTaskDomain,
} from '../convex/domain/tasks';
import { generateMcpToken } from '../convex/lib/crypto';
import { isAppError } from '../convex/lib/errors';
import { postMcpRpc, seedTwoTenantFixture } from './helpers/securityFixture';

describe('Exhaustive RBAC Matrix, Token Caps, Expiry & HTTP Safeguards', () => {
  it('returns 405 on GET/DELETE /mcp and 401 on expired MCP tokens', async () => {
    const { t, orgA } = await seedTwoTenantFixture();

    const getRes = await t.fetch('/mcp', { method: 'GET' });
    expect(getRes.status).toBe(405);

    const delRes = await t.fetch('/mcp', { method: 'DELETE' });
    expect(delRes.status).toBe(405);

    // Seed an expired token
    const expired = await generateMcpToken();
    await t.run(async (ctx) => {
      const ownerProfile = await ctx.db
        .query('profiles')
        .withIndex('by_user', (q) => q.eq('userId', orgA.ownerUserId))
        .unique();
      await ctx.db.insert('mcpTokens', {
        organizationId: orgA.id,
        userId: orgA.ownerUserId,
        profileId: ownerProfile!._id,
        name: 'Expired Token',
        tokenPrefix: expired.tokenPrefix,
        tokenHash: expired.tokenHash,
        scopes: ['projects:read'],
        expiresAt: Date.now() - 5_000,
      });
    });

    const expiredRes = await postMcpRpc(t, expired.rawToken, {
      jsonrpc: '2.0',
      id: 1,
      method: 'ping',
    });
    expect(expiredRes.status).toBe(401);
  });

  it('enforces scope ceilings, 20-token active cap, and owner-only safeguards', async () => {
    const { t, orgA } = await seedTwoTenantFixture();

    await t.run(async (ctx) => {
      const [ownerProfile, memberProfile, viewerProfile] = await Promise.all([
        ctx.db
          .query('profiles')
          .withIndex('by_user', (q) => q.eq('userId', orgA.ownerUserId))
          .unique(),
        ctx.db
          .query('profiles')
          .withIndex('by_user', (q) => q.eq('userId', orgA.memberUserId))
          .unique(),
        ctx.db
          .query('profiles')
          .withIndex('by_user', (q) => q.eq('userId', orgA.viewerUserId))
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
      const viewerCtx = {
        userId: orgA.viewerUserId,
        profileId: viewerProfile!._id,
        organizationId: orgA.id,
        role: 'viewer' as const,
        actorType: 'user' as const,
      };

      // 1. Viewer cannot mint write token
      try {
        await createMcpTokenDomain(ctx, viewerCtx, {
          name: 'Viewer Escalation',
          scopes: ['tasks:write'],
        });
        expect.unreachable('Viewer should not mint tasks:write');
      } catch (err) {
        expect(isAppError(err) && err.data.code === 'FORBIDDEN').toBe(true);
      }

      // 2. Member cannot mint projects:write
      try {
        await createMcpTokenDomain(ctx, memberCtx, {
          name: 'Member Escalation',
          scopes: ['projects:write'],
        });
        expect.unreachable('Member should not mint projects:write');
      } catch (err) {
        expect(isAppError(err) && err.data.code === 'FORBIDDEN').toBe(true);
      }

      // 3. Cannot demote or remove last workspace owner
      try {
        await updateMemberRoleDomain(ctx, ownerCtx, {
          targetUserId: orgA.ownerUserId,
          newRole: 'admin',
        });
        expect.unreachable('Cannot demote last owner');
      } catch (err) {
        expect(isAppError(err) && err.data.code === 'CONFLICT').toBe(true);
      }

      try {
        await removeMemberDomain(ctx, ownerCtx, {
          targetUserId: orgA.ownerUserId,
        });
        expect.unreachable('Cannot remove last owner');
      } catch (err) {
        expect(isAppError(err) && err.data.code === 'CONFLICT').toBe(true);
      }

      // 4. Non-owner (admin) cannot hard-delete a project
      const adminCtx = { ...memberCtx, role: 'admin' as const };
      try {
        await deleteProjectDomain(ctx, adminCtx, {
          projectId: orgA.projectMainId,
          confirmKey: 'PO',
        });
        expect.unreachable('Admin should not delete project');
      } catch (err) {
        expect(isAppError(err) && err.data.code === 'FORBIDDEN').toBe(true);
      }

      // 5. Member cannot hard-delete a task
      const createdTask = await createTaskDomain(ctx, ownerCtx, {
        projectId: orgA.projectMainId,
        title: 'Protected Task',
      });
      try {
        await deleteTaskDomain(ctx, memberCtx, createdTask.task.key);
        expect.unreachable('Member should not delete task');
      } catch (err) {
        expect(isAppError(err) && err.data.code === 'FORBIDDEN').toBe(true);
      }

      // 6. Enforce 20-active-MCP-token cap per user (viewer already has 1 active token from fixture)
      const mintedIds = [];
      for (let i = 0; i < SECURITY_LIMITS.MAX_ACTIVE_MCP_TOKENS_PER_USER - 1; i++) {
        const created = await createMcpTokenDomain(ctx, viewerCtx, {
          name: `Viewer Token ${i}`,
          scopes: ['projects:read'],
        });
        mintedIds.push(created.id);
      }

      // 21st active token -> CONFLICT
      try {
        await createMcpTokenDomain(ctx, viewerCtx, {
          name: 'Viewer Token Overflow',
          scopes: ['projects:read'],
        });
        expect.unreachable('21st active token should hit CONFLICT');
      } catch (err) {
        expect(isAppError(err) && err.data.code === 'CONFLICT').toBe(true);
      }

      // Revoking one token frees a slot immediately
      await revokeMcpTokenDomain(ctx, viewerCtx, mintedIds[0]!);
      const afterRevoke = await createMcpTokenDomain(ctx, viewerCtx, {
        name: 'Viewer Token Replacement',
        scopes: ['projects:read'],
      });
      expect(afterRevoke.token.startsWith('sy_live_')).toBe(true);
    });
  });
});
