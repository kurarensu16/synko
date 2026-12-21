import {
  Box,
  Button,
  chakra,
  Flex,
  HStack,
  Input,
  SimpleGrid,
  Text,
  VStack,
} from '@chakra-ui/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import {
  CaretDown,
  CaretRight,
  Check,
  CheckCircle,
  Copy,
  Key,
  LockSimple,
  PlugsConnected,
  Plus,
  ShieldCheck,
  TerminalWindow,
  Trash,
  Warning,
} from '@phosphor-icons/react';
import {
  SECURITY_LIMITS,
  getAllowedScopesForRole,
  type McpTokenScope,
  type OrgRole,
} from '@synko/shared';
import { useMutation } from 'convex/react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ActorBadge } from '../../components/ActorBadge';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useToast } from '../../components/ToastProvider';
import {
  formatActivitySummary,
  formatConvexError,
  formatRelativeTime,
  nativeSelectStyle,
} from '../../lib/format';
import { useCachedQuery } from '../../lib/queryCache';

export interface McpProjectContext {
  id: Id<'projects'>;
  key: string;
  name: string;
}

interface McpConnectionsViewProps {
  organizationId: Id<'organizations'>;
  role: OrgRole;
  projectContext?: McpProjectContext;
  embedded?: boolean;
}

type ClientTab = 'cursor' | 'claude-code' | 'vscode' | 'claude-desktop' | 'windsurf';

const CLIENT_META: Record<
  ClientTab,
  { label: string; hint: string; isCommand?: boolean }
> = {
  cursor: {
    label: 'Cursor',
    hint: 'Save in .cursor/mcp.json (project root) or ~/.cursor/mcp.json (global), then reload MCP.',
  },
  'claude-code': {
    label: 'Claude Code',
    hint: 'Run this 1-line command in your project terminal to register Synko.',
    isCommand: true,
  },
  vscode: {
    label: 'VS Code',
    hint: 'Save in .vscode/mcp.json inside your repository for Copilot Agent Mode.',
  },
  'claude-desktop': {
    label: 'Claude Desktop',
    hint: 'Paste into claude_desktop_config.json (uses npx mcp-remote — no repo clone needed).',
  },
  windsurf: {
    label: 'Windsurf / HTTP',
    hint: 'Paste into ~/.codeium/windsurf/mcp_config.json or any Streamable HTTP MCP client.',
  },
};

const CAPABILITY_GROUPS = [
  {
    title: 'Read Project Context',
    scopes: 'projects:read · tasks:read',
    items: [
      'Summarize project health, active cycle pace, and member workload',
      'Inspect blockers, dependencies, and full task context (PO-123)',
      'Search tasks, milestones, and activity feeds',
    ],
  },
  {
    title: 'Plan & Propose Tasks',
    scopes: 'tasks:draft (safest) or tasks:write',
    items: [
      'Break down features into tasks with dependencies (lands in Agent Drafts with tasks:draft)',
      'Update task status, priority, comments, and acceptance checklists',
      'Cannot self-approve drafts or sign off SSDLC security checks',
    ],
  },
  {
    title: 'Specs & Documentation',
    scopes: 'documents:read · documents:write',
    items: [
      'Search and read RFCs, ADRs, requirements, and STRIDE threat models',
      'Create/update versioned Markdown docs and link them to tasks',
      'Cannot approve specs (only human project admins/owners approve)',
    ],
  },
  {
    title: 'GitHub & Security Reviews',
    scopes: 'github:read · github:write',
    items: [
      'Read linked PRs and commits alongside task requirements',
      'Run /code_review_context and /security_review_context playbooks',
      'PR merges never auto-complete tasks without human verification',
    ],
  },
];

function formatExpiry(expiresAt: number | null): { text: string; expired: boolean } {
  if (!expiresAt) return { text: 'No expiry', expired: false };
  const diffMs = expiresAt - Date.now();
  if (diffMs <= 0) return { text: 'Expired', expired: true };
  const days = Math.ceil(diffMs / 86_400_000);
  if (days === 1) return { text: 'Expires in 1d', expired: false };
  return { text: `Expires in ${days}d`, expired: false };
}

interface TestResult {
  status: 'idle' | 'testing' | 'ok' | 'error';
  message: string;
  latencyMs?: number;
  details?: string;
}

