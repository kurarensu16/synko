#!/usr/bin/env node
import { createInterface } from 'node:readline';

/**
 * Thin local STDIO-to-HTTP bridge for Synko MCP.
 * Reads newline-delimited JSON-RPC 2.0 requests from stdin, forwards them to the
 * Convex Streamable HTTP endpoint (POST /mcp), and writes responses to stdout.
 * All diagnostics go strictly to stderr so stdout remains valid JSON-RPC.
 * On HTTP or network failures, returns a JSON-RPC error frame when the request had an id
 * so MCP clients fail fast with a clear message instead of hanging until timeout.
 */

const mcpUrl = process.env.SYNKO_MCP_URL;
const mcpToken = process.env.SYNKO_MCP_TOKEN;

if (!mcpUrl || !mcpToken) {
  process.stderr.write(
    '[synko-mcp] Missing SYNKO_MCP_URL or SYNKO_MCP_TOKEN environment variable.\n',
  );
  process.exit(1);
}

function extractRequestId(rawLine: string): string | number | null | undefined {
  try {
    const parsed = JSON.parse(rawLine) as { id?: unknown };
    if (
      typeof parsed.id === 'string' ||
      typeof parsed.id === 'number' ||
      parsed.id === null
    ) {
      return parsed.id;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function writeJsonRpcError(id: string | number | null | undefined, code: number, message: string) {
  if (id === undefined) return;
  const frame = JSON.stringify({
    jsonrpc: '2.0',
    id,
    error: { code, message },
  });
  process.stdout.write(`${frame}\n`);
}

const rl = createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;

  const reqId = extractRequestId(trimmed);

  try {
    const response = await fetch(mcpUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        authorization: `Bearer ${mcpToken}`,
        'mcp-protocol-version': '2025-03-26',
      },
      body: trimmed,
    });

    const text = await response.text();
    if (!response.ok) {
      let detail = text.slice(0, 300);
      try {
        const parsedErr = JSON.parse(text) as { error?: { message?: string } };
        if (parsedErr.error?.message) detail = parsedErr.error.message;
      } catch {
        // Keep raw excerpt
      }
      process.stderr.write(`[synko-mcp] Upstream HTTP ${response.status}: ${detail}\n`);
      const rpcCode =
        response.status === 401
          ? -32001
          : response.status === 429
            ? -32029
            : -32000;
      writeJsonRpcError(reqId, rpcCode, `Synko MCP HTTP ${response.status}: ${detail}`);
      return;
    }

    if (text.trim().length > 0) {
      process.stdout.write(`${text.trim()}\n`);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`[synko-mcp] Network error: ${message}\n`);
    writeJsonRpcError(reqId, -32002, `Synko MCP network error: ${message}`);
  }
});
