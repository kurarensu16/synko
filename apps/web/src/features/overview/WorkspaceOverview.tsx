import { Box, Button, Flex, HStack, Input, SimpleGrid, Text, VStack } from '@chakra-ui/react';
import {
  ArrowRight,
  CheckSquare,
  FolderSimple,
  MagnifyingGlass,
  Plus,
  Tray,
} from '@phosphor-icons/react';
import { useMutation, useQuery } from 'convex/react';
import { useMemo, useState, type FormEvent } from 'react';
import type { ProjectTemplate, ProjectVisibility } from '@synko/shared';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { ActorBadge } from '../../components/ActorBadge';
import { MemberPresenceStrip } from '../../components/MemberPresenceStrip';
import {
  formatActivitySummary,
  formatConvexError,
  formatRelativeTime,
} from '../../lib/format';

interface WorkspaceOverviewProps {
  organizationId: Id<'organizations'>;
  role: string;
  canInvite: boolean;
  onSelectProject: (projectId: Id<'projects'>) => void;
  onOpenProjectDrafts: (projectId: Id<'projects'>) => void;
  onOpenTask: (taskKey: string) => void;
  onOpenMyTasks: () => void;
  onOpenActivity: () => void;
  onInviteClick: () => void;
}

type StatusFilter = 'active' | 'all' | 'archived';

const PROJECT_STATUS_META: Record<
  string,
  { label: string; bg: string; fg: string; border: string }
> = {
  active: {
    label: 'Active',
    bg: 'success.bg',
    fg: 'success.fg',
    border: 'success.border',
  },
  planning: {
    label: 'Planning',
    bg: 'accent.subtle',
    fg: 'accent.solid',
    border: 'accent.border',
  },
  on_hold: {
    label: 'On Hold',
    bg: 'warning.bg',
    fg: 'warning.fg',
    border: 'warning.border',
  },
  completed: {
    label: 'Completed',
    bg: 'bg.surface.active',
    fg: 'fg.secondary',
    border: 'border.default',
  },
  archived: {
    label: 'Archived',
    bg: 'bg.surface.active',
    fg: 'fg.muted',
    border: 'border.subtle',
  },
};

