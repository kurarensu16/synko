import { Box, Button, Flex, HStack, Text } from '@chakra-ui/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { CalendarBlank, Plus } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import { TaskTimelineStrip } from '../../components/TaskTimelineStrip';
import { nativeSelectStyle } from '../../lib/format';
import { useCachedQuery } from '../../lib/queryCache';
import { CreateTaskModal } from './CreateTaskModal';

interface ProjectCalendarViewProps {
  organizationId: Id<'organizations'>;
  projectId: Id<'projects'>;
  projectKey?: string;
  onOpenTask: (taskKey: string) => void;
}

export function ProjectCalendarView({
  organizationId,
  projectId,
  projectKey,
  onOpenTask,
}: ProjectCalendarViewProps) {
  const [selectedCycleId, setSelectedCycleId] = useState('');
  const [selectedMilestoneId, setSelectedMilestoneId] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  const projectCycles = useCachedQuery(api.api.projects.listCycles, { organizationId, projectId });
  const projectMilestones = useCachedQuery(api.api.projects.listMilestones, {
    organizationId,
    projectId,
  });
  const taskData = useCachedQuery(api.api.tasks.listByProject, {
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

  return (
    <Box p="24px" flex="1" overflowY="auto">
      <Flex justify="space-between" align="center" mb="18px" gap="12px" wrap="wrap">
        <HStack gap="8px">
          <CalendarBlank size={18} />
          <Text fontSize="20px" fontWeight="600" letterSpacing="-0.02em" lineHeight="24px">
            Task Calendar
          </Text>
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
