import { Box, Button, Flex, HStack, Input, Text, VStack } from '@chakra-ui/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import {
  ArrowRight,
  CalendarBlank,
  ChartBarHorizontal,
  CheckCircle,
  Flag,
  Play,
  Plus,
  Repeat,
  ShieldCheck,
  Trash,
} from '@phosphor-icons/react';
import { useMutation } from 'convex/react';
import { useEffect, useState, type FormEvent } from 'react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { useToast } from '../../components/ToastProvider';
import { formatConvexError, nativeSelectStyle } from '../../lib/format';
import { useCachedQuery } from '../../lib/queryCache';
import { MemberWorkloadStrip } from './MemberWorkloadStrip';
import { MilestoneReleaseModal } from './MilestoneReleaseModal';
import { ProjectRoadmapView } from './ProjectRoadmapView';

interface ProjectPlanningViewProps {
  organizationId: Id<'organizations'>;
  projectId: Id<'projects'>;
  canWrite?: boolean;
  canDelete: boolean;
  onOpenBoardForCycle: (cycleId: Id<'cycles'>) => void;
  onOpenBoardForMilestone: (milestoneId: Id<'milestones'>) => void;
  onOpenTask?: (taskKey: string) => void;
  onOpenDocument?: (docId: Id<'documents'>) => void;
}

function isoDateOffset(daysFromToday: number): string {
  const d = new Date(Date.now() + daysFromToday * 86_400_000);
  return d.toISOString().slice(0, 10);
}

