import { SECURITY_LIMITS } from '@synko/shared';
import { httpRouter } from 'convex/server';
import { internal } from './_generated/api';
import type { Id } from './_generated/dataModel';
import { httpAction } from './_generated/server';
import {
  sha256Hex,
  verifyGithubWebhookSignature,
  verifyStateToken,
} from './lib/crypto';
import { handleMcpJsonRpc, type JsonRpcRequest } from './mcp/server';

const http = httpRouter();

const MCP_CORS_HEADERS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers':
    'authorization, content-type, accept, mcp-session-id, mcp-protocol-version',
  'access-control-expose-headers': 'mcp-protocol-version, retry-after',
  'cache-control': 'no-store',
};

function jsonResponse(body: unknown, status: number, extraHeaders: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      ...MCP_CORS_HEADERS,
      ...extraHeaders,
    },
  });
}

http.route({
  path: '/health',
  method: 'GET',
  handler: httpAction(async () => {
    return new Response(
      JSON.stringify({ status: 'ok', runtime: 'convex', service: 'synko' }),
      {
        status: 200,
        headers: {
          'content-type': 'application/json',
          'access-control-allow-origin': '*',
          'cache-control': 'no-store',
        },
      },
    );
  }),
});

http.route({
  path: '/mcp',
  method: 'OPTIONS',
  handler: httpAction(async () => {
    return new Response(null, { status: 204, headers: MCP_CORS_HEADERS });
  }),
});

http.route({
  path: '/mcp',
  method: 'GET',
  handler: httpAction(async () => {
    return jsonResponse(
      { error: { code: 'METHOD_NOT_ALLOWED', message: 'Use POST /mcp for stateless JSON-RPC.' } },
      405,
      { allow: 'POST, OPTIONS' },
    );
  }),
});

http.route({
  path: '/mcp',
  method: 'DELETE',
  handler: httpAction(async () => {
    return jsonResponse(
      { error: { code: 'METHOD_NOT_ALLOWED', message: 'Stateless MCP server has no sessions.' } },
      405,
      { allow: 'POST, OPTIONS' },
    );
  }),
});

http.route({
  path: '/mcp',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    const authHeader = request.headers.get('authorization') ?? '';
    if (!authHeader.startsWith('Bearer ')) {
      return jsonResponse(
        { error: { code: 'UNAUTHORIZED', message: 'Missing Bearer MCP token.' } },
        401,
      );
    }

    const rawToken = authHeader.slice('Bearer '.length).trim();
    if (!rawToken.startsWith(SECURITY_LIMITS.MCP_TOKEN_PREFIX_STRING)) {
      return jsonResponse(
        { error: { code: 'UNAUTHORIZED', message: 'Invalid MCP token format.' } },
        401,
      );
    }

    const tokenHash = await sha256Hex(rawToken);
    const resolved = await ctx.runQuery(internal.domain.mcpTokens.resolveTokenForMcpInternal, {
      tokenHash,
    });

    if (!resolved || !resolved.serviceCtx.mcpTokenId) {
      return jsonResponse(
        { error: { code: 'UNAUTHORIZED', message: 'Invalid, expired, or revoked MCP token.' } },
        401,
      );
    }

    const limitStatus = await ctx.runMutation(
      internal.domain.mcpTokens.consumeMcpRateLimitInternal,
      {
        tokenId: resolved.serviceCtx.mcpTokenId,
        touchLastUsed: resolved.needsLastUsedTouch,
      },
    );

    if (!limitStatus.ok) {
      const retryAfterSec = Math.max(1, Math.ceil((limitStatus.retryAfter ?? 60_000) / 1000));
      return jsonResponse(
        { error: { code: 'RATE_LIMITED', message: 'MCP token rate limit exceeded.' } },
        429,
        { 'retry-after': String(retryAfterSec) },
      );
    }

    let payload: unknown;
    try {
      payload = await request.json();
    } catch {
      return jsonResponse(
        {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: 'Parse error: invalid JSON payload.' },
        },
        400,
      );
    }

    if (!payload || typeof payload !== 'object' || (payload as { jsonrpc?: unknown }).jsonrpc !== '2.0') {
      return jsonResponse(
        {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32600, message: 'Invalid Request: expected JSON-RPC 2.0 object.' },
        },
        400,
      );
    }

    const rpcResponse = await handleMcpJsonRpc(
      ctx,
      resolved.serviceCtx,
      payload as JsonRpcRequest,
    );

    if (rpcResponse === null) {
      return new Response(null, { status: 202, headers: MCP_CORS_HEADERS });
    }

    return jsonResponse(rpcResponse, 200);
  }),
});

