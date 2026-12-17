import { describe, expect, it } from 'vitest';
import {
  deleteDocumentDomain,
  listDocumentVersionsDomain,
  restoreDocumentVersionDomain,
} from '../convex/domain/documents';
import { isAppError } from '../convex/lib/errors';
import {
  callMcpToolRpc,
  postMcpRpc,
  seedTwoTenantFixture,
} from './helpers/securityFixture';

describe('Documentation, Immutable Versions & MCP Doc Tools', () => {
  it('creates v1, updates to v2, supports full-text search & resource read, and restores v1 as v3', async () => {
    const { t, orgA } = await seedTwoTenantFixture();

    // 1. Create v1 via MCP upsert_document
    const created = await callMcpToolRpc(t, orgA.tokens.adminFull, 'upsert_document', {
      project_id: orgA.projectMainId,
      title: 'Authentication Architecture',
      content: '# Auth Spec\n\nScoped SHA-256 Bearer tokens for MCP.',
      document_type: 'architecture',
      change_summary: 'Draft initial auth architecture',
    });
    expect(created.httpStatus).toBe(200);
    expect(created.isError).toBe(false);
    expect(created.payload.data.created).toBe(true);
    expect(created.payload.data.document.currentVersion).toBe(1);
    expect(created.payload.data.document.slug).toBe('authentication-architecture');
    const docId = created.payload.data.document.id;

    // 2. Update to v2 via MCP upsert_document
    const updated = await callMcpToolRpc(t, orgA.tokens.adminFull, 'upsert_document', {
      project_id: orgA.projectMainId,
      document_id: docId,
      title: 'Authentication Architecture',
      content: '# Auth Spec v2\n\nAdded rate limiting and live role re-checks.',
      document_type: 'architecture',
      change_summary: 'Document rate limiting & live role checks',
    });
    expect(updated.isError).toBe(false);
    expect(updated.payload.data.created).toBe(false);
    expect(updated.payload.data.document.currentVersion).toBe(2);

    // 3. Read by project_id + slug
    const bySlug = await callMcpToolRpc(t, orgA.tokens.adminFull, 'read_document', {
      project_id: orgA.projectMainId,
      slug: 'authentication-architecture',
    });
    expect(bySlug.isError).toBe(false);
    expect(bySlug.payload.data.document.currentVersion).toBe(2);
    expect(bySlug.payload.data.document.lastActorType).toBe('agent');
    expect(bySlug.payload.data.document.content).toContain('live role re-checks');

    // 4. Full-text search via search_documents
    const searched = await callMcpToolRpc(t, orgA.tokens.adminFull, 'search_documents', {
      project_id: orgA.projectMainId,
      query: 'rate limiting',
      document_type: 'architecture',
    });
    expect(searched.isError).toBe(false);
    expect(searched.payload.data.documents).toHaveLength(1);
    expect(searched.payload.data.documents[0].id).toBe(docId);

    // 5. Read via MCP resource URI synko://projects/{id}/documents
    const resRead = await postMcpRpc(t, orgA.tokens.adminFull, {
      jsonrpc: '2.0',
      id: 7,
      method: 'resources/read',
      params: { uri: `synko://projects/${orgA.projectMainId}/documents` },
    });
    expect(resRead.status).toBe(200);
    const resContents = (resRead.json?.result as { contents: Array<{ text: string }> }).contents;
    const parsedRes = JSON.parse(resContents[0]!.text);
    expect(parsedRes.documents).toHaveLength(1);
    expect(parsedRes.documents[0].slug).toBe('authentication-architecture');

    // 6. Restore v1 -> creates v3 while preserving immutable v1 & v2
    const versionCount = await t.run(async (ctx) => {
      const ownerProfile = await ctx.db
        .query('profiles')
        .withIndex('by_user', (q) => q.eq('userId', orgA.ownerUserId))
        .unique();

      const humanCtx = {
        userId: orgA.ownerUserId,
        profileId: ownerProfile!._id,
        organizationId: orgA.id,
        role: 'owner' as const,
        actorType: 'user' as const,
      };

      const restored = await restoreDocumentVersionDomain(ctx, humanCtx, {
        documentId: docId,
        versionNumber: 1,
      });
      expect(restored.document.currentVersion).toBe(3);

      const versions = await listDocumentVersionsDomain(ctx, humanCtx, docId);
      expect(versions.map((v) => v.versionNumber)).toEqual([3, 2, 1]);
      expect(versions[0]!.actorType).toBe('user');
      expect(versions[0]!.changeSummary).toBe('Restored from v1');
      expect(versions[1]!.actorType).toBe('agent');
      return versions.length;
    });
    expect(versionCount).toBe(3);
  });

  it('enforces document scopes, human-only deletion, and cross-tenant NOT_FOUND isolation', async () => {
    const { t, orgA, orgB } = await seedTwoTenantFixture();

    // Seed a confidential document inside Org B
    const orgBDocId = await t.run(async (ctx) => {
      const ownerB = await ctx.db
        .query('profiles')
        .withIndex('by_email', (q) => q.eq('email', 'owner@orgb.dev'))
        .unique();
      return await ctx.db.insert('documents', {
        organizationId: orgB.id,
        projectId: orgB.secretProjectId,
        title: 'Org B Secret Roadmap',
        slug: 'org-b-secret-roadmap',
        content: 'Top secret content',
        searchText: 'Org B Secret Roadmap\nTop secret content',
        documentType: 'requirement',
        currentVersion: 1,
        createdBy: ownerB!._id,
        updatedBy: ownerB!._id,
        updatedAt: Date.now(),
      });
    });

    // Org A admin token reading Org B document -> NOT_FOUND
    const crossRead = await callMcpToolRpc(t, orgA.tokens.adminFull, 'read_document', {
      document_id: orgBDocId,
    });
    expect(crossRead.isError).toBe(true);
    expect(crossRead.payload.error.code).toBe('NOT_FOUND');

    // Org A admin token trying to overwrite Org B document -> NOT_FOUND
    const crossWrite = await callMcpToolRpc(t, orgA.tokens.adminFull, 'upsert_document', {
      project_id: orgA.projectMainId,
      document_id: orgBDocId,
      title: 'Hijacked',
      content: 'Should not succeed',
    });
    expect(crossWrite.isError).toBe(true);
    expect(crossWrite.payload.error.code).toBe('NOT_FOUND');

    // Member token without documents:write scope -> FORBIDDEN
    const missingScope = await callMcpToolRpc(t, orgA.tokens.memberWrite, 'upsert_document', {
      project_id: orgA.projectMainId,
      title: 'Unauthorized spec',
      content: 'Missing documents:write scope',
    });
    expect(missingScope.isError).toBe(true);
    expect(missingScope.payload.error.code).toBe('FORBIDDEN');

    // Agent context calling deleteDocumentDomain -> FORBIDDEN (human-only hard delete)
    const createdDoc = await callMcpToolRpc(t, orgA.tokens.adminFull, 'upsert_document', {
      project_id: orgA.projectMainId,
      title: 'Protected Doc',
      content: 'Agents cannot hard delete',
    });
    const protectedId = createdDoc.payload.data.document.id;

    await t.run(async (ctx) => {
      const ownerProfile = await ctx.db
        .query('profiles')
        .withIndex('by_user', (q) => q.eq('userId', orgA.ownerUserId))
        .unique();
      try {
        await deleteDocumentDomain(
          ctx,
          {
            userId: orgA.ownerUserId,
            profileId: ownerProfile!._id,
            organizationId: orgA.id,
            role: 'owner',
            actorType: 'agent',
            tokenScopes: ['documents:write'],
          },
          protectedId,
        );
        expect.unreachable('Agent delete should throw FORBIDDEN');
      } catch (err) {
        expect(isAppError(err)).toBe(true);
        if (isAppError(err)) expect(err.data.code).toBe('FORBIDDEN');
      }
    });
  });
});
