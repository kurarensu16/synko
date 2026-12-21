import { describe, expect, it } from 'vitest';
import {
  createMcpTokenDomain,
  listMcpTokensDomain,
  revokeMcpTokenDomain,
} from '../convex/domain/mcpTokens';
import { addProjectMemberDomain } from '../convex/domain/projectMembers';
import { createProjectDomain } from '../convex/domain/projects';
import { isAppError } from '../convex/lib/errors';
import { resolveUserProjectAccess } from '../convex/lib/context';
import { seedTwoTenantFixture } from './helpers/securityFixture';

describe('Project-Scoped MCP Tokens & Collaborator Permissions', () => {
  it('allows a project-only collaborator (workspace viewer, project member) to mint a project-locked tasks:draft token while blocking workspace-wide or unauthorized project tokens', async () => {
    const { t, orgA } = await seedTwoTenantFixture();

    await t.run(async (ctx) => {
      const [ownerProfile, viewerProfile] = await Promise.all([
        ctx.db
          .query('profiles')
          .withIndex('by_user', (q) => q.eq('userId', orgA.ownerUserId))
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

      // Create two private projects
      const capstone = await createProjectDomain(ctx, ownerCtx, {
        name: 'School Capstone',
        key: 'CAP',
        visibility: 'private',
      });
      const secretProject = await createProjectDomain(ctx, ownerCtx, {
        name: 'Private Side Project',
        key: 'SIDE',
        visibility: 'private',
      });

      // Add orgA's workspace viewer as a project-only 'member' on CAP only
      await addProjectMemberDomain(ctx, ownerCtx, {
        projectId: capstone.id,
        targetUserId: orgA.viewerUserId,
        role: 'member',
      });

      const access = await resolveUserProjectAccess(ctx, orgA.id, orgA.viewerUserId, 'viewer');
      const collabCtx = {
        userId: orgA.viewerUserId,
        profileId: viewerProfile!._id,
        organizationId: orgA.id,
        role: 'viewer' as const,
        actorType: 'user' as const,
        allowedProjectIds: access.allowedProjectIds,
        ...(access.projectRoles ? { projectRoles: access.projectRoles } : {}),
      };

      // 1. Collaborator CAN mint a Draft Agent token locked strictly to CAP
      const capToken = await createMcpTokenDomain(ctx, collabCtx, {
        name: 'Cursor — CAP',
        scopes: ['projects:read', 'tasks:read', 'tasks:draft'],
        projectIds: [capstone.id],
      });
      expect(capToken.projectIds).toEqual([capstone.id]);

      // 2. Collaborator CANNOT mint a workspace-wide tasks:draft token (workspace role is viewer)
      let wsErr: unknown = null;
      try {
        await createMcpTokenDomain(ctx, collabCtx, {
          name: 'Workspace Wide Attempt',
          scopes: ['projects:read', 'tasks:read', 'tasks:draft'],
        });
      } catch (err) {
        wsErr = err;
      }
      expect(isAppError(wsErr, 'FORBIDDEN')).toBe(true);

      // 3. Collaborator CANNOT mint a token locked to a private project they don't belong to
      let privErr: unknown = null;
      try {
        await createMcpTokenDomain(ctx, collabCtx, {
          name: 'Unauthorized Project Attempt',
          scopes: ['projects:read'],
          projectIds: [secretProject.id],
        });
      } catch (err) {
        privErr = err;
      }
      expect(isAppError(privErr, 'NOT_FOUND')).toBe(true);

      // 4. Listing tokens filtered by projectId returns only CAP-locked tokens with resolved project key
      const capTokens = await listMcpTokensDomain(ctx, ownerCtx, { projectId: capstone.id });
      expect(capTokens).toHaveLength(1);
      expect(capTokens[0]!.projects).toEqual([
        { id: capstone.id, key: 'CAP', name: 'School Capstone' },
      ]);

      const sideTokens = await listMcpTokensDomain(ctx, ownerCtx, { projectId: secretProject.id });
      expect(sideTokens).toHaveLength(0);

      // 5. Revoking works cleanly
      const revoked = await revokeMcpTokenDomain(ctx, collabCtx, capToken.id);
      expect(revoked.revokedAt).toBeGreaterThan(0);
    });
  });
});