http.route({
  path: '/github/callback',
  method: 'GET',
  handler: httpAction(async (ctx, request) => {
    const url = new URL(request.url);
    const installationIdRaw = url.searchParams.get('installation_id');
    const state = url.searchParams.get('state');
    const signingSecret = process.env.APP_SIGNING_SECRET;
    const siteUrl = (process.env.SITE_URL ?? 'http://localhost:5173').replace(/\/+$/, '');

    if (!installationIdRaw || !state || !signingSecret) {
      return Response.redirect(`${siteUrl}/settings/integrations/github?error=invalid_callback`, 302);
    }

    const verifiedState = await verifyStateToken(signingSecret, state);
    if (!verifiedState) {
      return Response.redirect(`${siteUrl}/settings/integrations/github?error=expired_state`, 302);
    }

    const installationId = Number.parseInt(installationIdRaw, 10);
    if (!Number.isSafeInteger(installationId) || installationId <= 0) {
      return Response.redirect(`${siteUrl}/settings/integrations/github?error=invalid_installation`, 302);
    }

    const metadata = await ctx.runAction(
      internal.domain.githubNode.fetchInstallationMetadataInternal,
      { installationId },
    );

    await ctx.runMutation(internal.domain.github.upsertInstallationInternal, {
      organizationId: verifiedState.organizationId as Id<'organizations'>,
      installedBy: verifiedState.profileId as Id<'profiles'>,
      installationId: metadata.installationId,
      accountLogin: metadata.accountLogin,
      accountType: metadata.accountType,
    });

    // Hardcoded path — never accept user-supplied redirect_to to prevent open redirects
    return Response.redirect(`${siteUrl}/settings/integrations/github?connected=true`, 302);
  }),
});

http.route({
  path: '/webhooks/github',
  method: 'POST',
  handler: httpAction(async (ctx, request) => {
    const eventName = request.headers.get('x-github-event');
    const deliveryId = request.headers.get('x-github-delivery');
    const signature = request.headers.get('x-hub-signature-256');
    const webhookSecret = process.env.GITHUB_WEBHOOK_SECRET;

    if (!eventName || !deliveryId || !signature) {
      return new Response(
        JSON.stringify({ error: 'Missing required GitHub webhook headers.' }),
        { status: 400, headers: { 'content-type': 'application/json' } },
      );
    }

    if (!webhookSecret) {
      return new Response(
        JSON.stringify({ error: 'Webhook secret not configured.' }),
        { status: 500, headers: { 'content-type': 'application/json' } },
      );
    }

    const rawBody = await request.text();
    const valid = await verifyGithubWebhookSignature(webhookSecret, rawBody, signature);
    if (!valid) {
      return new Response(
        JSON.stringify({ error: 'Invalid webhook signature.' }),
        { status: 401, headers: { 'content-type': 'application/json' } },
      );
    }

    let payload: unknown;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return new Response(
        JSON.stringify({ error: 'Invalid JSON payload.' }),
        { status: 400, headers: { 'content-type': 'application/json' } },
      );
    }

    const result = await ctx.runMutation(
      internal.domain.github.processWebhookEventInternal,
      { deliveryId, eventName, payload },
    );

    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  }),
});

export default http;
