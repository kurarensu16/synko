import rateLimiterTest from '@convex-dev/rate-limiter/test';
import type { McpTokenScope, OrgRole } from '@synko/shared';
import { convexTest } from 'convex-test';
import type { Id } from '../../convex/_generated/dataModel';
import { generateMcpToken } from '../../convex/lib/crypto';
import schema from '../../convex/schema';

const modules = import.meta.glob('../../convex/**/*.*s');

export function createTestBackend() {
  const t = convexTest(schema, modules);
  rateLimiterTest.register(t);
  return t;
}

export type TestBackend = ReturnType<typeof createTestBackend>;

export interface TwoTenantFixture {
  t: TestBackend;
  orgA: {
    id: Id<'organizations'>;
    projectMainId: Id<'projects'>;
    projectApiId: Id<'projects'>;
    ownerUserId: Id<'users'>;
    memberUserId: Id<'users'>;
    memberMembershipId: Id<'organizationMembers'>;
    viewerUserId: Id<'users'>;
    tokens: {
      adminFull: string;
      memberWrite: string;
      readOnly: string;
      projectMainOnly: string;
      revoked: string;
    };
  };
  orgB: {
    id: Id<'organizations'>;
    secretProjectId: Id<'projects'>;
    secretTaskId: Id<'tasks'>;
    secretTaskKey: string;
  };
}

