import { Box, Button, Flex, HStack, Input, Text, Textarea, VStack } from '@chakra-ui/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import {
  CheckCircle,
  Circle,
  FlagCheckered,
  Plus,
  Pulse,
  Target,
  Trash,
  Warning,
} from '@phosphor-icons/react';
import type { ProjectHealth } from '@synko/shared';
import { useMutation } from 'convex/react';
import { useEffect, useState, type FormEvent } from 'react';
import { ActorBadge } from '../../components/ActorBadge';
import { formatConvexError, formatRelativeTime, nativeSelectStyle } from '../../lib/format';
import { useCachedQuery } from '../../lib/queryCache';

export const HEALTH_META: Record<
  ProjectHealth,
  { label: string; dot: string; bg: string; border: string; fg: string }
> = {
  on_track: {
    label: 'On Track',
    dot: 'status.done',
    bg: 'success.bg',
    border: 'success.border',
    fg: 'success.fg',
  },
  at_risk: {
    label: 'At Risk',
    dot: 'priority.medium',
    bg: 'warning.bg',
    border: 'warning.border',
    fg: 'warning.fg',
  },
  off_track: {
    label: 'Off Track',
    dot: 'priority.urgent',
    bg: 'danger.bg',
    border: 'danger.border',
    fg: 'danger.fg',
  },
};

export interface ProjectGoalItem {
  id: string;
  title: string;
  done: boolean;
}

interface ProjectLifecyclePanelsProps {
  organizationId: Id<'organizations'>;
  projectId: Id<'projects'>;
  projectName: string;
  projectStatus: string;
  health: ProjectHealth;
  leadProfileId: Id<'profiles'> | null;
  goals: ProjectGoalItem[];
  retrospectiveDocId: Id<'documents'> | null;
  canWrite: boolean;
  canAdmin: boolean;
  stats: {
    total: number;
    done: number;
    cancelled: number;
  };
  onOpenDocument?: (docId: Id<'documents'>) => void;
}

