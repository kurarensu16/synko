import {
  Box,
  Button,
  chakra,
  Flex,
  HStack,
  Input,
  SimpleGrid,
  Text,
  Textarea,
  VStack,
} from '@chakra-ui/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import {
  CalendarBlank,
  Flag,
  LockSimple,
  Plus,
  Repeat,
  Trash,
  UsersThree,
  X,
} from '@phosphor-icons/react';
import { deriveProjectKey, type ProjectVisibility } from '@synko/shared';
import { useMutation } from 'convex/react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { formatConvexError } from '../../lib/format';

interface CreateProjectModalProps {
  open: boolean;
  organizationId: Id<'organizations'>;
  onClose: () => void;
  onCreated: (projectId: Id<'projects'>) => void;
}

interface MilestoneDraft {
  id: string;
  name: string;
  targetDate: string;
}

const CYCLE_DURATIONS = [
  { weeks: 1, label: '1w', days: 6 },
  { weeks: 2, label: '2w', days: 13 },
  { weeks: 3, label: '3w', days: 20 },
  { weeks: 4, label: '4w', days: 27 },
] as const;

function toLocalIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function addDaysToIso(isoDate: string, days: number): string {
  const parts = isoDate.split('-').map(Number);
  const base =
    parts.length === 3 && parts.every((n) => Number.isFinite(n))
      ? new Date(parts[0]!, parts[1]! - 1, parts[2]!)
      : new Date();
  base.setDate(base.getDate() + days);
  return toLocalIsoDate(base);
}

