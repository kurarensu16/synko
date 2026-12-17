import { Box, Button, Flex, HStack, Text } from '@chakra-ui/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { CalendarBlank, Plus } from '@phosphor-icons/react';
import { useQuery } from 'convex/react';
import { useMemo, useState } from 'react';
import { MemberPresenceStrip } from '../../components/MemberPresenceStrip';
import { TaskTimelineStrip } from '../../components/TaskTimelineStrip';
import { nativeSelectStyle } from '../../lib/format';
import { CreateTaskModal } from './CreateTaskModal';

interface ProjectCalendarViewProps {
  organizationId: Id<'organizations'>;
  projectId: Id<'projects'>;
  projectKey?: string;
  canInvite?: boolean;
  onOpenTask: (taskKey: string) => void;
  onInviteClick?: () => void;
}

export function ProjectCalendarView({
  organizationId,
  projectId,
  projectKey,
  canInvite = false,
  onOpenTask,
  onInviteClick,
}: ProjectCalendarViewProps) {
  const [selectedCycleId, setSelectedCycleId] = useState('');
  const [selectedMilestoneId, setSelectedMilestoneId] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  const projectCycles = useQuery(api.api.projects.listCycles, { organizationId, projectId });
  const projectMilestones = useQuery(api.api.projects.listMilestones, {
    organizationId,
    projectId,
  });
  const taskData = useQuery(api.api.tasks.listByProject, {
    organizationId,
    projectId,
    ...(selectedCycleId ? { cycleId: selectedCycleId as Id<'cycles'> } : {}),
    ...(selectedMilestoneId ? { milestoneId: selectedMilestoneId as Id<'milestones'> } : {}),
    limit: 100,
  });

  const activeCycle = useMemo(
    () => (projectCycles ?? []).find((c) => c.status === 'active') ?? null,
    [projectCycles],
  );

  const lastUpdatedAt = useMemo(() => {
    const tasks = taskData?.tasks ?? [];
    if (tasks.length === 0) return null;
    return tasks.reduce((max, t) => Math.max(max, t.updatedAt), 0);
  }, [taskData]);

  return (
    <Box p="24px" flex="1" overflowY="auto">
      <Flex justify="space-between" align="center" mb="18px" gap="12px" wrap="wrap">
        <HStack gap="10px">
          <CalendarBlank size={20} />
          <Box>
            <Text fontSize="20px" fontWeight="600" letterSpacing="-0.02em" lineHeight="24px">
              Task Calendar
            </Text>
            <Text fontSize="13px" color="fg.secondary">
              Schedule overview across start dates, due dates, cycles, and release milestones.
            </Text>
          </Box>
        </HStack>

        <HStack gap="8px" wrap="wrap">
          {projectCycles && projectCycles.length > 0 ? (
            <select
              value={selectedCycleId}
              onChange={(e) => setSelectedCycleId(e.target.value)}
              style={{ ...nativeSelectStyle, width: '148px', height: '30px', fontSize: '12px' }}
            >
              <option value="">All cycles</option>
              {projectCycles.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {c.status === 'active' ? '(Active)' : ''}
                </option>
              ))}
            </select>
          ) : null}

          {projectMilestones && projectMilestones.length > 0 ? (
            <select
              value={selectedMilestoneId}
              onChange={(e) => setSelectedMilestoneId(e.target.value)}
              style={{ ...nativeSelectStyle, width: '156px', height: '30px', fontSize: '12px' }}
            >
              <option value="">All milestones</option>
              {projectMilestones.map((m) => (
                <option key={m.id} value={m.id}>
                  ◆ {m.name}
                </option>
              ))}
            </select>
          ) : null}

          <MemberPresenceStrip
            organizationId={organizationId}
            projectId={projectId}
            lastUpdatedAt={lastUpdatedAt}
            canInvite={canInvite}
            onInviteClick={onInviteClick}
          />

          <Button
            size="xs"
            bg="accent.solid"
            color="#FFFFFF"
            _hover={{ bg: 'accent.hover' }}
            onClick={() => setCreateOpen(true)}
          >
            <Plus size={14} />
            New Task
          </Button>
        </HStack>
      </Flex>

      <TaskTimelineStrip
        title="Timeline"
        tasks={taskData?.tasks ?? []}
        activeCycle={activeCycle}
        milestones={projectMilestones ?? []}
        mode="full"
        onOpenTask={onOpenTask}
      />

      <CreateTaskModal
        open={createOpen}
        organizationId={organizationId}
        projectId={projectId}
        projectKey={projectKey}
        defaultCycleId={selectedCycleId ? (selectedCycleId as Id<'cycles'>) : null}
        defaultMilestoneId={selectedMilestoneId ? (selectedMilestoneId as Id<'milestones'>) : null}
        onClose={() => setCreateOpen(false)}
        onOpenTask={onOpenTask}
      />
    </Box>
  );
}
