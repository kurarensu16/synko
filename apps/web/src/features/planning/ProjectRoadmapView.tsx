import { Box, Flex, HStack, Text, VStack } from '@chakra-ui/react';
import type { Id } from '@convex/_generated/dataModel';
import { CalendarBlank, Diamond, Repeat } from '@phosphor-icons/react';
import { useMemo } from 'react';

interface RoadmapCycle {
  id: Id<'cycles'>;
  name: string;
  goal: string;
  startDate: string;
  endDate: string;
  status: 'upcoming' | 'active' | 'completed';
  taskCounts: {
    total: number;
    done: number;
  };
}

interface RoadmapMilestone {
  id: Id<'milestones'>;
  name: string;
  description: string;
  targetDate: string | null;
  status: 'open' | 'completed';
  taskCounts: {
    total: number;
    done: number;
  };
}

interface ProjectRoadmapViewProps {
  cycles: RoadmapCycle[];
  milestones: RoadmapMilestone[];
  onOpenBoardForCycle: (cycleId: Id<'cycles'>) => void;
  onOpenBoardForMilestone: (milestoneId: Id<'milestones'>) => void;
}

const DAY_MS = 86_400_000;

function parseDay(iso: string): number {
  return Date.parse(`${iso}T00:00:00.000Z`);
}