export async function seedTwoTenantFixture(): Promise<TwoTenantFixture> {
  const t = createTestBackend();
  const now = Date.now();

  const adminToken = await generateMcpToken();
  const memberToken = await generateMcpToken();
  const readOnlyToken = await generateMcpToken();
  const projectOnlyToken = await generateMcpToken();
  const revokedToken = await generateMcpToken();

  const ids = await t.run(async (ctx) => {
    const createUserWithProfile = async (email: string, name: string) => {
      const userId = await ctx.db.insert('users', { email, name });
      const profileId = await ctx.db.insert('profiles', {
        userId,
        email,
        displayName: name,
        updatedAt: now,
      });
      return { userId, profileId };
    };

    const addMember = async (
      organizationId: Id<'organizations'>,
      user: { userId: Id<'users'>; profileId: Id<'profiles'> },
      role: OrgRole,
    ) => {
      return await ctx.db.insert('organizationMembers', {
        organizationId,
        profileId: user.profileId,
        userId: user.userId,
        role,
        joinedAt: now,
      });
    };

    // Org A users
    const ownerA = await createUserWithProfile('owner@orga.dev', 'Owner A');
    const memberA = await createUserWithProfile('member@orga.dev', 'Member A');
    const viewerA = await createUserWithProfile('viewer@orga.dev', 'Viewer A');

    const orgAId = await ctx.db.insert('organizations', {
      name: 'Org A',
      slug: 'org-a',
      createdBy: ownerA.profileId,
      updatedAt: now,
    });

    await addMember(orgAId, ownerA, 'owner');
    const memberMembershipId = await addMember(orgAId, memberA, 'member');
    await addMember(orgAId, viewerA, 'viewer');

    const projectMainId = await ctx.db.insert('projects', {
      organizationId: orgAId,
      key: 'PO',
      name: 'Synko Core',
      slug: 'synko-core',
      description: 'Main project',
      status: 'active',
      nextTaskNumber: 1,
      createdBy: ownerA.profileId,
      updatedAt: now,
    });

    const projectApiId = await ctx.db.insert('projects', {
      organizationId: orgAId,
      key: 'API',
      name: 'Core API',
      slug: 'core-api',
      description: 'Secondary project',
      status: 'active',
      nextTaskNumber: 1,
      createdBy: ownerA.profileId,
      updatedAt: now,
    });

    const insertToken = async (
      user: { userId: Id<'users'>; profileId: Id<'profiles'> },
      name: string,
      tok: { tokenPrefix: string; tokenHash: string },
      scopes: McpTokenScope[],
      opts?: { projectIds?: Id<'projects'>[]; revokedAt?: number },
    ) => {
      await ctx.db.insert('mcpTokens', {
        organizationId: orgAId,
        userId: user.userId,
        profileId: user.profileId,
        name,
        tokenPrefix: tok.tokenPrefix,
        tokenHash: tok.tokenHash,
        scopes,
        ...(opts?.projectIds ? { projectIds: opts.projectIds } : {}),
        ...(opts?.revokedAt !== undefined ? { revokedAt: opts.revokedAt } : {}),
      });
    };

    await insertToken(ownerA, 'Admin Cursor', adminToken, [
      'projects:read',
      'projects:write',
      'tasks:read',
      'tasks:write',
      'documents:read',
      'documents:write',
      'github:read',
      'github:write',
    ]);
    await insertToken(memberA, 'Member Cursor', memberToken, [
      'projects:read',
      'tasks:read',
      'tasks:write',
    ]);
    await insertToken(viewerA, 'Viewer ReadOnly', readOnlyToken, [
      'projects:read',
      'tasks:read',
    ]);
    await insertToken(
      ownerA,
      'Project Main Only',
      projectOnlyToken,
      ['projects:read', 'tasks:read', 'tasks:write'],
      { projectIds: [projectMainId] },
    );
    await insertToken(ownerA, 'Revoked Key', revokedToken, ['projects:read', 'tasks:read'], {
      revokedAt: now - 1000,
    });

    // Org B (completely separate tenant)
    const ownerB = await createUserWithProfile('owner@orgb.dev', 'Owner B');
    const orgBId = await ctx.db.insert('organizations', {
      name: 'Org B Secret Corp',
      slug: 'org-b',
      createdBy: ownerB.profileId,
      updatedAt: now,
    });
    await addMember(orgBId, ownerB, 'owner');

    const secretProjectId = await ctx.db.insert('projects', {
      organizationId: orgBId,
      key: 'SEC',
      name: 'Secret Project',
      slug: 'secret-project',
      description: 'Confidential',
      status: 'active',
      nextTaskNumber: 2,
      createdBy: ownerB.profileId,
      updatedAt: now,
    });

    const secretTaskId = await ctx.db.insert('tasks', {
      organizationId: orgBId,
      projectId: secretProjectId,
      number: 1,
      key: 'SEC-1',
      title: 'Confidential Org B Task',
      description: 'Never visible to Org A',
      searchText: 'SEC-1 Confidential Org B Task\nNever visible to Org A',
      status: 'in_progress',
      priority: 'urgent',
      reporterId: ownerB.profileId,
      position: 1000,
      updatedAt: now,
    });

    return {
      orgAId,
      projectMainId,
      projectApiId,
      ownerAUserId: ownerA.userId,
      memberAUserId: memberA.userId,
      memberMembershipId,
      viewerAUserId: viewerA.userId,
      orgBId,
      secretProjectId,
      secretTaskId,
    };
  });

  return {
    t,
    orgA: {
      id: ids.orgAId,
      projectMainId: ids.projectMainId,
      projectApiId: ids.projectApiId,
      ownerUserId: ids.ownerAUserId,
      memberUserId: ids.memberAUserId,
      memberMembershipId: ids.memberMembershipId,
      viewerUserId: ids.viewerAUserId,
      tokens: {
        adminFull: adminToken.rawToken,
        memberWrite: memberToken.rawToken,
        readOnly: readOnlyToken.rawToken,
        projectMainOnly: projectOnlyToken.rawToken,
        revoked: revokedToken.rawToken,
      },
    },
    orgB: {
      id: ids.orgBId,
      secretProjectId: ids.secretProjectId,
      secretTaskId: ids.secretTaskId,
      secretTaskKey: 'SEC-1',
    },
  };
}

export async function postMcpRpc(
  t: TestBackend,
  bearerToken: string | null,
  body: Record<string, unknown>,
) {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    accept: 'application/json',
  };
  if (bearerToken !== null) {
    headers.authorization = `Bearer ${bearerToken}`;
  }
  const res = await t.fetch('/mcp', {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  const text = await res.text();
  return {
    status: res.status,
    json: text ? (JSON.parse(text) as Record<string, unknown>) : null,
  };
}

export async function callMcpToolRpc(
  t: TestBackend,
  bearerToken: string,
  name: string,
  args: Record<string, unknown> = {},
) {
  const { status, json } = await postMcpRpc(t, bearerToken, {
    jsonrpc: '2.0',
    id: 1,
    method: 'tools/call',
    params: { name, arguments: args },
  });
  const result = json?.result as
    | { isError: boolean; content: Array<{ type: string; text: string }> }
    | undefined;
  const payload = result?.content?.[0]?.text ? JSON.parse(result.content[0].text) : null;
  return { httpStatus: status, isError: result?.isError ?? true, payload, raw: json };
}
