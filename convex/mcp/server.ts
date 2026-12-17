import type { ActionCtx } from '../_generated/server';
import { isAppError } from '../lib/errors';
import type { ServiceContext } from '../lib/permissions';
import { MCP_PROMPTS, getMcpPrompt } from './prompts';
import {
  MCP_RESOURCE_TEMPLATES,
  MCP_STATIC_RESOURCES,
  readMcpResource,
} from './resources';
import { MCP_TOOL_DEFINITIONS, callMcpTool } from './tools';

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

/**
 * Pure V8 stateless MCP Streamable HTTP (JSON-RPC 2.0) dispatcher.
 * All data operations delegate strictly to convex/domain/* through internal functions.
 */
export async function handleMcpJsonRpc(
  ctx: ActionCtx,
  serviceCtx: ServiceContext,
  rpc: JsonRpcRequest,
): Promise<JsonRpcResponse | null> {
  // Notifications have no id and expect HTTP 202 Accepted with empty body
  if (rpc.id === undefined) {
    return null;
  }

  const id = rpc.id;
  const params = rpc.params ?? {};

  try {
    switch (rpc.method) {
      case 'initialize':
        return {
          jsonrpc: '2.0',
          id,
          result: {
            protocolVersion: '2025-03-26',
            capabilities: {
              tools: {},
              resources: {},
              prompts: {},
            },
            serverInfo: {
              name: 'synko-mcp',
              version: '0.1.0',
            },
          },
        };

      case 'ping':
        return { jsonrpc: '2.0', id, result: {} };

      case 'tools/list':
        return {
          jsonrpc: '2.0',
          id,
          result: { tools: MCP_TOOL_DEFINITIONS },
        };

      case 'tools/call': {
        const toolName = typeof params.name === 'string' ? params.name : '';
        if (!toolName) {
          return {
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: 'Missing required tool name.' },
          };
        }
        const toolResult = await callMcpTool(ctx, serviceCtx, toolName, params.arguments);
        return { jsonrpc: '2.0', id, result: toolResult };
      }

      case 'resources/list':
        return {
          jsonrpc: '2.0',
          id,
          result: { resources: MCP_STATIC_RESOURCES },
        };

      case 'resources/templates/list':
        return {
          jsonrpc: '2.0',
          id,
          result: { resourceTemplates: MCP_RESOURCE_TEMPLATES },
        };

      case 'resources/read': {
        const uri = typeof params.uri === 'string' ? params.uri : '';
        if (!uri) {
          return {
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: 'Missing required resource uri.' },
          };
        }
        const result = await readMcpResource(ctx, serviceCtx, uri);
        return { jsonrpc: '2.0', id, result };
      }

      case 'prompts/list':
        return {
          jsonrpc: '2.0',
          id,
          result: { prompts: MCP_PROMPTS },
        };

      case 'prompts/get': {
        const promptName = typeof params.name === 'string' ? params.name : '';
        const promptArgs =
          params.arguments && typeof params.arguments === 'object'
            ? (params.arguments as Record<string, string>)
            : {};
        const result = getMcpPrompt(promptName, promptArgs);
        return { jsonrpc: '2.0', id, result };
      }

      default:
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32601, message: `Method '${rpc.method}' not found.` },
        };
    }
  } catch (err) {
    if (isAppError(err)) {
      const rpcCode =
        err.data.code === 'VALIDATION_ERROR'
          ? -32602
          : err.data.code === 'NOT_FOUND'
            ? -32004
            : err.data.code === 'FORBIDDEN'
              ? -32003
              : -32000;
      return {
        jsonrpc: '2.0',
        id,
        error: {
          code: rpcCode,
          message: err.data.message,
          data: { code: err.data.code, details: err.data.details },
        },
      };
    }
    return {
      jsonrpc: '2.0',
      id,
      error: { code: -32603, message: 'Internal server error.' },
    };
  }
}
