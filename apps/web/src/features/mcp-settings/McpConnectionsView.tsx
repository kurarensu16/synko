import { Box, Button, Flex, HStack, Input, Text, VStack } from '@chakra-ui/react';
import { Check, Copy, Key, Plus, Trash } from '@phosphor-icons/react';
import {
  SECURITY_LIMITS,
  getAllowedScopesForRole,
  type McpTokenScope,
  type OrgRole,
} from '@synko/shared';
import { useMutation, useQuery } from 'convex/react';
import { useState, type FormEvent } from 'react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { ActorBadge } from '../../components/ActorBadge';
import { formatConvexError, formatRelativeTime, nativeSelectStyle } from '../../lib/format';

interface McpConnectionsViewProps {
  organizationId: Id<'organizations'>;
  role: OrgRole;
}

export function McpConnectionsView({ organizationId, role }: McpConnectionsViewProps) {
  const info = useQuery(api.api.mcpTokens.getConnectionInfo, { organizationId });
  const tokens = useQuery(api.api.mcpTokens.list, { organizationId });
  const projects = useQuery(api.api.projects.list, { organizationId });
  const agentActivity = useQuery(api.api.activity.listWorkspace, {
    organizationId,
    actorType: 'agent',
    limit: 12,
  });

  const createToken = useMutation(api.api.mcpTokens.create);
  const revokeToken = useMutation(api.api.mcpTokens.revoke);

  const [snippetTab, setSnippetTab] = useState<'cursor' | 'claude' | 'vscode' | 'stdio'>('cursor');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Create Token modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [tokenName, setTokenName] = useState('');
  const allowedScopes = getAllowedScopesForRole(role);

  const scopePresets: Array<{
    id: 'readonly' | 'draft' | 'coding' | 'admin';
    label: string;
    description: string;
    scopes: McpTokenScope[];
  }> = [
    {
      id: 'readonly',
      label: 'Read-Only Analyst',
      description: 'Inspect projects, tasks, specs, and PRs. Zero write access.',
      scopes: allowedScopes.filter((s) => s.endsWith(':read')),
    },
    ...(allowedScopes.includes('tasks:draft')
      ? [
          {
            id: 'draft' as const,
            label: 'Draft Agent (Safest Write Mode)',
            description:
              'Read all + propose tasks into Agent Drafts for human approval. Cannot edit live board.',
            scopes: allowedScopes.filter((s) => s.endsWith(':read') || s === 'tasks:draft'),
          },
        ]
      : []),
    {
      id: 'coding',
      label: 'Coding Agent',
      description: 'Read all + create/update tasks, comments, spec links, docs, and PR links.',
      scopes: allowedScopes.filter((s) => s !== 'projects:write' && s !== 'tasks:draft'),
    },
    {
      id: 'admin',
      label: 'Workspace Admin',
      description: 'All scopes permitted by your workspace role (including project creation).',
      scopes: [...allowedScopes],
    },
  ];

  const [selectedScopes, setSelectedScopes] = useState<McpTokenScope[]>(
    allowedScopes.filter((s) => s !== 'projects:write' && s !== 'tasks:draft'),
  );

  const activePresetId =
    scopePresets.find(
      (p) =>
        p.scopes.length === selectedScopes.length &&
        p.scopes.every((s) => selectedScopes.includes(s)),
    )?.id ?? 'custom';
  const [expiryDays, setExpiryDays] = useState<string>(
    String(SECURITY_LIMITS.DEFAULT_MCP_TOKEN_EXPIRY_DAYS),
  );
  const [selectedProjectId, setSelectedProjectId] = useState<string>('all');
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const endpoint = info?.endpoint ?? 'https://<deployment>.convex.site/mcp';

  const copyText = (id: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const snippets: Record<typeof snippetTab, string> = {
    cursor: JSON.stringify(
      {
        mcpServers: {
          synko: {
            url: endpoint,
            headers: { Authorization: 'Bearer sy_live_YOUR_TOKEN' },
          },
        },
      },
      null,
      2,
    ),
    claude: JSON.stringify(
      {
        mcpServers: {
          synko: {
            url: endpoint,
            headers: { Authorization: 'Bearer sy_live_YOUR_TOKEN' },
          },
        },
      },
      null,
      2,
    ),
    vscode: JSON.stringify(
      {
        servers: {
          synko: {
            type: 'http',
            url: endpoint,
            headers: { Authorization: 'Bearer sy_live_YOUR_TOKEN' },
          },
        },
      },
      null,
      2,
    ),
    stdio: JSON.stringify(
      {
        mcpServers: {
          synko: {
            command: 'node',
            args: ['apps/mcp-stdio/dist/index.js'],
            env: {
              SYNKO_MCP_URL: endpoint,
              SYNKO_MCP_TOKEN: 'sy_live_YOUR_TOKEN',
            },
          },
        },
      },
      null,
      2,
    ),
  };

  const handleCreateToken = async (e: FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setSubmitting(true);
    try {
      const days = expiryDays === 'never' ? undefined : Number.parseInt(expiryDays, 10);
      const expiresAt =
        days && Number.isFinite(days) ? Date.now() + days * 24 * 60 * 60 * 1000 : undefined;

      const res = await createToken({
        organizationId,
        name: tokenName.trim(),
        scopes: selectedScopes,
        ...(selectedProjectId !== 'all'
          ? { projectIds: [selectedProjectId as Id<'projects'>] }
          : {}),
        ...(expiresAt !== undefined ? { expiresAt } : {}),
      });
      setCreatedSecret(res.token);
      setTokenName('');
      setModalOpen(false);
    } catch (err) {
      setCreateError(formatConvexError(err, 'Failed to create token.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Box p="28px" maxW="1060px">
      <Flex justify="space-between" align="center" mb="24px">
        <Box>
          <Text fontSize="22px" fontWeight="600" letterSpacing="-0.02em">
            MCP Connections
          </Text>
          <Text fontSize="14px" color="fg.secondary" mt="2px">
            Connect external AI agents (Cursor, Claude Desktop, VS Code) using scoped, revocable
            Bearer keys.
          </Text>
        </Box>
        <Button
          bg="accent.solid"
          color="#FFFFFF"
          _hover={{ bg: 'accent.hover' }}
          onClick={() => {
            setCreateError(null);
            setModalOpen(true);
          }}
        >
          <Plus size={14} />
          Create Token
        </Button>
      </Flex>

      {/* One-Time Raw Token Reveal Banner */}
      {createdSecret ? (
        <Box
          mb="20px"
          p="14px"
          bg="agent.subtle"
          border="1px solid"
          borderColor="agent.border"
          borderRadius="md"
        >
          <Flex justify="space-between" align="center" mb="6px">
            <Text fontSize="12.5px" fontWeight="600" color="agent.tint">
              Copy your new MCP Bearer token now — it will never be shown again.
            </Text>
            <Button
              size="xs"
              variant="ghost"
              color="fg.secondary"
              onClick={() => setCreatedSecret(null)}
            >
              I copied it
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
              {copiedId === 'secret' ? 'Copied' : 'Copy'}
            </Button>
          </HStack>
        </Box>
      ) : null}

      {/* Endpoint + Client Snippets */}
      <Box
        mb="24px"
        p="16px"
        bg="bg.surface"
        border="1px solid"
        borderColor="border.subtle"
        borderRadius="md"
      >
        <Text fontSize="12px" fontWeight="600" color="fg.secondary" mb="6px">
          Streamable HTTP Endpoint (19 Tools · 6 Resources · 5 Prompts)
        </Text>
        <HStack gap="8px" mb="14px">
          <Input readOnly fontFamily="mono" fontSize="12px" value={endpoint} />
          <Button
            size="sm"
            variant="outline"
            onClick={() => copyText('endpoint', endpoint)}
          >
            {copiedId === 'endpoint' ? <Check size={14} /> : <Copy size={14} />}
            {copiedId === 'endpoint' ? 'Copied' : 'Copy'}
          </Button>
        </HStack>

        <Flex justify="space-between" align="center" mb="8px">
          <HStack gap="4px">
            {(
              [
                { id: 'cursor', label: 'Cursor' },
                { id: 'claude', label: 'Claude Desktop' },
                { id: 'vscode', label: 'VS Code' },
                { id: 'stdio', label: 'Local STDIO' },
              ] as const
            ).map((t) => (
              <Button
                key={t.id}
                size="xs"
                bg={snippetTab === t.id ? 'bg.surface.active' : 'transparent'}
                color={snippetTab === t.id ? 'fg.default' : 'fg.secondary'}
                onClick={() => setSnippetTab(t.id)}
              >
                {t.label}
              </Button>
            ))}
          </HStack>
          <Button
            size="xs"
            variant="ghost"
            color="fg.secondary"
            onClick={() => copyText('snippet', snippets[snippetTab])}
          >
            {copiedId === 'snippet' ? <Check size={13} /> : <Copy size={13} />}
            {copiedId === 'snippet' ? 'Copied JSON' : 'Copy JSON'}
          </Button>
        </Flex>

        <Box
          as="pre"
          p="12px"
          bg="bg.input"
          border="1px solid"
          borderColor="border.subtle"
          borderRadius="sm"
          fontFamily="mono"
          fontSize="11.5px"
          lineHeight="18px"
          color="fg.secondary"
          overflowX="auto"
        >
          {snippets[snippetTab]}
        </Box>
      </Box>

      {/* Scoped API Tokens Table */}
      <Box mb="24px">
        <Flex justify="space-between" align="center" mb="8px">
          <Text fontSize="13px" fontWeight="600">
            Scoped MCP Tokens
          </Text>
          <Text fontFamily="mono" fontSize="11px" color="fg.muted">
            {tokens ? `${tokens.filter((t) => !t.revokedAt).length} active` : 'Loading…'}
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
                No MCP tokens issued yet. Click Create Token to connect an external AI client.
              </Text>
            </Box>
          ) : (
            tokens.map((tok, idx, arr) => {
              const isRevoked = tok.revokedAt !== null;
              return (
                <Flex
                  key={tok.id}
                  px="12px"
                  py="9px"
                  align="center"
                  justify="space-between"
                  gap="12px"
                  opacity={isRevoked ? 0.5 : 1}
                  borderBottom={idx < arr.length - 1 ? '1px solid' : 'none'}
                  borderColor="border.subtle"
                >
                  <Box minW="0">
                    <HStack gap="8px" mb="3px">
                      <Key size={13} color={isRevoked ? '#63656F' : '#14B8A6'} />
                      <Text fontWeight="500" fontSize="13px">
                        {tok.name}
                      </Text>
                      <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                        {tok.tokenPrefix}…
                      </Text>
                      {isRevoked ? (
                        <Text fontFamily="mono" fontSize="10.5px" color="danger.fg">
                          REVOKED
                        </Text>
                      ) : null}
                    </HStack>
                    <HStack gap="6px" wrap="wrap">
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
                          fontSize="10.5px"
                          color="fg.secondary"
                        >
                          {sc}
                        </Text>
                      ))}
                    </HStack>
                  </Box>

                  <HStack gap="12px" flexShrink={0}>
                    <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                      {tok.lastUsedAt ? `used ${formatRelativeTime(tok.lastUsedAt)}` : 'never used'}
                    </Text>
                    {!isRevoked ? (
                      <Button
                        size="xs"
                        variant="ghost"
                        color="danger.fg"
                        _hover={{ bg: 'danger.bg' }}
                        onClick={() => void revokeToken({ organizationId, tokenId: tok.id })}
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
          Recent Agent Operations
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
                No agent mutations recorded yet.
              </Text>
            </Box>
          ) : (
            agentActivity.map((ev, idx, arr) => (
              <Flex
                key={ev.id}
                h="34px"
                px="12px"
                align="center"
                justify="space-between"
                borderBottom={idx < arr.length - 1 ? '1px solid' : 'none'}
                borderColor="border.subtle"
              >
                <HStack gap="8px">
                  <ActorBadge actorType="agent" label={ev.mcpToken?.name} />
                  <Text fontFamily="mono" fontSize="11.5px" color="fg.secondary">
                    {ev.action}
                  </Text>
                </HStack>
                <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                  {formatRelativeTime(ev.createdAt)}
                </Text>
              </Flex>
            ))
          )}
        </VStack>
      </Box>

      {/* Create Scoped Token Dialog */}
      {modalOpen ? (
        <Flex
          position="fixed"
          inset="0"
          zIndex="90"
          bg="rgba(0, 0, 0, 0.65)"
          align="center"
          justify="center"
          p="20px"
          onClick={() => setModalOpen(false)}
        >
          <Box
            w="100%"
            maxW="480px"
            bg="bg.surface"
            border="1px solid"
            borderColor="border.default"
            borderRadius="md"
            boxShadow="popover"
            p="18px"
            onClick={(e) => e.stopPropagation()}
          >
            <Text fontSize="14px" fontWeight="600" mb="12px">
              Create Scoped MCP Token
            </Text>
            <form onSubmit={handleCreateToken}>
              <VStack align="stretch" gap="12px">
                <Box>
                  <Text fontSize="11.5px" color="fg.secondary" mb="4px">
                    Token Label
                  </Text>
                  <Input
                    autoFocus
                    placeholder="Cursor - Work Laptop"
                    value={tokenName}
                    onChange={(e) => setTokenName(e.target.value)}
                    required
                  />
                </Box>

                <Box>
                  <Text fontSize="11.5px" color="fg.secondary" mb="6px">
                    Scope Preset (capped to your &lsquo;{role}&rsquo; role)
                  </Text>
                  <VStack align="stretch" gap="6px" mb="10px">
                    {scopePresets.map((preset) => {
                      const isActive = activePresetId === preset.id;
                      return (
                        <Box
                          key={preset.id}
                          px="10px"
                          py="8px"
                          borderRadius="md"
                          bg={isActive ? 'accent.subtle' : 'bg.input'}
                          border="1px solid"
                          borderColor={isActive ? 'accent.solid' : 'border.subtle'}
                          cursor="pointer"
                          onClick={() => setSelectedScopes([...preset.scopes])}
                        >
                          <Flex justify="space-between" align="center">
                            <Text
                              fontSize="12.5px"
                              fontWeight="600"
                              color={isActive ? 'accent.solid' : 'fg.default'}
                            >
                              {preset.label}
                            </Text>
                            <Text fontFamily="mono" fontSize="10.5px" color="fg.muted">
                              {preset.scopes.length} scopes
                            </Text>
                          </Flex>
                          <Text fontSize="11.5px" color="fg.secondary" mt="2px">
                            {preset.description}
                          </Text>
                        </Box>
                      );
                    })}
                  </VStack>

                  <Flex justify="space-between" align="center" mb="6px">
                    <Text fontSize="11.5px" color="fg.secondary">
                      Granular Scopes ({activePresetId === 'custom' ? 'Custom' : 'Preset'})
                    </Text>
                    <Text fontFamily="mono" fontSize="10.5px" color="fg.muted">
                      Missing read scopes auto-redact context
                    </Text>
                  </Flex>
                  <Flex wrap="wrap" gap="6px">
                    {allowedScopes.map((scope) => {
                      const active = selectedScopes.includes(scope);
                      return (
                        <Button
                          key={scope}
                          type="button"
                          size="xs"
                          fontFamily="mono"
                          bg={active ? 'accent.subtle' : 'bg.input'}
                          color={active ? 'accent.solid' : 'fg.secondary'}
                          border="1px solid"
                          borderColor={active ? 'accent.solid' : 'border.default'}
                          onClick={() =>
                            setSelectedScopes((prev) =>
                              prev.includes(scope)
                                ? prev.filter((s) => s !== scope)
                                : [...prev, scope],
                            )
                          }
                        >
                          {scope}
                        </Button>
                      );
                    })}
                  </Flex>
                </Box>

                <HStack gap="10px">
                  <Box flex="1">
                    <Text fontSize="11.5px" color="fg.secondary" mb="4px">
                      Project Scope
                    </Text>
                    <select
                      value={selectedProjectId}
                      onChange={(e) => setSelectedProjectId(e.target.value)}
                      style={nativeSelectStyle}
                    >
                      <option value="all">All workspace projects</option>
                      {(projects ?? []).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.key} — {p.name}
                        </option>
                      ))}
                    </select>
                  </Box>

                  <Box flex="1">
                    <Text fontSize="11.5px" color="fg.secondary" mb="4px">
                      Expiration
                    </Text>
                    <select
                      value={expiryDays}
                      onChange={(e) => setExpiryDays(e.target.value)}
                      style={nativeSelectStyle}
                    >
                      <option value="30">30 days</option>
                      <option value="90">90 days (Recommended)</option>
                      <option value="180">180 days</option>
                      <option value="never">No expiration</option>
                    </select>
                  </Box>
                </HStack>

                {createError ? (
                  <Text fontSize="12px" color="danger.fg">
                    {createError}
                  </Text>
                ) : null}

                <Flex justify="flex-end" gap="8px" pt="6px">
                  <Button variant="ghost" color="fg.secondary" onClick={() => setModalOpen(false)}>
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    bg="accent.solid"
                    color="#FFFFFF"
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
    </Box>
  );
}