export function McpConnectionsView({
  organizationId,
  role,
  projectContext,
  embedded = false,
}: McpConnectionsViewProps) {
  const toast = useToast();

  const info = useCachedQuery(api.api.mcpTokens.getConnectionInfo, { organizationId });
  const tokens = useCachedQuery(api.api.mcpTokens.list, {
    organizationId,
    ...(projectContext ? { projectId: projectContext.id } : {}),
  });
  const projects = useCachedQuery(api.api.projects.list, { organizationId });
  const projectAgentActivity = useCachedQuery(
    api.api.activity.listByProject,
    projectContext
      ? {
          organizationId,
          projectId: projectContext.id,
          actorType: 'agent',
          limit: 12,
        }
      : 'skip',
  );
  const workspaceAgentActivity = useCachedQuery(
    api.api.activity.listWorkspace,
    !projectContext
      ? {
          organizationId,
          actorType: 'agent',
          limit: 12,
        }
      : 'skip',
  );
  const agentActivity = projectContext ? projectAgentActivity : workspaceAgentActivity;

  const createToken = useMutation(api.api.mcpTokens.create);
  const revokeToken = useMutation(api.api.mcpTokens.revoke);

  const [clientTab, setClientTab] = useState<ClientTab>('cursor');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showCapabilities, setShowCapabilities] = useState(false);
  const [setupExpandedOverride, setSetupExpandedOverride] = useState<boolean | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<{ id: Id<'mcpTokens'>; name: string } | null>(
    null,
  );
  const [revoking, setRevoking] = useState(false);

  // Create Token modal & inline quick-setup state
  const [modalOpen, setModalOpen] = useState(false);
  const [tokenName, setTokenName] = useState('');
  const allowedScopes = getAllowedScopesForRole(role);

  const scopePresets: Array<{
    id: 'draft' | 'readonly' | 'coding' | 'admin';
    label: string;
    badge?: string;
    description: string;
    scopes: McpTokenScope[];
  }> = [
    ...(allowedScopes.includes('tasks:draft')
      ? [
          {
            id: 'draft' as const,
            label: 'Draft Agent',
            badge: 'Recommended',
            description:
              'Read everything + propose tasks into Agent Drafts for human approval. Safest mode.',
            scopes: allowedScopes.filter((s) => s.endsWith(':read') || s === 'tasks:draft'),
          },
        ]
      : []),
    {
      id: 'readonly',
      label: 'Read-Only Analyst',
      description: 'Inspect projects, tasks, specs, and PRs. Zero write access.',
      scopes: allowedScopes.filter((s) => s.endsWith(':read')),
    },
    ...(allowedScopes.includes('tasks:write')
      ? [
          {
            id: 'coding' as const,
            label: 'Coding Agent',
            description:
              'Read all + create/update tasks, comments, spec links, docs, and PR links.',
            scopes: allowedScopes.filter((s) => s !== 'projects:write' && s !== 'tasks:draft'),
          },
        ]
      : []),
    ...(allowedScopes.includes('projects:write')
      ? [
          {
            id: 'admin' as const,
            label: 'Admin Agent',
            description: 'All scopes permitted by your role (including project management).',
            scopes: [...allowedScopes],
          },
        ]
      : []),
  ];

  // Default to Draft Agent if allowed, else Read-Only
  const defaultScopes = useMemo(() => {
    const draftPreset = scopePresets.find((p) => p.id === 'draft');
    if (draftPreset) return draftPreset.scopes;
    return allowedScopes.filter((s) => s.endsWith(':read'));
  }, [role]);

  const [selectedScopes, setSelectedScopes] = useState<McpTokenScope[]>(defaultScopes);
  const [expiryDays, setExpiryDays] = useState<string>(
    String(SECURITY_LIMITS.DEFAULT_MCP_TOKEN_EXPIRY_DAYS),
  );
  const [selectedProjectId, setSelectedProjectId] = useState<string>(
    projectContext?.id ?? 'all',
  );
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);
  const [createdTokenName, setCreatedTokenName] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Live Connection Tester state
  const [manualTestToken, setManualTestToken] = useState('');
  const [testResult, setTestResult] = useState<TestResult>({ status: 'idle', message: '' });

  const activePresetId =
    scopePresets.find(
      (p) =>
        p.scopes.length === selectedScopes.length &&
        p.scopes.every((s) => selectedScopes.includes(s)),
    )?.id ?? 'custom';

  const endpoint = info?.endpoint ?? 'https://<deployment>.convex.site/mcp';
  const healthEndpoint = info?.healthEndpoint ?? endpoint.replace(/\/mcp$/, '/health');
  const toolCount = info?.toolCount ?? 19;
  const resourceCount = info?.resourceCount ?? 6;
  const promptCount = info?.promptCount ?? 6;

  // Auto-inject freshly minted token into copyable snippets while banner is visible!
  const tokenForSnippet = createdSecret ?? 'sy_live_YOUR_TOKEN';
  const serverKeyName = projectContext
    ? `synko-${projectContext.key.toLowerCase()}`
    : 'synko';

  const copyText = (id: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1600);
  };

  const snippets: Record<ClientTab, string> = {
    cursor: JSON.stringify(
      {
        mcpServers: {
          [serverKeyName]: {
            url: endpoint,
            headers: { Authorization: `Bearer ${tokenForSnippet}` },
          },
        },
      },
      null,
      2,
    ),
    'claude-code': `claude mcp add --transport http ${serverKeyName} "${endpoint}" --header "Authorization: Bearer ${tokenForSnippet}"`,
    vscode: JSON.stringify(
      {
        servers: {
          [serverKeyName]: {
            type: 'http',
            url: endpoint,
            headers: { Authorization: `Bearer ${tokenForSnippet}` },
          },
        },
      },
      null,
      2,
    ),
    'claude-desktop': JSON.stringify(
      {
        mcpServers: {
          [serverKeyName]: {
            command: 'npx',
            args: [
              '-y',
              'mcp-remote',
              endpoint,
              '--header',
              `Authorization: Bearer ${tokenForSnippet}`,
            ],
          },
        },
      },
      null,
      2,
    ),
    windsurf: JSON.stringify(
      {
        mcpServers: {
          [serverKeyName]: {
            serverUrl: endpoint,
            headers: { Authorization: `Bearer ${tokenForSnippet}` },
          },
        },
      },
      null,
      2,
    ),
  };

  const starterPrompts = projectContext
    ? [
        {
          id: 'p-brief',
          title: '1. Summarize project & blockers',
          prompt: `Using Synko MCP, call get_project_brief and get_project_blockers for project "${projectContext.name}" (project_id="${projectContext.id}"). Summarize current progress, active cycle, and anything blocked.`,
        },
        {
          id: 'p-plan',
          title: '2. Propose tasks into Agent Drafts',
          prompt: `Using Synko MCP, read our existing tasks and docs in "${projectContext.name}" (project_id="${projectContext.id}"), then propose a task breakdown for [describe feature] into Agent Drafts for human review.`,
        },
        {
          id: 'p-sec',
          title: '3. Run an SSDLC security review',
          prompt: `Use Synko MCP prompt security_review_context for task ${projectContext.key}-1. Check AuthZ, tenant isolation, input validation, and linked spec approval status.`,
        },
      ]
    : [
        {
          id: 'w-list',
          title: '1. Discover accessible projects',
          prompt: `Using Synko MCP, call list_projects and summarize my active projects, open task counts, and which one needs attention first.`,
        },
        {
          id: 'w-plan',
          title: '2. Plan a feature safely via Agent Drafts',
          prompt: `Using Synko MCP, inspect my project specs and open tasks, then propose structured tasks with dependencies into Agent Drafts for human sign-off.`,
        },
        {
          id: 'w-sec',
          title: '3. Audit task security & code review context',
          prompt: `Using Synko MCP, call get_task_context on my current task key and run an SSDLC security check against our architecture specs and linked PRs.`,
        },
      ];

  const handleCreateToken = async (e: FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setSubmitting(true);
    try {
      const days = expiryDays === 'never' ? undefined : Number.parseInt(expiryDays, 10);
      const expiresAt =
        days && Number.isFinite(days) ? Date.now() + days * 24 * 60 * 60 * 1000 : undefined;

      const targetProjectIds = projectContext
        ? [projectContext.id]
        : selectedProjectId !== 'all'
          ? [selectedProjectId as Id<'projects'>]
          : undefined;

      const fallbackName = projectContext
        ? `${projectContext.key} ${scopePresets.find((p) => p.id === activePresetId)?.label ?? 'MCP'} Key`
        : `${scopePresets.find((p) => p.id === activePresetId)?.label ?? 'MCP'} Key`;

      const finalName = tokenName.trim() || fallbackName;
      const res = await createToken({
        organizationId,
        name: finalName,
        scopes: selectedScopes,
        ...(targetProjectIds ? { projectIds: targetProjectIds } : {}),
        ...(expiresAt !== undefined ? { expiresAt } : {}),
      });
      setCreatedSecret(res.token);
      setCreatedTokenName(res.name);
      setTokenName('');
      setModalOpen(false);
      setTestResult({ status: 'idle', message: '' });
    } catch (err) {
      setCreateError(formatConvexError(err, 'Failed to create token.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleTestConnection = async () => {
    const tokenToTest = (createdSecret ?? manualTestToken).trim();
    const start = performance.now();
    setTestResult({ status: 'testing', message: 'Testing connection…' });

    try {
      if (!tokenToTest) {
        // No token supplied — test public /health reachability
        const res = await fetch(healthEndpoint, { method: 'GET' });
        const latencyMs = Math.round(performance.now() - start);
        if (!res.ok) {
          setTestResult({
            status: 'error',
            latencyMs,
            message: `Endpoint returned HTTP ${res.status}.`,
          });
          return;
        }
        setTestResult({
          status: 'ok',
          latencyMs,
          message: `Endpoint reachable (${latencyMs}ms). Generate or paste a token to test authenticated MCP calls.`,
        });
        return;
      }

      // Full authenticated Streamable HTTP JSON-RPC check (initialize + tools/list)
      const initRes = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          authorization: `Bearer ${tokenToTest}`,
          'mcp-protocol-version': '2025-03-26',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'initialize',
          params: {
            protocolVersion: '2025-03-26',
            capabilities: {},
            clientInfo: { name: 'synko-dashboard-tester', version: '1.0.0' },
          },
        }),
      });

      const latencyMs = Math.round(performance.now() - start);
      if (!initRes.ok) {
        let errText = `HTTP ${initRes.status}`;
        try {
          const body = (await initRes.json()) as { error?: { message?: string } };
          if (body.error?.message) errText = `${errText} — ${body.error.message}`;
        } catch {
          // ignore
        }
        setTestResult({
          status: 'error',
          latencyMs,
          message: `Authentication failed: ${errText}`,
        });
        return;
      }

      const toolsRes = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          authorization: `Bearer ${tokenToTest}`,
          'mcp-protocol-version': '2025-03-26',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          method: 'tools/list',
        }),
      });
      const toolsJson = (await toolsRes.json()) as {
        result?: { tools?: unknown[] };
      };
      const discoveredTools = toolsJson.result?.tools?.length ?? toolCount;

      setTestResult({
        status: 'ok',
        latencyMs,
        message: `Connected & authenticated (${latencyMs}ms)`,
        details: `${discoveredTools} tools · ${resourceCount} resources · ${promptCount} prompts ready`,
      });
    } catch (err) {
      const latencyMs = Math.round(performance.now() - start);
      const msg = err instanceof Error ? err.message : 'Network error';
      setTestResult({
        status: 'error',
        latencyMs,
        message: `Could not reach ${endpoint}: ${msg}`,
      });
    }
  };

  // Close Create Token modal on Escape
  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setModalOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen]);

  const activeTokens = (tokens ?? []).filter(
    (t) => t.revokedAt === null && (!t.expiresAt || t.expiresAt > Date.now()),
  );
  const showSetupGuide =
    setupExpandedOverride !== null
      ? setupExpandedOverride
      : Boolean(createdSecret) || activeTokens.length === 0;

  return (
    <Box p={embedded ? '0' : '28px'} maxW={embedded ? '100%' : '1060px'}>
      {/* Header */}
      <Flex justify="space-between" align="flex-start" gap="14px" wrap="wrap" mb="18px">
        <Box>
          <HStack gap="8px" mb="3px">
            <PlugsConnected size={18} color="var(--chakra-colors-agent-tint)" />
            <Text fontSize={embedded ? '16px' : '22px'} fontWeight="600" letterSpacing="-0.02em">
              {projectContext ? `Connect AI Agent to ${projectContext.name}` : 'MCP Connections'}
            </Text>
            {projectContext ? (
              <HStack
                gap="4px"
                px="7px"
                py="1px"
                borderRadius="full"
                bg="agent.subtle"
                border="1px solid"
                borderColor="agent.border"
                color="agent.tint"
                fontFamily="mono"
                fontSize="10.5px"
              >
                <LockSimple size={10} />
                <Text>PROJECT-LOCKED: {projectContext.key}</Text>
              </HStack>
            ) : null}
          </HStack>
          <Text fontSize="13.5px" color="fg.secondary" maxW="720px">
            {projectContext
              ? `Give Cursor, Claude Code, VS Code, or Claude Desktop scoped access strictly to ${projectContext.name} (${projectContext.key}) — your other projects stay completely isolated.`
              : 'Connect external AI coding tools to Synko using scoped, revocable Bearer keys. For least privilege, configure project-locked keys inside each project’s Settings.'}
          </Text>
        </Box>
        <Button
          size="sm"
          bg="accent.solid"
          color="#FFFFFF"
          _hover={{ bg: 'accent.hover' }}
          onClick={() => {
            setCreateError(null);
            setSelectedScopes(defaultScopes);
            setSelectedProjectId(projectContext?.id ?? 'all');
            setModalOpen(true);
          }}
        >
          <Plus size={14} />
          {projectContext ? `New ${projectContext.key} Key` : 'Create Token'}
        </Button>
      </Flex>

      {/* One-Time Raw Token Reveal Banner */}
      {createdSecret ? (
        <Box
          mb="18px"
          p="14px"
          bg="agent.subtle"
          border="1px solid"
          borderColor="agent.border"
          borderRadius="md"
        >
          <Flex justify="space-between" align="center" gap="8px" wrap="wrap" mb="6px">
            <HStack gap="7px">
              <Key size={14} color="var(--chakra-colors-agent-tint)" />
              <Text fontSize="12.5px" fontWeight="600" color="agent.tint">
                {createdTokenName ? `“${createdTokenName}” created — ` : ''}Copy now (shown once).
                Your config snippets below are already pre-filled!
              </Text>
            </HStack>
            <Button
              size="xs"
              variant="ghost"
              color="fg.secondary"
              onClick={() => {
                setCreatedSecret(null);
                setCreatedTokenName(null);
              }}
            >
              I copied it — hide secret
            </Button>
          </Flex>
          <HStack gap="8px">
            <Input
              readOnly
              fontFamily="mono"
              fontSize="12px"
              value={createdSecret}
              bg="bg.input"
            />
            <Button
              size="sm"
              variant="outline"
              onClick={() => copyText('secret', createdSecret)}
            >
              {copiedId === 'secret' ? <Check size={14} /> : <Copy size={14} />}
              {copiedId === 'secret' ? 'Copied' : 'Copy Token'}
            </Button>
          </HStack>
        </Box>
      ) : null}

      {/* Guided 3-Step Setup Card (auto-collapses once active keys exist, expandable anytime) */}
      <Box
        mb="20px"
        p="16px"
        bg="bg.surface"
        border="1px solid"
        borderColor="border.subtle"
        borderRadius="md"
      >
        <Flex
          justify="space-between"
          align="center"
          gap="10px"
          wrap="wrap"
          mb={showSetupGuide ? '14px' : '0'}
        >
          <HStack gap="8px">
            <Box>
              <Text fontSize="13.5px" fontWeight="600" color="fg.default">
                Setup Guide &amp; Connection Tester
              </Text>
              <Text fontFamily="mono" fontSize="11px" color="fg.muted" mt="1px">
                Streamable HTTP · {toolCount} Tools · {resourceCount} Resources · {promptCount}{' '}
                Prompts
              </Text>
            </Box>
          </HStack>
          <HStack gap="6px" wrap="wrap">
            <Input
              readOnly
              h="28px"
              w={{ base: '200px', md: '280px' }}
              fontFamily="mono"
              fontSize="11.5px"
              value={endpoint}
            />
            <Button
              size="xs"
              h="28px"
              variant="outline"
              onClick={() => copyText('endpoint', endpoint)}
            >
              {copiedId === 'endpoint' ? <Check size={12} /> : <Copy size={12} />}
              {copiedId === 'endpoint' ? 'Copied' : 'URL'}
            </Button>
            <Button
              size="xs"
              h="28px"
              variant="ghost"
              onClick={() => setSetupExpandedOverride(!showSetupGuide)}
            >
              {showSetupGuide ? <CaretDown size={13} /> : <CaretRight size={13} />}
              {showSetupGuide ? 'Hide Guide' : 'Show Setup'}
            </Button>
          </HStack>
        </Flex>

        {showSetupGuide ? (
        <VStack align="stretch" gap="14px">
          {/* Step 1 */}
          <Flex
            p="12px"
            borderRadius="md"
            bg="bg.canvas"
            border="1px solid"
            borderColor="border.subtle"
            justify="space-between"
            align="center"
            gap="12px"
            wrap="wrap"
          >
            <HStack gap="10px" minW="0">
              <Flex
                w="22px"
                h="22px"
                borderRadius="full"
                bg={createdSecret || activeTokens.length > 0 ? 'success.bg' : 'accent.subtle'}
                color={
                  createdSecret || activeTokens.length > 0 ? 'success.fg' : 'accent.solid'
                }
                align="center"
                justify="center"
                fontFamily="mono"
                fontSize="11px"
                fontWeight="700"
                flexShrink={0}
              >
                {createdSecret || activeTokens.length > 0 ? <Check size={12} weight="bold" /> : '1'}
              </Flex>
              <Box>
                <Text fontSize="13px" fontWeight="600">
                  Generate a scoped Bearer token
                </Text>
                <Text fontSize="12px" color="fg.muted">
                  Start with{' '}
                  <Text as="span" color="fg.default" fontWeight="500">
                    Draft Agent
                  </Text>{' '}
                  so your AI proposes tasks safely into Agent Drafts.
                </Text>
              </Box>
            </HStack>
            <Text fontFamily="mono" fontSize="11px" color="fg.muted">
              {createdSecret
                ? 'Token ready below'
                : activeTokens.length > 0
                  ? `${activeTokens.length} active`
                  : 'Click “New Key” above'}
            </Text>
          </Flex>

          {/* Step 2 */}
          <Box
            p="12px"
            borderRadius="md"
            bg="bg.canvas"
            border="1px solid"
            borderColor="border.subtle"
          >
            <Flex justify="space-between" align="center" gap="10px" wrap="wrap" mb="10px">
              <HStack gap="10px">
                <Flex
                  w="22px"
                  h="22px"
                  borderRadius="full"
                  bg="accent.subtle"
                  color="accent.solid"
                  align="center"
                  justify="center"
                  fontFamily="mono"
                  fontSize="11px"
                  fontWeight="700"
                  flexShrink={0}
                >
                  2
                </Flex>
                <Box>
                  <HStack gap="7px">
                    <Text fontSize="13px" fontWeight="600">
                      Paste config into your AI tool
                    </Text>
                    {createdSecret ? (
                      <Text
                        fontFamily="mono"
                        fontSize="10px"
                        fontWeight="600"
                        px="6px"
                        py="1px"
                        borderRadius="full"
                        bg="success.bg"
                        color="success.fg"
                        border="1px solid"
                        borderColor="success.border"
                      >
                        TOKEN PRE-FILLED
                      </Text>
                    ) : null}
                  </HStack>
                  <Text fontSize="11.5px" color="fg.muted">
                    {CLIENT_META[clientTab].hint}
                  </Text>
                </Box>
              </HStack>

              <Button
                size="xs"
                h="26px"
                bg="accent.solid"
                color="#FFFFFF"
                _hover={{ bg: 'accent.hover' }}
                onClick={() => copyText('snippet', snippets[clientTab])}
              >
                {copiedId === 'snippet' ? <Check size={12} /> : <Copy size={12} />}
                {copiedId === 'snippet'
                  ? 'Copied!'
                  : CLIENT_META[clientTab].isCommand
                    ? 'Copy Command'
                    : 'Copy Config'}
              </Button>
            </Flex>

            <HStack gap="4px" wrap="wrap" mb="8px">
              {(Object.keys(CLIENT_META) as ClientTab[]).map((tab) => (
                <Button
                  key={tab}
                  size="xs"
                  h="25px"
                  px="9px"
                  variant="ghost"
                  fontWeight={clientTab === tab ? '600' : '500'}
                  bg={clientTab === tab ? 'bg.surface.active' : 'bg.surface'}
                  color={clientTab === tab ? 'fg.default' : 'fg.secondary'}
                  border="1px solid"
                  borderColor={clientTab === tab ? 'border.strong' : 'border.subtle'}
                  onClick={() => setClientTab(tab)}
                >
                  {CLIENT_META[tab].label}
                </Button>
              ))}
            </HStack>

            <Box
              as="pre"
              p="11px"
              bg="bg.input"
              border="1px solid"
              borderColor="border.subtle"
              borderRadius="sm"
              fontFamily="mono"
              fontSize="11.5px"
              lineHeight="18px"
              color="fg.secondary"
              overflowX="auto"
              whiteSpace="pre-wrap"
              wordBreak="break-all"
            >
              {snippets[clientTab]}
            </Box>
          </Box>

          {/* Step 3: Live Test Connection + Starter Prompts */}
          <Box
            p="12px"
            borderRadius="md"
            bg="bg.canvas"
            border="1px solid"
            borderColor="border.subtle"
          >
            <Flex justify="space-between" align="flex-start" gap="10px" wrap="wrap" mb="10px">
              <HStack gap="10px">
                <Flex
                  w="22px"
                  h="22px"
                  borderRadius="full"
                  bg={testResult.status === 'ok' ? 'success.bg' : 'accent.subtle'}
                  color={testResult.status === 'ok' ? 'success.fg' : 'accent.solid'}
                  align="center"
                  justify="center"
                  fontFamily="mono"
                  fontSize="11px"
                  fontWeight="700"
                  flexShrink={0}
                >
                  {testResult.status === 'ok' ? <Check size={12} weight="bold" /> : '3'}
                </Flex>
                <Box>
                  <Text fontSize="13px" fontWeight="600">
                    Test connection & try your first prompt
                  </Text>
                  <Text fontSize="11.5px" color="fg.muted">
                    Verify your endpoint live, then paste any starter prompt into your IDE chat.
                  </Text>
                </Box>
              </HStack>

              <HStack gap="6px" wrap="wrap">
                {!createdSecret ? (
                  <Input
                    h="28px"
                    w="190px"
                    type="password"
                    fontFamily="mono"
                    fontSize="11.5px"
                    placeholder="Optional: paste sy_live_…"
                    value={manualTestToken}
                    onChange={(e) => setManualTestToken(e.target.value)}
                  />
                ) : null}
                <Button
                  size="xs"
                  h="28px"
                  variant="outline"
                  disabled={testResult.status === 'testing'}
                  onClick={() => void handleTestConnection()}
                >
                  <TerminalWindow size={13} />
                  {testResult.status === 'testing' ? 'Testing…' : 'Test Connection'}
                </Button>
              </HStack>
            </Flex>

            {testResult.status !== 'idle' ? (
              <Flex
                mb="10px"
                px="10px"
                py="7px"
                borderRadius="sm"
                bg={
                  testResult.status === 'ok'
                    ? 'success.bg'
                    : testResult.status === 'error'
                      ? 'danger.bg'
                      : 'bg.input'
                }
                border="1px solid"
                borderColor={
                  testResult.status === 'ok'
                    ? 'success.border'
                    : testResult.status === 'error'
                      ? 'danger.border'
                      : 'border.subtle'
                }
                align="center"
                justify="space-between"
                gap="8px"
                wrap="wrap"
              >
                <HStack gap="7px">
                  {testResult.status === 'ok' ? (
                    <CheckCircle size={14} color="var(--chakra-colors-success-fg)" />
                  ) : testResult.status === 'error' ? (
                    <Warning size={14} color="var(--chakra-colors-danger-fg)" />
                  ) : null}
                  <Text
                    fontSize="12px"
                    fontWeight="500"
                    color={
                      testResult.status === 'ok'
                        ? 'success.fg'
                        : testResult.status === 'error'
                          ? 'danger.fg'
                          : 'fg.secondary'
                    }
                  >
                    {testResult.message}
                  </Text>
                </HStack>
                {testResult.details ? (
                  <Text fontFamily="mono" fontSize="11px" color="fg.secondary">
                    {testResult.details}
                  </Text>
                ) : null}
              </Flex>
            ) : null}

            <SimpleGrid columns={{ base: 1, md: 3 }} gap="8px">
              {starterPrompts.map((sp) => (
                <Flex
                  key={sp.id}
                  direction="column"
                  justify="space-between"
                  p="10px"
                  borderRadius="sm"
                  bg="bg.surface"
                  border="1px solid"
                  borderColor="border.subtle"
                  gap="8px"
                >
                  <Box>
                    <Text fontSize="12px" fontWeight="600" color="fg.default" mb="3px">
                      {sp.title}
                    </Text>
                    <Text fontSize="11.5px" color="fg.muted" lineHeight="16px">
                      “{sp.prompt}”
                    </Text>
                  </Box>
                  <Button
                    size="xs"
                    h="24px"
                    variant="outline"
                    alignSelf="flex-start"
                    onClick={() => copyText(sp.id, sp.prompt)}
                  >
                    {copiedId === sp.id ? <Check size={11} /> : <Copy size={11} />}
                    {copiedId === sp.id ? 'Copied Prompt' : 'Copy Prompt'}
                  </Button>
                </Flex>
              ))}
            </SimpleGrid>
          </Box>
        </VStack>
        ) : null}
      </Box>

      {/* Collapsible Capability Reference ("What can my AI do?") */}
      <Box
        mb="20px"
        bg="bg.surface"
        border="1px solid"
        borderColor="border.subtle"
        borderRadius="md"
        overflow="hidden"
      >
        <chakra.button
          type="button"
          w="100%"
          px="14px"
          py="10px"
          display="flex"
          alignItems="center"
          justifyContent="space-between"
          cursor="pointer"
          bg="transparent"
          _hover={{ bg: 'bg.surface.hover' }}
          onClick={() => setShowCapabilities((v) => !v)}
        >
          <HStack gap="8px">
            <ShieldCheck size={15} color="var(--chakra-colors-agent-tint)" />
            <Text fontSize="13px" fontWeight="600" color="fg.default">
              What can my AI agent do? (Capabilities & SSDLC Guardrails)
            </Text>
          </HStack>
          <HStack gap="5px" color="fg.muted" fontSize="11.5px">
            <Text>{showCapabilities ? 'Hide' : 'Show guide'}</Text>
            {showCapabilities ? <CaretDown size={13} /> : <CaretRight size={13} />}
          </HStack>
        </chakra.button>

        {showCapabilities ? (
          <Box p="14px" borderTop="1px solid" borderColor="border.subtle">
            <SimpleGrid columns={{ base: 1, md: 2 }} gap="10px">
              {CAPABILITY_GROUPS.map((grp) => (
                <Box
                  key={grp.title}
                  p="11px"
                  borderRadius="sm"
                  bg="bg.canvas"
                  border="1px solid"
                  borderColor="border.subtle"
                >
                  <Flex justify="space-between" align="center" gap="6px" mb="6px" wrap="wrap">
                    <Text fontSize="12.5px" fontWeight="600" color="fg.default">
                      {grp.title}
                    </Text>
                    <Text fontFamily="mono" fontSize="10px" color="fg.muted">
                      {grp.scopes}
                    </Text>
                  </Flex>
                  <VStack align="stretch" gap="4px">
                    {grp.items.map((item) => (
                      <Text key={item} fontSize="11.5px" color="fg.secondary" lineHeight="16px">
                        • {item}
                      </Text>
                    ))}
                  </VStack>
                </Box>
              ))}
            </SimpleGrid>
          </Box>
        ) : null}
      </Box>

      {/* Scoped API Tokens Table */}
      <Box mb="20px">
        <Flex justify="space-between" align="center" mb="8px">
          <Text fontSize="13px" fontWeight="600">
            {projectContext ? `${projectContext.key} Project Tokens` : 'All Workspace MCP Tokens'}
          </Text>
          <Text fontFamily="mono" fontSize="11px" color="fg.muted">
            {tokens ? `${activeTokens.length} active` : 'Loading…'}
          </Text>
        </Flex>

        <VStack
          align="stretch"
          bg="bg.surface"
          border="1px solid"
          borderColor="border.subtle"
          borderRadius="md"
          gap="0"
        >
          {!tokens || tokens.length === 0 ? (
            <Box px="14px" py="18px">
              <Text fontSize="12.5px" color="fg.muted">
                {projectContext
                  ? `No MCP tokens scoped to ${projectContext.name} yet. Click “New ${projectContext.key} Key” above to generate one.`
                  : 'No MCP tokens issued yet. Click Create Token to connect an external AI client.'}
              </Text>
            </Box>
          ) : (
            tokens.map((tok, idx, arr) => {
              const isRevoked = tok.revokedAt !== null;
              const expiry = formatExpiry(tok.expiresAt);
              const recentlyUsed =
                !isRevoked &&
                !expiry.expired &&
                tok.lastUsedAt !== null &&
                Date.now() - tok.lastUsedAt < 15 * 60 * 1000;

              return (
                <Flex
                  key={tok.id}
                  px="12px"
                  py="10px"
                  align="center"
                  justify="space-between"
                  gap="12px"
                  wrap="wrap"
                  opacity={isRevoked || expiry.expired ? 0.55 : 1}
                  borderBottom={idx < arr.length - 1 ? '1px solid' : 'none'}
                  borderColor="border.subtle"
                >
                  <Box minW="0" flex="1">
                    <HStack gap="7px" mb="4px" wrap="wrap">
                      <Key
                        size={13}
                        color={isRevoked || expiry.expired ? '#63656F' : '#14B8A6'}
                      />
                      <Text fontWeight="600" fontSize="13px">
                        {tok.name}
                      </Text>
                      <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                        {tok.tokenPrefix}…
                      </Text>

                      {/* Scope Target Badge: Project-Locked vs All Projects */}
                      {tok.projects && tok.projects.length > 0 ? (
                        tok.projects.map((p) => (
                          <Text
                            key={p.id}
                            fontFamily="mono"
                            fontSize="10px"
                            fontWeight="600"
                            px="6px"
                            py="1px"
                            borderRadius="xs"
                            bg="agent.subtle"
                            border="1px solid"
                            borderColor="agent.border"
                            color="agent.tint"
                          >
                            PROJECT: {p.key}
                          </Text>
                        ))
                      ) : (
                        <Text
                          fontFamily="mono"
                          fontSize="10px"
                          px="6px"
                          py="1px"
                          borderRadius="xs"
                          bg="bg.input"
                          border="1px solid"
                          borderColor="border.default"
                          color="fg.secondary"
                        >
                          ALL WORKSPACE PROJECTS
                        </Text>
                      )}

                      {recentlyUsed ? (
                        <Text
                          fontFamily="mono"
                          fontSize="10px"
                          fontWeight="600"
                          px="6px"
                          py="1px"
                          borderRadius="full"
                          bg="success.bg"
                          color="success.fg"
                        >
                          CONNECTED
                        </Text>
                      ) : null}

                      {isRevoked ? (
                        <Text fontFamily="mono" fontSize="10.5px" color="danger.fg">
                          REVOKED
                        </Text>
                      ) : expiry.expired ? (
                        <Text fontFamily="mono" fontSize="10.5px" color="danger.fg">
                          EXPIRED
                        </Text>
                      ) : null}
                    </HStack>

                    <HStack gap="5px" wrap="wrap">
                      {tok.scopes.map((sc) => (
                        <Text
                          key={sc}
                          px="5px"
                          py="1px"
                          borderRadius="xs"
                          bg="bg.input"
                          border="1px solid"
                          borderColor="border.subtle"
                          fontFamily="mono"
                          fontSize="10px"
                          color="fg.secondary"
                        >
                          {sc}
                        </Text>
                      ))}
                    </HStack>
                  </Box>

                  <HStack gap="12px" flexShrink={0}>
                    <VStack align="flex-end" gap="1px">
                      <Text fontFamily="mono" fontSize="11px" color="fg.secondary">
                        {tok.lastUsedAt
                          ? `used ${formatRelativeTime(tok.lastUsedAt)}`
                          : 'never used'}
                      </Text>
                      <Text
                        fontFamily="mono"
                        fontSize="10.5px"
                        color={expiry.expired ? 'danger.fg' : 'fg.muted'}
                      >
                        {expiry.text}
                        {tok.owner ? ` · ${tok.owner.displayName}` : ''}
                      </Text>
                    </VStack>
                    {!isRevoked ? (
                      <Button
                        size="xs"
                        variant="ghost"
                        color="danger.fg"
                        _hover={{ bg: 'danger.bg' }}
                        onClick={() => setRevokeTarget({ id: tok.id, name: tok.name })}
                      >
                        <Trash size={13} />
                        Revoke
                      </Button>
                    ) : null}
                  </HStack>
                </Flex>
              );
            })
          )}
        </VStack>
      </Box>

      {/* Recent Agent Activity */}
      <Box>
        <Text fontSize="13px" fontWeight="600" mb="8px">
          {projectContext ? `Recent Agent Operations in ${projectContext.key}` : 'Recent Agent Operations'}
        </Text>
        <VStack
          align="stretch"
          bg="bg.surface"
          border="1px solid"
          borderColor="border.subtle"
          borderRadius="md"
          gap="0"
        >
          {!agentActivity || agentActivity.length === 0 ? (
            <Box px="14px" py="16px">
              <Text fontSize="12px" color="fg.muted">
                No agent mutations recorded yet. Once connected, every AI read/write shows up here live.
              </Text>
            </Box>
          ) : (
            agentActivity.map((ev, idx, arr) => {
              const summaryLine = formatActivitySummary(ev.action, ev.metadata);
              return (
                <Flex
                  key={ev.id}
                  h="38px"
                  px="12px"
                  align="center"
                  justify="space-between"
                  gap="10px"
                  borderBottom={idx < arr.length - 1 ? '1px solid' : 'none'}
                  borderColor="border.subtle"
                >
                  <HStack gap="8px" minW="0">
                    <ActorBadge actorType="agent" label={ev.mcpToken?.name ?? 'MCP Agent'} />
                    <Text fontSize="12.5px" color="fg.secondary" truncate>
                      {summaryLine.text}
                    </Text>
                    {summaryLine.taskKey ? (
                      <Text
                        fontFamily="mono"
                        fontSize="11px"
                        px="5px"
                        py="1px"
                        borderRadius="xs"
                        bg="bg.canvas"
                        border="1px solid"
                        borderColor="border.subtle"
                      >
                        {summaryLine.taskKey}
                      </Text>
                    ) : null}
                  </HStack>
                  <Text fontFamily="mono" fontSize="11px" color="fg.muted" flexShrink={0}>
                    {formatRelativeTime(ev.createdAt)}
                  </Text>
                </Flex>
              );
            })
          )}
        </VStack>
      </Box>

      {/* Create Token Modal */}
      {modalOpen ? (
        <Flex
          position="fixed"
          inset="0"
          zIndex="90"
          bg="rgba(0, 0, 0, 0.60)"
          align="center"
          justify="center"
          p="20px"
          onClick={() => setModalOpen(false)}
        >
          <Box
            w="100%"
            maxW="540px"
            maxH="88vh"
            overflowY="auto"
            bg="bg.surface"
            border="1px solid"
            borderColor="border.default"
            borderRadius="lg"
            boxShadow="popover"
            p="20px"
            onClick={(e) => e.stopPropagation()}
          >
            <Text fontSize="15px" fontWeight="600" mb="4px">
              {projectContext
                ? `Create MCP Token for ${projectContext.name}`
                : 'Create Scoped MCP Token'}
            </Text>
            <Text fontSize="12.5px" color="fg.secondary" mb="14px">
              {projectContext
                ? `This token is locked strictly to ${projectContext.key}. Effective permissions are intersected with your live project role.`
                : 'Effective agent permissions are always the intersection of your live role, token scopes, and optional project allowlist.'}
            </Text>

            <form onSubmit={(e) => void handleCreateToken(e)}>
              <VStack align="stretch" gap="14px">
                <Box>
                  <Text fontSize="11.5px" fontWeight="500" color="fg.secondary" mb="4px">
                    Token Name
                  </Text>
                  <Input
                    autoFocus
                    placeholder={
                      projectContext
                        ? `e.g. Cursor — ${projectContext.key}`
                        : 'e.g. Cursor Local Agent'
                    }
                    value={tokenName}
                    onChange={(e) => setTokenName(e.target.value)}
                  />
                </Box>

                {/* Role-Safe Presets */}
                <Box>
                  <Text fontSize="11.5px" fontWeight="500" color="fg.secondary" mb="6px">
                    Permission Preset
                  </Text>
                  <SimpleGrid columns={{ base: 1, sm: 2 }} gap="8px">
                    {scopePresets.map((preset) => {
                      const active = activePresetId === preset.id;
                      return (
                        <chakra.button
                          key={preset.id}
                          type="button"
                          textAlign="left"
                          p="10px"
                          borderRadius="md"
                          bg={active ? 'accent.subtle' : 'bg.input'}
                          border="1px solid"
                          borderColor={active ? 'accent.border' : 'border.subtle'}
                          cursor="pointer"
                          onClick={() => setSelectedScopes([...preset.scopes])}
                        >
                          <HStack justify="space-between" gap="4px" mb="2px">
                            <Text
                              fontSize="12.5px"
                              fontWeight="600"
                              color={active ? 'accent.solid' : 'fg.default'}
                            >
                              {preset.label}
                            </Text>
                            {preset.badge ? (
                              <Text
                                fontFamily="mono"
                                fontSize="9.5px"
                                px="5px"
                                py="1px"
                                borderRadius="full"
                                bg="agent.subtle"
                                color="agent.tint"
                              >
                                {preset.badge}
                              </Text>
                            ) : null}
                          </HStack>
                          <Text fontSize="11px" color="fg.muted" lineHeight="15px">
                            {preset.description}
                          </Text>
                        </chakra.button>
                      );
                    })}
                  </SimpleGrid>
                </Box>

                {/* Fine-grained Scope Chips */}
                <Box>
                  <Text fontSize="11.5px" fontWeight="500" color="fg.secondary" mb="6px">
                    Scopes ({selectedScopes.length} selected)
                  </Text>
                  <Flex wrap="wrap" gap="6px">
                    {allowedScopes.map((sc) => {
                      const checked = selectedScopes.includes(sc);
                      return (
                        <Button
                          key={sc}
                          type="button"
                          size="xs"
                          h="24px"
                          px="8px"
                          fontFamily="mono"
                          fontSize="11px"
                          bg={checked ? 'accent.subtle' : 'bg.input'}
                          color={checked ? 'accent.solid' : 'fg.secondary'}
                          border="1px solid"
                          borderColor={checked ? 'accent.border' : 'border.subtle'}
                          onClick={() => {
                            setSelectedScopes((cur) =>
                              cur.includes(sc) ? cur.filter((x) => x !== sc) : [...cur, sc],
                            );
                          }}
                        >
                          {sc}
                        </Button>
                      );
                    })}
                  </Flex>
                </Box>

                <SimpleGrid columns={{ base: 1, sm: 2 }} gap="10px">
                  {!projectContext ? (
                    <Box>
                      <Text fontSize="11.5px" fontWeight="500" color="fg.secondary" mb="4px">
                        Project Scope
                      </Text>
                      <select
                        value={selectedProjectId}
                        onChange={(e) => setSelectedProjectId(e.target.value)}
                        style={{ ...nativeSelectStyle, height: '34px', fontSize: '12.5px' }}
                      >
                        <option value="all">All workspace projects</option>
                        {(projects ?? []).map((p) => (
                          <option key={p.id} value={p.id}>
                            Only {p.key} — {p.name}
                          </option>
                        ))}
                      </select>
                    </Box>
                  ) : (
                    <Box>
                      <Text fontSize="11.5px" fontWeight="500" color="fg.secondary" mb="4px">
                        Project Scope
                      </Text>
                      <Flex
                        h="34px"
                        px="10px"
                        align="center"
                        gap="6px"
                        borderRadius="md"
                        bg="bg.input"
                        border="1px solid"
                        borderColor="border.subtle"
                        fontFamily="mono"
                        fontSize="12px"
                        color="agent.tint"
                      >
                        <LockSimple size={12} />
                        <Text truncate>
                          Locked to {projectContext.key} ({projectContext.name})
                        </Text>
                      </Flex>
                    </Box>
                  )}

                  <Box>
                    <Text fontSize="11.5px" fontWeight="500" color="fg.secondary" mb="4px">
                      Expiration
                    </Text>
                    <select
                      value={expiryDays}
                      onChange={(e) => setExpiryDays(e.target.value)}
                      style={{ ...nativeSelectStyle, height: '34px', fontSize: '12.5px' }}
                    >
                      <option value="7">7 days</option>
                      <option value="30">30 days</option>
                      <option value="90">90 days (recommended)</option>
                      <option value="365">1 year</option>
                      <option value="never">No expiration</option>
                    </select>
                  </Box>
                </SimpleGrid>

                {createError ? (
                  <Text fontSize="12px" color="danger.fg">
                    {createError}
                  </Text>
                ) : null}

                <Flex justify="flex-end" gap="8px" pt="4px">
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setModalOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    bg="accent.solid"
                    color="#FFFFFF"
                    _hover={{ bg: 'accent.hover' }}
                    disabled={submitting || selectedScopes.length === 0}
                  >
                    {submitting ? 'Generating…' : 'Generate Token'}
                  </Button>
                </Flex>
              </VStack>
            </form>
          </Box>
        </Flex>
      ) : null}
      <ConfirmDialog
        open={Boolean(revokeTarget)}
        title={`Revoke “${revokeTarget?.name ?? ''}”?`}
        description="Any AI client using this Bearer key will immediately receive 401 Unauthorized on its next request."
        confirmLabel="Revoke Token"
        tone="danger"
        busy={revoking}
        onCancel={() => setRevokeTarget(null)}
        onConfirm={async () => {
          if (!revokeTarget) return;
          setRevoking(true);
          try {
            await revokeToken({ organizationId, tokenId: revokeTarget.id });
            toast.success('MCP token revoked');
            setRevokeTarget(null);
          } catch (err) {
            toast.error('Revoke failed', formatConvexError(err, 'Could not revoke token.'));
          } finally {
            setRevoking(false);
          }
        }}
      />
    </Box>
  );
}
