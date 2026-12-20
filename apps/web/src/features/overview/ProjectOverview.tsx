import { Box, Button, Flex, HStack, Input, Text, Textarea, VStack } from '@chakra-ui/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import {
  ArrowRight,
  CalendarBlank,
  CheckCircle,
  FileText,
  Flag,
  GitBranch,
  Kanban,
  PencilSimple,
  Repeat,
  Tray,
  WarningCircle,
} from '@phosphor-icons/react';
import type { ProjectStatus } from '@synko/shared';
import { useMutation, useQuery } from 'convex/react';
import { useEffect, useMemo, useState } from 'react';
import { ActorBadge } from '../../components/ActorBadge';
import { AgentPlaybooksBar } from '../../components/AgentPlaybooksBar';
import { MemberPresenceStrip } from '../../components/MemberPresenceStrip';
import { ProjectLifecyclePanels } from './ProjectLifecyclePanels';
import { ProjectMembersCard } from './ProjectMembersCard';
import { PriorityIcon } from '../../components/icons/PriorityIcon';
import { StatusIcon } from '../../components/icons/StatusIcon';
import {
  formatActivitySummary,
  formatRelativeTime,
  nativeSelectStyle,
} from '../../lib/format';

interface ProjectOverviewProps {
  organizationId: Id<'organizations'>;
  projectId: Id<'projects'>;
  canWrite?: boolean;
  canEdit?: boolean;
  canInvite?: boolean;
  onOpenTask: (taskKey: string) => void;
  onOpenDocument?: (docId: Id<'documents'>) => void;
  onOpenBoardForCycle?: (cycleId: Id<'cycles'>) => void;
  onOpenBoardForMilestone?: (milestoneId: Id<'milestones'>) => void;
  onInviteClick?: () => void;
  onNavigateTab: (
    tab: 'tasks' | 'calendar' | 'drafts' | 'planning' | 'documents' | 'development' | 'activity',
  ) => void;
}

const STATUS_BADGE: Record<
  ProjectStatus,
  { label: string; bg: string; border: string; color: string }
> = {
  active: {
    label: 'Active',
    bg: 'success.bg',
    border: 'success.border',
    color: 'success.fg',
  },
  planning: {
    label: 'Planning',
    bg: 'accent.subtle',
    border: 'accent.border',
    color: 'accent.solid',
  },
  on_hold: {
    label: 'On Hold',
    bg: 'warning.bg',
    border: 'warning.border',
    color: 'warning.fg',
  },
  completed: {
    label: 'Completed',
    bg: 'bg.surface.active',
    border: 'border.default',
    color: 'fg.secondary',
  },
  archived: {
    label: 'Archived',
    bg: 'bg.input',
    border: 'border.subtle',
    color: 'fg.muted',
  },
};

