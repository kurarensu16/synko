import { Box, Button, Flex, HStack, Input, Text, VStack } from '@chakra-ui/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import {
  CalendarBlank,
  ChatCircle,
  CheckSquare,
  Eye,
  FileText,
  Funnel,
  GitBranch,
  Kanban,
  ListBullets,
  MagnifyingGlass,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  UploadSimple,
  User,
  X,
} from '@phosphor-icons/react';
import type { TaskStatus, TaskType } from '@synko/shared';
import { useMutation, useQuery } from 'convex/react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CompactAvatar, MemberPresenceStrip } from '../../components/MemberPresenceStrip';
import { GitHubPrIcon } from '../../components/icons/GitHubIcons';
import { PriorityIcon } from '../../components/icons/PriorityIcon';
import { StatusIcon } from '../../components/icons/StatusIcon';
import { nativeSelectStyle } from '../../lib/format';
import { CreateTaskModal } from './CreateTaskModal';
import { ImportTasksModal } from './ImportTasksModal';

type CreatableStatus = 'backlog' | 'todo' | 'in_progress' | 'in_review';

const TASK_TYPE_META: Record<
  TaskType,
  { label: string; short: string; bg: string; border: string; fg: string }
> = {
  feature: {
    label: 'Feature',
    short: 'FEAT',
    bg: 'accent.subtle',
    border: 'accent.border',
    fg: 'accent.solid',
  },
  bug: {
    label: 'Bug',
    short: 'BUG',
    bg: 'danger.bg',
    border: 'danger.border',
    fg: 'danger.fg',
  },
  chore: {
    label: 'Chore',
    short: 'CHORE',
    bg: 'bg.surface.active',
    border: 'border.default',
    fg: 'fg.secondary',
  },
  security: {
    label: 'Security',
    short: 'SEC',
    bg: 'warning.bg',
    border: 'warning.border',
    fg: 'warning.fg',
  },
};

const BOARD_COLUMNS: Array<{
  status: TaskStatus;
  label: string;
  creatable: boolean;
  pillBg: string;
  pillBorder: string;
  pillColor: string;
}> = [
  {
    status: 'backlog',
    label: 'Backlog',
    creatable: true,
    pillBg: 'bg.surface.active',
    pillBorder: 'border.strong',
    pillColor: 'fg.default',
  },
  {
    status: 'todo',
    label: 'Todo',
    creatable: true,
    pillBg: 'bg.surface.active',
    pillBorder: 'border.default',
    pillColor: 'fg.default',
  },
  {
    status: 'in_progress',
    label: 'In Progress',
    creatable: true,
    pillBg: 'accent.subtle',
    pillBorder: 'accent.border',
    pillColor: 'accent.solid',
  },
  {
    status: 'in_review',
    label: 'In Review',
    creatable: true,
    pillBg: 'warning.bg',
    pillBorder: 'warning.border',
    pillColor: 'warning.fg',
  },
  {
    status: 'done',
    label: 'Done',
    creatable: false,
    pillBg: 'success.bg',
    pillBorder: 'success.border',
    pillColor: 'success.fg',
  },
];

interface BoardDisplayPrefs {
  hideEmptyColumns: boolean;
  showBacklog: boolean;
  showPriority: boolean;
  showLabels: boolean;
  showSubtasks: boolean;
  showDueDate: boolean;
  showLinkedPrs: boolean;
}

const DISPLAY_STORAGE_KEY = 'synko.boardDisplay';
const DEFAULT_DISPLAY_PREFS: BoardDisplayPrefs = {
  hideEmptyColumns: false,
  showBacklog: true,
  showPriority: true,
  showLabels: true,
  showSubtasks: true,
  showDueDate: true,
  showLinkedPrs: true,
};

function loadDisplayPrefs(): BoardDisplayPrefs {
  try {
    const raw = window.localStorage.getItem(DISPLAY_STORAGE_KEY);
    if (!raw) return DEFAULT_DISPLAY_PREFS;
    return { ...DEFAULT_DISPLAY_PREFS, ...(JSON.parse(raw) as Partial<BoardDisplayPrefs>) };
  } catch {
    return DEFAULT_DISPLAY_PREFS;
  }
}

interface ProjectTasksViewProps {
  organizationId: Id<'organizations'>;
  projectId: Id<'projects'>;
  projectKey?: string;
  currentProfileId?: Id<'profiles'> | null;
  canWrite?: boolean;
  canInvite?: boolean;
  initialCycleId?: Id<'cycles'> | null;
  initialMilestoneId?: Id<'milestones'> | null;
  onOpenTask: (taskKey: string) => void;
  onInviteClick?: () => void;
  createOpen: boolean;
  onOpenCreate: () => void;
  onCloseCreate: () => void;
}

