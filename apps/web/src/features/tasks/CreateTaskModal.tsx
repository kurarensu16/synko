import { Box, Button, Flex, HStack, Input, Text, Textarea, VStack } from '@chakra-ui/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import {
  CalendarBlank,
  Check,
  Eye,
  Flag,
  PencilSimple,
  Plus,
  Repeat,
  ShieldCheck,
  Tag,
  UserCircle,
  X,
} from '@phosphor-icons/react';
import type { TaskPriority, TaskType } from '@synko/shared';
import { useMutation, useQuery } from 'convex/react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { MarkdownRenderer } from '../../components/MarkdownRenderer';
import { PriorityIcon } from '../../components/icons/PriorityIcon';
import { StatusIcon } from '../../components/icons/StatusIcon';
import { formatConvexError } from '../../lib/format';

type CreatableStatus = 'backlog' | 'todo' | 'in_progress' | 'in_review';

interface CreateTaskModalProps {
  open: boolean;
  organizationId: Id<'organizations'>;
  projectId: Id<'projects'>;
  projectKey?: string;
  defaultStatus?: CreatableStatus;
  defaultCycleId?: Id<'cycles'> | null;
  defaultMilestoneId?: Id<'milestones'> | null;
  onClose: () => void;
  onOpenTask?: (taskKey: string) => void;
}

const pillSelectStyle: React.CSSProperties = {
  background: 'transparent',
  color: 'var(--chakra-colors-fg-default)',
  border: 'none',
  fontSize: '12px',
  fontWeight: 500,
  outline: 'none',
  cursor: 'pointer',
  paddingRight: '4px',
};

