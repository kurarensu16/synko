#!/usr/bin/env node
import { createInterface } from 'node:readline';

/**
 * Thin local STDIO-to-HTTP bridge for Synko MCP.
 * Reads newline-delimited JSON-RPC 2.0 requests from stdin, forwards them to the
 * Convex Streamable HTTP endpoint (POST /mcp), and writes responses to stdout.
 * All diagnostics go strictly to stderr so stdout remains valid JSON-RPC.
 */

const mcpUrl = process.env.SYNKO_MCP_URL;
const mcpToken = process.env.SYNKO_MCP_TOKEN;

if (!mcpUrl || !mcpToken) {
  process.stderr.write(
    '[synko-mcp] Missing SYNKO_MCP_URL or SYNKO_MCP_TOKEN environment variable.\n',
  );
  process.exit(1);
}

const rl = createInterface({
  input: process.stdin,
  crlfDelay: Infinity,
});

rl.on('line', async (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;

  try {
    const response = await fetch(mcpUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        authorization: `Bearer ${mcpToken}`,
      },
      body: trimmed,
    });

    const text = await response.text();
    if (!response.ok) {
      process.stderr.write(
        `[synko-mcp] Upstream HTTP ${response.status}: ${text.slice(0, 300)}\n`,
      );
      return;
    }

    if (text.trim().length > 0) {
      process.stdout.write(`${text.trim()}\n`);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    process.stderr.write(`[synko-mcp] Network error: ${message}\n`);
  }
});