function formatShortDate(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export function ProjectRoadmapView({
  cycles,
  milestones,
  onOpenBoardForCycle,
  onOpenBoardForMilestone,
}: ProjectRoadmapViewProps) {
  const todayIso = new Date().toISOString().slice(0, 10);
  const todayMs = parseDay(todayIso);

  const timeline = useMemo(() => {
    const timestamps: number[] = [todayMs];
    for (const c of cycles) {
      timestamps.push(parseDay(c.startDate), parseDay(c.endDate));
    }
    for (const m of milestones) {
      if (m.targetDate) timestamps.push(parseDay(m.targetDate));
    }

    const minRaw = Math.min(...timestamps);
    const maxRaw = Math.max(...timestamps);
    const minMs = minRaw - 5 * DAY_MS;
    const maxMs = Math.max(maxRaw + 7 * DAY_MS, minMs + 28 * DAY_MS);
    const spanMs = Math.max(maxMs - minMs, DAY_MS);

    const ticks: Array<{ ms: number; pct: number; label: string }> = [];
    const tickCount = 6;
    for (let i = 0; i <= tickCount; i++) {
      const ms = minMs + (spanMs * i) / tickCount;
      ticks.push({
        ms,
        pct: (i / tickCount) * 100,
        label: formatShortDate(ms),
      });
    }

    const pctFor = (ms: number) =>
      Math.max(0, Math.min(100, ((ms - minMs) / spanMs) * 100));

    return {
      minMs,
      maxMs,
      spanMs,
      ticks,
      todayPct: pctFor(todayMs),
      pctFor,
    };
  }, [cycles, milestones, todayMs]);

  const datedMilestones = milestones.filter((m) => m.targetDate !== null);
  const undatedMilestones = milestones.filter((m) => m.targetDate === null);

  if (cycles.length === 0 && milestones.length === 0) {
    return (
      <Box
        p="28px"
        bg="bg.surface"
        border="1px solid"
        borderColor="border.subtle"
        borderRadius="md"
      >
        <HStack gap="8px" color="fg.secondary" mb="6px">
          <CalendarBlank size={16} />
          <Text fontSize="14px" fontWeight="600" color="fg.default">
            No Cycles or Milestones scheduled yet
          </Text>
        </HStack>
        <Text fontSize="13px" color="fg.muted">
          Create a Cycle or Milestone with target dates to render your project roadmap timeline.
        </Text>
      </Box>
    );
  }

  return (
    <Box
      bg="bg.surface"
      border="1px solid"
      borderColor="border.subtle"
      borderRadius="md"
      overflow="hidden"
    >
      {/* Timeline Date Ruler */}
      <Flex
        px="16px"
        py="10px"
        borderBottom="1px solid"
        borderColor="border.subtle"
        bg="bg.input"
        align="center"
      >
        <Box w="200px" flexShrink={0}>
          <Text fontFamily="mono" fontSize="11px" color="fg.muted" textTransform="uppercase">
            Item
          </Text>
        </Box>
        <Box flex="1" position="relative" h="18px">
          {timeline.ticks.map((t, idx) => (
            <Text
              key={idx}
              position="absolute"
              left={`${t.pct}%`}
              transform={idx === timeline.ticks.length - 1 ? 'translateX(-100%)' : idx === 0 ? 'none' : 'translateX(-50%)'}
              fontFamily="mono"
              fontSize="10.5px"
              color="fg.muted"
              whiteSpace="nowrap"
            >
              {t.label}
            </Text>
          ))}
        </Box>
      </Flex>

      {/* Rows */}
      <Box position="relative">
        {/* Today vertical hairline inside the track area */}
        <Box
          position="absolute"
          top="0"
          bottom="0"
          left="216px"
          right="16px"
          pointerEvents="none"
        >
          <Box
            position="absolute"
            top="0"
            bottom="0"
            left={`${timeline.todayPct}%`}
            w="1px"
            bg="accent.solid"
            opacity={0.55}
          />
        </Box>

        <VStack align="stretch" gap="0">
          {cycles.map((c) => {
            const leftPct = timeline.pctFor(parseDay(c.startDate));
            const rightPct = timeline.pctFor(parseDay(c.endDate));
            const widthPct = Math.max(rightPct - leftPct, 3);
            const pctDone =
              c.taskCounts.total > 0
                ? Math.round((c.taskCounts.done / c.taskCounts.total) * 100)
                : 0;
            const barBorder =
              c.status === 'active'
                ? 'accent.solid'
                : c.status === 'completed'
                  ? 'status.done'
                  : 'border.default';
            const barFill =
              c.status === 'active'
                ? 'accent.subtle'
                : c.status === 'completed'
                  ? 'success.bg'
                  : 'bg.surface.active';

            return (
              <Flex
                key={c.id}
                px="16px"
                py="10px"
                align="center"
                borderBottom="1px solid"
                borderColor="border.subtle"
                _hover={{ bg: 'bg.surface.hover' }}
                cursor="pointer"
                onClick={() => onOpenBoardForCycle(c.id)}
              >
                <Box w="200px" flexShrink={0} pr="12px">
                  <HStack gap="6px">
                    <Repeat size={12} color="var(--chakra-colors-accent-solid)" />
                    <Text fontSize="12.5px" fontWeight="500" truncate>
                      {c.name}
                    </Text>
                  </HStack>
                  <Text fontFamily="mono" fontSize="10.5px" color="fg.muted">
                    {c.taskCounts.done}/{c.taskCounts.total} done · {c.status}
                  </Text>
                </Box>

                <Box flex="1" position="relative" h="26px">
                  <Box
                    position="absolute"
                    top="3px"
                    left={`${leftPct}%`}
                    w={`${widthPct}%`}
                    h="20px"
                    bg={barFill}
                    border="1px solid"
                    borderColor={barBorder}
                    borderRadius="sm"
                    overflow="hidden"
                    title={`${c.name}: ${c.startDate} → ${c.endDate} (${pctDone}%)`}
                  >
                    <Box
                      h="100%"
                      w={`${pctDone}%`}
                      bg={c.status === 'completed' ? 'status.done' : 'accent.solid'}
                      opacity={0.28}
                    />
                    <Text
                      position="absolute"
                      inset="0"
                      px="6px"
                      display="flex"
                      alignItems="center"
                      fontFamily="mono"
                      fontSize="10.5px"
                      color="fg.default"
                      truncate
                    >
                      {pctDone}%
                    </Text>
                  </Box>
                </Box>
              </Flex>
            );
          })}

          {datedMilestones.map((m) => {
            const targetMs = parseDay(m.targetDate!);
            const leftPct = timeline.pctFor(targetMs);
            const isOverdue = m.status === 'open' && m.targetDate! < todayIso;
            const color =
              m.status === 'completed'
                ? 'status.done'
                : isOverdue
                  ? 'priority.urgent'
                  : 'agent.tint';

            return (
              <Flex
                key={m.id}
                px="16px"
                py="10px"
                align="center"
                borderBottom="1px solid"
                borderColor="border.subtle"
                _hover={{ bg: 'bg.surface.hover' }}
                cursor="pointer"
                onClick={() => onOpenBoardForMilestone(m.id)}
              >
                <Box w="200px" flexShrink={0} pr="12px">
                  <HStack gap="6px">
                    <Box color={color} display="flex" flexShrink={0}>
                      <Diamond size={12} weight="fill" />
                    </Box>
                    <Text fontSize="12.5px" fontWeight="500" truncate>
                      {m.name}
                    </Text>
                  </HStack>
                  <Text
                    fontFamily="mono"
                    fontSize="10.5px"
                    color={isOverdue ? 'priority.urgent' : 'fg.muted'}
                  >
                    {m.targetDate} · {m.taskCounts.done}/{m.taskCounts.total} done
                  </Text>
                </Box>

                <Box flex="1" position="relative" h="24px">
                  <HStack
                    position="absolute"
                    top="2px"
                    left={`${leftPct}%`}
                    transform="translateX(-6px)"
                    gap="5px"
                    title={`${m.name} — Target ${m.targetDate}`}
                  >
                    <Box color={color} display="flex">
                      <Diamond size={14} weight="fill" />
                    </Box>
                    <Text fontFamily="mono" fontSize="10.5px" color="fg.secondary" whiteSpace="nowrap">
                      {m.targetDate}
                    </Text>
                  </HStack>
                </Box>
              </Flex>
            );
          })}
        </VStack>
      </Box>

      {undatedMilestones.length > 0 ? (
        <Flex px="16px" py="8px" bg="bg.input" gap="8px" wrap="wrap" align="center">
          <Text fontFamily="mono" fontSize="10.5px" color="fg.muted">
            Undated milestones:
          </Text>
          {undatedMilestones.map((m) => (
            <Text
              key={m.id}
              fontSize="11.5px"
              px="6px"
              py="1px"
              borderRadius="sm"
              bg="bg.surface"
              border="1px solid"
              borderColor="border.subtle"
              cursor="pointer"
              onClick={() => onOpenBoardForMilestone(m.id)}
            >
              {m.name} ({m.taskCounts.done}/{m.taskCounts.total})
            </Text>
          ))}
        </Flex>
      ) : null}
    </Box>
  );
}