export function ProjectOverview({
  organizationId,
  projectId,
  canWrite = false,
  canEdit = false,
  canInvite = false,
  onOpenTask,
  onOpenDocument,
  onOpenBoardForCycle,
  onOpenBoardForMilestone,
  onInviteClick,
  onNavigateTab,
}: ProjectOverviewProps) {
  const brief = useQuery(api.api.reporting.getProjectBrief, { organizationId, projectId });
  const report = useQuery(api.api.reporting.getProjectReport, { organizationId, projectId });
  const blockers = useQuery(api.api.dependencies.listBlockers, { organizationId, projectId });
  const cycles = useQuery(api.api.projects.listCycles, { organizationId, projectId });
  const milestones = useQuery(api.api.projects.listMilestones, { organizationId, projectId });
  const tasksData = useQuery(api.api.tasks.listByProject, {
    organizationId,
    projectId,
    limit: 100,
  });
  const updateProject = useMutation(api.api.projects.update);

  const [editingDesc, setEditingDesc] = useState(false);
  const [descDraft, setDescDraft] = useState('');
  const [savingDesc, setSavingDesc] = useState(false);

  useEffect(() => {
    if (brief) {
      setDescDraft(brief.project.description);
      setEditingDesc(false);
    }
  }, [brief?.project.id, brief?.project.description]);

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const activeCycle = useMemo(
    () => (cycles ?? []).find((c) => c.status === 'active') ?? null,
    [cycles],
  );

  const { upcomingTasks, overdueTasks } = useMemo(() => {
    const list = (tasksData?.tasks ?? []).filter(
      (t) => t.status !== 'done' && t.status !== 'cancelled' && t.status !== 'draft' && t.dueDate,
    );
    const overdue = list
      .filter((t) => t.dueDate! < todayIso)
      .sort((a, b) => a.dueDate!.localeCompare(b.dueDate!));
    const upcoming = list
      .filter((t) => t.dueDate! >= todayIso)
      .sort((a, b) => a.dueDate!.localeCompare(b.dueDate!))
      .slice(0, 5);
    return { upcomingTasks: upcoming, overdueTasks: overdue };
  }, [tasksData, todayIso]);

  if (!brief) {
    return (
      <Box p="28px">
        <Text color="fg.muted">Loading project overview…</Text>
      </Box>
    );
  }

  const stats = brief.statistics;
  const activeCount = stats.todo + stats.in_progress + stats.in_review;
  const nonCancelled = Math.max(stats.total - stats.cancelled, 0);
  const completionPct = nonCancelled > 0 ? Math.round((stats.done / nonCancelled) * 100) : 0;
  const statusBadge = STATUS_BADGE[brief.project.status] ?? STATUS_BADGE.active;

  const segments = [
    { key: 'done', label: 'Done', count: stats.done, color: 'status.done' },
    { key: 'in_review', label: 'In Review', count: stats.in_review, color: 'status.inReview' },
    { key: 'in_progress', label: 'In Progress', count: stats.in_progress, color: 'status.inProgress' },
    { key: 'todo', label: 'Todo', count: stats.todo, color: 'status.todo' },
    { key: 'backlog', label: 'Backlog', count: stats.backlog, color: 'border.strong' },
  ].filter((s) => s.count > 0);

  const lastActivityAt = brief.recentActivity[0]?.createdAt ?? null;
  const openMilestones = (milestones ?? []).filter((m) => m.status === 'open');
  const attentionCount = (blockers?.blockedTasks.length ?? 0) + overdueTasks.length;

  const saveDescription = async () => {
    setSavingDesc(true);
    try {
      await updateProject({
        organizationId,
        projectId,
        description: descDraft.trim(),
      });
      setEditingDesc(false);
    } finally {
      setSavingDesc(false);
    }
  };

  return (
    <Box p={{ base: '20px', md: '28px' }} maxW="1320px" w="100%" mx="auto">
      {/* Top Project Header */}
      <Flex justify="space-between" align="flex-start" mb="22px" gap="16px" wrap="wrap">
        <Box flex="1" minW="260px">
          <HStack gap="10px" mb="6px" wrap="wrap">
            <Text
              fontFamily="mono"
              fontSize="12px"
              px="7px"
              py="1px"
              borderRadius="xs"
              bg="bg.surface"
              border="1px solid"
              borderColor="border.default"
              color="fg.muted"
            >
              {brief.project.key}
            </Text>
            <Text fontSize="22px" fontWeight="600" letterSpacing="-0.02em">
              {brief.project.name}
            </Text>
            <Text
              fontFamily="mono"
              fontSize="11px"
              px="8px"
              py="1px"
              borderRadius="full"
              bg={statusBadge.bg}
              border="1px solid"
              borderColor={statusBadge.border}
              color={statusBadge.color}
              fontWeight="500"
            >
              {statusBadge.label}
            </Text>
          </HStack>

          {/* Inline-Editable Description */}
          {editingDesc ? (
            <VStack align="stretch" gap="8px" maxW="640px" mt="6px">
              <Textarea
                autoFocus
                rows={3}
                fontSize="13.5px"
                bg="bg.input"
                borderColor="accent.solid"
                placeholder="Describe this project's goal, scope, and key context…"
                value={descDraft}
                onChange={(e) => setDescDraft(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                    e.preventDefault();
                    void saveDescription();
                  } else if (e.key === 'Escape') {
                    setEditingDesc(false);
                    setDescDraft(brief.project.description);
                  }
                }}
              />
              <HStack gap="6px">
                <Button
                  size="xs"
                  bg="accent.solid"
                  color="#FFFFFF"
                  disabled={savingDesc}
                  onClick={() => void saveDescription()}
                >
                  {savingDesc ? 'Saving…' : 'Save'}
                </Button>
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    setEditingDesc(false);
                    setDescDraft(brief.project.description);
                  }}
                >
                  Cancel
                </Button>
              </HStack>
            </VStack>
          ) : (
            <HStack
              gap="6px"
              display="inline-flex"
              cursor={canEdit ? 'pointer' : 'default'}
              color={brief.project.description ? 'fg.secondary' : 'fg.muted'}
              _hover={canEdit ? { color: 'fg.default' } : undefined}
              onClick={() => {
                if (canEdit) setEditingDesc(true);
              }}
              title={canEdit ? 'Click to edit description' : undefined}
            >
              <Text fontSize="14px" maxW="680px">
                {brief.project.description || 'Add a short project description…'}
              </Text>
              {canEdit ? <PencilSimple size={13} /> : null}
            </HStack>
          )}
        </Box>

        <HStack gap="8px" wrap="wrap">
          {stats.draft > 0 ? (
            <Button
              size="xs"
              bg="agent.subtle"
              border="1px solid"
              borderColor="agent.border"
              color="agent.tint"
              onClick={() => onNavigateTab('drafts')}
            >
              <Tray size={13} />
              {stats.draft} Agent {stats.draft === 1 ? 'Draft' : 'Drafts'}
            </Button>
          ) : null}
          <MemberPresenceStrip
            organizationId={organizationId}
            projectId={projectId}
            lastUpdatedAt={lastActivityAt}
            canInvite={canInvite}
            onInviteClick={onInviteClick}
          />
          <Button size="xs" variant="outline" onClick={() => onNavigateTab('calendar')}>
            <CalendarBlank size={13} />
            Calendar
          </Button>
          <Button
            size="xs"
            bg="accent.solid"
            color="#FFFFFF"
            _hover={{ bg: 'accent.hover' }}
            onClick={() => onNavigateTab('tasks')}
          >
            <Kanban size={13} />
            Open Board
          </Button>
        </HStack>
      </Flex>

      {/* Calm Delivery Signals Strip (renders only when deterministic risk signals trigger) */}
      {report &&
      (report.riskSignals.staleInProgress.length > 0 ||
        report.riskSignals.staleInReview.length > 0 ||
        report.riskSignals.unassignedUrgent.length > 0 ||
        report.riskSignals.overloadedMembers.length > 0 ||
        (report.cyclePace &&
          (report.cyclePace.paceStatus === 'behind' ||
            report.cyclePace.addedMidCycleCount > 0))) ? (
        <Flex
          mb="16px"
          px="14px"
          py="10px"
          bg="bg.surface"
          border="1px solid"
          borderColor="warning.border"
          borderRadius="md"
          align="center"
          justify="space-between"
          wrap="wrap"
          gap="10px"
        >
          <HStack gap="8px" wrap="wrap">
            <HStack gap="5px" color="warning.fg">
              <WarningCircle size={14} />
              <Text fontSize="12px" fontWeight="600">
                Delivery Signals
              </Text>
            </HStack>
            {report.riskSignals.staleInProgress.length > 0 ? (
              <Text
                fontFamily="mono"
                fontSize="11px"
                px="6px"
                py="1px"
                borderRadius="sm"
                bg="warning.bg"
                color="warning.fg"
                cursor="pointer"
                onClick={() => onOpenTask(report.riskSignals.staleInProgress[0]!.key)}
                title={report.riskSignals.staleInProgress
                  .map((t) => `${t.key} (${t.daysStale}d)`)
                  .join(', ')}
              >
                {report.riskSignals.staleInProgress.length} stale in-progress
              </Text>
            ) : null}
            {report.riskSignals.staleInReview.length > 0 ? (
              <Text
                fontFamily="mono"
                fontSize="11px"
                px="6px"
                py="1px"
                borderRadius="sm"
                bg="warning.bg"
                color="warning.fg"
                cursor="pointer"
                onClick={() => onOpenTask(report.riskSignals.staleInReview[0]!.key)}
              >
                {report.riskSignals.staleInReview.length} stale in-review
              </Text>
            ) : null}
            {report.riskSignals.unassignedUrgent.length > 0 ? (
              <Text
                fontFamily="mono"
                fontSize="11px"
                px="6px"
                py="1px"
                borderRadius="sm"
                bg="danger.bg"
                color="danger.fg"
                cursor="pointer"
                onClick={() => onOpenTask(report.riskSignals.unassignedUrgent[0]!.key)}
              >
                {report.riskSignals.unassignedUrgent.length} unassigned high/urgent
              </Text>
            ) : null}
            {report.riskSignals.overloadedMembers.length > 0 ? (
              <Text
                fontFamily="mono"
                fontSize="11px"
                px="6px"
                py="1px"
                borderRadius="sm"
                bg="danger.bg"
                color="danger.fg"
                cursor="pointer"
                onClick={() => onNavigateTab('planning')}
              >
                {report.riskSignals.overloadedMembers.length} overloaded{' '}
                {report.riskSignals.overloadedMembers.length === 1 ? 'member' : 'members'}
              </Text>
            ) : null}
            {report.cyclePace ? (
              <Text
                fontFamily="mono"
                fontSize="11px"
                px="6px"
                py="1px"
                borderRadius="sm"
                bg="bg.input"
                border="1px solid"
                borderColor="border.subtle"
                color={report.cyclePace.paceStatus === 'behind' ? 'warning.fg' : 'fg.secondary'}
                cursor="pointer"
                onClick={() => onNavigateTab('planning')}
              >
                {report.cyclePace.cycleName}: {report.cyclePace.actualProgressPct}% done (pace{' '}
                {report.cyclePace.paceStatus.replace('_', ' ')})
                {report.cyclePace.addedMidCycleCount > 0
                  ? ` · +${report.cyclePace.addedMidCycleCount} mid-cycle`
                  : ''}
              </Text>
            ) : null}
          </HStack>
        </Flex>
      ) : null}

      {/* Balanced Linear-Style 2-Column Grid (Main ~66% + Context Rail ~34%) */}
      <Flex gap="24px" direction={{ base: 'column', lg: 'row' }} align="flex-start">
        {/* MAIN COLUMN */}
        <VStack flex="1" minW="0" align="stretch" gap="20px">
          {/* Metric Strip + Segmented Progress Bar */}
          <Box
            bg="bg.surface"
            border="1px solid"
            borderColor="border.subtle"
            borderRadius="md"
            overflow="hidden"
          >
            <Flex wrap="wrap">
              {[
                { label: 'Total Tasks', value: stats.total, color: 'fg.default' },
                { label: 'Active', value: activeCount, color: 'status.inProgress' },
                { label: 'In Review', value: stats.in_review, color: 'status.inReview' },
                { label: 'Done', value: stats.done, color: 'status.done' },
                {
                  label: 'Blocked',
                  value: brief.blockedTaskCount,
                  color: brief.blockedTaskCount > 0 ? 'priority.urgent' : 'fg.muted',
                },
              ].map((metric, idx) => (
                <Box
                  key={metric.label}
                  flex="1"
                  minW="104px"
                  px="18px"
                  py="14px"
                  borderLeft={idx > 0 ? '1px solid' : 'none'}
                  borderColor="border.subtle"
                >
                  <Text fontSize="11.5px" color="fg.muted" mb="3px">
                    {metric.label}
                  </Text>
                  <Text fontFamily="mono" fontSize="22px" fontWeight="600" color={metric.color}>
                    {metric.value}
                  </Text>
                </Box>
              ))}
            </Flex>

            {/* Segmented Breakdown Bar */}
            <Box
              px="18px"
              py="12px"
              borderTop="1px solid"
              borderColor="border.subtle"
              bg="bg.sidebar"
            >
              <Flex h="6px" borderRadius="full" bg="bg.input" overflow="hidden" gap="2px" mb="8px">
                {nonCancelled === 0 ? (
                  <Box flex="1" bg="border.subtle" />
                ) : (
                  segments.map((seg) => (
                    <Box
                      key={seg.key}
                      bg={seg.color}
                      w={`${(seg.count / nonCancelled) * 100}%`}
                      title={`${seg.label}: ${seg.count}`}
                    />
                  ))
                )}
              </Flex>
              <Flex justify="space-between" align="center" gap="10px" wrap="wrap">
                <HStack gap="12px" wrap="wrap">
                  {segments.map((seg) => (
                    <HStack key={seg.key} gap="5px" fontSize="11.5px" color="fg.secondary">
                      <Box w="7px" h="7px" borderRadius="full" bg={seg.color} />
                      <Text>
                        {seg.count} {seg.label.toLowerCase()}
                      </Text>
                    </HStack>
                  ))}
                  {stats.cancelled > 0 ? (
                    <Text fontSize="11.5px" color="fg.muted">
                      {stats.cancelled} cancelled
                    </Text>
                  ) : null}
                </HStack>
                <Text fontFamily="mono" fontSize="12px" fontWeight="600" color="fg.default">
                  {completionPct}% complete
                </Text>
              </Flex>
            </Box>
          </Box>

          {/* Active Cycle Spotlight */}
          <Box
            p="16px 18px"
            bg="bg.surface"
            border="1px solid"
            borderColor={activeCycle ? 'accent.border' : 'border.subtle'}
            borderRadius="md"
          >
            <Flex justify="space-between" align="center" mb={activeCycle ? '10px' : '4px'} gap="10px" wrap="wrap">
              <HStack gap="8px">
                <Repeat size={15} />
                <Text fontSize="13.5px" fontWeight="600">
                  {activeCycle ? activeCycle.name : 'Active Cycle'}
                </Text>
                {activeCycle ? (
                  <>
                    <Text
                      fontFamily="mono"
                      fontSize="10px"
                      px="6px"
                      py="1px"
                      borderRadius="full"
                      bg="accent.subtle"
                      color="accent.solid"
                      fontWeight="600"
                    >
                      ACTIVE
                    </Text>
                    <Text fontFamily="mono" fontSize="11.5px" color="fg.muted">
                      {activeCycle.startDate} → {activeCycle.endDate}
                    </Text>
                  </>
                ) : null}
              </HStack>
              {activeCycle && onOpenBoardForCycle ? (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => onOpenBoardForCycle(activeCycle.id)}
                >
                  Open on Board
                  <ArrowRight size={12} />
                </Button>
              ) : (
                <Button size="xs" variant="ghost" onClick={() => onNavigateTab('planning')}>
                  {activeCycle ? 'Manage' : 'Start a Cycle'}
                  <ArrowRight size={12} />
                </Button>
              )}
            </Flex>

            {activeCycle ? (
              <>
                {activeCycle.goal ? (
                  <Text fontSize="13px" color="fg.secondary" mb="10px">
                    {activeCycle.goal}
                  </Text>
                ) : null}
                <Flex align="center" gap="12px">
                  <Box flex="1" h="5px" borderRadius="full" bg="bg.input" overflow="hidden">
                    <Box
                      h="100%"
                      bg="accent.solid"
                      w={`${Math.round(activeCycle.taskCounts.completionRate * 100)}%`}
                    />
                  </Box>
                  <Text fontFamily="mono" fontSize="11.5px" color="fg.secondary" flexShrink={0}>
                    {activeCycle.taskCounts.done}/{activeCycle.taskCounts.total} done (
                    {Math.round(activeCycle.taskCounts.completionRate * 100)}%)
                  </Text>
                </Flex>
              </>
            ) : (
              <Text fontSize="12.5px" color="fg.muted">
                No active sprint running. Create a cycle in Planning to track timeboxed progress.
              </Text>
            )}
          </Box>

          {/* Milestones */}
          <Box>
            <Flex justify="space-between" align="center" mb="8px">
              <HStack gap="6px">
                <Flag size={14} />
                <Text fontSize="13px" fontWeight="600">
                  Milestones ({openMilestones.length} open)
                </Text>
              </HStack>
              <Button
                size="xs"
                variant="ghost"
                color="fg.secondary"
                onClick={() => onNavigateTab('planning')}
              >
                All milestones
              </Button>
            </Flex>
            <VStack
              align="stretch"
              bg="bg.surface"
              border="1px solid"
              borderColor="border.subtle"
              borderRadius="md"
              gap="0"
            >
              {!milestones || milestones.length === 0 ? (
                <Flex px="14px" py="12px" justify="space-between" align="center">
                  <Text fontSize="12.5px" color="fg.muted">
                    No milestones yet. Add release checkpoints in Planning.
                  </Text>
                  <Button size="xs" variant="outline" onClick={() => onNavigateTab('planning')}>
                    Create
                  </Button>
                </Flex>
              ) : (
                milestones.slice(0, 5).map((m, idx, arr) => {
                  const pct = Math.round(m.taskCounts.completionRate * 100);
                  return (
                    <Flex
                      key={m.id}
                      px="14px"
                      py="10px"
                      align="center"
                      justify="space-between"
                      gap="14px"
                      cursor="pointer"
                      borderBottom={idx < arr.length - 1 ? '1px solid' : 'none'}
                      borderColor="border.subtle"
                      _hover={{ bg: 'bg.surface.hover' }}
                      onClick={() =>
                        onOpenBoardForMilestone
                          ? onOpenBoardForMilestone(m.id)
                          : onNavigateTab('planning')
                      }
                    >
                      <HStack gap="8px" minW="0" flex="1">
                        <Text
                          fontSize="13px"
                          fontWeight="500"
                          color={m.status === 'completed' ? 'fg.muted' : 'fg.default'}
                          textDecoration={m.status === 'completed' ? 'line-through' : 'none'}
                          truncate
                        >
                          {m.name}
                        </Text>
                        {m.targetDate ? (
                          <Text fontFamily="mono" fontSize="11px" color="fg.muted" flexShrink={0}>
                            {m.targetDate}
                          </Text>
                        ) : null}
                      </HStack>
                      <HStack gap="10px" flexShrink={0}>
                        <Box w="88px" h="4px" borderRadius="full" bg="bg.input" overflow="hidden">
                          <Box
                            h="100%"
                            bg={m.status === 'completed' ? 'status.done' : 'accent.solid'}
                            w={`${pct}%`}
                          />
                        </Box>
                        <Text fontFamily="mono" fontSize="11px" color="fg.muted" w="52px" textAlign="right">
                          {m.taskCounts.done}/{m.taskCounts.total}
                        </Text>
                      </HStack>
                    </Flex>
                  );
                })
              )}
            </VStack>
          </Box>

          {/* Smart Needs Attention + Upcoming Deadlines */}
          <Box>
            <Flex justify="space-between" align="center" mb="8px">
              <HStack gap="6px">
                {attentionCount > 0 ? (
                  <WarningCircle size={14} color="var(--chakra-colors-danger-fg)" />
                ) : (
                  <CheckCircle size={14} color="var(--chakra-colors-success-fg)" />
                )}
                <Text fontSize="13px" fontWeight="600">
                  {attentionCount > 0
                    ? `Needs Attention (${attentionCount})`
                    : 'Upcoming Deadlines'}
                </Text>
              </HStack>
              <Button
                size="xs"
                variant="ghost"
                color="fg.secondary"
                onClick={() => onNavigateTab('calendar')}
              >
                Open Calendar
              </Button>
            </Flex>

            {attentionCount === 0 && upcomingTasks.length === 0 ? (
              <Flex
                px="14px"
                py="10px"
                bg="bg.surface"
                border="1px solid"
                borderColor="border.subtle"
                borderRadius="md"
                align="center"
                justify="space-between"
              >
                <HStack gap="8px" color="success.fg" fontSize="12.5px">
                  <CheckCircle size={14} />
                  <Text color="fg.secondary">
                    All clear — 0 blockers and no overdue or upcoming due dates.
                  </Text>
                </HStack>
              </Flex>
            ) : (
              <VStack
                align="stretch"
                bg="bg.surface"
                border="1px solid"
                borderColor="border.subtle"
                borderRadius="md"
                gap="0"
              >
                {(blockers?.blockedTasks ?? []).map((entry) => (
                  <Flex
                    key={`blk-${entry.task.id}`}
                    px="14px"
                    py="9px"
                    align="center"
                    justify="space-between"
                    gap="10px"
                    cursor="pointer"
                    borderBottom="1px solid"
                    borderColor="border.subtle"
                    _hover={{ bg: 'bg.surface.hover' }}
                    onClick={() => onOpenTask(entry.task.key)}
                  >
                    <HStack gap="8px" minW="0">
                      <StatusIcon status={entry.task.status as any} size={14} />
                      <Text fontFamily="mono" fontSize="11.5px" color="fg.muted">
                        {entry.task.key}
                      </Text>
                      <Text fontSize="13px" fontWeight="500" truncate>
                        {entry.task.title}
                      </Text>
                    </HStack>
                    <Text
                      fontFamily="mono"
                      fontSize="11px"
                      px="6px"
                      py="1px"
                      borderRadius="xs"
                      bg="danger.bg"
                      color="danger.fg"
                      flexShrink={0}
                    >
                      blocked by {entry.waitingOn.map((w) => w.key).join(', ')}
                    </Text>
                  </Flex>
                ))}

                {overdueTasks.map((t) => (
                  <Flex
                    key={`ov-${t.id}`}
                    px="14px"
                    py="9px"
                    align="center"
                    justify="space-between"
                    gap="10px"
                    cursor="pointer"
                    borderBottom="1px solid"
                    borderColor="border.subtle"
                    _hover={{ bg: 'bg.surface.hover' }}
                    onClick={() => onOpenTask(t.key)}
                  >
                    <HStack gap="8px" minW="0">
                      <StatusIcon status={t.status} size={14} />
                      <Text fontFamily="mono" fontSize="11.5px" color="fg.muted">
                        {t.key}
                      </Text>
                      <Text fontSize="13px" fontWeight="500" truncate>
                        {t.title}
                      </Text>
                    </HStack>
                    <HStack gap="8px" flexShrink={0}>
                      <Text fontFamily="mono" fontSize="11px" color="danger.fg">
                        overdue · {t.dueDate}
                      </Text>
                      <PriorityIcon priority={t.priority} size={12} />
                    </HStack>
                  </Flex>
                ))}

                {upcomingTasks.map((t, idx, arr) => (
                  <Flex
                    key={`up-${t.id}`}
                    px="14px"
                    py="9px"
                    align="center"
                    justify="space-between"
                    gap="10px"
                    cursor="pointer"
                    borderBottom={idx < arr.length - 1 ? '1px solid' : 'none'}
                    borderColor="border.subtle"
                    _hover={{ bg: 'bg.surface.hover' }}
                    onClick={() => onOpenTask(t.key)}
                  >
                    <HStack gap="8px" minW="0">
                      <StatusIcon status={t.status} size={14} />
                      <Text fontFamily="mono" fontSize="11.5px" color="fg.muted">
                        {t.key}
                      </Text>
                      <Text fontSize="13px" fontWeight="500" truncate>
                        {t.title}
                      </Text>
                    </HStack>
                    <HStack gap="8px" flexShrink={0}>
                      <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                        due {t.dueDate}
                      </Text>
                      <PriorityIcon priority={t.priority} size={12} />
                    </HStack>
                  </Flex>
                ))}
              </VStack>
            )}
          </Box>
        </VStack>

        {/* RIGHT CONTEXT RAIL (~350px) */}
        <VStack
          w={{ base: '100%', lg: '350px' }}
          minW={{ lg: '350px' }}
          align="stretch"
          gap="20px"
        >
          {/* Project Properties */}
          <Box
            p="14px 16px"
            bg="bg.surface"
            border="1px solid"
            borderColor="border.subtle"
            borderRadius="md"
          >
            <Text
              fontFamily="mono"
              fontSize="11px"
              color="fg.muted"
              textTransform="uppercase"
              mb="10px"
            >
              Properties
            </Text>
            <VStack align="stretch" gap="10px">
              <Flex justify="space-between" align="center" gap="10px">
                <Text fontSize="12.5px" color="fg.secondary">
                  Status
                </Text>
                {canEdit ? (
                  <select
                    value={brief.project.status}
                    onChange={(e) =>
                      void updateProject({
                        organizationId,
                        projectId,
                        status: e.target.value as ProjectStatus,
                      })
                    }
                    style={{ ...nativeSelectStyle, width: '148px', height: '28px', fontSize: '12px' }}
                  >
                    <option value="planning">Planning</option>
                    <option value="active">Active</option>
                    <option value="on_hold">On Hold</option>
                    <option value="completed">Completed</option>
                    <option value="archived">Archived</option>
                  </select>
                ) : (
                  <Text fontSize="12.5px" fontWeight="500">
                    {statusBadge.label}
                  </Text>
                )}
              </Flex>

              <Flex justify="space-between" align="center" gap="10px">
                <Text fontSize="12.5px" color="fg.secondary">
                  Start date
                </Text>
                {canEdit ? (
                  <Input
                    type="date"
                    w="148px"
                    h="28px"
                    fontSize="12px"
                    value={brief.project.startDate ?? ''}
                    onChange={(e) =>
                      void updateProject({
                        organizationId,
                        projectId,
                        startDate: e.target.value || null,
                      })
                    }
                  />
                ) : (
                  <Text fontFamily="mono" fontSize="12px" color="fg.muted">
                    {brief.project.startDate ?? '—'}
                  </Text>
                )}
              </Flex>

              <Flex justify="space-between" align="center" gap="10px">
                <Text fontSize="12.5px" color="fg.secondary">
                  Target date
                </Text>
                {canEdit ? (
                  <Input
                    type="date"
                    w="148px"
                    h="28px"
                    fontSize="12px"
                    value={brief.project.targetDate ?? ''}
                    onChange={(e) =>
                      void updateProject({
                        organizationId,
                        projectId,
                        targetDate: e.target.value || null,
                      })
                    }
                  />
                ) : (
                  <Text fontFamily="mono" fontSize="12px" color="fg.muted">
                    {brief.project.targetDate ?? '—'}
                  </Text>
                )}
              </Flex>
            </VStack>
          </Box>

          {/* Documentation */}
          <Box>
            <Flex justify="space-between" align="center" mb="8px">
              <HStack gap="6px">
                <FileText size={14} />
                <Text fontSize="13px" fontWeight="600">
                  Documentation ({brief.documents.length})
                </Text>
              </HStack>
              <Button
                size="xs"
                variant="ghost"
                color="fg.secondary"
                onClick={() => onNavigateTab('documents')}
              >
                View all
              </Button>
            </Flex>
            <VStack
              align="stretch"
              bg="bg.surface"
              border="1px solid"
              borderColor="border.subtle"
              borderRadius="md"
              gap="0"
            >
              {brief.documents.length === 0 ? (
                <Box px="12px" py="12px">
                  <Text fontSize="12px" color="fg.muted">
                    No specs or docs yet.
                  </Text>
                </Box>
              ) : (
                brief.documents.slice(0, 5).map((doc, idx, arr) => (
                  <Flex
                    key={doc.id}
                    minH="36px"
                    px="12px"
                    py="6px"
                    align="center"
                    justify="space-between"
                    gap="8px"
                    cursor="pointer"
                    borderBottom={idx < arr.length - 1 ? '1px solid' : 'none'}
                    borderColor="border.subtle"
                    _hover={{ bg: 'bg.surface.hover' }}
                    onClick={() =>
                      onOpenDocument ? onOpenDocument(doc.id) : onNavigateTab('documents')
                    }
                  >
                    <Text fontSize="12.5px" fontWeight="500" truncate>
                      {doc.title}
                    </Text>
                    <Text fontFamily="mono" fontSize="10.5px" color="fg.muted" flexShrink={0}>
                      v{doc.currentVersion}
                    </Text>
                  </Flex>
                ))
              )}
            </VStack>
          </Box>

          {/* Connected Repositories */}
          <Box>
            <Flex justify="space-between" align="center" mb="8px">
              <HStack gap="6px">
                <GitBranch size={14} />
                <Text fontSize="13px" fontWeight="600">
                  Repositories ({brief.repositories.length})
                </Text>
              </HStack>
              <Button
                size="xs"
                variant="ghost"
                color="fg.secondary"
                onClick={() => onNavigateTab('development')}
              >
                Development
              </Button>
            </Flex>
            <VStack
              align="stretch"
              bg="bg.surface"
              border="1px solid"
              borderColor="border.subtle"
              borderRadius="md"
              gap="0"
            >
              {brief.repositories.length === 0 ? (
                <Flex px="12px" py="10px" align="center" justify="space-between" gap="8px">
                  <Text fontSize="12px" color="fg.muted">
                    No GitHub repo linked.
                  </Text>
                  <Button
                    size="xs"
                    variant="outline"
                    h="24px"
                    fontSize="11.5px"
                    onClick={() => onNavigateTab('development')}
                  >
                    Connect →
                  </Button>
                </Flex>
              ) : (
                brief.repositories.map((r, idx, arr) => (
                  <Flex
                    key={r.id}
                    minH="36px"
                    px="12px"
                    py="6px"
                    align="center"
                    justify="space-between"
                    gap="8px"
                    borderBottom={idx < arr.length - 1 ? '1px solid' : 'none'}
                    borderColor="border.subtle"
                  >
                    <Text fontFamily="mono" fontSize="11.5px" truncate>
                      {r.fullName}
                    </Text>
                    <Text fontFamily="mono" fontSize="10.5px" color="fg.muted" flexShrink={0}>
                      {r.openPrCount} PRs
                    </Text>
                  </Flex>
                ))
              )}
            </VStack>
          </Box>

          {/* Human-Readable Recent Activity */}
          <Box>
            <Flex justify="space-between" align="center" mb="8px">
              <Text fontSize="13px" fontWeight="600">
                Recent Activity
              </Text>
              <Button
                size="xs"
                variant="ghost"
                color="fg.secondary"
                onClick={() => onNavigateTab('activity')}
              >
                Full log
              </Button>
            </Flex>
            <VStack
              align="stretch"
              bg="bg.surface"
              border="1px solid"
              borderColor="border.subtle"
              borderRadius="md"
              gap="0"
            >
              {brief.recentActivity.length === 0 ? (
                <Box px="12px" py="12px">
                  <Text fontSize="12px" color="fg.muted">
                    No activity logged yet.
                  </Text>
                </Box>
              ) : (
                brief.recentActivity.slice(0, 8).map((ev, idx, arr) => {
                  const summary = formatActivitySummary(ev.action, ev.metadata);
                  return (
                    <Flex
                      key={ev.id}
                      px="12px"
                      py="8px"
                      align="flex-start"
                      justify="space-between"
                      gap="8px"
                      borderBottom={idx < arr.length - 1 ? '1px solid' : 'none'}
                      borderColor="border.subtle"
                    >
                      <Box minW="0" flex="1">
                        <HStack gap="6px" wrap="wrap" align="center">
                          <ActorBadge
                            actorType={ev.actorType}
                            label={ev.mcpToken?.name ?? ev.actor?.displayName}
                          />
                          <Text fontSize="12px" color="fg.secondary" lineHeight="17px">
                            {summary.text}
                          </Text>
                          {summary.taskKey ? (
                            <Text
                              fontFamily="mono"
                              fontSize="11px"
                              px="5px"
                              borderRadius="xs"
                              bg="bg.input"
                              border="1px solid"
                              borderColor="border.subtle"
                              color="fg.default"
                              cursor="pointer"
                              _hover={{ borderColor: 'accent.solid', color: 'accent.solid' }}
                              onClick={() => onOpenTask(summary.taskKey!)}
                            >
                              {summary.taskKey}
                            </Text>
                          ) : null}
                        </HStack>
                      </Box>
                      <Text
                        fontFamily="mono"
                        fontSize="10.5px"
                        color="fg.muted"
                        flexShrink={0}
                        pt="2px"
                      >
                        {formatRelativeTime(ev.createdAt)}
                      </Text>
                    </Flex>
                  );
                })
              )}
            </VStack>
          </Box>
        </VStack>
      </Flex>

      <Box mt="14px">
        <ProjectLifecyclePanels
          organizationId={organizationId}
          projectId={projectId}
          projectName={brief.project.name}
          projectStatus={brief.project.status}
          health={brief.project.health}
          leadProfileId={brief.project.lead?.profileId ?? null}
          goals={brief.project.goals}
          retrospectiveDocId={brief.project.retrospectiveDocId}
          canWrite={canWrite || canEdit}
          canAdmin={canEdit}
          stats={{
            total: stats.total,
            done: stats.done,
            cancelled: stats.cancelled,
          }}
          onOpenDocument={onOpenDocument}
        />
      </Box>

      <Box mt="14px">
        <AgentPlaybooksBar
          projectId={projectId}
          projectKey={brief.project.key}
          projectName={brief.project.name}
        />
      </Box>

      <Box mt="14px">
        <ProjectMembersCard organizationId={organizationId} projectId={projectId} />
      </Box>
    </Box>
  );
}