export function WorkspaceOverview({
  organizationId,
  role,
  canInvite,
  onSelectProject,
  onOpenProjectDrafts,
  onOpenTask,
  onOpenMyTasks,
  onOpenActivity,
  onInviteClick,
}: WorkspaceOverviewProps) {
  const projects = useQuery(api.api.projects.list, { organizationId });
  const myTasks = useQuery(api.api.tasks.listMine, { organizationId });
  const activity = useQuery(api.api.activity.listWorkspace, { organizationId, limit: 10 });
  const createProject = useMutation(api.api.projects.create);

  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [description, setDescription] = useState('');
  const [template, setTemplate] = useState<ProjectTemplate>('blank');
  const [visibility, setVisibility] = useState<ProjectVisibility>('private');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('active');

  const canCreateProject = role === 'owner' || role === 'admin';

  const summary = useMemo(() => {
    const list = projects ?? [];
    let totalTasks = 0;
    let doneTasks = 0;
    let archivedCount = 0;
    for (const p of list) {
      totalTasks += p.taskCounts.total;
      doneTasks += p.taskCounts.done;
      if (p.status === 'archived') archivedCount++;
    }
    return {
      totalProjects: list.length,
      activeProjects: list.length - archivedCount,
      archivedCount,
      totalTasks,
      doneTasks,
    };
  }, [projects]);

  const filteredProjects = useMemo(() => {
    const list = projects ?? [];
    const q = search.trim().toLowerCase();
    return list.filter((p) => {
      if (statusFilter === 'active' && p.status === 'archived') return false;
      if (statusFilter === 'archived' && p.status !== 'archived') return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.key.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q)
      );
    });
  }, [projects, search, statusFilter]);

  const lastActivityAt = activity?.[0]?.createdAt ?? null;
  const openMyTasksCount = myTasks?.length ?? 0;

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const created = await createProject({
        organizationId,
        name: name.trim(),
        ...(key.trim() ? { key: key.trim().toUpperCase() } : {}),
        description: description.trim(),
        visibility,
        template,
      });
      setName('');
      setKey('');
      setDescription('');
      setTemplate('blank');
      setVisibility('private');
      setCreating(false);
      onSelectProject(created.id);
    } catch (err) {
      setError(formatConvexError(err, 'Failed to create project.'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Box
      px={{ base: '20px', md: '28px' }}
      py="24px"
      maxW="1280px"
      w="100%"
      mx="auto"
    >
      {/* Header */}
      <Flex
        justify="space-between"
        align={{ base: 'flex-start', md: 'center' }}
        direction={{ base: 'column', md: 'row' }}
        gap="12px"
        mb="20px"
      >
        <Box>
          <Text fontSize="22px" fontWeight="600" letterSpacing="-0.02em">
            Projects
          </Text>
          <HStack gap="8px" fontSize="13px" color="fg.secondary" mt="2px" wrap="wrap">
            <Text fontFamily="mono" fontSize="12px" color="fg.muted">
              {projects
                ? `${summary.totalProjects} ${summary.totalProjects === 1 ? 'project' : 'projects'}`
                : 'Loading…'}
            </Text>
            {projects ? (
              <>
                <Text color="fg.muted">·</Text>
                <Text fontFamily="mono" fontSize="12px" color="fg.muted">
                  {summary.totalTasks} tasks
                </Text>
                <Text color="fg.muted">·</Text>
                <Text fontFamily="mono" fontSize="12px" color="fg.muted">
                  {summary.doneTasks} done
                </Text>
              </>
            ) : null}
          </HStack>
        </Box>

        <HStack gap="10px" flexShrink={0}>
          <MemberPresenceStrip
            organizationId={organizationId}
            lastUpdatedAt={lastActivityAt}
            canInvite={canInvite}
            onInviteClick={onInviteClick}
          />
          {canCreateProject ? (
            <Button
              size="sm"
              bg="accent.solid"
              color="#FFFFFF"
              _hover={{ bg: 'accent.hover' }}
              onClick={() => setCreating((v) => !v)}
            >
              <Plus size={14} />
              New Project
            </Button>
          ) : null}
        </HStack>
      </Flex>

      {/* Inline Create Project Form */}
      {creating ? (
        <Box
          mb="20px"
          p="16px"
          bg="bg.surface"
          border="1px solid"
          borderColor="border.default"
          borderRadius="md"
        >
          <form onSubmit={handleCreate}>
            <Text fontSize="13px" fontWeight="600" mb="12px">
              Create Project
            </Text>
            <Flex gap="10px" wrap="wrap" mb="10px">
              <Box flex="2" minW="200px">
                <Text fontSize="11.5px" color="fg.secondary" mb="4px">
                  Name
                </Text>
                <Input
                  placeholder="Synko Core"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                />
              </Box>
              <Box w="120px">
                <Text fontSize="11.5px" color="fg.secondary" mb="4px">
                  Key (optional)
                </Text>
                <Input
                  fontFamily="mono"
                  placeholder="PO"
                  value={key}
                  onChange={(e) => setKey(e.target.value.toUpperCase())}
                />
              </Box>
            </Flex>
            <Box mb="12px">
              <Text fontSize="11.5px" color="fg.secondary" mb="4px">
                Description
              </Text>
              <Input
                placeholder="Short technical scope for humans and MCP agents"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </Box>
            <Flex gap="16px" wrap="wrap" mb="14px">
              <Box>
                <Text fontSize="11.5px" color="fg.secondary" mb="5px">
                  Kickoff Template
                </Text>
                <HStack gap="6px" wrap="wrap">
                  {(
                    [
                      { id: 'blank', label: 'Blank' },
                      { id: 'software_feature', label: 'Software Feature' },
                      { id: 'school_group', label: 'School / Group Project' },
                    ] as const
                  ).map((opt) => (
                    <Button
                      key={opt.id}
                      type="button"
                      size="xs"
                      h="26px"
                      variant="ghost"
                      bg={template === opt.id ? 'accent.subtle' : 'bg.input'}
                      border="1px solid"
                      borderColor={template === opt.id ? 'accent.border' : 'border.subtle'}
                      color={template === opt.id ? 'accent.solid' : 'fg.secondary'}
                      onClick={() => setTemplate(opt.id)}
                    >
                      {opt.label}
                    </Button>
                  ))}
                </HStack>
              </Box>
              <Box>
                <Text fontSize="11.5px" color="fg.secondary" mb="5px">
                  Visibility
                </Text>
                <HStack gap="6px">
                  {(
                    [
                      { id: 'private', label: 'Private (members only)' },
                      { id: 'workspace', label: 'Workspace' },
                    ] as const
                  ).map((opt) => (
                    <Button
                      key={opt.id}
                      type="button"
                      size="xs"
                      h="26px"
                      variant="ghost"
                      bg={visibility === opt.id ? 'bg.surface.active' : 'bg.input'}
                      border="1px solid"
                      borderColor={visibility === opt.id ? 'border.default' : 'border.subtle'}
                      color={visibility === opt.id ? 'fg.default' : 'fg.secondary'}
                      onClick={() => setVisibility(opt.id)}
                    >
                      {opt.label}
                    </Button>
                  ))}
                </HStack>
              </Box>
            </Flex>
            {error ? (
              <Text fontSize="12px" color="priority.urgent" mb="10px">
                {error}
              </Text>
            ) : null}
            <HStack gap="8px">
              <Button
                type="submit"
                size="sm"
                bg="accent.solid"
                color="#FFFFFF"
                _hover={{ bg: 'accent.hover' }}
                disabled={submitting}
              >
                {submitting ? 'Creating…' : 'Create Project'}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                color="fg.secondary"
                onClick={() => setCreating(false)}
              >
                Cancel
              </Button>
            </HStack>
          </form>
        </Box>
      ) : null}

      {/* Filter + Search Bar */}
      <Flex
        justify="space-between"
        align="center"
        gap="12px"
        wrap="wrap"
        mb="14px"
      >
        <HStack
          position="relative"
          w={{ base: '100%', sm: '280px' }}
          bg="bg.surface"
          border="1px solid"
          borderColor="border.default"
          borderRadius="6px"
          px="10px"
          h="34px"
          gap="8px"
        >
          <MagnifyingGlass size={14} color="var(--chakra-colors-fg-muted)" />
          <Input
            variant="subtle"
            bg="transparent"
            border="none"
            p="0"
            h="30px"
            fontSize="13px"
            placeholder="Search projects…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            _focus={{ boxShadow: 'none', outline: 'none' }}
          />
        </HStack>

        <HStack
          gap="2px"
          p="2px"
          bg="bg.surface"
          border="1px solid"
          borderColor="border.subtle"
          borderRadius="6px"
        >
          {(
            [
              { id: 'active', label: `Active (${summary.activeProjects})` },
              { id: 'all', label: `All (${summary.totalProjects})` },
              { id: 'archived', label: `Archived (${summary.archivedCount})` },
            ] as const
          ).map((tab) => {
            const selected = statusFilter === tab.id;
            return (
              <Button
                key={tab.id}
                size="xs"
                h="26px"
                px="10px"
                fontSize="12px"
                fontWeight={selected ? '600' : '500'}
                variant="ghost"
                bg={selected ? 'bg.surface.active' : 'transparent'}
                color={selected ? 'fg.default' : 'fg.secondary'}
                _hover={{ bg: selected ? 'bg.surface.active' : 'bg.surface.hover' }}
                onClick={() => setStatusFilter(tab.id)}
              >
                {tab.label}
              </Button>
            );
          })}
        </HStack>
      </Flex>

      {/* Projects Card Grid */}
      <Box mb="24px">
        {!projects ? (
          <SimpleGrid columns={{ base: 1, md: 2, lg: 3 }} gap="14px">
            {[0, 1, 2].map((i) => (
              <Box
                key={i}
                h="148px"
                bg="bg.surface"
                border="1px solid"
                borderColor="border.subtle"
                borderRadius="8px"
              />
            ))}
          </SimpleGrid>
        ) : filteredProjects.length === 0 ? (
          <Flex
            direction="column"
            align="center"
            justify="center"
            py="40px"
            px="20px"
            bg="bg.surface"
            border="1px solid"
            borderColor="border.subtle"
            borderRadius="8px"
            gap="8px"
          >
            <FolderSimple size={24} color="var(--chakra-colors-fg-muted)" />
            <Text fontSize="13.5px" fontWeight="500" color="fg.secondary">
              {projects.length === 0
                ? 'No projects yet'
                : 'No projects match your filter'}
            </Text>
            <Text fontSize="12.5px" color="fg.muted" textAlign="center">
              {projects.length === 0 ? (
                <>
                  Create one above or call{' '}
                  <Text as="span" fontFamily="mono" color="fg.secondary">
                    create_project
                  </Text>{' '}
                  via MCP.
                </>
              ) : (
                'Try clearing the search query or switching to All.'
              )}
            </Text>
          </Flex>
        ) : (
          <SimpleGrid columns={{ base: 1, md: 2, lg: 3 }} gap="14px">
            {filteredProjects.map((p) => {
              const statusMeta =
                PROJECT_STATUS_META[p.status] ?? PROJECT_STATUS_META.active!;
              const nonCancelled = Math.max(
                p.taskCounts.total - p.taskCounts.cancelled,
                0,
              );
              const pct =
                nonCancelled > 0
                  ? Math.round((p.taskCounts.done / nonCancelled) * 100)
                  : 0;
              const draftCount = p.taskCounts.draft ?? 0;

              return (
                <Flex
                  key={p.id}
                  direction="column"
                  justify="space-between"
                  p="16px"
                  minH="152px"
                  bg="bg.surface"
                  border="1px solid"
                  borderColor="border.subtle"
                  borderRadius="8px"
                  cursor="pointer"
                  transition="border-color 120ms ease, background 120ms ease"
                  _hover={{
                    bg: 'bg.surface.hover',
                    borderColor: 'border.default',
                  }}
                  onClick={() => onSelectProject(p.id)}
                >
                  {/* Top row: Key badge + Status pill + optional Agent Drafts pill */}
                  <Box>
                    <Flex justify="space-between" align="center" gap="8px" mb="10px">
                      <HStack gap="6px" minW="0">
                        <Text
                          fontFamily="mono"
                          fontSize="11px"
                          fontWeight="600"
                          px="6px"
                          py="2px"
                          borderRadius="4px"
                          bg="bg.canvas"
                          border="1px solid"
                          borderColor="border.subtle"
                          color="fg.secondary"
                        >
                          {p.key}
                        </Text>
                        {p.status !== 'active' ? (
                          <Text
                            fontSize="11px"
                            fontWeight="500"
                            px="7px"
                            py="1px"
                            borderRadius="full"
                            bg={statusMeta.bg}
                            color={statusMeta.fg}
                            border="1px solid"
                            borderColor={statusMeta.border}
                          >
                            {statusMeta.label}
                          </Text>
                        ) : null}
                      </HStack>

                      {draftCount > 0 ? (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenProjectDrafts(p.id);
                          }}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '4px',
                            padding: '2px 7px',
                            borderRadius: '999px',
                            fontSize: '11px',
                            fontWeight: 500,
                            background: 'var(--chakra-colors-agent-subtle)',
                            color: 'var(--chakra-colors-agent-tint)',
                            border: '1px solid var(--chakra-colors-agent-border)',
                            cursor: 'pointer',
                          }}
                          title="Review Agent Drafts"
                        >
                          <Tray size={11} />
                          <span>
                            {draftCount} {draftCount === 1 ? 'draft' : 'drafts'}
                          </span>
                        </button>
                      ) : null}
                    </Flex>

                    {/* Project Name & Description */}
                    <Text fontSize="15px" fontWeight="600" letterSpacing="-0.01em" truncate>
                      {p.name}
                    </Text>
                    <Text
                      fontSize="12.5px"
                      color={p.description ? 'fg.secondary' : 'fg.muted'}
                      mt="3px"
                      lineClamp={1}
                    >
                      {p.description || 'No description yet'}
                    </Text>
                  </Box>

                  {/* Progress Bar + Footer Stats */}
                  <Box mt="16px">
                    <Flex justify="space-between" align="center" mb="5px">
                      <Text fontFamily="mono" fontSize="11px" color="fg.secondary">
                        {p.taskCounts.done}/{nonCancelled} done
                      </Text>
                      <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                        {pct}%
                      </Text>
                    </Flex>
                    <Box
                      h="4px"
                      w="100%"
                      bg="bg.canvas"
                      borderRadius="full"
                      overflow="hidden"
                      mb="10px"
                    >
                      <Box
                        h="100%"
                        w={`${pct}%`}
                        bg={pct === 100 && nonCancelled > 0 ? 'success.fg' : 'accent.solid'}
                        borderRadius="full"
                        transition="width 180ms ease"
                      />
                    </Box>

                    <Flex
                      justify="space-between"
                      align="center"
                      fontFamily="mono"
                      fontSize="11px"
                      color="fg.muted"
                    >
                      <HStack gap="6px">
                        <Text color={p.taskCounts.in_progress > 0 ? 'fg.secondary' : 'fg.muted'}>
                          {p.taskCounts.in_progress} active
                        </Text>
                        <Text>·</Text>
                        <Text color={p.taskCounts.in_review > 0 ? 'warning.fg' : 'fg.muted'}>
                          {p.taskCounts.in_review} review
                        </Text>
                      </HStack>
                      <Text>{formatRelativeTime(p.updatedAt)}</Text>
                    </Flex>
                  </Box>
                </Flex>
              );
            })}
          </SimpleGrid>
        )}
      </Box>

      {/* Compact My Tasks Banner (only when user actually has assigned tasks) */}
      {openMyTasksCount > 0 ? (
        <Flex
          mb="20px"
          px="14px"
          py="10px"
          bg="bg.surface"
          border="1px solid"
          borderColor="border.subtle"
          borderRadius="8px"
          align="center"
          justify="space-between"
          gap="12px"
          cursor="pointer"
          _hover={{ bg: 'bg.surface.hover', borderColor: 'border.default' }}
          onClick={onOpenMyTasks}
        >
          <HStack gap="10px">
            <CheckSquare size={16} color="var(--chakra-colors-accent-solid)" />
            <Text fontSize="13px" fontWeight="500">
              You have{' '}
              <Text as="span" fontFamily="mono" fontWeight="600">
                {openMyTasksCount}
              </Text>{' '}
              open {openMyTasksCount === 1 ? 'task' : 'tasks'} assigned to you
            </Text>
          </HStack>
          <HStack gap="4px" fontSize="12.5px" color="accent.solid" fontWeight="500">
            <Text>View My Tasks</Text>
            <ArrowRight size={13} />
          </HStack>
        </Flex>
      ) : null}

      {/* Recent Activity */}
      <Box>
        <Flex justify="space-between" align="center" mb="8px">
          <HStack gap="8px">
            <Text fontSize="13px" fontWeight="600">
              Recent Activity
            </Text>
            <Text fontFamily="mono" fontSize="11px" color="fg.muted">
              Live
            </Text>
          </HStack>
          <Button
            size="xs"
            variant="ghost"
            color="fg.secondary"
            _hover={{ color: 'fg.default', bg: 'bg.surface.hover' }}
            onClick={onOpenActivity}
          >
            Full log
            <ArrowRight size={12} />
          </Button>
        </Flex>

        <VStack
          align="stretch"
          bg="bg.surface"
          border="1px solid"
          borderColor="border.subtle"
          borderRadius="8px"
          gap="0"
        >
          {!activity || activity.length === 0 ? (
            <Box px="14px" py="18px">
              <Text fontSize="12.5px" color="fg.muted">
                Activity from humans, MCP agents, and GitHub appears here live.
              </Text>
            </Box>
          ) : (
            activity.slice(0, 8).map((item, idx) => {
              const summaryLine = formatActivitySummary(item.action, item.metadata);
              return (
                <Flex
                  key={item.id}
                  minH="42px"
                  px="14px"
                  py="8px"
                  align="center"
                  justify="space-between"
                  gap="12px"
                  borderBottom={
                    idx < Math.min(activity.length, 8) - 1 ? '1px solid' : 'none'
                  }
                  borderColor="border.subtle"
                >
                  <HStack gap="8px" minW="0" flex="1">
                    <ActorBadge
                      actorType={item.actorType}
                      label={item.mcpToken?.name ?? item.actor?.displayName}
                    />
                    <Text fontSize="13px" color="fg.secondary" truncate>
                      {summaryLine.text}
                    </Text>
                    {summaryLine.taskKey ? (
                      <button
                        type="button"
                        onClick={() => onOpenTask(summaryLine.taskKey!)}
                        style={{
                          fontFamily: 'var(--chakra-fonts-mono)',
                          fontSize: '11.5px',
                          padding: '1px 6px',
                          borderRadius: '4px',
                          background: 'var(--chakra-colors-bg-canvas)',
                          border: '1px solid var(--chakra-colors-border-subtle)',
                          color: 'var(--chakra-colors-fg-default)',
                          cursor: 'pointer',
                          flexShrink: 0,
                        }}
                      >
                        {summaryLine.taskKey}
                      </button>
                    ) : null}
                  </HStack>
                  <Text
                    fontFamily="mono"
                    fontSize="11px"
                    color="fg.muted"
                    flexShrink={0}
                  >
                    {formatRelativeTime(item.createdAt)}
                  </Text>
                </Flex>
              );
            })
          )}
        </VStack>
      </Box>
    </Box>
  );
}
