import { Box, Button, Flex, HStack, Input, Text, VStack } from '@chakra-ui/react';
import { GitBranch, Link } from '@phosphor-icons/react';
import type { PrState } from '@synko/shared';
import { useMutation, useQuery } from 'convex/react';
import { useState } from 'react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { GitHubCommitIcon, GitHubPrIcon } from '../../components/icons/GitHubIcons';
import { formatRelativeTime } from '../../lib/format';

interface ProjectDevelopmentViewProps {
  organizationId: Id<'organizations'>;
  projectId: Id<'projects'>;
  onOpenTask: (taskKey: string) => void;
}

export function ProjectDevelopmentView({
  organizationId,
  projectId,
  onOpenTask,
}: ProjectDevelopmentViewProps) {
  const [tab, setTab] = useState<'prs' | 'commits'>('prs');
  const [prFilter, setPrFilter] = useState<PrState | 'all'>('all');
  const [linkingPrId, setLinkingPrId] = useState<Id<'githubPullRequests'> | null>(null);
  const [taskKeyInput, setTaskKeyInput] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);

  const repos = useQuery(api.api.github.listProjectRepos, { organizationId, projectId });
  const prs = useQuery(api.api.github.listProjectPullRequests, {
    organizationId,
    projectId,
    ...(prFilter !== 'all' ? { state: prFilter } : {}),
  });
  const commits = useQuery(api.api.github.listProjectCommits, {
    organizationId,
    projectId,
    limit: 40,
  });
  const linkPr = useMutation(api.api.github.linkPullRequest);

  return (
    <Box p="28px" maxW="1120px">
      <Flex justify="space-between" align="center" mb="20px">
        <Box>
          <Text fontSize="22px" fontWeight="600" letterSpacing="-0.02em">
            Development Activity
          </Text>
          <Text fontSize="14px" color="fg.secondary" mt="2px">
            Connected GitHub repositories, pull requests, and commits linked to project tasks.
          </Text>
        </Box>
      </Flex>

      {/* Connected Repos Strip */}
      <Box mb="20px">
        <Text fontSize="12px" fontWeight="600" color="fg.secondary" mb="6px">
          Connected Repositories
        </Text>
        <VStack
          align="stretch"
          bg="bg.surface"
          border="1px solid"
          borderColor="border.subtle"
          borderRadius="md"
          gap="0"
        >
          {!repos || repos.length === 0 ? (
            <Box px="12px" py="14px">
              <Text fontSize="12px" color="fg.muted">
                No GitHub repositories connected to this project yet. Configure your GitHub App
                credentials in Convex env vars to connect repositories and receive webhooks.
              </Text>
            </Box>
          ) : (
            repos.map((repo, idx, arr) => (
              <Flex
                key={repo.id}
                h="36px"
                px="12px"
                align="center"
                justify="space-between"
                borderBottom={idx < arr.length - 1 ? '1px solid' : 'none'}
                borderColor="border.subtle"
              >
                <HStack gap="8px">
                  <GitBranch size={14} color="#9A9CA5" />
                  <a
                    href={repo.htmlUrl}
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      fontFamily: 'Geist Mono, monospace',
                      fontSize: '12px',
                      color: 'var(--chakra-colors-fg-default)',
                    }}
                  >
                    {repo.fullName}
                  </a>
                  <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                    {repo.defaultBranch}
                  </Text>
                </HStack>
                <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                  {repo.lastSyncedAt ? `synced ${formatRelativeTime(repo.lastSyncedAt)}` : 'active'}
                </Text>
              </Flex>
            ))
          )}
        </VStack>
      </Box>

      {/* Tabs + PR State Filter */}
      <Flex justify="space-between" align="center" mb="10px">
        <HStack
          bg="bg.surface"
          border="1px solid"
          borderColor="border.subtle"
          borderRadius="md"
          p="2px"
          gap="2px"
        >
          <Button
            size="xs"
            h="24px"
            bg={tab === 'prs' ? 'bg.surface.active' : 'transparent'}
            color={tab === 'prs' ? 'fg.default' : 'fg.secondary'}
            onClick={() => setTab('prs')}
          >
            Pull Requests ({prs?.length ?? 0})
          </Button>
          <Button
            size="xs"
            h="24px"
            bg={tab === 'commits' ? 'bg.surface.active' : 'transparent'}
            color={tab === 'commits' ? 'fg.default' : 'fg.secondary'}
            onClick={() => setTab('commits')}
          >
            Commits ({commits?.length ?? 0})
          </Button>
        </HStack>

        {tab === 'prs' ? (
          <HStack gap="4px">
            {(['all', 'open', 'merged', 'closed'] as const).map((s) => (
              <Button
                key={s}
                size="xs"
                bg={prFilter === s ? 'bg.surface.active' : 'transparent'}
                color={prFilter === s ? 'fg.default' : 'fg.muted'}
                onClick={() => setPrFilter(s)}
              >
                {s}
              </Button>
            ))}
          </HStack>
        ) : null}
      </Flex>

      {tab === 'prs' ? (
        <VStack
          align="stretch"
          bg="bg.surface"
          border="1px solid"
          borderColor="border.subtle"
          borderRadius="md"
          gap="0"
        >
          {!prs || prs.length === 0 ? (
            <Box px="14px" py="18px">
              <Text fontSize="12.5px" color="fg.muted">
                No pull requests synced yet.
              </Text>
            </Box>
          ) : (
            prs.map((pr, idx, arr) => (
              <Box
                key={pr.id}
                px="12px"
                py="9px"
                borderBottom={idx < arr.length - 1 ? '1px solid' : 'none'}
                borderColor="border.subtle"
              >
                <Flex align="center" justify="space-between" gap="10px">
                  <HStack gap="8px" minW="0">
                    <GitHubPrIcon state={pr.state} />
                    <Text fontFamily="mono" fontSize="11.5px" color="fg.muted">
                      #{pr.number}
                    </Text>
                    <a
                      href={pr.htmlUrl}
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        color: 'var(--chakra-colors-fg-default)',
                        fontWeight: 500,
                        fontSize: '13px',
                      }}
                    >
                      {pr.title}
                    </a>
                    <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                      {pr.headBranch}
                    </Text>
                  </HStack>

                  <HStack gap="8px" flexShrink={0}>
                    {pr.linkedTasks.map((lt) => (
                      <Button
                        key={lt.id}
                        size="xs"
                        h="22px"
                        fontFamily="mono"
                        bg="accent.subtle"
                        color="accent.solid"
                        onClick={() => onOpenTask(lt.key)}
                      >
                        {lt.key}
                      </Button>
                    ))}
                    <Button
                      size="xs"
                      h="22px"
                      variant="ghost"
                      color="fg.muted"
                      onClick={() => {
                        setLinkingPrId(linkingPrId === pr.id ? null : pr.id);
                        setTaskKeyInput('');
                        setLinkError(null);
                      }}
                    >
                      <Link size={12} />
                      Link
                    </Button>
                    <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                      {formatRelativeTime(pr.updatedAt)}
                    </Text>
                  </HStack>
                </Flex>

                {linkingPrId === pr.id ? (
                  <HStack mt="8px" gap="6px">
                    <Input
                      h="26px"
                      w="150px"
                      fontFamily="mono"
                      fontSize="11.5px"
                      placeholder="PO-1"
                      value={taskKeyInput}
                      onChange={(e) => setTaskKeyInput(e.target.value.toUpperCase())}
                    />
                    <Button
                      size="xs"
                      h="26px"
                      bg="accent.solid"
                      color="#FFFFFF"
                      onClick={async () => {
                        if (!taskKeyInput.trim()) return;
                        setLinkError(null);
                        try {
                          await linkPr({
                            organizationId,
                            taskRef: taskKeyInput.trim(),
                            pullRequestId: pr.id,
                          });
                          setLinkingPrId(null);
                        } catch (err) {
                          setLinkError(err instanceof Error ? err.message : 'Failed to link PR.');
                        }
                      }}
                    >
                      Link Task
                    </Button>
                    {linkError ? (
                      <Text fontSize="11.5px" color="danger.fg">
                        {linkError}
                      </Text>
                    ) : null}
                  </HStack>
                ) : null}
              </Box>
            ))
          )}
        </VStack>
      ) : (
        <VStack
          align="stretch"
          bg="bg.surface"
          border="1px solid"
          borderColor="border.subtle"
          borderRadius="md"
          gap="0"
        >
          {!commits || commits.length === 0 ? (
            <Box px="14px" py="18px">
              <Text fontSize="12.5px" color="fg.muted">
                No commits synced yet.
              </Text>
            </Box>
          ) : (
            commits.map((c, idx, arr) => (
              <Flex
                key={c.id}
                h="34px"
                px="12px"
                align="center"
                justify="space-between"
                gap="10px"
                borderBottom={idx < arr.length - 1 ? '1px solid' : 'none'}
                borderColor="border.subtle"
              >
                <HStack gap="8px" minW="0">
                  <GitHubCommitIcon />
                  <Text fontFamily="mono" fontSize="11.5px" color="fg.muted">
                    {c.sha.slice(0, 7)}
                  </Text>
                  <Text truncate fontSize="12.5px">
                    {c.message.split('\n')[0]}
                  </Text>
                </HStack>
                <HStack gap="10px" flexShrink={0}>
                  <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                    {c.branch}
                  </Text>
                  <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                    {formatRelativeTime(c.committedAt)}
                  </Text>
                </HStack>
              </Flex>
            ))
          )}
        </VStack>
      )}
    </Box>
  );
}