export function ProjectPlanningView({
  organizationId,
  projectId,
  canWrite = true,
  canDelete,
  onOpenBoardForCycle,
  onOpenBoardForMilestone,
  onOpenTask,
  onOpenDocument,
}: ProjectPlanningViewProps) {
  const toast = useToast();
  const [subTab, setSubTab] = useState<'cycles' | 'milestones' | 'roadmap'>('cycles');
  const cycles = useCachedQuery(api.api.projects.listCycles, { organizationId, projectId });
  const milestones = useCachedQuery(api.api.projects.listMilestones, { organizationId, projectId });

  const [pendingDelete, setPendingDelete] = useState<{
    kind: 'cycle' | 'milestone';
    id: string;
    name: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const createCycle = useMutation(api.api.projects.createCycle);
  const updateCycle = useMutation(api.api.projects.updateCycle);
  const completeCycle = useMutation(api.api.projects.completeCycle);
  const deleteCycle = useMutation(api.api.projects.deleteCycle);

  const createMilestone = useMutation(api.api.projects.createMilestone);
  const updateMilestone = useMutation(api.api.projects.updateMilestone);
  const deleteMilestone = useMutation(api.api.projects.deleteMilestone);

  // New Cycle form state
  const [showCycleForm, setShowCycleForm] = useState(false);
  const [cycleName, setCycleName] = useState('');
  const [cycleGoal, setCycleGoal] = useState('');
  const [cycleStart, setCycleStart] = useState(isoDateOffset(0));
  const [cycleEnd, setCycleEnd] = useState(isoDateOffset(13));
  const [cycleError, setCycleError] = useState<string | null>(null);
  const [cycleSaving, setCycleSaving] = useState(false);

  // Complete Cycle carry-over modal state
  const [completingCycleId, setCompletingCycleId] = useState<Id<'cycles'> | null>(null);
  const [carryOverTargetId, setCarryOverTargetId] = useState<string>('');

  // Milestone Release Readiness & Changelog modal
  const [releaseMilestoneId, setReleaseMilestoneId] = useState<Id<'milestones'> | null>(null);

  useEffect(() => {
    if (!completingCycleId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setCompletingCycleId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [completingCycleId]);

  // New Milestone form state
  const [showMilestoneForm, setShowMilestoneForm] = useState(false);
  const [milestoneName, setMilestoneName] = useState('');
  const [milestoneDesc, setMilestoneDesc] = useState('');
  const [milestoneTargetDate, setMilestoneTargetDate] = useState(isoDateOffset(30));
  const [milestoneError, setMilestoneError] = useState<string | null>(null);
  const [milestoneSaving, setMilestoneSaving] = useState(false);

  const activeCycle = (cycles ?? []).find((c) => c.status === 'active') ?? null;
  const upcomingCycles = (cycles ?? []).filter((c) => c.status === 'upcoming');

  const handleCreateCycle = async (e: FormEvent) => {
    e.preventDefault();
    setCycleError(null);
    setCycleSaving(true);
    try {
      await createCycle({
        organizationId,
        projectId,
        ...(cycleName.trim() ? { name: cycleName.trim() } : {}),
        ...(cycleGoal.trim() ? { goal: cycleGoal.trim() } : {}),
        startDate: cycleStart,
        endDate: cycleEnd,
      });
      setCycleName('');
      setCycleGoal('');
      setShowCycleForm(false);
    } catch (err) {
      setCycleError(formatConvexError(err, 'Failed to create cycle.'));
    } finally {
      setCycleSaving(false);
    }
  };

  const handleCreateMilestone = async (e: FormEvent) => {
    e.preventDefault();
    if (!milestoneName.trim()) return;
    setMilestoneError(null);
    setMilestoneSaving(true);
    try {
      await createMilestone({
        organizationId,
        projectId,
        name: milestoneName.trim(),
        ...(milestoneDesc.trim() ? { description: milestoneDesc.trim() } : {}),
        ...(milestoneTargetDate ? { targetDate: milestoneTargetDate } : {}),
      });
      setMilestoneName('');
      setMilestoneDesc('');
      setShowMilestoneForm(false);
    } catch (err) {
      setMilestoneError(formatConvexError(err, 'Failed to create milestone.'));
    } finally {
      setMilestoneSaving(false);
    }
  };

  return (
    <Box p="28px" maxW="1060px">
      <Flex justify="space-between" align="flex-start" mb="22px" gap="12px" wrap="wrap">
        <Box>
          <Text fontSize="22px" fontWeight="600" letterSpacing="-0.02em">
            Planning
          </Text>
          <Text fontSize="14px" color="fg.secondary" mt="2px">
            Organize delivery into timeboxed Cycles (sprints) and release Milestones.
          </Text>
        </Box>

        <HStack gap="8px">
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
              h="28px"
              bg={subTab === 'cycles' ? 'bg.surface.active' : 'transparent'}
              color={subTab === 'cycles' ? 'fg.default' : 'fg.secondary'}
              onClick={() => setSubTab('cycles')}
            >
              <Repeat size={14} />
              Cycles ({cycles?.length ?? 0})
            </Button>
            <Button
              size="xs"
              h="28px"
              bg={subTab === 'milestones' ? 'bg.surface.active' : 'transparent'}
              color={subTab === 'milestones' ? 'fg.default' : 'fg.secondary'}
              onClick={() => setSubTab('milestones')}
            >
              <Flag size={14} />
              Milestones ({milestones?.length ?? 0})
            </Button>
            <Button
              size="xs"
              h="28px"
              bg={subTab === 'roadmap' ? 'bg.surface.active' : 'transparent'}
              color={subTab === 'roadmap' ? 'fg.default' : 'fg.secondary'}
              onClick={() => setSubTab('roadmap')}
            >
              <ChartBarHorizontal size={14} />
              Roadmap
            </Button>
          </HStack>

          {subTab === 'cycles' ? (
            <Button
              size="xs"
              bg="accent.solid"
              color="#FFFFFF"
              _hover={{ bg: 'accent.hover' }}
              onClick={() => setShowCycleForm((v) => !v)}
            >
              <Plus size={14} />
              New Cycle
            </Button>
          ) : subTab === 'milestones' ? (
            <Button
              size="xs"
              bg="accent.solid"
              color="#FFFFFF"
              _hover={{ bg: 'accent.hover' }}
              onClick={() => setShowMilestoneForm((v) => !v)}
            >
              <Plus size={14} />
              New Milestone
            </Button>
          ) : null}
        </HStack>
      </Flex>

      <MemberWorkloadStrip organizationId={organizationId} projectId={projectId} />

      {subTab === 'roadmap' ? (
        <ProjectRoadmapView
          cycles={cycles ?? []}
          milestones={milestones ?? []}
          onOpenBoardForCycle={onOpenBoardForCycle}
          onOpenBoardForMilestone={onOpenBoardForMilestone}
        />
      ) : subTab === 'cycles' ? (
        <VStack align="stretch" gap="18px">
          {/* New Cycle Form */}
          {showCycleForm ? (
            <Box
              p="16px"
              bg="bg.surface"
              border="1px solid"
              borderColor="accent.solid"
              borderRadius="md"
            >
              <Text fontSize="13.5px" fontWeight="600" mb="10px">
                Create Cycle
              </Text>
              <form onSubmit={(e) => void handleCreateCycle(e)}>
                <VStack align="stretch" gap="10px">
                  <HStack gap="10px" wrap="wrap">
                    <Box flex="1" minW="200px">
                      <Text fontSize="11.5px" color="fg.secondary" mb="4px">
                        Name (optional, auto-numbered)
                      </Text>
                      <Input
                        placeholder={`Cycle ${(cycles?.length ?? 0) + 1}`}
                        value={cycleName}
                        onChange={(e) => setCycleName(e.target.value)}
                      />
                    </Box>
                    <Box w="160px">
                      <Text fontSize="11.5px" color="fg.secondary" mb="4px">
                        Start Date
                      </Text>
                      <Input
                        type="date"
                        value={cycleStart}
                        onChange={(e) => setCycleStart(e.target.value)}
                        required
                      />
                    </Box>
                    <Box w="160px">
                      <Text fontSize="11.5px" color="fg.secondary" mb="4px">
                        End Date
                      </Text>
                      <Input
                        type="date"
                        value={cycleEnd}
                        onChange={(e) => setCycleEnd(e.target.value)}
                        required
                      />
                    </Box>
                  </HStack>
                  <Box>
                    <Text fontSize="11.5px" color="fg.secondary" mb="4px">
                      Cycle Goal (optional)
                    </Text>
                    <Input
                      placeholder="Ship auth hardening and MCP draft queue"
                      value={cycleGoal}
                      onChange={(e) => setCycleGoal(e.target.value)}
                    />
                  </Box>
                  {cycleError ? (
                    <Text fontSize="12px" color="danger.fg">
                      {cycleError}
                    </Text>
                  ) : null}
                  <Flex justify="flex-end" gap="8px">
                    <Button size="xs" variant="ghost" onClick={() => setShowCycleForm(false)}>
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      size="xs"
                      bg="accent.solid"
                      color="#FFFFFF"
                      disabled={cycleSaving}
                    >
                      {cycleSaving ? 'Creating…' : 'Create Cycle'}
                    </Button>
                  </Flex>
                </VStack>
              </form>
            </Box>
          ) : null}

          {/* Highlighted Active Cycle */}
          {activeCycle ? (
            <Box
              p="18px"
              bg="bg.surface"
              border="1px solid"
              borderColor="accent.solid"
              borderRadius="md"
            >
              <Flex justify="space-between" align="flex-start" gap="12px" mb="10px" wrap="wrap">
                <Box>
                  <HStack gap="8px" mb="4px">
                    <Text
                      fontFamily="mono"
                      fontSize="11px"
                      px="7px"
                      py="1px"
                      borderRadius="full"
                      bg="accent.subtle"
                      color="accent.solid"
                      fontWeight="600"
                    >
                      ACTIVE CYCLE
                    </Text>
                    <Text fontFamily="mono" fontSize="12px" color="fg.muted">
                      {activeCycle.startDate} → {activeCycle.endDate}
                    </Text>
                  </HStack>
                  <Text fontSize="18px" fontWeight="600">
                    {activeCycle.name}
                  </Text>
                  {activeCycle.goal ? (
                    <Text fontSize="13px" color="fg.secondary" mt="2px">
                      {activeCycle.goal}
                    </Text>
                  ) : null}
                </Box>

                <HStack gap="8px">
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      setCompletingCycleId(activeCycle.id);
                      setCarryOverTargetId(upcomingCycles[0]?.id ?? '');
                    }}
                  >
                    <CheckCircle size={13} />
                    Complete Cycle
                  </Button>
                  <Button
                    size="xs"
                    bg="accent.solid"
                    color="#FFFFFF"
                    _hover={{ bg: 'accent.hover' }}
                    onClick={() => onOpenBoardForCycle(activeCycle.id)}
                  >
                    Open on Board
                    <ArrowRight size={13} />
                  </Button>
                </HStack>
              </Flex>

              <HStack gap="16px" mb="8px" fontFamily="mono" fontSize="12px" color="fg.secondary">
                <Text>
                  {activeCycle.taskCounts.done} / {activeCycle.taskCounts.total} done
                </Text>
                <Text>{activeCycle.taskCounts.inProgress} in flight</Text>
                <Text>{activeCycle.taskCounts.remaining} remaining</Text>
                <Text color="accent.solid" fontWeight="600">
                  {Math.round(activeCycle.taskCounts.completionRate * 100)}%
                </Text>
              </HStack>
              <Box h="6px" borderRadius="full" bg="bg.input" overflow="hidden">
                <Box
                  h="100%"
                  bg="accent.solid"
                  w={`${Math.round(activeCycle.taskCounts.completionRate * 100)}%`}
                  transition="width 150ms"
                />
              </Box>
            </Box>
          ) : null}

          {/* All Cycles List */}
          {!cycles || cycles.length === 0 ? (
            <Box
              p="28px"
              bg="bg.surface"
              border="1px solid"
              borderColor="border.subtle"
              borderRadius="md"
            >
              <Text fontSize="14px" fontWeight="500" mb="4px">
                No cycles created yet
              </Text>
              <Text fontSize="13px" color="fg.secondary">
                Create your first 1–2 week cycle to track sprint progress and give MCP agents
                accurate sprint context via{' '}
                <Text as="span" fontFamily="mono">
                  list_cycles
                </Text>
                .
              </Text>
            </Box>
          ) : (
            <VStack
              align="stretch"
              bg="bg.surface"
              border="1px solid"
              borderColor="border.subtle"
              borderRadius="md"
              gap="0"
            >
              {cycles.map((c, idx, arr) => (
                <Flex
                  key={c.id}
                  px="14px"
                  py="12px"
                  align="center"
                  justify="space-between"
                  gap="12px"
                  wrap="wrap"
                  borderBottom={idx < arr.length - 1 ? '1px solid' : 'none'}
                  borderColor="border.subtle"
                >
                  <Box minW="0" flex="1">
                    <HStack gap="8px" mb="2px">
                      <Text fontWeight="600" fontSize="14px">
                        {c.name}
                      </Text>
                      <Text
                        fontFamily="mono"
                        fontSize="10.5px"
                        px="6px"
                        py="1px"
                        borderRadius="xs"
                        bg={c.status === 'active' ? 'accent.subtle' : 'bg.input'}
                        color={c.status === 'active' ? 'accent.solid' : 'fg.muted'}
                      >
                        {c.status}
                      </Text>
                      <Text fontFamily="mono" fontSize="11.5px" color="fg.muted">
                        {c.startDate} → {c.endDate}
                      </Text>
                    </HStack>
                    <Text fontSize="12.5px" color="fg.secondary">
                      {c.goal || `${c.taskCounts.done}/${c.taskCounts.total} tasks completed`}
                    </Text>
                  </Box>

                  <HStack gap="8px">
                    <Text fontFamily="mono" fontSize="12px" color="fg.muted">
                      {Math.round(c.taskCounts.completionRate * 100)}% ({c.taskCounts.done}/
                      {c.taskCounts.total})
                    </Text>
                    {canWrite && c.status === 'upcoming' ? (
                      <Button
                        size="xs"
                        variant="outline"
                        onClick={() =>
                          void updateCycle({
                            organizationId,
                            cycleId: c.id,
                            status: 'active',
                          }).catch((err) =>
                            toast.error(
                              'Update failed',
                              formatConvexError(err, 'Could not start cycle.'),
                            ),
                          )
                        }
                      >
                        <Play size={12} />
                        Start
                      </Button>
                    ) : null}
                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => onOpenBoardForCycle(c.id)}
                    >
                      Board
                      <ArrowRight size={12} />
                    </Button>
                    {canDelete ? (
                      <Button
                        size="xs"
                        variant="ghost"
                        color="danger.fg"
                        _hover={{ bg: 'danger.bg' }}
                        onClick={() =>
                          setPendingDelete({ kind: 'cycle', id: c.id, name: c.name })
                        }
                      >
                        <Trash size={12} />
                      </Button>
                    ) : null}
                  </HStack>
                </Flex>
              ))}
            </VStack>
          )}
        </VStack>
      ) : (
        /* MILESTONES TAB */
        <VStack align="stretch" gap="14px">
          {showMilestoneForm ? (
            <Box
              p="16px"
              bg="bg.surface"
              border="1px solid"
              borderColor="accent.solid"
              borderRadius="md"
            >
              <Text fontSize="13.5px" fontWeight="600" mb="10px">
                Create Milestone
              </Text>
              <form onSubmit={(e) => void handleCreateMilestone(e)}>
                <VStack align="stretch" gap="10px">
                  <HStack gap="10px" wrap="wrap">
                    <Box flex="1" minW="220px">
                      <Text fontSize="11.5px" color="fg.secondary" mb="4px">
                        Milestone Name
                      </Text>
                      <Input
                        autoFocus
                        placeholder="v1.0 Launch"
                        value={milestoneName}
                        onChange={(e) => setMilestoneName(e.target.value)}
                        required
                      />
                    </Box>
                    <Box w="180px">
                      <Text fontSize="11.5px" color="fg.secondary" mb="4px">
                        Target Date (optional)
                      </Text>
                      <Input
                        type="date"
                        value={milestoneTargetDate}
                        onChange={(e) => setMilestoneTargetDate(e.target.value)}
                      />
                    </Box>
                  </HStack>
                  <Box>
                    <Text fontSize="11.5px" color="fg.secondary" mb="4px">
                      Description (optional)
                    </Text>
                    <Input
                      placeholder="Core release criteria and launch checklist"
                      value={milestoneDesc}
                      onChange={(e) => setMilestoneDesc(e.target.value)}
                    />
                  </Box>
                  {milestoneError ? (
                    <Text fontSize="12px" color="danger.fg">
                      {milestoneError}
                    </Text>
                  ) : null}
                  <Flex justify="flex-end" gap="8px">
                    <Button size="xs" variant="ghost" onClick={() => setShowMilestoneForm(false)}>
                      Cancel
                    </Button>
                    <Button
                      type="submit"
                      size="xs"
                      bg="accent.solid"
                      color="#FFFFFF"
                      disabled={milestoneSaving || !milestoneName.trim()}
                    >
                      {milestoneSaving ? 'Creating…' : 'Create Milestone'}
                    </Button>
                  </Flex>
                </VStack>
              </form>
            </Box>
          ) : null}

          {!milestones || milestones.length === 0 ? (
            <Box
              p="28px"
              bg="bg.surface"
              border="1px solid"
              borderColor="border.subtle"
              borderRadius="md"
            >
              <Text fontSize="14px" fontWeight="500" mb="4px">
                No milestones created yet
              </Text>
              <Text fontSize="13px" color="fg.secondary">
                Create milestones (e.g. &ldquo;Beta Release&rdquo;, &ldquo;Security Audit&rdquo;) to
                group tasks toward key target dates.
              </Text>
            </Box>
          ) : (
            <VStack align="stretch" gap="10px">
              {milestones.map((m) => {
                const pct = Math.round(m.taskCounts.completionRate * 100);
                return (
                  <Box
                    key={m.id}
                    p="16px"
                    bg="bg.surface"
                    border="1px solid"
                    borderColor="border.subtle"
                    borderRadius="md"
                  >
                    <Flex justify="space-between" align="flex-start" gap="12px" mb="8px" wrap="wrap">
                      <Box>
                        <HStack gap="8px" mb="3px">
                          <Flag size={14} />
                          <Text fontSize="15px" fontWeight="600">
                            {m.name}
                          </Text>
                          <Text
                            fontFamily="mono"
                            fontSize="10.5px"
                            px="6px"
                            py="1px"
                            borderRadius="xs"
                            bg={m.status === 'completed' ? 'success.bg' : 'bg.input'}
                            color={m.status === 'completed' ? 'success.fg' : 'fg.secondary'}
                          >
                            {m.status}
                          </Text>
                          {m.targetDate ? (
                            <HStack gap="4px" fontFamily="mono" fontSize="11.5px" color="fg.muted">
                              <CalendarBlank size={12} />
                              <Text>{m.targetDate}</Text>
                            </HStack>
                          ) : null}
                        </HStack>
                        {m.description ? (
                          <Text fontSize="13px" color="fg.secondary">
                            {m.description}
                          </Text>
                        ) : null}
                      </Box>

                      <HStack gap="6px">
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => setReleaseMilestoneId(m.id)}
                        >
                          <ShieldCheck size={13} />
                          Release Check
                        </Button>
                        {canWrite ? (
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() =>
                            void updateMilestone({
                              organizationId,
                              milestoneId: m.id,
                              status: m.status === 'completed' ? 'open' : 'completed',
                            }).catch((err) =>
                              toast.error(
                                'Update failed',
                                formatConvexError(err, 'Could not update milestone.'),
                              ),
                            )
                          }
                        >
                          <CheckCircle size={13} />
                          {m.status === 'completed' ? 'Reopen' : 'Complete'}
                        </Button>
                        ) : null}
                        <Button
                          size="xs"
                          variant="ghost"
                          onClick={() => onOpenBoardForMilestone(m.id)}
                        >
                          Tasks ({m.taskCounts.total})
                          <ArrowRight size={12} />
                        </Button>
                        {canDelete ? (
                          <Button
                            size="xs"
                            variant="ghost"
                            color="danger.fg"
                            _hover={{ bg: 'danger.bg' }}
                            onClick={() =>
                              setPendingDelete({ kind: 'milestone', id: m.id, name: m.name })
                            }
                          >
                            <Trash size={12} />
                          </Button>
                        ) : null}
                      </HStack>
                    </Flex>

                    <Flex align="center" gap="12px">
                      <Box flex="1" h="5px" borderRadius="full" bg="bg.input" overflow="hidden">
                        <Box
                          h="100%"
                          bg={m.status === 'completed' ? 'status.done' : 'accent.solid'}
                          w={`${pct}%`}
                          transition="width 150ms"
                        />
                      </Box>
                      <Text fontFamily="mono" fontSize="11.5px" color="fg.muted" flexShrink={0}>
                        {m.taskCounts.done}/{m.taskCounts.total} done ({pct}%)
                      </Text>
                    </Flex>
                  </Box>
                );
              })}
            </VStack>
          )}
        </VStack>
      )}

      {/* Complete Cycle + Carry-Over Modal */}
      {completingCycleId ? (
        <Flex
          position="fixed"
          inset="0"
          zIndex="90"
          bg="rgba(0, 0, 0, 0.6)"
          align="center"
          justify="center"
          p="20px"
          onClick={() => setCompletingCycleId(null)}
        >
          <Box
            w="100%"
            maxW="440px"
            bg="bg.surface"
            border="1px solid"
            borderColor="border.default"
            borderRadius="md"
            boxShadow="popover"
            p="18px"
            onClick={(e) => e.stopPropagation()}
          >
            <Text fontSize="15px" fontWeight="600" mb="6px">
              Complete Cycle
            </Text>
            <Text fontSize="13px" color="fg.secondary" mb="14px">
              Optionally carry all unfinished tasks over to an upcoming cycle in one atomic step.
            </Text>

            <Box mb="16px">
              <Text fontSize="11.5px" color="fg.secondary" mb="5px">
                Carry unfinished tasks to
              </Text>
              <select
                value={carryOverTargetId}
                onChange={(e) => setCarryOverTargetId(e.target.value)}
                style={nativeSelectStyle}
              >
                <option value="">Leave on current cycle (no carry-over)</option>
                {(cycles ?? [])
                  .filter((c) => c.id !== completingCycleId && c.status !== 'completed')
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.startDate} → {c.endDate})
                    </option>
                  ))}
              </select>
            </Box>

            <Flex justify="flex-end" gap="8px">
              <Button size="xs" variant="ghost" onClick={() => setCompletingCycleId(null)}>
                Cancel
              </Button>
              <Button
                size="xs"
                bg="accent.solid"
                color="#FFFFFF"
                onClick={async () => {
                  await completeCycle({
                    organizationId,
                    cycleId: completingCycleId,
                    ...(carryOverTargetId
                      ? { carryOverToCycleId: carryOverTargetId as Id<'cycles'> }
                      : {}),
                  });
                  setCompletingCycleId(null);
                }}
              >
                Complete Cycle
              </Button>
            </Flex>
          </Box>
        </Flex>
      ) : null}
      {/* Milestone Release Readiness & Changelog Modal */}
      <MilestoneReleaseModal
        organizationId={organizationId}
        milestoneId={releaseMilestoneId}
        onClose={() => setReleaseMilestoneId(null)}
        onOpenTask={onOpenTask}
        onOpenDocument={onOpenDocument}
      />

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title={`Delete ${pendingDelete?.kind === 'cycle' ? 'Cycle' : 'Milestone'} “${pendingDelete?.name ?? ''}”?`}
        description="Assigned tasks will stay on your board and simply be unlinked from this item."
        confirmLabel="Delete"
        tone="danger"
        busy={deleting}
        onCancel={() => setPendingDelete(null)}
        onConfirm={async () => {
          if (!pendingDelete) return;
          setDeleting(true);
          try {
            if (pendingDelete.kind === 'cycle') {
              await deleteCycle({
                organizationId,
                cycleId: pendingDelete.id as Id<'cycles'>,
              });
              toast.success('Cycle deleted');
            } else {
              await deleteMilestone({
                organizationId,
                milestoneId: pendingDelete.id as Id<'milestones'>,
              });
              toast.success('Milestone deleted');
            }
            setPendingDelete(null);
          } catch (err) {
            toast.error('Delete failed', formatConvexError(err, 'Permission denied.'));
          } finally {
            setDeleting(false);
          }
        }}
      />
    </Box>
  );
}