export function CreateTaskModal({
  open,
  organizationId,
  projectId,
  projectKey,
  defaultStatus = 'todo',
  defaultCycleId = null,
  defaultMilestoneId = null,
  onClose,
  onOpenTask,
}: CreateTaskModalProps) {
  const projectMembersData = useQuery(
    api.api.projects.listMembers,
    open ? { organizationId, projectId } : 'skip',
  );
  const members = projectMembersData?.members;
  const workspaceLabels = useQuery(
    api.api.tasks.listLabels,
    open ? { organizationId, projectId } : 'skip',
  );
  const projectCycles = useQuery(
    api.api.projects.listCycles,
    open ? { organizationId, projectId } : 'skip',
  );
  const projectMilestones = useQuery(
    api.api.projects.listMilestones,
    open ? { organizationId, projectId } : 'skip',
  );

  const createTask = useMutation(api.api.tasks.create);
  const titleInputRef = useRef<HTMLInputElement | null>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [descMode, setDescMode] = useState<'write' | 'preview'>('write');
  const [status, setStatus] = useState<CreatableStatus>(defaultStatus);
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [taskType, setTaskType] = useState<TaskType>('feature');
  const [assigneeId, setAssigneeId] = useState<string>('');
  const [cycleId, setCycleId] = useState<string>(defaultCycleId ?? '');
  const [milestoneId, setMilestoneId] = useState<string>(defaultMilestoneId ?? '');
  const [startDate, setStartDate] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [selectedLabels, setSelectedLabels] = useState<string[]>([]);
  const [customLabelInput, setCustomLabelInput] = useState('');
  const [showDates, setShowDates] = useState(false);
  const [createMore, setCreateMore] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [lastCreatedKey, setLastCreatedKey] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Sync defaults whenever the modal opens
  useEffect(() => {
    if (open) {
      setStatus(defaultStatus);
      setTaskType('feature');
      setCycleId(defaultCycleId ?? '');
      setMilestoneId(defaultMilestoneId ?? '');
      setDescMode('write');
      setError(null);
      setLastCreatedKey(null);
      setTimeout(() => titleInputRef.current?.focus(), 20);
    }
  }, [open, defaultStatus, defaultCycleId, defaultMilestoneId]);

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const toggleLabelName = (name: string) => {
    setSelectedLabels((prev) =>
      prev.some((l) => l.toLowerCase() === name.toLowerCase())
        ? prev.filter((l) => l.toLowerCase() !== name.toLowerCase())
        : [...prev, name],
    );
  };

  const handleAddCustomLabel = () => {
    const trimmed = customLabelInput.trim();
    if (!trimmed) return;
    if (!selectedLabels.some((l) => l.toLowerCase() === trimmed.toLowerCase())) {
      setSelectedLabels((prev) => [...prev, trimmed]);
    }
    setCustomLabelInput('');
  };

  const submitTask = async () => {
    const trimmedTitle = title.trim();
    if (!trimmedTitle || submitting) return;
    if (startDate && dueDate && dueDate < startDate) {
      setError('Due date must be on or after the start date.');
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      const res = await createTask({
        organizationId,
        projectId,
        title: trimmedTitle,
        description,
        status,
        priority,
        taskType,
        ...(assigneeId ? { assigneeId: assigneeId as Id<'profiles'> } : {}),
        ...(cycleId ? { cycleId: cycleId as Id<'cycles'> } : {}),
        ...(milestoneId ? { milestoneId: milestoneId as Id<'milestones'> } : {}),
        ...(startDate ? { startDate } : {}),
        ...(dueDate ? { dueDate } : {}),
        ...(selectedLabels.length > 0 ? { labels: selectedLabels } : {}),
      });

      setTitle('');
      setDescription('');
      setDescMode('write');

      if (createMore) {
        setLastCreatedKey(res.task.key);
        setTimeout(() => titleInputRef.current?.focus(), 20);
      } else {
        setAssigneeId('');
        setStartDate('');
        setDueDate('');
        setSelectedLabels([]);
        setShowDates(false);
        onClose();
      }
    } catch (err) {
      setError(formatConvexError(err, 'Failed to create task.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitTask();
  };

  // Combine workspace labels + any custom labels typed inline
  const allLabelChoices = [
    ...(workspaceLabels ?? []).map((l) => ({ name: l.name, color: l.color })),
    ...selectedLabels
      .filter(
        (name) => !(workspaceLabels ?? []).some((wl) => wl.name.toLowerCase() === name.toLowerCase()),
      )
      .map((name) => ({ name, color: '#64748B' })),
  ];

  return (
    <Flex
      position="fixed"
      inset="0"
      zIndex="90"
      bg="rgba(0, 0, 0, 0.60)"
      align="flex-start"
      justify="center"
      pt={{ base: '40px', md: '10vh' }}
      px="16px"
      onClick={onClose}
    >
      <Box
        w="100%"
        maxW="660px"
        bg="bg.surface"
        border="1px solid"
        borderColor="border.default"
        borderRadius="lg"
        boxShadow="popover"
        overflow="hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault();
            void submitTask();
          }
        }}
      >
        <form onSubmit={handleSubmit}>
          {/* Top Header */}
          <Flex
            px="18px"
            h="44px"
            align="center"
            justify="space-between"
            borderBottom="1px solid"
            borderColor="border.subtle"
          >
            <HStack gap="8px">
              {projectKey ? (
                <>
                  <Text
                    fontFamily="mono"
                    fontSize="11.5px"
                    px="6px"
                    py="1px"
                    borderRadius="xs"
                    bg="bg.input"
                    border="1px solid"
                    borderColor="border.subtle"
                    color="fg.secondary"
                  >
                    {projectKey}
                  </Text>
                  <Text color="fg.muted" fontSize="12px">
                    ›
                  </Text>
                </>
              ) : null}
              <Text fontSize="13px" fontWeight="600" color="fg.default">
                New Task
              </Text>
              {lastCreatedKey ? (
                <HStack
                  gap="4px"
                  px="8px"
                  py="1px"
                  borderRadius="full"
                  bg="success.bg"
                  color="success.fg"
                  fontSize="11.5px"
                  cursor={onOpenTask ? 'pointer' : 'default'}
                  onClick={() => {
                    if (onOpenTask) {
                      onClose();
                      onOpenTask(lastCreatedKey);
                    }
                  }}
                >
                  <Check size={11} weight="bold" />
                  <Text fontFamily="mono">Created {lastCreatedKey}</Text>
                </HStack>
              ) : null}
            </HStack>

            <Button
              type="button"
              size="xs"
              variant="ghost"
              color="fg.muted"
              px="6px"
              onClick={onClose}
              title="Close (Esc)"
            >
              <X size={15} />
            </Button>
          </Flex>

          {/* Main Composer Body */}
          <VStack align="stretch" px="18px" pt="16px" pb="14px" gap="12px">
            {/* Prominent Borderless Title */}
            <Input
              ref={titleInputRef}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Task title (e.g. Implement scoped MCP token revocation)"
              fontSize="18px"
              fontWeight="600"
              letterSpacing="-0.015em"
              h="38px"
              px="0"
              bg="transparent"
              border="none"
              _focusVisible={{ outline: 'none', boxShadow: 'none' }}
              required
            />

            {/* Description with Write / Preview Toggle */}
            <Box>
              <Flex justify="flex-end" mb="4px">
                <HStack
                  gap="2px"
                  bg="bg.input"
                  border="1px solid"
                  borderColor="border.subtle"
                  borderRadius="sm"
                  p="2px"
                >
                  <Button
                    type="button"
                    size="xs"
                    h="22px"
                    px="7px"
                    fontSize="11px"
                    bg={descMode === 'write' ? 'bg.surface.active' : 'transparent'}
                    color={descMode === 'write' ? 'fg.default' : 'fg.muted'}
                    onClick={() => setDescMode('write')}
                  >
                    <PencilSimple size={11} />
                    Write
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    h="22px"
                    px="7px"
                    fontSize="11px"
                    bg={descMode === 'preview' ? 'bg.surface.active' : 'transparent'}
                    color={descMode === 'preview' ? 'fg.default' : 'fg.muted'}
                    onClick={() => setDescMode('preview')}
                  >
                    <Eye size={11} />
                    Preview
                  </Button>
                </HStack>
              </Flex>

              {descMode === 'write' ? (
                <Textarea
                  bg="bg.input"
                  border="1px solid"
                  borderColor="border.subtle"
                  borderRadius="md"
                  fontSize="13.5px"
                  lineHeight="21px"
                  rows={5}
                  placeholder="Add description, acceptance criteria, or technical notes (Markdown supported)…"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  _focusVisible={{ borderColor: 'accent.solid', outline: 'none' }}
                />
              ) : (
                <Box
                  minH="126px"
                  maxH="240px"
                  overflowY="auto"
                  p="10px 12px"
                  bg="bg.input"
                  border="1px solid"
                  borderColor="border.subtle"
                  borderRadius="md"
                  fontSize="13px"
                >
                  {description.trim() ? (
                    <MarkdownRenderer content={description} />
                  ) : (
                    <Text color="fg.muted" fontSize="12.5px">
                      Nothing to preview yet.
                    </Text>
                  )}
                </Box>
              )}
            </Box>

            {/* Inline Property Pills Bar */}
            <Flex wrap="wrap" gap="6px" pt="2px">
              {/* Status */}
              <PropertyPill>
                <StatusIcon status={status} size={13} />
                <select
                  aria-label="Status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as CreatableStatus)}
                  style={pillSelectStyle}
                >
                  <option value="backlog">Backlog</option>
                  <option value="todo">Todo</option>
                  <option value="in_progress">In Progress</option>
                  <option value="in_review">In Review</option>
                </select>
              </PropertyPill>

              {/* Priority */}
              <PropertyPill>
                <PriorityIcon priority={priority} size={13} />
                <select
                  aria-label="Priority"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as TaskPriority)}
                  style={pillSelectStyle}
                >
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </PropertyPill>

              {/* Task Type (SDLC / SSDLC) */}
              <PropertyPill>
                <ShieldCheck size={13} />
                <select
                  aria-label="Type"
                  value={taskType}
                  onChange={(e) => setTaskType(e.target.value as TaskType)}
                  style={pillSelectStyle}
                >
                  <option value="feature">Feature</option>
                  <option value="bug">Bug</option>
                  <option value="chore">Chore</option>
                  <option value="security">Security</option>
                </select>
              </PropertyPill>

              {/* Assignee */}
              <PropertyPill>
                <UserCircle size={13} />
                <select
                  aria-label="Assignee"
                  value={assigneeId}
                  onChange={(e) => setAssigneeId(e.target.value)}
                  style={pillSelectStyle}
                >
                  <option value="">Assignee</option>
                  {(members ?? []).map((m) => (
                    <option key={m.profileId} value={m.profileId}>
                      {m.displayName}
                    </option>
                  ))}
                </select>
              </PropertyPill>

              {/* Cycle (only shown if project has cycles) */}
              {projectCycles && projectCycles.length > 0 ? (
                <PropertyPill>
                  <Repeat size={13} />
                  <select
                    aria-label="Cycle"
                    value={cycleId}
                    onChange={(e) => setCycleId(e.target.value)}
                    style={pillSelectStyle}
                  >
                    <option value="">Cycle</option>
                    {projectCycles.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.status === 'active' ? '(Active)' : ''}
                      </option>
                    ))}
                  </select>
                </PropertyPill>
              ) : null}

              {/* Milestone (only shown if project has milestones) */}
              {projectMilestones && projectMilestones.length > 0 ? (
                <PropertyPill>
                  <Flag size={13} />
                  <select
                    aria-label="Milestone"
                    value={milestoneId}
                    onChange={(e) => setMilestoneId(e.target.value)}
                    style={pillSelectStyle}
                  >
                    <option value="">Milestone</option>
                    {projectMilestones.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </PropertyPill>
              ) : null}

              {/* Dates Toggle */}
              <Button
                type="button"
                size="xs"
                h="28px"
                px="8px"
                bg={showDates || startDate || dueDate ? 'accent.subtle' : 'bg.input'}
                color={showDates || startDate || dueDate ? 'accent.solid' : 'fg.secondary'}
                border="1px solid"
                borderColor={showDates || startDate || dueDate ? 'accent.solid' : 'border.default'}
                fontSize="12px"
                onClick={() => setShowDates((v) => !v)}
              >
                <CalendarBlank size={13} />
                {dueDate
                  ? startDate
                    ? `${startDate} → ${dueDate}`
                    : `Due ${dueDate}`
                  : 'Dates'}
              </Button>
            </Flex>

            {/* Expandable Start / Due Date Row */}
            {showDates ? (
              <HStack gap="10px" pt="2px">
                <Box flex="1">
                  <Text fontSize="11px" color="fg.muted" mb="3px">
                    START DATE
                  </Text>
                  <Input
                    type="date"
                    h="30px"
                    fontSize="12px"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                  />
                </Box>
                <Box flex="1">
                  <Text fontSize="11px" color="fg.muted" mb="3px">
                    DUE DATE
                  </Text>
                  <Input
                    type="date"
                    h="30px"
                    fontSize="12px"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                  />
                </Box>
              </HStack>
            ) : null}

            {/* Inline Labels Strip */}
            <Box pt="2px">
              <Flex wrap="wrap" gap="5px" align="center">
                <HStack gap="4px" color="fg.muted" mr="2px">
                  <Tag size={12} />
                  <Text fontSize="11.5px">Labels:</Text>
                </HStack>
                {allLabelChoices.map((lbl) => {
                  const active = selectedLabels.some(
                    (s) => s.toLowerCase() === lbl.name.toLowerCase(),
                  );
                  return (
                    <HStack
                      key={lbl.name}
                      as="button"
                      px="8px"
                      h="23px"
                      gap="5px"
                      borderRadius="full"
                      cursor="pointer"
                      bg={active ? 'accent.subtle' : 'bg.input'}
                      border="1px solid"
                      borderColor={active ? 'accent.solid' : 'border.subtle'}
                      color={active ? 'accent.solid' : 'fg.secondary'}
                      onClick={(e: React.MouseEvent) => {
                        e.preventDefault();
                        toggleLabelName(lbl.name);
                      }}
                    >
                      <Box
                        w="6px"
                        h="6px"
                        borderRadius="full"
                        style={{ backgroundColor: lbl.color }}
                      />
                      <Text fontSize="11.5px" fontWeight={active ? '600' : '400'}>
                        {lbl.name}
                      </Text>
                    </HStack>
                  );
                })}
                <HStack gap="3px">
                  <Input
                    h="23px"
                    w="108px"
                    px="7px"
                    fontSize="11.5px"
                    placeholder="+ Add label"
                    value={customLabelInput}
                    onChange={(e) => setCustomLabelInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        e.stopPropagation();
                        handleAddCustomLabel();
                      }
                    }}
                  />
                  {customLabelInput.trim() ? (
                    <Button
                      type="button"
                      size="xs"
                      h="23px"
                      px="5px"
                      variant="outline"
                      onClick={handleAddCustomLabel}
                    >
                      <Plus size={11} />
                    </Button>
                  ) : null}
                </HStack>
              </Flex>
            </Box>

            {error ? (
              <Text fontSize="12px" color="danger.fg">
                {error}
              </Text>
            ) : null}
          </VStack>

          {/* Footer Bar */}
          <Flex
            px="18px"
            h="52px"
            align="center"
            justify="space-between"
            borderTop="1px solid"
            borderColor="border.subtle"
            bg="bg.sidebar"
          >
            <HStack
              gap="8px"
              cursor="pointer"
              onClick={() => setCreateMore((v) => !v)}
              userSelect="none"
            >
              <Flex
                w="28px"
                h="16px"
                p="2px"
                borderRadius="full"
                bg={createMore ? 'accent.solid' : 'bg.surface.active'}
                border="1px solid"
                borderColor={createMore ? 'accent.solid' : 'border.default'}
                justify={createMore ? 'flex-end' : 'flex-start'}
                align="center"
                transition="background-color 120ms"
              >
                <Box w="10px" h="10px" borderRadius="full" bg="#FFFFFF" />
              </Flex>
              <Text fontSize="12.5px" color="fg.secondary">
                Create more
              </Text>
            </HStack>

            <HStack gap="8px">
              <Text
                fontFamily="mono"
                fontSize="11px"
                color="fg.muted"
                display={{ base: 'none', sm: 'block' }}
              >
                Ctrl/⌘ ↵
              </Text>
              <Button type="button" size="xs" variant="ghost" color="fg.secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                bg="accent.solid"
                color="#FFFFFF"
                _hover={{ bg: 'accent.hover' }}
                disabled={submitting || !title.trim()}
              >
                {submitting ? 'Creating…' : 'Create Task'}
              </Button>
            </HStack>
          </Flex>
        </form>
      </Box>
    </Flex>
  );
}

function PropertyPill({ children }: { children: React.ReactNode }) {
  return (
    <HStack
      h="28px"
      px="8px"
      gap="5px"
      borderRadius="md"
      bg="bg.input"
      border="1px solid"
      borderColor="border.default"
      color="fg.secondary"
      _hover={{ borderColor: 'border.strong' }}
    >
      {children}
    </HStack>
  );
}
