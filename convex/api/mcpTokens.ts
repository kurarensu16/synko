import { v } from 'convex/values';
import { mutation, query } from '../_generated/server';
import {
  createMcpTokenDomain,
  listMcpTokensDomain,
  revokeMcpTokenDomain,
} from '../domain/mcpTokens';
import { requireUserContext } from '../lib/context';
import { mcpTokenScopeValidator } from '../lib/validators';
import { MCP_PROMPTS } from '../mcp/prompts';
import { MCP_RESOURCE_TEMPLATES, MCP_STATIC_RESOURCES } from '../mcp/resources';
import { MCP_TOOL_DEFINITIONS } from '../mcp/tools';

export const list = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
    projectId: v.optional(v.id('projects')),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await listMcpTokensDomain(ctx, serviceCtx, {
      ...(args.projectId ? { projectId: args.projectId } : {}),
    });
  },
});

export const create = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    name: v.string(),
    scopes: v.array(mcpTokenScopeValidator),
    projectIds: v.optional(v.array(v.id('projects'))),
    expiresAt: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const { organizationId, ...input } = args;
    const serviceCtx = await requireUserContext(ctx, organizationId);
    return await createMcpTokenDomain(ctx, serviceCtx, input);
  },
});

export const revoke = mutation({
  args: {
    organizationId: v.optional(v.id('organizations')),
    tokenId: v.id('mcpTokens'),
  },
  handler: async (ctx, args) => {
    const serviceCtx = await requireUserContext(ctx, args.organizationId);
    return await revokeMcpTokenDomain(ctx, serviceCtx, args.tokenId);
  },
});

export const getConnectionInfo = query({
  args: {
    organizationId: v.optional(v.id('organizations')),
  },
  handler: async (ctx, args) => {
    await requireUserContext(ctx, args.organizationId);
    const siteUrl = process.env.CONVEX_SITE_URL ?? 'https://<deployment>.convex.site';
    return {
      endpoint: `${siteUrl}/mcp`,
      healthEndpoint: `${siteUrl}/health`,
      protocolVersion: '2025-03-26',
      transport: 'streamable-http-json',
      toolCount: MCP_TOOL_DEFINITIONS.length,
      resourceCount: MCP_STATIC_RESOURCES.length + MCP_RESOURCE_TEMPLATES.length,
      promptCount: MCP_PROMPTS.length,
    };
  },
});
