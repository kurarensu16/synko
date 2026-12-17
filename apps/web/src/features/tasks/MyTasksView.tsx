import { Box, Button, Flex, HStack, Text, VStack } from '@chakra-ui/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { CalendarBlank, ChatCircle, CheckSquare, GitBranch } from '@phosphor-icons/react';
import { useQuery } from 'convex/react';
import { useMemo, useState } from 'react';
import { MemberPresenceStrip } from '../../components/MemberPresenceStrip';
import { TaskTimelineStrip } from '../../components/TaskTimelineStrip';
import { PriorityIcon } from '../../components/icons/PriorityIcon';
import { StatusIcon } from '../../components/icons/StatusIcon';

interface MyTasksViewProps {
  organizationId: Id<'organizations'>;
  canInvite: boolean;
  onOpenTask: (taskKey: string) => void;
  onOpenProject: (projectId: Id<'projects'>) => void;
  onInviteClick: () => void;
}

export function MyTasksView({
  organizationId,
  canInvite,
  onOpenTask,
  onOpenProject,
  onInviteClick,
}: MyTasksViewProps) {
  const [includeCompleted, setIncludeCompleted] = useState(false);
  const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list');

  const tasks = useQuery(api.api.tasks.listMine, {
    organizationId,
    includeCompleted,
  });

  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);

  const groups = useMemo(() => {
    const list = tasks ?? [];
    const overdue: typeof list = [];
    const active: typeof list = [];
    const todo: typeof list = [];
    const backlog: typeof list = [];
    const completed: typeof list = [];

    for (const t of list) {
      if (t.status === 'done' || t.status === 'cancelled') {
        completed.push(t);
      } else if (t.dueDate && t.dueDate < todayIso) {
        overdue.push(t);
      } else if (t.status === 'in_progress' || t.status === 'in_review') {
        active.push(t);
      } else if (t.status === 'todo') {
        todo.push(t);
      } else {
        backlog.push(t);
      }
    }

    return [
      { id: 'overdue', label: 'Overdue', items: overdue, accent: 'danger.fg' },
      { id: 'active', label: 'In Progress & Review', items: active, accent: 'accent.solid' },
      { id: 'todo', label: 'Todo', items: todo, accent: 'fg.default' },
      { id: 'backlog', label: 'Backlog', items: backlog, accent: 'fg.secondary' },
      ...(includeCompleted
        ? [{ id: 'completed', label: 'Completed', items: completed, accent: 'success.fg' }]
        : []),
    ].filter((g) => g.items.length > 0);
  }, [tasks, todayIso, includeCompleted]);

  const lastUpdatedAt = useMemo(() => {
    const list = tasks ?? [];
    if (list.length === 0) return null;
    return list.reduce((max, t) => Math.max(max, t.updatedAt), 0);
  }, [tasks]);

  return (
    <Box p="28px" maxW="1120px">
      {/* Header */}
      <Flex justify="space-between" align="flex-start" mb="20px" gap="12px" wrap="wrap">
        <Box>
          <HStack gap="10px" mb="4px">
            <Text fontSize="22px" fontWeight="600" letterSpacing="-0.02em">
              My Tasks
            </Text>
            <Text
              fontFamily="mono"
              fontSize="12px"
              px="8px"
              py="2px"
              borderRadius="full"
              bg="bg.surface"
              border="1px solid"
              borderColor="border.subtle"
              color="fg.muted"
            >
              {tasks ? `${tasks.length} assigned` : 'Loading…'}
            </Text>
          </HStack>
          <Text fontSize="14px" color="fg.secondary">
            Every task assigned to you across all projects in this workspace.
          </Text>
        </Box>

        <HStack gap="10px" wrap="wrap">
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
              h="24px"
              bg={viewMode === 'list' ? 'bg.surface.active' : 'transparent'}
              color={viewMode === 'list' ? 'fg.default' : 'fg.secondary'}
              onClick={() => setViewMode('list')}
            >
              <CheckSquare size={13} />
              List
            </Button>
            <Button
              size="xs"
              h="24px"
              bg={viewMode === 'calendar' ? 'bg.surface.active' : 'transparent'}
              color={viewMode === 'calendar' ? 'fg.default' : 'fg.secondary'}
              onClick={() => setViewMode('calendar')}
            >
              <CalendarBlank size={13} />
              Calendar
            </Button>
          </HStack>
          <Button
            size="xs"
            h="28px"
            bg={includeCompleted ? 'accent.subtle' : 'bg.surface'}
            color={includeCompleted ? 'accent.solid' : 'fg.secondary'}
            border="1px solid"
            borderColor={includeCompleted ? 'accent.border' : 'border.subtle'}
            onClick={() => setIncludeCompleted((v) => !v)}
          >
            <CheckSquare size={13} />
            Show completed
          </Button>
          <MemberPresenceStrip
            organizationId={organizationId}
            lastUpdatedAt={lastUpdatedAt}
            canInvite={canInvite}
            onInviteClick={onInviteClick}
          />
        </HStack>
      </Flex>

      {viewMode === 'calendar' ? (
        <TaskTimelineStrip
          title="My Task Calendar"
          tasks={(tasks ?? []).map((t) => ({
            id: t.id,
            key: t.key,
            title: t.title,
            status: t.status,
            priority: t.priority,
            startDate: t.startDate ?? null,
            dueDate: t.dueDate ?? null,
            projectKey: t.projectKey,
          }))}
          mode="full"
          onOpenTask={onOpenTask}
        />
      ) : !tasks ? (
        <Text fontSize="13px" color="fg.muted">
          Loading your assigned tasks…
        </Text>
      ) : groups.length === 0 ? (
        <Box
          p="32px"
          bg="bg.surface"
          border="1px solid"
          borderColor="border.subtle"
          borderRadius="md"
        >
          <VStack align="flex-start" gap="8px">
            <Text fontSize="15px" fontWeight="600">
              No tasks assigned to you right now
            </Text>
            <Text fontSize="13.5px" color="fg.secondary">
              Assign yourself to any task inside a project (or via MCP{' '}
              <Text as="span" fontFamily="mono">
                update_task
              </Text>
              ) and it will appear here alongside its schedule.
            </Text>
          </VStack>
        </Box>
      ) : (
        <VStack align="stretch" gap="20px">
          {groups.map((group) => (
            <Box key={group.id}>
              <HStack gap="8px" mb="8px">
                <Text fontSize="13px" fontWeight="600" color={group.accent}>
                  {group.label}
                </Text>
                <Text fontFamily="mono" fontSize="11.5px" color="fg.muted">
                  {group.items.length}
                </Text>
              </HStack>

              <VStack
                align="stretch"
                bg="bg.surface"
                border="1px solid"
                borderColor="border.subtle"
                borderRadius="md"
                gap="0"
              >
                {group.items.map((task, idx, arr) => {
                  const pct =
                    task.subtaskCount > 0
                      ? Math.round((task.subtaskDoneCount / task.subtaskCount) * 100)
                      : null;
                  return (
                    <Flex
                      key={task.id}
                      minH="44px"
                      px="14px"
                      py="7px"
                      align="center"
                      justify="space-between"
                      gap="12px"
                      cursor="pointer"
                      borderBottom={idx < arr.length - 1 ? '1px solid' : 'none'}
                      borderColor="border.subtle"
                      _hover={{ bg: 'bg.surface.hover' }}
                      onClick={() => onOpenTask(task.key)}
                    >
                      <HStack gap="10px" minW="0" flex="1">
                        <StatusIcon status={task.status} size={15} />
                        <Text fontFamily="mono" fontSize="12px" color="fg.muted" w="60px" flexShrink={0}>
                          {task.key}
                        </Text>
                        <Text fontSize="13.5px" fontWeight="500" truncate>
                          {task.title}
                        </Text>
                        <Text
                          fontFamily="mono"
                          fontSize="10.5px"
                          px="6px"
                          py="1px"
                          borderRadius="xs"
                          bg="bg.input"
                          border="1px solid"
                          borderColor="border.subtle"
                          color="fg.muted"
                          flexShrink={0}
                          display={{ base: 'none', sm: 'inline' }}
                          _hover={{ color: 'fg.default', borderColor: 'border.default' }}
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenProject(task.projectId);
                          }}
                        >
                          {task.projectName}
                        </Text>
                      </HStack>

                      <HStack gap="10px" flexShrink={0}>
                        {task.labels.slice(0, 2).map((lbl) => (
                          <HStack
                            key={lbl.id}
                            px="7px"
                            h="21px"
                            gap="4px"
                            borderRadius="full"
                            bg="bg.input"
                            border="1px solid"
                            borderColor="border.subtle"
                            display={{ base: 'none', md: 'flex' }}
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

                        {pct !== null ? (
                          <HStack
                            gap="5px"
                            fontFamily="mono"
                            fontSize="11px"
                            color="fg.muted"
                            display={{ base: 'none', md: 'flex' }}
                          >
                            <GitBranch size={11} />
                            <Box w="44px" h="3px" borderRadius="full" bg="bg.input" overflow="hidden">
                              <Box
                                h="100%"
                                bg={pct === 100 ? 'status.done' : 'accent.solid'}
                                w={`${pct}%`}
                              />
                            </Box>
                            <Text>
                              {task.subtaskDoneCount}/{task.subtaskCount}
                            </Text>
                          </HStack>
                        ) : null}

                        {task.commentCount > 0 ? (
                          <HStack gap="3px" fontFamily="mono" fontSize="11px" color="fg.muted">
                            <ChatCircle size={12} />
                            <Text>{task.commentCount}</Text>
                          </HStack>
                        ) : null}

                        {task.dueDate ? (
                          <Text
                            fontFamily="mono"
                            fontSize="11.5px"
                            color={
                              task.dueDate < todayIso &&
                              task.status !== 'done' &&
                              task.status !== 'cancelled'
                                ? 'danger.fg'
                                : 'fg.muted'
                            }
                          >
                            {task.dueDate}
                          </Text>
                        ) : null}

                        <PriorityIcon priority={task.priority} size={13} />
                      </HStack>
                    </Flex>
                  );
                })}
              </VStack>
            </Box>
          ))}
        </VStack>
      )}
    </Box>
  );
}
