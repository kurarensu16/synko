import { Box, Button, Flex, HStack, Text, VStack } from '@chakra-ui/react';
import { CalendarBlank, CaretLeft, CaretRight, CaretUp, Flag } from '@phosphor-icons/react';
import type { TaskPriority, TaskStatus } from '@synko/shared';
import { useMemo, useState } from 'react';
import { PriorityIcon } from './icons/PriorityIcon';
import { StatusIcon } from './icons/StatusIcon';

export interface TimelineTaskItem {
  id: string;
  key: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  startDate?: string | null;
  dueDate?: string | null;
  projectKey?: string;
}

export interface TimelineCycleItem {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  status: string;
}

export interface TimelineMilestoneItem {
  id: string;
  name: string;
  targetDate?: string | null;
  status: string;
}

interface TaskTimelineStripProps {
  title?: string;
  tasks: TimelineTaskItem[];
  activeCycle?: TimelineCycleItem | null;
  milestones?: TimelineMilestoneItem[];
  mode?: 'compact' | 'full';
  onOpenTask: (taskKey: string) => void;
  onCollapse?: () => void;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function parseIsoDay(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Math.floor(Date.UTC(y!, (m ?? 1) - 1, d ?? 1) / 86_400_000);
}

function formatIsoDay(dayNum: number): string {
  const dt = new Date(dayNum * 86_400_000);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function todayDayNum(): number {
  const now = new Date();
  return Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86_400_000);
}

function formatDayLabel(dayNum: number): { short: string; weekday: string; isWeekend: boolean } {
  const dt = new Date(dayNum * 86_400_000);
  const dow = dt.getUTCDay();
  return {
    short: `${dt.getUTCDate()} ${MONTHS[dt.getUTCMonth()]}`,
    weekday: WEEKDAYS[dow]!,
    isWeekend: dow === 0 || dow === 6,
  };
}

interface PackedBar {
  task: TimelineTaskItem;
  startIdx: number;
  endIdx: number;
  leftPx: number;
  widthPx: number;
  lane: number;
}

const DAY_WIDTH_PX = 104;
const MIN_BAR_WIDTH_PX = 188;
const BAR_GAP_PX = 8;

export function TaskTimelineStrip({
  title = 'Task Calendar',
  tasks,
  activeCycle,
  milestones = [],
  mode = 'compact',
  onOpenTask,
  onCollapse,
}: TaskTimelineStripProps) {
  const today = useMemo(() => todayDayNum(), []);
  const [dayCount, setDayCount] = useState<number>(mode === 'full' ? 14 : 10);
  const [offsetDays, setOffsetDays] = useState(-2);
  const totalWidthPx = dayCount * DAY_WIDTH_PX;

  const windowStart = today + offsetDays;
  const windowEnd = windowStart + dayCount - 1;
  const todayIdx = today - windowStart;

  const days = useMemo(
    () =>
      Array.from({ length: dayCount }, (_, i) => {
        const dayNum = windowStart + i;
        return { dayNum, iso: formatIsoDay(dayNum), ...formatDayLabel(dayNum) };
      }),
    [windowStart, dayCount],
  );

  const { scheduledBars, laneCount, unscheduled } = useMemo(() => {
    const unsched: TimelineTaskItem[] = [];
    const intervals: Array<{
      task: TimelineTaskItem;
      startIdx: number;
      endIdx: number;
      leftPx: number;
      widthPx: number;
    }> = [];

    for (const task of tasks) {
      if (task.status === 'draft' || task.status === 'cancelled') continue;
      if (!task.startDate && !task.dueDate) {
        unsched.push(task);
        continue;
      }
      const rawStart = parseIsoDay(task.startDate ?? task.dueDate!);
      const rawEnd = parseIsoDay(task.dueDate ?? task.startDate!);
      const s = Math.min(rawStart, rawEnd);
      const e = Math.max(rawStart, rawEnd);
      if (e < windowStart || s > windowEnd) continue;

      const startIdx = Math.max(0, s - windowStart);
      const endIdx = Math.min(dayCount - 1, e - windowStart);
      const spanDays = endIdx - startIdx + 1;
      const leftPx = startIdx * DAY_WIDTH_PX + 4;
      const naturalWidthPx = spanDays * DAY_WIDTH_PX - 8;
      // Keep single-day pills readable, clamped to the right edge of the timeline grid
      const widthPx = Math.min(
        Math.max(naturalWidthPx, MIN_BAR_WIDTH_PX),
        Math.max(totalWidthPx - leftPx - 4, DAY_WIDTH_PX - 8),
      );
      intervals.push({ task, startIdx, endIdx, leftPx, widthPx });
    }

    intervals.sort((a, b) => a.leftPx - b.leftPx || b.widthPx - a.widthPx);

    // Greedy interval packing by actual rendered pixel bounds so pills NEVER overlap
    const laneEndPx: number[] = [];
    const packed: PackedBar[] = [];
    for (const item of intervals) {
      let assignedLane = -1;
      for (let l = 0; l < laneEndPx.length; l++) {
        if (laneEndPx[l]! + BAR_GAP_PX <= item.leftPx) {
          assignedLane = l;
          laneEndPx[l] = item.leftPx + item.widthPx;
          break;
        }
      }
      if (assignedLane === -1) {
        assignedLane = laneEndPx.length;
        laneEndPx.push(item.leftPx + item.widthPx);
      }
      packed.push({ ...item, lane: assignedLane });
    }

    return { scheduledBars: packed, laneCount: laneEndPx.length, unscheduled: unsched };
  }, [tasks, windowStart, windowEnd, dayCount, totalWidthPx]);

  const cycleSpan = useMemo(() => {
    if (!activeCycle) return null;
    const s = parseIsoDay(activeCycle.startDate);
    const e = parseIsoDay(activeCycle.endDate);
    if (e < windowStart || s > windowEnd) return null;
    return {
      startIdx: Math.max(0, s - windowStart),
      endIdx: Math.min(dayCount - 1, e - windowStart),
    };
  }, [activeCycle, windowStart, windowEnd, dayCount]);

  const visibleMilestones = useMemo(() => {
    return milestones
      .filter((m) => m.targetDate)
      .map((m) => ({
        ...m,
        idx: parseIsoDay(m.targetDate!) - windowStart,
      }))
      .filter((m) => m.idx >= 0 && m.idx < dayCount);
  }, [milestones, windowStart, dayCount]);

  const rowHeight = 36;
  const gridBodyHeight = Math.max(
    mode === 'full' ? 220 : 104,
    laneCount * rowHeight + 36,
  );

  return (
    <Box
      bg="bg.surface"
      border="1px solid"
      borderColor="border.subtle"
      borderRadius="md"
      overflow="hidden"
    >
      {/* Strip Header */}
      <Flex
        h="40px"
        px="14px"
        align="center"
        justify="space-between"
        borderBottom="1px solid"
        borderColor="border.subtle"
      >
        <HStack gap="8px">
          <CalendarBlank size={14} />
          <Text fontSize="13px" fontWeight="600" color="fg.default">
            {title}
          </Text>
          {activeCycle ? (
            <Text
              fontFamily="mono"
              fontSize="10.5px"
              px="6px"
              py="1px"
              borderRadius="xs"
              bg="accent.subtle"
              color="accent.solid"
            >
              {activeCycle.name}
            </Text>
          ) : null}
          <Text fontFamily="mono" fontSize="11px" color="fg.muted">
            {scheduledBars.length} in view
            {unscheduled.length > 0 ? ` · ${unscheduled.length} unscheduled` : ''}
          </Text>
        </HStack>

        <HStack gap="6px">
          {mode === 'full' ? (
            <HStack
              bg="bg.input"
              border="1px solid"
              borderColor="border.subtle"
              borderRadius="sm"
              p="2px"
              gap="2px"
              mr="4px"
            >
              {[
                { days: 7, label: '1W' },
                { days: 14, label: '2W' },
                { days: 21, label: '3W' },
              ].map((opt) => (
                <Button
                  key={opt.days}
                  size="xs"
                  h="20px"
                  px="6px"
                  fontFamily="mono"
                  fontSize="10.5px"
                  bg={dayCount === opt.days ? 'bg.surface.active' : 'transparent'}
                  color={dayCount === opt.days ? 'fg.default' : 'fg.muted'}
                  onClick={() => setDayCount(opt.days)}
                >
                  {opt.label}
                </Button>
              ))}
            </HStack>
          ) : null}
          <Button
            size="xs"
            variant="ghost"
            h="24px"
            px="6px"
            onClick={() => setOffsetDays((d) => d - (dayCount >= 14 ? 7 : 4))}
            title="Previous days"
          >
            <CaretLeft size={13} />
          </Button>
          <Button
            size="xs"
            variant="outline"
            h="24px"
            px="8px"
            fontSize="11.5px"
            onClick={() => setOffsetDays(-2)}
          >
            Today
          </Button>
          <Button
            size="xs"
            variant="ghost"
            h="24px"
            px="6px"
            onClick={() => setOffsetDays((d) => d + (dayCount >= 14 ? 7 : 4))}
            title="Next days"
          >
            <CaretRight size={13} />
          </Button>
          {onCollapse ? (
            <Button
              size="xs"
              variant="ghost"
              h="24px"
              px="6px"
              color="fg.muted"
              onClick={onCollapse}
              title="Collapse timeline"
            >
              <CaretUp size={13} />
            </Button>
          ) : null}
        </HStack>
      </Flex>

      {/* Scrollable Horizontal Grid */}
      <Box overflowX="auto">
        <Box w={`${totalWidthPx}px`} minW="100%">
          {/* Day Headers + Optional Active Cycle Highlight Band */}
          <Box position="relative" borderBottom="1px solid" borderColor="border.subtle">
            {cycleSpan ? (
              <Box
                position="absolute"
                top="0"
                h="2px"
                bg="accent.solid"
                left={`${cycleSpan.startIdx * DAY_WIDTH_PX}px`}
                w={`${(cycleSpan.endIdx - cycleSpan.startIdx + 1) * DAY_WIDTH_PX}px`}
                opacity={0.85}
              />
            ) : null}
            <Flex>
              {days.map((d, idx) => {
                const isToday = idx === todayIdx;
                return (
                  <Flex
                    key={d.iso}
                    w={`${DAY_WIDTH_PX}px`}
                    flexShrink={0}
                    h="38px"
                    direction="column"
                    align="center"
                    justify="center"
                    borderLeft={idx > 0 ? '1px solid' : 'none'}
                    borderColor="border.subtle"
                    bg={isToday ? 'accent.subtle' : 'transparent'}
                  >
                    <Text
                      fontFamily="mono"
                      fontSize="11px"
                      fontWeight={isToday ? '600' : '500'}
                      color={isToday ? 'accent.solid' : 'fg.secondary'}
                      lineHeight="14px"
                    >
                      {d.short}
                    </Text>
                    <Text fontSize="9.5px" color="fg.muted" lineHeight="11px">
                      {d.weekday}
                    </Text>
                  </Flex>
                );
              })}
            </Flex>
          </Box>

          {/* Swimlane Body */}
          <Box
            position="relative"
            h={mode === 'compact' ? `${Math.min(gridBodyHeight, 164)}px` : `${gridBodyHeight}px`}
            overflowY="auto"
          >
            <Box position="relative" h={`${gridBodyHeight}px`}>
              {/* Background Day Columns + Hatched Weekends */}
              <Flex position="absolute" inset="0" pointerEvents="none">
                {days.map((d, idx) => (
                  <Box
                    key={d.iso}
                    w={`${DAY_WIDTH_PX}px`}
                    flexShrink={0}
                    borderLeft={idx > 0 ? '1px solid' : 'none'}
                    borderColor="border.subtle"
                    style={
                      d.isWeekend
                        ? {
                            backgroundImage:
                              'repeating-linear-gradient(-45deg, transparent, transparent 5px, rgba(128,128,140,0.06) 5px, rgba(128,128,140,0.06) 10px)',
                          }
                        : undefined
                    }
                  />
                ))}
              </Flex>

              {/* Vertical Today Playhead Line + Triangle Cap */}
              {todayIdx >= 0 && todayIdx < dayCount ? (
                <Box
                  position="absolute"
                  top="0"
                  bottom="0"
                  left={`${(todayIdx + 0.5) * DAY_WIDTH_PX}px`}
                  w="1.5px"
                  bg="accent.solid"
                  zIndex="2"
                  pointerEvents="none"
                >
                  <Box
                    position="absolute"
                    top="0"
                    left="-4px"
                    w="0"
                    h="0"
                    borderLeft="5px solid transparent"
                    borderRight="5px solid transparent"
                    borderTop="6px solid"
                    borderTopColor="accent.solid"
                  />
                </Box>
              ) : null}

              {/* Milestone Diamond Markers */}
              {visibleMilestones.map((m) => (
                <HStack
                  key={m.id}
                  position="absolute"
                  bottom="4px"
                  left={`${(m.idx + 0.5) * DAY_WIDTH_PX}px`}
                  transform="translateX(-50%)"
                  px="6px"
                  h="18px"
                  gap="3px"
                  borderRadius="full"
                  bg="bg.surface"
                  border="1px solid"
                  borderColor="border.default"
                  fontSize="10px"
                  fontFamily="mono"
                  color="fg.secondary"
                  zIndex="3"
                  title={`Milestone: ${m.name} (${m.targetDate})`}
                >
                  <Flag size={9} />
                  <Text truncate maxW="90px">
                    {m.name}
                  </Text>
                </HStack>
              ))}

              {/* Scheduled Task Pills */}
              {scheduledBars.length === 0 ? (
                <Flex position="relative" zIndex="1" h="100%" align="center" justify="center">
                  <Text fontSize="12.5px" color="fg.muted">
                    No scheduled tasks in this window. Add a Start or Due Date to any task to see it
                    here.
                  </Text>
                </Flex>
              ) : (
                scheduledBars.map((bar) => {
                  const isInProgress = bar.task.status === 'in_progress';
                  const isInReview = bar.task.status === 'in_review';
                  const isDone = bar.task.status === 'done';

                  return (
                    <Flex
                      key={bar.task.id}
                      position="absolute"
                      top={`${10 + bar.lane * rowHeight}px`}
                      left={`${bar.leftPx}px`}
                      w={`${bar.widthPx}px`}
                      h="26px"
                      px="9px"
                      align="center"
                      gap="5px"
                      borderRadius="full"
                      cursor="pointer"
                      zIndex="3"
                      bg={
                        isInProgress
                          ? 'accent.solid'
                          : isInReview
                            ? 'warning.bg'
                            : isDone
                              ? 'success.bg'
                              : 'bg.input'
                      }
                      color={
                        isInProgress
                          ? '#FFFFFF'
                          : isInReview
                            ? 'warning.fg'
                            : isDone
                              ? 'success.fg'
                              : 'fg.default'
                      }
                      border="1px solid"
                      borderColor={
                        isInProgress
                          ? 'accent.solid'
                          : isInReview
                            ? 'warning.border'
                            : isDone
                              ? 'success.border'
                              : 'border.default'
                      }
                      _hover={{
                        borderColor: isInProgress ? 'accent.hover' : 'border.strong',
                        transform: 'translateY(-0.5px)',
                      }}
                      transition="transform 100ms, border-color 100ms"
                      title={`${bar.task.key}: ${bar.task.title} (${bar.task.startDate ?? ''} → ${bar.task.dueDate ?? ''})`}
                      onClick={() => onOpenTask(bar.task.key)}
                    >
                      <Text
                        fontFamily="mono"
                        fontSize="10px"
                        opacity={isInProgress ? 0.9 : 0.7}
                        flexShrink={0}
                      >
                        {bar.task.key}
                      </Text>
                      <Text fontSize="11.5px" fontWeight="500" truncate>
                        {bar.task.title}
                      </Text>
                    </Flex>
                  );
                })
              )}
            </Box>
          </Box>
        </Box>
      </Box>

      {/* Unscheduled Task Tray in Full Timeline Mode */}
      {mode === 'full' && unscheduled.length > 0 ? (
        <Box borderTop="1px solid" borderColor="border.subtle" p="14px" bg="bg.sidebar">
          <Text
            fontFamily="mono"
            fontSize="11px"
            color="fg.muted"
            textTransform="uppercase"
            mb="8px"
          >
            Unscheduled ({unscheduled.length}) — click a task to set dates
          </Text>
          <VStack
            align="stretch"
            bg="bg.surface"
            border="1px solid"
            borderColor="border.subtle"
            borderRadius="md"
            gap="0"
          >
            {unscheduled.slice(0, 20).map((t, idx, arr) => (
              <Flex
                key={t.id}
                h="36px"
                px="12px"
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
                  <StatusIcon status={t.status} size={13} />
                  <Text fontFamily="mono" fontSize="11.5px" color="fg.muted">
                    {t.key}
                  </Text>
                  <Text fontSize="13px" fontWeight="500" truncate>
                    {t.title}
                  </Text>
                </HStack>
                <PriorityIcon priority={t.priority} size={12} />
              </Flex>
            ))}
          </VStack>
        </Box>
      ) : null}
    </Box>
  );
}