export function CreateProjectModal({
  open,
  organizationId,
  onClose,
  onCreated,
}: CreateProjectModalProps) {
  const createProject = useMutation(api.api.projects.create);
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  // Basics
  const [name, setName] = useState('');
  const [key, setKey] = useState('');
  const [description, setDescription] = useState('');
  const [startDate, setStartDate] = useState('');
  const [targetDate, setTargetDate] = useState('');

  // Access
  const [visibility, setVisibility] = useState<ProjectVisibility>('private');

  // Planning Setup — Initial Cycle (ON by default, 2w)
  const [startCycleNow, setStartCycleNow] = useState(true);
  const [cycleDurationWeeks, setCycleDurationWeeks] = useState<number | null>(2);
  const [cycleName, setCycleName] = useState('Cycle 1');
  const [cycleGoal, setCycleGoal] = useState('');
  const [cycleStartDate, setCycleStartDate] = useState(() => toLocalIsoDate(new Date()));
  const [cycleEndDate, setCycleEndDate] = useState(() =>
    addDaysToIso(toLocalIsoDate(new Date()), 13),
  );

  // Planning Setup — Optional User-Defined Milestones
  const [milestones, setMilestones] = useState<MilestoneDraft[]>([]);

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Reset cleanly whenever modal opens
  useEffect(() => {
    if (!open) return;
    const today = toLocalIsoDate(new Date());
    setName('');
    setKey('');
    setDescription('');
    setStartDate('');
    setTargetDate('');
    setVisibility('private');
    setStartCycleNow(true);
    setCycleDurationWeeks(2);
    setCycleName('Cycle 1');
    setCycleGoal('');
    setCycleStartDate(today);
    setCycleEndDate(addDaysToIso(today, 13));
    setMilestones([]);
    setError(null);
    setTimeout(() => nameInputRef.current?.focus(), 20);
  }, [open]);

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

  const derivedKeyPreview = key.trim()
    ? key.trim().toUpperCase()
    : name.trim()
      ? deriveProjectKey(name)
      : 'PROJ';

  const handleSelectDuration = (weeks: number, days: number) => {
    setCycleDurationWeeks(weeks);
    setCycleEndDate(addDaysToIso(cycleStartDate || toLocalIsoDate(new Date()), days));
  };

  const handleCycleStartChange = (nextStart: string) => {
    setCycleStartDate(nextStart);
    if (nextStart && cycleDurationWeeks !== null) {
      const preset = CYCLE_DURATIONS.find((d) => d.weeks === cycleDurationWeeks);
      if (preset) {
        setCycleEndDate(addDaysToIso(nextStart, preset.days));
      }
    }
  };

  const handleAddMilestone = () => {
    if (milestones.length >= 10) return;
    setMilestones((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: '',
        targetDate: '',
      },
    ]);
  };

  const handleUpdateMilestone = (id: string, field: 'name' | 'targetDate', value: string) => {
    setMilestones((prev) => prev.map((m) => (m.id === id ? { ...m, [field]: value } : m)));
  };

  const handleRemoveMilestone = (id: string) => {
    setMilestones((prev) => prev.filter((m) => m.id !== id));
  };

  const submitProject = async () => {
    const trimmedName = name.trim();
    if (!trimmedName || submitting) return;

    if (startDate && targetDate && targetDate < startDate) {
      setError('Project target date must be on or after the start date.');
      return;
    }

    if (startCycleNow) {
      if (!cycleStartDate || !cycleEndDate) {
        setError('Please provide both a start and end date for Cycle 1.');
        return;
      }
      if (cycleEndDate < cycleStartDate) {
        setError('Cycle end date must be on or after its start date.');
        return;
      }
    }

    const cleanedMilestones = milestones
      .map((m) => ({
        name: m.name.trim(),
        ...(m.targetDate.trim() ? { targetDate: m.targetDate.trim() } : {}),
      }))
      .filter((m) => m.name.length > 0);

    setError(null);
    setSubmitting(true);
    try {
      const created = await createProject({
        organizationId,
        name: trimmedName,
        ...(key.trim() ? { key: key.trim().toUpperCase() } : {}),
        description: description.trim(),
        visibility,
        ...(startDate ? { startDate } : {}),
        ...(targetDate ? { targetDate } : {}),
        ...(startCycleNow
          ? {
              initialCycle: {
                ...(cycleName.trim() ? { name: cycleName.trim() } : {}),
                ...(cycleGoal.trim() ? { goal: cycleGoal.trim() } : {}),
                startDate: cycleStartDate,
                endDate: cycleEndDate,
              },
            }
          : {}),
        ...(cleanedMilestones.length > 0 ? { initialMilestones: cleanedMilestones } : {}),
      });
      onCreated(created.id);
    } catch (err) {
      setError(formatConvexError(err, 'Failed to create project.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitProject();
  };

  return (
    <Flex
      position="fixed"
      inset="0"
      zIndex="90"
      bg="rgba(0, 0, 0, 0.60)"
      align="flex-start"
      justify="center"
      pt={{ base: '20px', md: '6vh' }}
      pb="20px"
      px="16px"
      onClick={onClose}
    >
      <Box
        w="100%"
        maxW="640px"
        maxH="88vh"
        display="flex"
        flexDirection="column"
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
            void submitProject();
          }
        }}
      >
        <form
          onSubmit={handleSubmit}
          style={{ display: 'flex', flexDirection: 'column', maxHeight: '88vh', overflow: 'hidden' }}
        >
          {/* Header */}
          <Flex
            px="18px"
            h="46px"
            align="center"
            justify="space-between"
            borderBottom="1px solid"
            borderColor="border.subtle"
            flexShrink={0}
          >
            <HStack gap="8px">
              <Text fontSize="13.5px" fontWeight="600" color="fg.default">
                New Project
              </Text>
              <Text
                fontFamily="mono"
                fontSize="11px"
                fontWeight="600"
                px="6px"
                py="1px"
                borderRadius="xs"
                bg="bg.canvas"
                border="1px solid"
                borderColor="border.subtle"
                color="fg.secondary"
              >
                {derivedKeyPreview}
              </Text>
            </HStack>

            <Button
              type="button"
              size="xs"
              variant="ghost"
              color="fg.muted"
              px="6px"
              h="26px"
              onClick={onClose}
              title="Close (Esc)"
            >
              <X size={15} />
            </Button>
          </Flex>

          {/* Scrollable Body */}
          <VStack
            align="stretch"
            px="20px"
            py="16px"
            gap="18px"
            overflowY="auto"
            flex="1"
          >
            {/* Section 1: Basics */}
            <VStack align="stretch" gap="10px">
              <Flex gap="10px" wrap="wrap">
                <Box flex="1" minW="220px">
                  <Text fontSize="11.5px" fontWeight="500" color="fg.secondary" mb="4px">
                    Project Name
                  </Text>
                  <Input
                    ref={nameInputRef}
                    placeholder="e.g. Mobile App, Thesis System, Billing API"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                  />
                </Box>
                <Box w="120px">
                  <Text fontSize="11.5px" fontWeight="500" color="fg.secondary" mb="4px">
                    Key
                  </Text>
                  <Input
                    fontFamily="mono"
                    placeholder={name.trim() ? deriveProjectKey(name) : 'AUTO'}
                    value={key}
                    maxLength={10}
                    onChange={(e) =>
                      setKey(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                    }
                  />
                </Box>
              </Flex>

              <Box>
                <Text fontSize="11.5px" fontWeight="500" color="fg.secondary" mb="4px">
                  Description{' '}
                  <Text as="span" color="fg.muted" fontWeight="400">
                    (optional)
                  </Text>
                </Text>
                <Textarea
                  rows={2}
                  bg="bg.input"
                  border="1px solid"
                  borderColor="border.default"
                  borderRadius="md"
                  fontSize="13.5px"
                  px="12px"
                  py="8px"
                  placeholder="Short scope or goal for your team and MCP agents…"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  _focusVisible={{ borderColor: 'accent.solid', outline: 'none' }}
                />
              </Box>

              <SimpleGrid columns={{ base: 1, sm: 2 }} gap="10px">
                <Box>
                  <HStack gap="4px" mb="4px">
                    <CalendarBlank size={12} color="var(--chakra-colors-fg-muted)" />
                    <Text fontSize="11.5px" fontWeight="500" color="fg.secondary">
                      Start Date{' '}
                      <Text as="span" color="fg.muted" fontWeight="400">
                        (optional)
                      </Text>
                    </Text>
                  </HStack>
                  <Input
                    type="date"
                    fontSize="13px"
                    h="34px"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                  />
                </Box>
                <Box>
                  <HStack gap="4px" mb="4px">
                    <CalendarBlank size={12} color="var(--chakra-colors-fg-muted)" />
                    <Text fontSize="11.5px" fontWeight="500" color="fg.secondary">
                      Target Date{' '}
                      <Text as="span" color="fg.muted" fontWeight="400">
                        (optional)
                      </Text>
                    </Text>
                  </HStack>
                  <Input
                    type="date"
                    fontSize="13px"
                    h="34px"
                    value={targetDate}
                    onChange={(e) => setTargetDate(e.target.value)}
                  />
                </Box>
              </SimpleGrid>
            </VStack>

            {/* Section 2: Access */}
            <Box pt="14px" borderTop="1px solid" borderColor="border.subtle">
              <Text
                fontFamily="mono"
                fontSize="10.5px"
                fontWeight="600"
                color="fg.muted"
                textTransform="uppercase"
                letterSpacing="0.04em"
                mb="8px"
              >
                Access
              </Text>
              <SimpleGrid columns={{ base: 1, sm: 2 }} gap="8px">
                {(
                  [
                    {
                      id: 'private' as const,
                      title: 'Private',
                      desc: 'Only invited project members can view or edit.',
                      icon: LockSimple,
                    },
                    {
                      id: 'workspace' as const,
                      title: 'Workspace',
                      desc: 'Visible to everyone in this workspace.',
                      icon: UsersThree,
                    },
                  ] as const
                ).map((opt) => {
                  const selected = visibility === opt.id;
                  const Icon = opt.icon;
                  return (
                    <chakra.button
                      key={opt.id}
                      type="button"
                      textAlign="left"
                      w="100%"
                      p="11px 12px"
                      borderRadius="md"
                      bg={selected ? 'accent.subtle' : 'bg.input'}
                      border="1px solid"
                      borderColor={selected ? 'accent.border' : 'border.subtle'}
                      transition="background-color 120ms, border-color 120ms"
                      _hover={{
                        borderColor: selected ? 'accent.border' : 'border.default',
                        bg: selected ? 'accent.subtle' : 'bg.surface.hover',
                      }}
                      cursor="pointer"
                      onClick={() => setVisibility(opt.id)}
                    >
                      <HStack gap="7px" mb="3px">
                        <Icon
                          size={14}
                          color={
                            selected
                              ? 'var(--chakra-colors-accent-solid)'
                              : 'var(--chakra-colors-fg-secondary)'
                          }
                        />
                        <Text
                          fontSize="13px"
                          fontWeight="600"
                          color={selected ? 'accent.solid' : 'fg.default'}
                        >
                          {opt.title}
                        </Text>
                      </HStack>
                      <Text fontSize="11.5px" color="fg.secondary" lineHeight="16px">
                        {opt.desc}
                      </Text>
                    </chakra.button>
                  );
                })}
              </SimpleGrid>
            </Box>

            {/* Section 3: Planning Setup (Cycles & Milestones) */}
            <Box pt="14px" borderTop="1px solid" borderColor="border.subtle">
              <Text
                fontFamily="mono"
                fontSize="10.5px"
                fontWeight="600"
                color="fg.muted"
                textTransform="uppercase"
                letterSpacing="0.04em"
                mb="10px"
              >
                Planning Setup
              </Text>

              {/* Cycle 1 Card */}
              <Box
                p="12px"
                borderRadius="md"
                bg="bg.canvas"
                border="1px solid"
                borderColor="border.subtle"
                mb="12px"
              >
                <Flex justify="space-between" align="flex-start" gap="12px">
                  <Box>
                    <HStack gap="6px">
                      <Repeat size={14} color="var(--chakra-colors-accent-solid)" />
                      <Text fontSize="13px" fontWeight="600" color="fg.default">
                        Start Cycle 1 immediately
                      </Text>
                    </HStack>
                    <Text fontSize="11.5px" color="fg.muted" mt="2px" lineHeight="16px">
                      Time-boxed sprint so new or imported tasks can be scheduled right away.
                    </Text>
                  </Box>

                  <Button
                    type="button"
                    size="xs"
                    h="24px"
                    px="10px"
                    flexShrink={0}
                    fontFamily="mono"
                    fontSize="11px"
                    bg={startCycleNow ? 'accent.subtle' : 'bg.surface'}
                    color={startCycleNow ? 'accent.solid' : 'fg.muted'}
                    border="1px solid"
                    borderColor={startCycleNow ? 'accent.border' : 'border.default'}
                    onClick={() => setStartCycleNow((v) => !v)}
                  >
                    {startCycleNow ? 'ON' : 'OFF'}
                  </Button>
                </Flex>

                {startCycleNow ? (
                  <VStack
                    align="stretch"
                    gap="10px"
                    mt="12px"
                    pt="12px"
                    borderTop="1px solid"
                    borderColor="border.subtle"
                  >
                    <Flex justify="space-between" align="center" wrap="wrap" gap="8px">
                      <Text fontSize="11.5px" fontWeight="500" color="fg.secondary">
                        Duration
                      </Text>
                      <HStack gap="4px">
                        {CYCLE_DURATIONS.map((d) => {
                          const active = cycleDurationWeeks === d.weeks;
                          return (
                            <Button
                              key={d.weeks}
                              type="button"
                              size="xs"
                              h="24px"
                              px="9px"
                              fontFamily="mono"
                              fontSize="11.5px"
                              fontWeight={active ? '600' : '500'}
                              bg={active ? 'bg.surface.active' : 'bg.surface'}
                              color={active ? 'fg.default' : 'fg.secondary'}
                              border="1px solid"
                              borderColor={active ? 'border.strong' : 'border.subtle'}
                              onClick={() => handleSelectDuration(d.weeks, d.days)}
                            >
                              {d.label}
                            </Button>
                          );
                        })}
                      </HStack>
                    </Flex>

                    <SimpleGrid columns={{ base: 1, sm: 2 }} gap="8px">
                      <Box>
                        <Text fontSize="11px" color="fg.muted" mb="3px">
                          Cycle Name
                        </Text>
                        <Input
                          h="32px"
                          fontSize="13px"
                          placeholder="Cycle 1"
                          value={cycleName}
                          onChange={(e) => setCycleName(e.target.value)}
                        />
                      </Box>
                      <Box>
                        <Text fontSize="11px" color="fg.muted" mb="3px">
                          Goal (optional)
                        </Text>
                        <Input
                          h="32px"
                          fontSize="13px"
                          placeholder="e.g. Ship MVP core flow"
                          value={cycleGoal}
                          onChange={(e) => setCycleGoal(e.target.value)}
                        />
                      </Box>
                    </SimpleGrid>

                    <SimpleGrid columns={{ base: 1, sm: 2 }} gap="8px">
                      <Box>
                        <Text fontSize="11px" color="fg.muted" mb="3px">
                          Start Date
                        </Text>
                        <Input
                          type="date"
                          h="32px"
                          fontSize="12.5px"
                          value={cycleStartDate}
                          onChange={(e) => handleCycleStartChange(e.target.value)}
                          required={startCycleNow}
                        />
                      </Box>
                      <Box>
                        <Text fontSize="11px" color="fg.muted" mb="3px">
                          End Date
                        </Text>
                        <Input
                          type="date"
                          h="32px"
                          fontSize="12.5px"
                          value={cycleEndDate}
                          onChange={(e) => {
                            setCycleDurationWeeks(null);
                            setCycleEndDate(e.target.value);
                          }}
                          required={startCycleNow}
                        />
                      </Box>
                    </SimpleGrid>
                  </VStack>
                ) : null}
              </Box>

              {/* Initial Milestones (Optional, 100% user-defined) */}
              <Box
                p="12px"
                borderRadius="md"
                bg="bg.canvas"
                border="1px solid"
                borderColor="border.subtle"
              >
                <Flex justify="space-between" align="flex-start" gap="12px">
                  <Box>
                    <HStack gap="6px">
                      <Flag size={14} color="var(--chakra-colors-fg-secondary)" />
                      <Text fontSize="13px" fontWeight="600" color="fg.default">
                        Milestones{' '}
                        <Text as="span" fontSize="11.5px" fontWeight="400" color="fg.muted">
                          (optional)
                        </Text>
                      </Text>
                    </HStack>
                    <Text fontSize="11.5px" color="fg.muted" mt="2px" lineHeight="16px">
                      Key checkpoints or deadlines (e.g. Alpha, Demo, Launch). Add now or later in Planning.
                    </Text>
                  </Box>

                  <Button
                    type="button"
                    size="xs"
                    h="26px"
                    px="9px"
                    variant="outline"
                    flexShrink={0}
                    disabled={milestones.length >= 10}
                    onClick={handleAddMilestone}
                  >
                    <Plus size={12} />
                    Add milestone
                  </Button>
                </Flex>

                {milestones.length > 0 ? (
                  <VStack
                    align="stretch"
                    gap="8px"
                    mt="12px"
                    pt="12px"
                    borderTop="1px solid"
                    borderColor="border.subtle"
                  >
                    {milestones.map((m, idx) => (
                      <Flex key={m.id} gap="8px" align="center" wrap={{ base: 'wrap', sm: 'nowrap' }}>
                        <Input
                          h="32px"
                          fontSize="13px"
                          flex="1"
                          minW="180px"
                          placeholder={`Milestone ${idx + 1} name`}
                          value={m.name}
                          onChange={(e) => handleUpdateMilestone(m.id, 'name', e.target.value)}
                        />
                        <Input
                          type="date"
                          h="32px"
                          fontSize="12.5px"
                          w={{ base: '100%', sm: '152px' }}
                          aria-label={`Milestone ${idx + 1} target date`}
                          value={m.targetDate}
                          onChange={(e) =>
                            handleUpdateMilestone(m.id, 'targetDate', e.target.value)
                          }
                        />
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          h="30px"
                          px="7px"
                          color="fg.muted"
                          _hover={{ color: 'danger.fg', bg: 'danger.bg' }}
                          onClick={() => handleRemoveMilestone(m.id)}
                          title="Remove milestone"
                        >
                          <Trash size={14} />
                        </Button>
                      </Flex>
                    ))}
                  </VStack>
                ) : null}
              </Box>
            </Box>

            {error ? (
              <Box
                px="10px"
                py="8px"
                borderRadius="md"
                bg="danger.bg"
                border="1px solid"
                borderColor="danger.border"
              >
                <Text fontSize="12.5px" color="danger.fg">
                  {error}
                </Text>
              </Box>
            ) : null}
          </VStack>

          {/* Footer */}
          <Flex
            px="18px"
            h="52px"
            align="center"
            justify="space-between"
            borderTop="1px solid"
            borderColor="border.subtle"
            bg="bg.surface"
            flexShrink={0}
          >
            <Text fontFamily="mono" fontSize="11px" color="fg.muted">
              Ctrl/Cmd + Enter to create
            </Text>
            <HStack gap="8px">
              <Button
                type="button"
                size="sm"
                h="32px"
                variant="ghost"
                color="fg.secondary"
                onClick={onClose}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                h="32px"
                bg="accent.solid"
                color="#FFFFFF"
                _hover={{ bg: 'accent.hover' }}
                disabled={submitting || !name.trim()}
              >
                {submitting ? 'Creating…' : 'Create Project'}
              </Button>
            </HStack>
          </Flex>
        </form>
      </Box>
    </Flex>
  );
}
