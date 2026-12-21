import { describe, expect, it } from 'vitest';
import {
  acceptInviteForUserDomain,
  createInviteDomain,
  previewInviteForUserDomain,
} from '../convex/domain/invites';
import { listMembersDomain } from '../convex/domain/organizations';
import {
  addProjectMemberDomain,
  listProjectMembersDomain,
  removeProjectMemberDomain,
  updateProjectMemberRoleDomain,
} from '../convex/domain/projectMembers';
import {
  createProjectDomain,
  listProjectsDomain,
  updateProjectDomain,
} from '../convex/domain/projects';
import { createTaskDomain, listTasksDomain } from '../convex/domain/tasks';
import { resolveMcpTokenContext, resolveUserProjectAccess } from '../convex/lib/context';
import { generateMcpToken } from '../convex/lib/crypto';
import { isAppError } from '../convex/lib/errors';
import { seedTwoTenantFixture } from './helpers/securityFixture';

describe('Per-Project Membership, Private-by-Default Visibility & Project-Scoped Invites', () => {
  it('isolates private projects from classmates invited to a single school project (Web + MCP)', async () => {
    const { t, orgA } = await seedTwoTenantFixture();

    await t.run(async (ctx) => {
      const ownerProfile = await ctx.db
        .query('profiles')
        .withIndex('by_user', (q) => q.eq('userId', orgA.ownerUserId))
        .unique();

      const ownerCtx = {
        userId: orgA.ownerUserId,
        profileId: ownerProfile!._id,
        organizationId: orgA.id,
        role: 'owner' as const,
        actorType: 'user' as const,
      };

      // Owner creates two new projects — both default to 'private'
      const startup = await createProjectDomain(ctx, ownerCtx, {
        name: 'Side Startup',
        key: 'STRT',
      });
      const school = await createProjectDomain(ctx, ownerCtx, {
        name: 'School Project',
        key: 'SCHL',
      });

      expect(startup.visibility).toBe('private');
      expect(school.visibility).toBe('private');

      // Seed a private task in Side Startup
      await createTaskDomain(ctx, ownerCtx, {
        projectId: startup.id,
        title: 'Secret investor deck',
      });

      // Owner creates a project-scoped invite for School Project (role: member)
      const invite = await createInviteDomain(ctx, ownerCtx, {
        role: 'viewer',
        projectId: school.id,
        projectRole: 'member',
        email: 'classmate@school.edu',
      });
      expect(invite.invite.projectId).toBe(school.id);
      expect(invite.invite.projectRole).toBe('member');

      // Seed Classmate user + profile
      const classmateUserId = await ctx.db.insert('users', {
        email: 'classmate@school.edu',
        name: 'Classmate',
      });
      const classmateProfileId = await ctx.db.insert('profiles', {
        userId: classmateUserId,
        email: 'classmate@school.edu',
        displayName: 'Classmate',
        updatedAt: Date.now(),
      });

      // Preview shows target project details
      const preview = await previewInviteForUserDomain(ctx, classmateUserId, invite.rawToken);
      expect(preview.valid).toBe(true);
      if (preview.valid) {
        expect(preview.projectId).toBe(school.id);
        expect(preview.projectName).toBe('School Project');
        expect(preview.role).toBe('member');
      }

      // Accept invite -> joins workspace as minimal 'viewer', but School Project as 'member'
      const accepted = await acceptInviteForUserDomain(ctx, classmateUserId, invite.rawToken);
      expect(accepted.joined).toBe(true);
      expect(accepted.projectId).toBe(school.id);

      const classmateOrgMember = await ctx.db
        .query('organizationMembers')
        .withIndex('by_org_user', (q) =>
          q.eq('organizationId', orgA.id).eq('userId', classmateUserId),
        )
        .unique();
      expect(classmateOrgMember?.role).toBe('viewer');

      // Workspace member list clearly distinguishes Workspace Team vs Project-Only Collaborators
      const workspaceMembers = await listMembersDomain(ctx, ownerCtx);
      const classmateEntry = workspaceMembers.find((m) => m.userId === classmateUserId);
      const ownerEntry = workspaceMembers.find((m) => m.userId === orgA.ownerUserId);
      expect(ownerEntry?.accessScope).toBe('workspace_owner');
      expect(classmateEntry?.accessScope).toBe('project_guest');
      expect(classmateEntry?.projects.map((p) => `${p.key}:${p.role}`)).toEqual(['SCHL:member']);

      // Build Classmate's live resolved Web ServiceContext
      const access = await resolveUserProjectAccess(ctx, orgA.id, classmateUserId, 'viewer');
      const classmateCtx = {
        userId: classmateUserId,
        profileId: classmateProfileId,
        organizationId: orgA.id,
        role: 'viewer' as const,
        actorType: 'user' as const,
        allowedProjectIds: access.allowedProjectIds,
        ...(access.projectRoles ? { projectRoles: access.projectRoles } : {}),
      };

      // Classmate sees School Project, NEVER sees Side Startup
      const visibleProjects = await listProjectsDomain(ctx, classmateCtx, {});
      const visibleIds = visibleProjects.map((p) => p.id);
      expect(visibleIds).toContain(school.id);
      expect(visibleIds).not.toContain(startup.id);

      // Classmate CAN create a task in School Project (projectRole = 'member')
      const schoolTask = await createTaskDomain(ctx, classmateCtx, {
        projectId: school.id,
        title: 'Finish presentation slides',
      });
      expect(schoolTask.task.key).toBe('SCHL-1');

      // Classmate CANNOT access Side Startup -> strict NOT_FOUND (no enumeration)
      await expect(
        listTasksDomain(ctx, classmateCtx, { projectId: startup.id }),
      ).rejects.toSatisfy((err: unknown) => isAppError(err) && err.data.code === 'NOT_FOUND');

      await expect(
        createTaskDomain(ctx, classmateCtx, {
          projectId: startup.id,
          title: 'Sneak in',
        }),
      ).rejects.toSatisfy((err: unknown) => isAppError(err) && err.data.code === 'NOT_FOUND');

      // Classmate CANNOT create new projects in Owner's workspace (workspace role is 'viewer')
      await expect(
        createProjectDomain(ctx, classmateCtx, { name: 'Unauthorized Project' }),
      ).rejects.toSatisfy((err: unknown) => isAppError(err) && err.data.code === 'FORBIDDEN');

      // MCP Token enforcement: even an unrestricted MCP token created by Classmate is
      // automatically bounded by Classmate's projectMembers access
      const { tokenPrefix, tokenHash } = await generateMcpToken();
      await ctx.db.insert('mcpTokens', {
        organizationId: orgA.id,
        userId: classmateUserId,
        profileId: classmateProfileId,
        name: 'Classmate Cursor',
        tokenPrefix,
        tokenHash,
        scopes: ['projects:read', 'tasks:read', 'tasks:write'],
      });

      const mcpResolved = await resolveMcpTokenContext(ctx, tokenHash);
      expect(mcpResolved).not.toBeNull();
      expect(mcpResolved!.serviceCtx.allowedProjectIds).toContain(school.id);
      expect(mcpResolved!.serviceCtx.allowedProjectIds).not.toContain(startup.id);

      // Removing Classmate from School Project immediately revokes Web & MCP access
      await removeProjectMemberDomain(ctx, ownerCtx, {
        projectId: school.id,
        targetUserId: classmateUserId,
      });

      const afterRemovalMcp = await resolveMcpTokenContext(ctx, tokenHash);
      expect(afterRemovalMcp!.serviceCtx.allowedProjectIds).not.toContain(school.id);
    });
  });

  it('supports adding workspace members, changing project roles, and toggling private/workspace visibility', async () => {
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

      const secretProj = await createProjectDomain(ctx, ownerCtx, {
        name: 'Confidential Q4',
        key: 'CONF',
      });

      // Existing workspace member cannot see newly created private project
      const beforeAccess = await resolveUserProjectAccess(ctx, orgA.id, orgA.memberUserId, 'member');
      expect(beforeAccess.allowedProjectIds).not.toContain(secretProj.id);

      // Owner adds workspace member explicitly as 'viewer' on this project
      await addProjectMemberDomain(ctx, ownerCtx, {
        projectId: secretProj.id,
        targetUserId: orgA.memberUserId,
        role: 'viewer',
      });

      const listed = await listProjectMembersDomain(ctx, ownerCtx, secretProj.id);
      expect(listed.members.some((m) => m.userId === orgA.memberUserId && m.role === 'viewer')).toBe(
        true,
      );

      // Member now sees project, but with projectRole 'viewer' -> cannot create tasks
      const viewerAccess = await resolveUserProjectAccess(ctx, orgA.id, orgA.memberUserId, 'member');
      const memberAsProjectViewerCtx = {
        userId: orgA.memberUserId,
        profileId: memberProfile!._id,
        organizationId: orgA.id,
        role: 'member' as const,
        actorType: 'user' as const,
        allowedProjectIds: viewerAccess.allowedProjectIds,
        projectRoles: viewerAccess.projectRoles,
      };

      await expect(
        createTaskDomain(ctx, memberAsProjectViewerCtx, {
          projectId: secretProj.id,
          title: 'Should fail for project viewer',
        }),
      ).rejects.toSatisfy((err: unknown) => isAppError(err) && err.data.code === 'FORBIDDEN');

      // Promote to project 'member' -> now allowed to create tasks
      await updateProjectMemberRoleDomain(ctx, ownerCtx, {
        projectId: secretProj.id,
        targetUserId: orgA.memberUserId,
        newRole: 'member',
      });

      const promotedAccess = await resolveUserProjectAccess(
        ctx,
        orgA.id,
        orgA.memberUserId,
        'member',
      );
      const promotedCtx = {
        ...memberAsProjectViewerCtx,
        allowedProjectIds: promotedAccess.allowedProjectIds,
        projectRoles: promotedAccess.projectRoles,
      };
      const task = await createTaskDomain(ctx, promotedCtx, {
        projectId: secretProj.id,
        title: 'Allowed now',
      });
      expect(task.task.key).toBe('CONF-1');

      // Remove explicit membership, then flip project to 'workspace' visibility -> visible again
      await removeProjectMemberDomain(ctx, ownerCtx, {
        projectId: secretProj.id,
        targetUserId: orgA.memberUserId,
      });
      const removedAccess = await resolveUserProjectAccess(ctx, orgA.id, orgA.memberUserId, 'member');
      expect(removedAccess.allowedProjectIds).not.toContain(secretProj.id);

      await updateProjectDomain(ctx, ownerCtx, {
        projectId: secretProj.id,
        visibility: 'workspace',
      });
      const wsAccess = await resolveUserProjectAccess(ctx, orgA.id, orgA.memberUserId, 'member');
      expect(wsAccess.allowedProjectIds).toContain(secretProj.id);
    });
  });
});