export function ProjectTasksView({
  organizationId,
  projectId,
  projectKey,
  currentProfileId = null,
  canWrite = true,
  canInvite = false,
  initialCycleId,
  initialMilestoneId,
  onOpenTask,
  onInviteClick,
  createOpen,
  onOpenCreate,
  onCloseCreate,
}: ProjectTasksViewProps) {
  const [viewMode, setViewMode] = useState<'board' | 'list'>('board');
  const [search, setSearch] = useState('');
  const [selectedStatuses, setSelectedStatuses] = useState<TaskStatus[]>([]);
  const [selectedTypes, setSelectedTypes] = useState<TaskType[]>([]);
  const [mineOnly, setMineOnly] = useState(false);
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  const [selectedLabelId, setSelectedLabelId] = useState<string>('');
  const [selectedCycleId, setSelectedCycleId] = useState<string>(initialCycleId ?? '');
  const [selectedMilestoneId, setSelectedMilestoneId] = useState<string>(initialMilestoneId ?? '');
  const [dragTaskId, setDragTaskId] = useState<Id<'tasks'> | null>(null);
  const [dropColumn, setDropColumn] = useState<TaskStatus | null>(null);
  const [defaultCreateStatus, setDefaultCreateStatus] = useState<CreatableStatus>('todo');

  // Inline quick-add per column
  const [inlineAddColumn, setInlineAddColumn] = useState<CreatableStatus | null>(null);
  const [inlineTitle, setInlineTitle] = useState('');
  const [inlineSaving, setInlineSaving] = useState(false);

  // Popovers & Import modal
  const [filterOpen, setFilterOpen] = useState(false);
  const [displayOpen, setDisplayOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [displayPrefs, setDisplayPrefs] = useState<BoardDisplayPrefs>(loadDisplayPrefs);

  useEffect(() => {
    try {
      window.localStorage.setItem(DISPLAY_STORAGE_KEY, JSON.stringify(displayPrefs));
    } catch {
      // Ignore storage errors
    }
  }, [displayPrefs]);

  useEffect(() => {
    setSelectedCycleId(initialCycleId ?? '');
  }, [initialCycleId, projectId]);

  useEffect(() => {
    setSelectedMilestoneId(initialMilestoneId ?? '');
  }, [initialMilestoneId, projectId]);

  const workspaceLabels = useQuery(api.api.tasks.listLabels, {
    organizationId,
    projectId,
  });
  const projectCycles = useQuery(api.api.projects.listCycles, {
    organizationId,
    projectId,
  });
  const projectMilestones = useQuery(api.api.projects.listMilestones, {
    organizationId,
    projectId,
  });

  const taskData = useQuery(api.api.tasks.listByProject, {
    organizationId,
    projectId,
    ...(selectedStatuses.length > 0 ? { status: selectedStatuses } : {}),
    ...(selectedTypes.length > 0 ? { taskType: selectedTypes } : {}),
    ...(mineOnly && currentProfileId ? { assigneeId: currentProfileId } : {}),
    ...(search.trim() ? { search: search.trim() } : {}),
    ...(selectedLabelId ? { labelId: selectedLabelId as Id<'labels'> } : {}),
    ...(selectedCycleId ? { cycleId: selectedCycleId as Id<'cycles'> } : {}),
    ...(selectedMilestoneId ? { milestoneId: selectedMilestoneId as Id<'milestones'> } : {}),
    overdueOnly,
    unassignedOnly: mineOnly ? false : unassignedOnly,
    limit: 100,
  });

  const createTask = useMutation(api.api.tasks.create);
  const moveCard = useMutation(api.api.tasks.moveCard);

  const toggleStatusFilter = (status: TaskStatus) => {
    setSelectedStatuses((cur) =>
      cur.includes(status) ? cur.filter((s) => s !== status) : [...cur, status],
    );
  };

  const toggleTypeFilter = (taskType: TaskType) => {
    setSelectedTypes((cur) =>
      cur.includes(taskType) ? cur.filter((t) => t !== taskType) : [...cur, taskType],
    );
  };

  const clearAllFilters = () => {
    setSelectedStatuses([]);
    setSelectedTypes([]);
    setMineOnly(false);
    setOverdueOnly(false);
    setUnassignedOnly(false);
    setSelectedLabelId('');
    setSelectedCycleId('');
    setSelectedMilestoneId('');
  };

  const activeFilterCount =
    selectedStatuses.length +
    selectedTypes.length +
    (mineOnly ? 1 : 0) +
    (overdueOnly ? 1 : 0) +
    (unassignedOnly ? 1 : 0) +
    (selectedLabelId ? 1 : 0) +
    (selectedCycleId ? 1 : 0) +
    (selectedMilestoneId ? 1 : 0);

  const lastUpdatedAt = useMemo(() => {
    const tasks = taskData?.tasks ?? [];
    if (tasks.length === 0) return null;
    return tasks.reduce((max, t) => Math.max(max, t.updatedAt), 0);
  }, [taskData]);

  const groupedByStatus = useMemo(() => {
    const map = new Map<TaskStatus, NonNullable<typeof taskData>['tasks']>();
    for (const col of BOARD_COLUMNS) map.set(col.status, []);
    for (const task of taskData?.tasks ?? []) {
      const bucket = map.get(task.status);
      if (bucket) bucket.push(task);
    }
    return map;
  }, [taskData]);

  const visibleColumns = useMemo(() => {
    return BOARD_COLUMNS.filter((col) => {
      if (selectedStatuses.length > 0) {
        return selectedStatuses.includes(col.status);
      }
      if (col.status === 'backlog' && !displayPrefs.showBacklog) return false;
      if (displayPrefs.hideEmptyColumns) {
        const count = groupedByStatus.get(col.status)?.length ?? 0;
        if (count === 0 && inlineAddColumn !== col.status) return false;
      }
      return true;
    });
  }, [displayPrefs, groupedByStatus, inlineAddColumn, selectedStatuses]);

  const handleDropOnColumn = async (targetStatus: TaskStatus) => {
    setDropColumn(null);
    if (!canWrite || !dragTaskId) return;
    const colTasks = groupedByStatus.get(targetStatus) ?? [];
    const tailPos =
      colTasks.length > 0 ? colTasks[colTasks.length - 1]!.position + 1000 : 1000;
    const taskIdToMove = dragTaskId;
    setDragTaskId(null);
    await moveCard({
      organizationId,
      taskId: taskIdToMove,
      status: targetStatus,
      position: tailPos,
    });
  };

  const handleInlineCreate = async (e: FormEvent, status: CreatableStatus) => {
    e.preventDefault();
    const title = inlineTitle.trim();
    if (!title || inlineSaving) return;
    setInlineSaving(true);
    try {
      await createTask({
        organizationId,
        projectId,
        title,
        status,
        priority: 'medium',
      });
      setInlineTitle('');
    } finally {
      setInlineSaving(false);
    }
  };

  const togglePref = (key: keyof BoardDisplayPrefs) => {
    setDisplayPrefs((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  return (
    <Flex
      direction="column"
      flex="1"
      overflow="hidden"
      onClick={() => {
        if (displayOpen) setDisplayOpen(false);
        if (filterOpen) setFilterOpen(false);
      }}
    >
      {/* Clean Single-Row Sub-Toolbar */}
      <Flex
        px="18px"
        h="48px"
        align="center"
        justify="space-between"
        gap="10px"
        borderBottom="1px solid"
        borderColor="border.subtle"
        flexShrink={0}
      >
        <HStack gap="8px" flexShrink={0}>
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
              h="26px"
              bg={viewMode === 'board' ? 'bg.surface.active' : 'transparent'}
              color={viewMode === 'board' ? 'fg.default' : 'fg.secondary'}
              onClick={() => setViewMode('board')}
            >
              <Kanban size={15} />
              Board
            </Button>
            <Button
              size="xs"
              h="26px"
              bg={viewMode === 'list' ? 'bg.surface.active' : 'transparent'}
              color={viewMode === 'list' ? 'fg.default' : 'fg.secondary'}
              onClick={() => setViewMode('list')}
            >
              <ListBullets size={15} />
              List
            </Button>
          </HStack>

          {/* 1-Click "Mine" Toggle Pill (filters to caller's assigned tasks in this project) */}
          {currentProfileId ? (
            <Button
              size="xs"
              h="30px"
              bg={mineOnly ? 'accent.subtle' : 'bg.surface'}
              color={mineOnly ? 'accent.solid' : 'fg.secondary'}
              border="1px solid"
              borderColor={mineOnly ? 'accent.border' : 'border.default'}
              onClick={() => {
                setMineOnly((v) => {
                  const next = !v;
                  if (next) setUnassignedOnly(false);
                  return next;
                });
              }}
              title="Show only tasks assigned to you in this project"
            >
              <User size={13} />
              Mine
            </Button>
          ) : null}

          {/* Compact Filter Popover (keeps toolbar on one clean row) */}
          <Box position="relative" onClick={(e) => e.stopPropagation()}>
            <Button
              size="xs"
              h="30px"
              bg={activeFilterCount > 0 ? 'accent.subtle' : 'bg.surface'}
              color={activeFilterCount > 0 ? 'accent.solid' : 'fg.secondary'}
              border="1px solid"
              borderColor={activeFilterCount > 0 ? 'accent.border' : 'border.default'}
              onClick={() => {
                setDisplayOpen(false);
                setFilterOpen((v) => !v);
              }}
            >
              <Funnel size={13} />
              Filter
              {activeFilterCount > 0 ? (
                <Text fontFamily="mono" fontSize="11px" fontWeight="600">
                  {activeFilterCount}
                </Text>
              ) : null}
            </Button>

            {filterOpen ? (
              <Box
                position="absolute"
                top="36px"
                left="0"
                w="260px"
                bg="bg.surface"
                border="1px solid"
                borderColor="border.default"
                borderRadius="md"
                boxShadow="popover"
                p="12px"
                zIndex="50"
              >
                <Flex justify="space-between" align="center" mb="10px">
                  <Text
                    fontFamily="mono"
                    fontSize="11px"
                    color="fg.muted"
                    textTransform="uppercase"
                  >
                    Filter Tasks
                  </Text>
                  {activeFilterCount > 0 ? (
                    <Button
                      size="xs"
                      variant="ghost"
                      h="22px"
                      fontSize="11px"
                      onClick={clearAllFilters}
                    >
                      Clear all
                    </Button>
                  ) : null}
                </Flex>

                <VStack align="stretch" gap="10px">
                  <Box>
                    <Text fontSize="11px" color="fg.muted" mb="5px">
                      STATUS
                    </Text>
                    <Flex gap="5px" wrap="wrap">
                      {BOARD_COLUMNS.map((col) => {
                        const active = selectedStatuses.includes(col.status);
                        return (
                          <Button
                            key={col.status}
                            size="xs"
                            h="24px"
                            px="7px"
                            fontWeight={active ? '600' : '500'}
                            bg={active ? col.pillBg : 'bg.input'}
                            color={active ? col.pillColor : 'fg.secondary'}
                            border="1px solid"
                            borderColor={active ? col.pillBorder : 'border.subtle'}
                            _hover={{ bg: active ? col.pillBg : 'bg.surface.hover' }}
                            onClick={() => toggleStatusFilter(col.status)}
                          >
                            <StatusIcon status={col.status} size={11} />
                            {col.label}
                          </Button>
                        );
                      })}
                    </Flex>
                  </Box>

                  <Box>
                    <Text fontSize="11px" color="fg.muted" mb="5px">
                      TYPE
                    </Text>
                    <Flex gap="5px" wrap="wrap">
                      {(['feature', 'bug', 'chore', 'security'] as const).map((t) => {
                        const active = selectedTypes.includes(t);
                        const meta = TASK_TYPE_META[t];
                        return (
                          <Button
                            key={t}
                            size="xs"
                            h="24px"
                            px="7px"
                            fontWeight={active ? '600' : '500'}
                            bg={active ? meta.bg : 'bg.input'}
                            color={active ? meta.fg : 'fg.secondary'}
                            border="1px solid"
                            borderColor={active ? meta.border : 'border.subtle'}
                            onClick={() => toggleTypeFilter(t)}
                          >
                            {meta.label}
                          </Button>
                        );
                      })}
                    </Flex>
                  </Box>

                  <HStack gap="6px">
                    <Button
                      size="xs"
                      flex="1"
                      h="28px"
                      bg={overdueOnly ? 'accent.subtle' : 'bg.input'}
                      color={overdueOnly ? 'accent.solid' : 'fg.secondary'}
                      border="1px solid"
                      borderColor={overdueOnly ? 'accent.border' : 'border.subtle'}
                      onClick={() => setOverdueOnly((v) => !v)}
                    >
                      Overdue
                    </Button>
                    <Button
                      size="xs"
                      flex="1"
                      h="28px"
                      bg={unassignedOnly ? 'accent.subtle' : 'bg.input'}
                      color={unassignedOnly ? 'accent.solid' : 'fg.secondary'}
                      border="1px solid"
                      borderColor={unassignedOnly ? 'accent.border' : 'border.subtle'}
                      onClick={() => {
                        setUnassignedOnly((v) => {
                          const next = !v;
                          if (next) setMineOnly(false);
                          return next;
                        });
                      }}
                    >
                      Unassigned
                    </Button>
                  </HStack>

                  {workspaceLabels && workspaceLabels.length > 0 ? (
                    <Box>
                      <Text fontSize="11px" color="fg.muted" mb="4px">
                        LABEL
                      </Text>
                      <select
                        value={selectedLabelId}
                        onChange={(e) => setSelectedLabelId(e.target.value)}
                        style={{ ...nativeSelectStyle, height: '28px', fontSize: '12px' }}
                      >
                        <option value="">All labels</option>
                        {workspaceLabels.map((lbl) => (
                          <option key={lbl.id} value={lbl.id}>
                            ● {lbl.name}
                          </option>
                        ))}
                      </select>
                    </Box>
                  ) : null}

                  {projectCycles && projectCycles.length > 0 ? (
                    <Box>
                      <Text fontSize="11px" color="fg.muted" mb="4px">
                        CYCLE
                      </Text>
                      <select
                        value={selectedCycleId}
                        onChange={(e) => setSelectedCycleId(e.target.value)}
                        style={{ ...nativeSelectStyle, height: '28px', fontSize: '12px' }}
                      >
                        <option value="">All cycles</option>
                        {projectCycles.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} {c.status === 'active' ? '(Active)' : ''}
                          </option>
                        ))}
                      </select>
                    </Box>
                  ) : null}

                  {projectMilestones && projectMilestones.length > 0 ? (
                    <Box>
                      <Text fontSize="11px" color="fg.muted" mb="4px">
                        MILESTONE
                      </Text>
                      <select
                        value={selectedMilestoneId}
                        onChange={(e) => setSelectedMilestoneId(e.target.value)}
                        style={{ ...nativeSelectStyle, height: '28px', fontSize: '12px' }}
                      >
                        <option value="">All milestones</option>
                        {projectMilestones.map((m) => (
                          <option key={m.id} value={m.id}>
                            ◆ {m.name}
                          </option>
                        ))}
                      </select>
                    </Box>
                  ) : null}
                </VStack>
              </Box>
            ) : null}
          </Box>

          {activeFilterCount > 0 ? (
            <Button
              size="xs"
              variant="ghost"
              h="26px"
              px="6px"
              fontSize="11.5px"
              color="fg.muted"
              onClick={clearAllFilters}
            >
              <X size={12} />
              Clear
            </Button>
          ) : null}
        </HStack>

        <HStack gap="8px" flexShrink={0}>
          <HStack
            px="10px"
            h="30px"
            bg="bg.input"
            border="1px solid"
            borderColor="border.default"
            borderRadius="md"
            gap="7px"
            w={{ base: '150px', lg: '200px' }}
          >
            <MagnifyingGlass size={14} color="#71747F" />
            <Input
              variant="subtle"
              bg="transparent"
              border="none"
              px="0"
              h="26px"
              fontSize="13px"
              placeholder="Search tasks…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              _focusVisible={{ outline: 'none' }}
            />
          </HStack>

          {/* Linear-Style Display Popover */}
          <Box position="relative" onClick={(e) => e.stopPropagation()}>
            <Button
              size="xs"
              variant="outline"
              onClick={() => {
                setFilterOpen(false);
                setDisplayOpen((v) => !v);
              }}
            >
              <SlidersHorizontal size={14} />
              Display
            </Button>

            {displayOpen ? (
              <Box
                position="absolute"
                top="36px"
                right="0"
                w="236px"
                bg="bg.surface"
                border="1px solid"
                borderColor="border.default"
                borderRadius="md"
                boxShadow="popover"
                p="10px"
                zIndex="50"
              >
                <Text
                  fontFamily="mono"
                  fontSize="11px"
                  color="fg.muted"
                  textTransform="uppercase"
                  mb="8px"
                >
                  Board Lanes
                </Text>
                <VStack align="stretch" gap="6px" mb="12px">
                  <DisplayToggleRow
                    label="Hide empty columns"
                    checked={displayPrefs.hideEmptyColumns}
                    onToggle={() => togglePref('hideEmptyColumns')}
                  />
                  <DisplayToggleRow
                    label="Show Backlog lane"
                    checked={displayPrefs.showBacklog}
                    onToggle={() => togglePref('showBacklog')}
                  />
                </VStack>

                <Text
                  fontFamily="mono"
                  fontSize="11px"
                  color="fg.muted"
                  textTransform="uppercase"
                  pt="8px"
                  mb="8px"
                  borderTop="1px solid"
                  borderColor="border.subtle"
                >
                  Card Metadata
                </Text>
                <VStack align="stretch" gap="6px">
                  <DisplayToggleRow
                    label="Priority"
                    checked={displayPrefs.showPriority}
                    onToggle={() => togglePref('showPriority')}
                  />
                  <DisplayToggleRow
                    label="Labels"
                    checked={displayPrefs.showLabels}
                    onToggle={() => togglePref('showLabels')}
                  />
                  <DisplayToggleRow
                    label="Subtasks"
                    checked={displayPrefs.showSubtasks}
                    onToggle={() => togglePref('showSubtasks')}
                  />
                  <DisplayToggleRow
                    label="Due date"
                    checked={displayPrefs.showDueDate}
                    onToggle={() => togglePref('showDueDate')}
                  />
                  <DisplayToggleRow
                    label="Linked PRs"
                    checked={displayPrefs.showLinkedPrs}
                    onToggle={() => togglePref('showLinkedPrs')}
                  />
                </VStack>
              </Box>
            ) : null}
          </Box>

          {canWrite ? (
            <>
              <Button
                size="xs"
                variant="outline"
                onClick={() => setImportOpen(true)}
              >
                <UploadSimple size={14} />
                Import
              </Button>

              <Button
                size="xs"
                bg="accent.solid"
                color="#FFFFFF"
                _hover={{ bg: 'accent.hover' }}
                onClick={() => {
                  setDefaultCreateStatus('todo');
                  onOpenCreate();
                }}
              >
                <Plus size={14} />
                New Task
              </Button>
            </>
          ) : (
            <HStack
              gap="5px"
              px="8px"
              h="28px"
              borderRadius="md"
              bg="bg.surface"
              border="1px solid"
              borderColor="border.subtle"
              color="fg.muted"
              title="You have read-only viewer access on this project"
            >
              <Eye size={13} />
              <Text fontFamily="mono" fontSize="11px">
                View only
              </Text>
            </HStack>
          )}

          <MemberPresenceStrip
            organizationId={organizationId}
            projectId={projectId}
            lastUpdatedAt={lastUpdatedAt}
            canInvite={canInvite}
            onInviteClick={onInviteClick}
          />
        </HStack>
      </Flex>

      {/* Slim 1-Click Status Filter Strip (Backlog · Todo · In Progress · In Review · Done) */}
      <Flex
        px="20px"
        py="7px"
        borderBottom="1px solid"
        borderColor="border.subtle"
        align="center"
        gap="6px"
        wrap="wrap"
        flexShrink={0}
        bg="bg.canvas"
      >
        <Text fontFamily="mono" fontSize="10.5px" color="fg.muted" mr="2px">
          STATUS
        </Text>
        <Button
          size="xs"
          h="24px"
          px="8px"
          variant="ghost"
          fontWeight={selectedStatuses.length === 0 ? '600' : '500'}
          bg={selectedStatuses.length === 0 ? 'bg.surface.active' : 'transparent'}
          color={selectedStatuses.length === 0 ? 'fg.default' : 'fg.secondary'}
          border="1px solid"
          borderColor={selectedStatuses.length === 0 ? 'border.strong' : 'border.subtle'}
          onClick={() => setSelectedStatuses([])}
        >
          All
        </Button>
        {BOARD_COLUMNS.map((col) => {
          const active = selectedStatuses.includes(col.status);
          return (
            <Button
              key={col.status}
              size="xs"
              h="24px"
              px="8px"
              variant="ghost"
              fontWeight={active ? '600' : '500'}
              bg={active ? col.pillBg : 'transparent'}
              color={active ? col.pillColor : 'fg.secondary'}
              border="1px solid"
              borderColor={active ? col.pillBorder : 'border.subtle'}
              _hover={{ bg: active ? col.pillBg : 'bg.surface.hover' }}
              onClick={() => toggleStatusFilter(col.status)}
            >
              <StatusIcon status={col.status} size={12} />
              {col.label}
            </Button>
          );
        })}
      </Flex>

      {/* Main Content: Full-Height Kanban Board or Dense List */}
      {viewMode === 'board' ? (
        <Flex flex="1" overflowX="auto" px="16px" py="14px" gap="12px" align="stretch">
          {visibleColumns.length === 0 ? (
            <Flex flex="1" align="center" justify="center">
              <Text fontSize="13.5px" color="fg.muted">
                All columns are empty. Turn off &ldquo;Hide empty columns&rdquo; in Display or press{' '}
                <Text as="span" fontFamily="mono" color="fg.default">
                  C
                </Text>{' '}
                to create a task.
              </Text>
            </Flex>
          ) : (
            visibleColumns.map((col) => {
              const items = groupedByStatus.get(col.status) ?? [];
              const isOver = dropColumn === col.status;
              const isInlineAdding = inlineAddColumn === col.status;

              return (
                <Flex
                  key={col.status}
                  flex="1"
                  minW="215px"
                  maxW="340px"
                  direction="column"
                  px="6px"
                  py="4px"
                  borderRadius="md"
                  bg={isOver ? 'accent.subtle' : 'transparent'}
                  border="1px dashed"
                  borderColor={isOver ? 'accent.solid' : 'transparent'}
                  transition="background-color 120ms, border-color 120ms"
                  onDragOver={(e) => {
                    if (!canWrite) return;
                    e.preventDefault();
                    setDropColumn(col.status);
                  }}
                  onDragLeave={() => {
                    if (!canWrite) return;
                    if (dropColumn === col.status) setDropColumn(null);
                  }}
                  onDrop={() => {
                    if (!canWrite) return;
                    void handleDropOnColumn(col.status);
                  }}
                >
                  {/* Tinted Status Pill Column Header */}
                  <Flex h="36px" px="4px" mb="8px" align="center" justify="space-between">
                    <HStack gap="7px">
                      <HStack
                        h="26px"
                        px="9px"
                        gap="6px"
                        borderRadius="md"
                        bg={col.pillBg}
                        border="1px solid"
                        borderColor={col.pillBorder}
                        color={col.pillColor}
                      >
                        <StatusIcon status={col.status} size={13} />
                        <Text fontSize="12.5px" fontWeight="600" lineHeight="1">
                          {col.label}
                        </Text>
                      </HStack>
                      <Text
                        fontFamily="mono"
                        fontSize="11.5px"
                        color="fg.muted"
                        px="5px"
                      >
                        {items.length}
                      </Text>
                    </HStack>

                    {canWrite && col.creatable ? (
                      <Button
                        size="xs"
                        variant="ghost"
                        px="5px"
                        h="24px"
                        color="fg.muted"
                        title={`Quick add in ${col.label}`}
                        onClick={() => {
                          setInlineAddColumn(col.status as CreatableStatus);
                          setInlineTitle('');
                        }}
                      >
                        <Plus size={14} />
                      </Button>
                    ) : null}
                  </Flex>

                  {/* Cards Stack */}
                  <VStack align="stretch" gap="8px" flex="1" overflowY="auto" pb="8px">
                    {items.map((task) => {
                      const hasMetaRow =
                        task.isBlocked ||
                        (displayPrefs.showLabels && task.labels.length > 0) ||
                        Boolean(task.milestone) ||
                        (displayPrefs.showDueDate && Boolean(task.dueDate));

                      const showSubtaskBar =
                        displayPrefs.showSubtasks && task.subtaskCount > 0;
                      const subtaskPct = showSubtaskBar
                        ? Math.round((task.subtaskDoneCount / task.subtaskCount) * 100)
                        : 0;

                      const linkedDocCount = task.linkedDocCount ?? 0;
                      const checklist = task.checklistSummary ?? {
                        total: 0,
                        done: 0,
                        securityTotal: 0,
                        securityDone: 0,
                      };
                      const taskType: TaskType = task.taskType ?? 'feature';
                      const showTypeBadge = taskType !== 'feature';
                      const typeMeta = TASK_TYPE_META[taskType];
                      const showFooter =
                        Boolean(task.assignee) ||
                        task.commentCount > 0 ||
                        checklist.total > 0 ||
                        (displayPrefs.showLinkedPrs && task.linkedPrCount > 0) ||
                        linkedDocCount > 0;

                      return (
                        <Box
                          key={task.id}
                          draggable={canWrite}
                          onDragStart={() => {
                            if (canWrite) setDragTaskId(task.id);
                          }}
                          onDragEnd={() => {
                            setDragTaskId(null);
                            setDropColumn(null);
                          }}
                          p="12px"
                          bg="bg.surface"
                          border="1px solid"
                          borderColor="border.subtle"
                          borderRadius="md"
                          cursor="pointer"
                          transition="border-color 120ms, background-color 120ms"
                          _hover={{ borderColor: 'border.default', bg: 'bg.surface.hover' }}
                          onClick={() => onOpenTask(task.key)}
                        >
                          {/* Row 1: Monospace Key + Type Badge + Priority */}
                          <Flex justify="space-between" align="center" mb="6px" gap="6px">
                            <HStack gap="5px">
                              <Text fontFamily="mono" fontSize="11.5px" color="fg.muted">
                                {task.key}
                              </Text>
                              {showTypeBadge ? (
                                <Text
                                  fontFamily="mono"
                                  fontSize="9.5px"
                                  fontWeight="600"
                                  px="5px"
                                  py="1px"
                                  borderRadius="xs"
                                  bg={typeMeta.bg}
                                  color={typeMeta.fg}
                                  border="1px solid"
                                  borderColor={typeMeta.border}
                                  lineHeight="1.2"
                                >
                                  {typeMeta.short}
                                </Text>
                              ) : null}
                            </HStack>
                            {displayPrefs.showPriority ? (
                              <Box title={`Priority: ${task.priority}`}>
                                <PriorityIcon priority={task.priority} size={13} />
                              </Box>
                            ) : null}
                          </Flex>

                          {/* Row 2: Unclipped Wrapped Title */}
                          <Text
                            fontSize="13.5px"
                            fontWeight="500"
                            lineHeight="20px"
                            color="fg.default"
                            wordBreak="break-word"
                          >
                            {task.title}
                          </Text>

                          {/* Row 3: Compact Metadata Pills (Blocked, Labels, Milestone, Due Date) */}
                          {hasMetaRow ? (
                            <HStack gap="5px" mt="9px" wrap="wrap">
                              {task.isBlocked ? (
                                <Flex
                                  h="21px"
                                  px="6px"
                                  align="center"
                                  borderRadius="sm"
                                  bg="danger.bg"
                                  border="1px solid"
                                  borderColor="danger.border"
                                  color="danger.fg"
                                  fontFamily="mono"
                                  fontSize="10.5px"
                                >
                                  Blocked
                                </Flex>
                              ) : null}

                              {displayPrefs.showLabels && task.labels.length > 0
                                ? task.labels.slice(0, 3).map((lbl) => (
                                    <Flex
                                      key={lbl.id}
                                      h="21px"
                                      px="7px"
                                      align="center"
                                      gap="5px"
                                      borderRadius="full"
                                      border="1px solid"
                                      borderColor="border.subtle"
                                      bg="bg.input"
                                      fontSize="11px"
                                      color="fg.secondary"
                                    >
                                      <Box
                                        w="6px"
                                        h="6px"
                                        borderRadius="full"
                                        style={{ backgroundColor: lbl.color }}
                                      />
                                      <Text>{lbl.name}</Text>
                                    </Flex>
                                  ))
                                : null}

                              {task.milestone ? (
                                <Flex
                                  h="21px"
                                  px="6px"
                                  align="center"
                                  borderRadius="sm"
                                  border="1px solid"
                                  borderColor="border.subtle"
                                  bg="bg.input"
                                  fontFamily="mono"
                                  fontSize="10.5px"
                                  color="fg.secondary"
                                  title={`Milestone: ${task.milestone.name}`}
                                >
                                  ◆ {task.milestone.name}
                                </Flex>
                              ) : null}

                              {displayPrefs.showDueDate && task.dueDate ? (
                                <Flex
                                  h="21px"
                                  px="6px"
                                  align="center"
                                  gap="4px"
                                  borderRadius="sm"
                                  border="1px solid"
                                  borderColor="border.subtle"
                                  bg="bg.input"
                                  fontFamily="mono"
                                  fontSize="10.5px"
                                  color="fg.secondary"
                                >
                                  <CalendarBlank size={10} />
                                  <Text>{task.dueDate}</Text>
                                </Flex>
                              ) : null}
                            </HStack>
                          ) : null}

                          {/* Row 4: Real Hairline Subtask Progress Bar */}
                          {showSubtaskBar ? (
                            <Box
                              mt="10px"
                              title={`${task.subtaskDoneCount} of ${task.subtaskCount} subtasks done`}
                            >
                              <Flex
                                justify="space-between"
                                align="center"
                                mb="4px"
                                fontSize="10.5px"
                                fontFamily="mono"
                                color="fg.muted"
                              >
                                <HStack gap="4px">
                                  <GitBranch size={10} />
                                  <Text>
                                    {task.subtaskDoneCount}/{task.subtaskCount} subtasks
                                  </Text>
                                </HStack>
                                <Text>{subtaskPct}%</Text>
                              </Flex>
                              <Box h="3px" borderRadius="full" bg="bg.input" overflow="hidden">
                                <Box
                                  h="100%"
                                  borderRadius="full"
                                  bg={subtaskPct === 100 ? 'status.done' : 'accent.solid'}
                                  w={`${subtaskPct}%`}
                                  transition="width 150ms"
                                />
                              </Box>
                            </Box>
                          ) : null}

                          {/* Row 5: Anchored Card Footer (Avatar Left · Counts Right) */}
                          {showFooter ? (
                            <Flex
                              mt="10px"
                              pt="8px"
                              borderTop="1px solid"
                              borderColor="border.subtle"
                              align="center"
                              justify="space-between"
                            >
                              <Box>
                                {task.assignee ? (
                                  <CompactAvatar name={task.assignee.displayName} size={20} />
                                ) : null}
                              </Box>
                              <HStack gap="9px" fontFamily="mono" fontSize="11px" color="fg.muted">
                                {checklist.total > 0 ? (
                                  <HStack
                                    gap="3px"
                                    color={
                                      checklist.securityTotal > 0 &&
                                      checklist.securityDone < checklist.securityTotal
                                        ? 'warning.fg'
                                        : checklist.done === checklist.total
                                          ? 'success.fg'
                                          : 'fg.muted'
                                    }
                                    title={
                                      checklist.securityTotal > 0
                                        ? `${checklist.done}/${checklist.total} checks (${checklist.securityDone}/${checklist.securityTotal} security)`
                                        : `${checklist.done}/${checklist.total} checklist items`
                                    }
                                  >
                                    {checklist.securityTotal > 0 ? (
                                      <ShieldCheck size={12} />
                                    ) : (
                                      <CheckSquare size={12} />
                                    )}
                                    <Text>
                                      {checklist.done}/{checklist.total}
                                    </Text>
                                  </HStack>
                                ) : null}
                                {task.commentCount > 0 ? (
                                  <HStack gap="3px" title={`${task.commentCount} comments`}>
                                    <ChatCircle size={12} />
                                    <Text>{task.commentCount}</Text>
                                  </HStack>
                                ) : null}
                                {displayPrefs.showLinkedPrs && task.linkedPrCount > 0 ? (
                                  <HStack gap="3px" title={`${task.linkedPrCount} linked PRs`}>
                                    <GitHubPrIcon state="open" size={12} />
                                    <Text>{task.linkedPrCount}</Text>
                                  </HStack>
                                ) : null}
                                {linkedDocCount > 0 ? (
                                  <HStack gap="3px" title={`${linkedDocCount} linked specs`}>
                                    <FileText size={12} />
                                    <Text>{linkedDocCount}</Text>
                                  </HStack>
                                ) : null}
                              </HStack>
                            </Flex>
                          ) : null}
                        </Box>
                      );
                    })}

                    {/* Inline Quick-Add Card or Quiet "+ Add task" Trigger */}
                    {canWrite && col.creatable ? (
                      isInlineAdding ? (
                        <Box
                          p="10px"
                          bg="bg.surface"
                          border="1px solid"
                          borderColor="accent.solid"
                          borderRadius="md"
                        >
                          <form
                            onSubmit={(e) => void handleInlineCreate(e, col.status as CreatableStatus)}
                          >
                            <Input
                              autoFocus
                              h="32px"
                              fontSize="13px"
                              placeholder="Task title…"
                              value={inlineTitle}
                              onChange={(e) => setInlineTitle(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  setInlineAddColumn(null);
                                  setInlineTitle('');
                                }
                              }}
                              disabled={inlineSaving}
                              mb="8px"
                            />
                            <Flex justify="space-between" align="center">
                              <Text fontFamily="mono" fontSize="10.5px" color="fg.muted">
                                Enter ↵ · Esc
                              </Text>
                              <HStack gap="4px">
                                <Button
                                  size="xs"
                                  variant="ghost"
                                  h="26px"
                                  onClick={() => {
                                    setInlineAddColumn(null);
                                    setInlineTitle('');
                                  }}
                                >
                                  Cancel
                                </Button>
                                <Button
                                  type="submit"
                                  size="xs"
                                  h="26px"
                                  bg="accent.solid"
                                  color="#FFFFFF"
                                  _hover={{ bg: 'accent.hover' }}
                                  disabled={inlineSaving || !inlineTitle.trim()}
                                >
                                  Add
                                </Button>
                              </HStack>
                            </Flex>
                          </form>
                        </Box>
                      ) : (
                        <Flex
                          h="32px"
                          px="8px"
                          align="center"
                          gap="6px"
                          borderRadius="md"
                          cursor="pointer"
                          color="fg.muted"
                          _hover={{ bg: 'bg.surface.hover', color: 'fg.default' }}
                          onClick={() => {
                            setInlineAddColumn(col.status as CreatableStatus);
                            setInlineTitle('');
                          }}
                        >
                          <Plus size={13} />
                          <Text fontSize="12.5px" fontWeight="500">
                            Add task
                          </Text>
                        </Flex>
                      )
                    ) : null}
                  </VStack>
                </Flex>
              );
            })
          )}
        </Flex>
      ) : (
        /* Dense List View */
        <Box flex="1" overflowY="auto" p="20px">
          <VStack
            align="stretch"
            bg="bg.surface"
            border="1px solid"
            borderColor="border.subtle"
            borderRadius="md"
            gap="0"
          >
            {(taskData?.tasks ?? []).length === 0 ? (
              <Box p="18px">
                <Text fontSize="13px" color="fg.muted">
                  No tasks match the current filter. Press{' '}
                  <Text as="span" fontFamily="mono" color="fg.default">
                    C
                  </Text>{' '}
                  to create a task.
                </Text>
              </Box>
            ) : (
              (taskData?.tasks ?? []).map((task, idx, arr) => (
                <Flex
                  key={task.id}
                  h="44px"
                  px="14px"
                  align="center"
                  justify="space-between"
                  cursor="pointer"
                  borderBottom={idx < arr.length - 1 ? '1px solid' : 'none'}
                  borderColor="border.subtle"
                  _hover={{ bg: 'bg.surface.hover' }}
                  onClick={() => onOpenTask(task.key)}
                >
                  <HStack gap="12px" minW="0">
                    <StatusIcon status={task.status} size={15} />
                    <Text fontFamily="mono" fontSize="12.5px" color="fg.muted" w="64px">
                      {task.key}
                    </Text>
                    <Text fontSize="14px" fontWeight="500" truncate>
                      {task.title}
                    </Text>
                    {task.isBlocked ? (
                      <Text
                        px="6px"
                        borderRadius="xs"
                        bg="danger.bg"
                        color="danger.fg"
                        fontFamily="mono"
                        fontSize="11px"
                      >
                        Blocked
                      </Text>
                    ) : null}
                  </HStack>
                  <HStack gap="10px" flexShrink={0}>
                    {task.labels.slice(0, 2).map((lbl) => (
                      <HStack
                        key={lbl.id}
                        px="7px"
                        h="22px"
                        gap="5px"
                        borderRadius="full"
                        bg="bg.input"
                        border="1px solid"
                        borderColor="border.subtle"
                      >
                        <Box
                          w="6px"
                          h="6px"
                          borderRadius="full"
                          style={{ backgroundColor: lbl.color }}
                        />
                        <Text fontSize="11px" color="fg.secondary">
                          {lbl.name}
                        </Text>
                      </HStack>
                    ))}
                    {task.subtaskCount > 0 ? (
                      <HStack gap="4px" fontFamily="mono" fontSize="11.5px" color="fg.muted">
                        <GitBranch size={12} />
                        <Text>
                          {task.subtaskDoneCount}/{task.subtaskCount}
                        </Text>
                      </HStack>
                    ) : null}
                    {task.commentCount > 0 ? (
                      <HStack gap="4px" fontFamily="mono" fontSize="11.5px" color="fg.muted">
                        <ChatCircle size={12} />
                        <Text>{task.commentCount}</Text>
                      </HStack>
                    ) : null}
                    {task.dueDate ? (
                      <Text fontFamily="mono" fontSize="12px" color="fg.muted">
                        {task.dueDate}
                      </Text>
                    ) : null}
                    <PriorityIcon priority={task.priority} />
                  </HStack>
                </Flex>
              ))
            )}
          </VStack>
        </Box>
      )}

      <CreateTaskModal
        open={createOpen}
        organizationId={organizationId}
        projectId={projectId}
        projectKey={projectKey}
        defaultStatus={defaultCreateStatus}
        defaultCycleId={selectedCycleId ? (selectedCycleId as Id<'cycles'>) : null}
        defaultMilestoneId={selectedMilestoneId ? (selectedMilestoneId as Id<'milestones'>) : null}
        onClose={onCloseCreate}
        onOpenTask={onOpenTask}
      />

      <ImportTasksModal
        open={importOpen}
        organizationId={organizationId}
        projectId={projectId}
        onClose={() => setImportOpen(false)}
      />
    </Flex>
  );
}

function DisplayToggleRow({
  label,
  checked,
  onToggle,
}: {
  label: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <Flex
      align="center"
      justify="space-between"
      px="6px"
      py="4px"
      borderRadius="sm"
      cursor="pointer"
      _hover={{ bg: 'bg.surface.hover' }}
      onClick={onToggle}
    >
      <Text fontSize="12.5px" color="fg.default">
        {label}
      </Text>
      <Flex
        w="30px"
        h="17px"
        p="2px"
        borderRadius="full"
        bg={checked ? 'accent.solid' : 'bg.surface.active'}
        justify={checked ? 'flex-end' : 'flex-start'}
        align="center"
        transition="background-color 120ms"
      >
        <Box w="13px" h="13px" borderRadius="full" bg="#FFFFFF" />
      </Flex>
    </Flex>
  );
}