export function ProjectLifecyclePanels({
  organizationId,
  projectId,
  projectName,
  projectStatus,
  health,
  leadProfileId,
  goals,
  retrospectiveDocId,
  canWrite,
  canAdmin,
  stats,
  onOpenDocument,
}: ProjectLifecyclePanelsProps) {
  const updates = useCachedQuery(api.api.projects.listUpdates, { organizationId, projectId, limit: 8 });
  const membersData = useCachedQuery(api.api.projects.listMembers, { organizationId, projectId });

  const updateProject = useMutation(api.api.projects.update);
  const updateGoals = useMutation(api.api.projects.updateGoals);
  const postUpdate = useMutation(api.api.projects.postUpdate);
  const closeProject = useMutation(api.api.projects.closeProject);

  // Goals state
  const [newGoalTitle, setNewGoalTitle] = useState('');
  const [goalBusy, setGoalBusy] = useState(false);
  const [goalError, setGoalError] = useState<string | null>(null);

  // Status update composer state
  const [composerOpen, setComposerOpen] = useState(false);
  const [updateHealth, setUpdateHealth] = useState<ProjectHealth>(health);
  const [updateSummary, setUpdateSummary] = useState('');
  const [updateRiskNote, setUpdateRiskNote] = useState('');
  const [updateBusy, setUpdateBusy] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);

  // Guided Closure modal state
  const [closeOpen, setCloseOpen] = useState(false);

  useEffect(() => {
    if (!closeOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setCloseOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeOpen]);
  const [lessonsLearned, setLessonsLearned] = useState('');
  const [generateRetro, setGenerateRetro] = useState(true);
  const [closeBusy, setCloseBusy] = useState(false);
  const [closeError, setCloseError] = useState<string | null>(null);

  const completedGoals = goals.filter((g) => g.done).length;
  const openTasksRemaining = Math.max(stats.total - stats.done - stats.cancelled, 0);
  const healthMeta = HEALTH_META[health] ?? HEALTH_META.on_track;

  const handleAddGoal = async (e: FormEvent) => {
    e.preventDefault();
    const title = newGoalTitle.trim();
    if (!title) return;
    setGoalError(null);
    setGoalBusy(true);
    try {
      const next: ProjectGoalItem[] = [
        ...goals,
        { id: `goal-${Date.now().toString(36)}`, title, done: false },
      ];
      await updateGoals({ organizationId, projectId, goals: next });
      setNewGoalTitle('');
    } catch (err) {
      setGoalError(formatConvexError(err, 'Failed to add goal.'));
    } finally {
      setGoalBusy(false);
    }
  };

  const handleToggleGoal = async (id: string) => {
    if (!canWrite) return;
    setGoalError(null);
    setGoalBusy(true);
    try {
      const next = goals.map((g) => (g.id === id ? { ...g, done: !g.done } : g));
      await updateGoals({ organizationId, projectId, goals: next });
    } catch (err) {
      setGoalError(formatConvexError(err, 'Failed to update goal.'));
    } finally {
      setGoalBusy(false);
    }
  };

  const handleDeleteGoal = async (id: string) => {
    if (!canWrite) return;
    setGoalError(null);
    setGoalBusy(true);
    try {
      const next = goals.filter((g) => g.id !== id);
      await updateGoals({ organizationId, projectId, goals: next });
    } catch (err) {
      setGoalError(formatConvexError(err, 'Failed to remove goal.'));
    } finally {
      setGoalBusy(false);
    }
  };

  const handlePostUpdate = async (e: FormEvent) => {
    e.preventDefault();
    if (!updateSummary.trim()) return;
    setUpdateError(null);
    setUpdateBusy(true);
    try {
      await postUpdate({
        organizationId,
        projectId,
        health: updateHealth,
        summary: updateSummary.trim(),
        ...(updateRiskNote.trim() ? { riskNote: updateRiskNote.trim() } : {}),
      });
      setUpdateSummary('');
      setUpdateRiskNote('');
      setComposerOpen(false);
    } catch (err) {
      setUpdateError(formatConvexError(err, 'Failed to post status update.'));
    } finally {
      setUpdateBusy(false);
    }
  };

  const handleCloseProject = async () => {
    setCloseError(null);
    setCloseBusy(true);
    try {
      const res = await closeProject({
        organizationId,
        projectId,
        generateRetrospective: generateRetro,
        ...(lessonsLearned.trim() ? { lessonsLearned: lessonsLearned.trim() } : {}),
      });
      setCloseOpen(false);
      setLessonsLearned('');
      if (res.retrospectiveDocId && onOpenDocument) {
        onOpenDocument(res.retrospectiveDocId);
      }
    } catch (err) {
      setCloseError(formatConvexError(err, 'Failed to close project.'));
    } finally {
      setCloseBusy(false);
    }
  };

  return (
    <VStack align="stretch" gap="14px">
      {/* Compact Lifecycle Control Strip: Lead + Health + Guided Closure */}
      <Flex
        bg="bg.surface"
        border="1px solid"
        borderColor="border.subtle"
        borderRadius="md"
        px="14px"
        py="10px"
        align="center"
        justify="space-between"
        wrap="wrap"
        gap="12px"
      >
        <HStack gap="16px" wrap="wrap">
          <HStack gap="6px">
            <Text fontSize="11.5px" color="fg.muted">
              Lead
            </Text>
            {canAdmin && membersData ? (
              <select
                value={leadProfileId ?? ''}
                style={{ ...nativeSelectStyle, height: '26px', fontSize: '12px' }}
                onChange={(e) => {
                  const val = e.target.value;
                  void updateProject({
                    organizationId,
                    projectId,
                    leadId: val ? (val as Id<'profiles'>) : null,
                  });
                }}
              >
                <option value="">Unassigned</option>
                {membersData.members.map((m) => (
                  <option key={m.profileId} value={m.profileId}>
                    {m.displayName}
                  </option>
                ))}
              </select>
            ) : (
              <Text fontSize="12px" fontWeight="500" color="fg.default">
                {membersData?.members.find((m) => m.profileId === leadProfileId)?.displayName ??
                  'Unassigned'}
              </Text>
            )}
          </HStack>

          <HStack gap="6px">
            <Text fontSize="11.5px" color="fg.muted">
              Health
            </Text>
            <HStack
              gap="5px"
              px="7px"
              py="2px"
              borderRadius="sm"
              bg={healthMeta.bg}
              border="1px solid"
              borderColor={healthMeta.border}
              color={healthMeta.fg}
            >
              <Box w="6px" h="6px" borderRadius="full" bg={healthMeta.dot} />
              <Text fontSize="11.5px" fontWeight="500">
                {healthMeta.label}
              </Text>
            </HStack>
          </HStack>
        </HStack>

        <HStack gap="8px">
          {retrospectiveDocId && onOpenDocument ? (
            <Button
              size="xs"
              h="26px"
              variant="outline"
              onClick={() => onOpenDocument(retrospectiveDocId)}
            >
              View Retrospective
            </Button>
          ) : null}
          {canWrite ? (
            <Button
              size="xs"
              h="26px"
              variant="outline"
              onClick={() => {
                setUpdateHealth(health);
                setComposerOpen((o) => !o);
              }}
            >
              <Pulse size={13} />
              Post Update
            </Button>
          ) : null}
          {canAdmin && projectStatus !== 'completed' ? (
            <Button
              size="xs"
              h="26px"
              variant="outline"
              onClick={() => setCloseOpen(true)}
            >
              <FlagCheckered size={13} />
              Close Project
            </Button>
          ) : null}
        </HStack>
      </Flex>

      {/* Two-Column Lifecycle Grid: Goals Checklist + Health Status Updates */}
      <Flex gap="14px" direction={{ base: 'column', lg: 'row' }} align="stretch">
        {/* Project Goals / Exit Criteria */}
        <Box
          flex="1"
          bg="bg.surface"
          border="1px solid"
          borderColor="border.subtle"
          borderRadius="md"
          p="14px"
        >
          <Flex justify="space-between" align="center" mb="10px">
            <HStack gap="6px">
              <Target size={14} color="var(--chakra-colors-fg-secondary)" />
              <Text fontSize="13px" fontWeight="600" letterSpacing="-0.01em">
                Goals &amp; Exit Criteria
              </Text>
            </HStack>
            <Text fontFamily="mono" fontSize="11px" color="fg.muted">
              {completedGoals}/{goals.length} met
            </Text>
          </Flex>

          {goalError ? (
            <Text fontSize="12px" color="danger.fg" mb="8px">
              {goalError}
            </Text>
          ) : null}

          {goals.length === 0 ? (
            <Text fontSize="12px" color="fg.muted" mb="10px">
              No exit criteria defined yet. Add 3–5 measurable outcomes so teammates and MCP agents
              align on what &ldquo;done&rdquo; means.
            </Text>
          ) : (
            <VStack align="stretch" gap="0" mb="10px" borderTop="1px solid" borderColor="border.subtle">
              {goals.map((g) => (
                <Flex
                  key={g.id}
                  align="center"
                  justify="space-between"
                  gap="8px"
                  py="7px"
                  borderBottom="1px solid"
                  borderColor="border.subtle"
                >
                  <HStack
                    gap="8px"
                    flex="1"
                    minW="0"
                    cursor={canWrite ? 'pointer' : 'default'}
                    onClick={() => void handleToggleGoal(g.id)}
                  >
                    <Box
                      color={g.done ? 'status.done' : 'fg.muted'}
                      flexShrink={0}
                      display="flex"
                    >
                      {g.done ? <CheckCircle size={15} weight="fill" /> : <Circle size={15} />}
                    </Box>
                    <Text
                      fontSize="12.5px"
                      color={g.done ? 'fg.muted' : 'fg.default'}
                      textDecoration={g.done ? 'line-through' : 'none'}
                      truncate
                    >
                      {g.title}
                    </Text>
                  </HStack>
                  {canWrite ? (
                    <Button
                      size="xs"
                      h="22px"
                      px="4px"
                      variant="ghost"
                      color="fg.muted"
                      _hover={{ color: 'danger.fg' }}
                      disabled={goalBusy}
                      onClick={() => void handleDeleteGoal(g.id)}
                    >
                      <Trash size={12} />
                    </Button>
                  ) : null}
                </Flex>
              ))}
            </VStack>
          )}

          {canWrite ? (
            <form onSubmit={(e) => void handleAddGoal(e)}>
              <HStack gap="6px">
                <Input
                  size="xs"
                  h="28px"
                  bg="bg.input"
                  borderColor="border.default"
                  placeholder="Add measurable goal or exit criterion…"
                  value={newGoalTitle}
                  onChange={(e) => setNewGoalTitle(e.target.value)}
                />
                <Button
                  type="submit"
                  size="xs"
                  h="28px"
                  variant="outline"
                  disabled={!newGoalTitle.trim() || goalBusy}
                >
                  <Plus size={12} />
                  Add
                </Button>
              </HStack>
            </form>
          ) : null}
        </Box>

        {/* Health Status Updates */}
        <Box
          flex="1"
          bg="bg.surface"
          border="1px solid"
          borderColor="border.subtle"
          borderRadius="md"
          p="14px"
        >
          <Flex justify="space-between" align="center" mb="10px">
            <HStack gap="6px">
              <Pulse size={14} color="var(--chakra-colors-fg-secondary)" />
              <Text fontSize="13px" fontWeight="600" letterSpacing="-0.01em">
                Status Updates
              </Text>
            </HStack>
            <Text fontFamily="mono" fontSize="11px" color="fg.muted">
              {(updates ?? []).length} logged
            </Text>
          </Flex>

          {composerOpen && canWrite ? (
            <Box
              mb="12px"
              p="10px"
              bg="bg.input"
              border="1px solid"
              borderColor="border.default"
              borderRadius="sm"
            >
              <form onSubmit={(e) => void handlePostUpdate(e)}>
                <VStack align="stretch" gap="8px">
                  <HStack gap="6px">
                    {(['on_track', 'at_risk', 'off_track'] as ProjectHealth[]).map((h) => {
                      const meta = HEALTH_META[h];
                      const active = updateHealth === h;
                      return (
                        <Button
                          key={h}
                          type="button"
                          size="xs"
                          h="24px"
                          variant="ghost"
                          bg={active ? meta.bg : 'transparent'}
                          border="1px solid"
                          borderColor={active ? meta.border : 'border.subtle'}
                          color={active ? meta.fg : 'fg.secondary'}
                          onClick={() => setUpdateHealth(h)}
                        >
                          <Box w="6px" h="6px" borderRadius="full" bg={meta.dot} />
                          {meta.label}
                        </Button>
                      );
                    })}
                  </HStack>
                  <Textarea
                    rows={2}
                    fontSize="12.5px"
                    bg="bg.surface"
                    borderColor="border.default"
                    placeholder="Progress summary (what shipped, what's next)…"
                    value={updateSummary}
                    onChange={(e) => setUpdateSummary(e.target.value)}
                  />
                  <Input
                    size="xs"
                    h="28px"
                    bg="bg.surface"
                    borderColor="border.default"
                    placeholder="Optional risk or blocker note…"
                    value={updateRiskNote}
                    onChange={(e) => setUpdateRiskNote(e.target.value)}
                  />
                  {updateError ? (
                    <Text fontSize="11.5px" color="danger.fg">
                      {updateError}
                    </Text>
                  ) : null}
                  <Flex justify="flex-end" gap="6px">
                    <Button
                      type="button"
                      size="xs"
                      h="26px"
                      variant="ghost"
                      onClick={() => setComposerOpen(false)}
                    >
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      size="xs"
                      h="26px"
                      bg="accent.solid"
                      color="#FFFFFF"
                      disabled={!updateSummary.trim() || updateBusy}
                    >
                      {updateBusy ? 'Posting…' : 'Post Update'}
                    </Button>
                  </Flex>
                </VStack>
              </form>
            </Box>
          ) : null}

          {!updates || updates.length === 0 ? (
            <Text fontSize="12px" color="fg.muted">
              No status updates yet. Post a quick check-in (or let an MCP agent log one via{' '}
              <Text as="span" fontFamily="mono">
                post_project_update
              </Text>
              ).
            </Text>
          ) : (
            <VStack align="stretch" gap="8px">
              {updates.slice(0, 4).map((u) => {
                const meta = HEALTH_META[u.health] ?? HEALTH_META.on_track;
                return (
                  <Box
                    key={u.id}
                    p="9px"
                    bg="bg.input"
                    border="1px solid"
                    borderColor="border.subtle"
                    borderRadius="sm"
                  >
                    <Flex justify="space-between" align="center" gap="8px" mb="5px">
                      <HStack gap="6px">
                        <HStack
                          gap="4px"
                          px="5px"
                          py="1px"
                          borderRadius="xs"
                          bg={meta.bg}
                          border="1px solid"
                          borderColor={meta.border}
                          color={meta.fg}
                        >
                          <Box w="5px" h="5px" borderRadius="full" bg={meta.dot} />
                          <Text fontSize="10.5px" fontWeight="500">
                            {meta.label}
                          </Text>
                        </HStack>
                        <ActorBadge
                          actorType={u.actorType}
                          label={u.mcpTokenName ?? u.authorName}
                        />
                      </HStack>
                      <Text fontFamily="mono" fontSize="10.5px" color="fg.muted">
                        {formatRelativeTime(u.createdAt)}
                      </Text>
                    </Flex>
                    <Text fontSize="12.5px" color="fg.default" lineHeight="18px">
                      {u.summary}
                    </Text>
                    {u.riskNote ? (
                      <HStack gap="5px" mt="5px" color="warning.fg" align="flex-start">
                        <Box pt="2px" flexShrink={0}>
                          <Warning size={12} />
                        </Box>
                        <Text fontSize="11.5px" lineHeight="16px">
                          {u.riskNote}
                        </Text>
                      </HStack>
                    ) : null}
                  </Box>
                );
              })}
            </VStack>
          )}
        </Box>
      </Flex>

      {/* Guided Project Closure Modal */}
      {closeOpen ? (
        <Flex
          position="fixed"
          inset="0"
          zIndex={100}
          bg="rgba(0,0,0,0.62)"
          align="center"
          justify="center"
          p="20px"
          onClick={() => setCloseOpen(false)}
        >
          <Box
            w="100%"
            maxW="480px"
            bg="bg.surface"
            border="1px solid"
            borderColor="border.default"
            borderRadius="md"
            boxShadow="popover"
            p="20px"
            onClick={(e) => e.stopPropagation()}
          >
            <VStack align="stretch" gap="12px">
              <HStack gap="8px">
                <FlagCheckered size={16} />
                <Text fontSize="15px" fontWeight="600">
                  Close {projectName}
                </Text>
              </HStack>

              <Text fontSize="12.5px" color="fg.secondary" lineHeight="19px">
                Mark this project as <Text as="span" fontFamily="mono">completed</Text> and capture
                final delivery metrics.
              </Text>

              <Flex
                gap="12px"
                p="10px"
                bg="bg.input"
                border="1px solid"
                borderColor="border.subtle"
                borderRadius="sm"
                wrap="wrap"
              >
                <Box>
                  <Text fontSize="10.5px" color="fg.muted">
                    Tasks Done
                  </Text>
                  <Text fontFamily="mono" fontSize="13px" fontWeight="600">
                    {stats.done}/{stats.total}
                  </Text>
                </Box>
                <Box>
                  <Text fontSize="10.5px" color="fg.muted">
                    Still Open
                  </Text>
                  <Text
                    fontFamily="mono"
                    fontSize="13px"
                    fontWeight="600"
                    color={openTasksRemaining > 0 ? 'warning.fg' : 'status.done'}
                  >
                    {openTasksRemaining}
                  </Text>
                </Box>
                <Box>
                  <Text fontSize="10.5px" color="fg.muted">
                    Goals Met
                  </Text>
                  <Text fontFamily="mono" fontSize="13px" fontWeight="600">
                    {completedGoals}/{goals.length}
                  </Text>
                </Box>
              </Flex>

              <Box>
                <Text fontSize="11.5px" color="fg.secondary" mb="4px">
                  Lessons learned &amp; wrap-up notes (optional)
                </Text>
                <Textarea
                  rows={3}
                  fontSize="12.5px"
                  bg="bg.input"
                  borderColor="border.default"
                  placeholder="What went well, what slowed the team down, and what to repeat next time…"
                  value={lessonsLearned}
                  onChange={(e) => setLessonsLearned(e.target.value)}
                />
              </Box>

              <HStack
                gap="8px"
                cursor="pointer"
                onClick={() => setGenerateRetro((v) => !v)}
              >
                <input
                  type="checkbox"
                  checked={generateRetro}
                  onChange={(e) => setGenerateRetro(e.target.checked)}
                />
                <Text fontSize="12.5px" color="fg.default">
                  Save Retrospective &amp; Lessons Learned doc in Documents
                </Text>
              </HStack>

              {closeError ? (
                <Text fontSize="12px" color="danger.fg">
                  {closeError}
                </Text>
              ) : null}

              <Flex justify="flex-end" gap="8px" pt="4px">
                <Button size="xs" variant="ghost" onClick={() => setCloseOpen(false)}>
                  Cancel
                </Button>
                <Button
                  size="xs"
                  bg="accent.solid"
                  color="#FFFFFF"
                  disabled={closeBusy}
                  onClick={() => void handleCloseProject()}
                >
                  {closeBusy ? 'Closing…' : 'Confirm & Close Project'}
                </Button>
              </Flex>
            </VStack>
          </Box>
        </Flex>
      ) : null}
    </VStack>
  );
}
