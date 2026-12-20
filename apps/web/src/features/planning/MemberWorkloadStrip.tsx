import { Box, Flex, HStack, Text, VStack } from '@chakra-ui/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { UsersThree } from '@phosphor-icons/react';
import { useQuery } from 'convex/react';

interface MemberWorkloadStripProps {
  organizationId: Id<'organizations'>;
  projectId: Id<'projects'>;
}

const LOAD_META = {
  light: { label: 'Light', bar: 'status.done', bg: 'bg.input', border: 'border.subtle', fg: 'fg.muted' },
  balanced: { label: 'Balanced', bar: 'accent.solid', bg: 'accent.subtle', border: 'accent.border', fg: 'accent.solid' },
  overloaded: { label: 'Overloaded', bar: 'priority.urgent', bg: 'danger.bg', border: 'danger.border', fg: 'danger.fg' },
} as const;

export function MemberWorkloadStrip({ organizationId, projectId }: MemberWorkloadStripProps) {
  const workload = useQuery(api.api.reporting.getProjectWorkload, { organizationId, projectId });
  if (!workload) return null;

  const maxOpen = Math.max(...workload.members.map((m) => m.openCount), 6);

  return (
    <Box
      bg="bg.surface"
      border="1px solid"
      borderColor="border.subtle"
      borderRadius="md"
      p="14px"
      mb="18px"
    >
      <Flex justify="space-between" align="center" gap="10px" wrap="wrap" mb="10px">
        <HStack gap="6px">
          <UsersThree size={14} color="var(--chakra-colors-fg-secondary)" />
          <Text fontSize="13px" fontWeight="600" letterSpacing="-0.01em">
            Member Workload
          </Text>
        </HStack>

        <HStack gap="8px">
          {workload.unassignedOpenCount > 0 ? (
            <Text
              fontFamily="mono"
              fontSize="11px"
              px="6px"
              py="1px"
              borderRadius="sm"
              bg={workload.unassignedUrgentHighCount > 0 ? 'warning.bg' : 'bg.input'}
              border="1px solid"
              borderColor={workload.unassignedUrgentHighCount > 0 ? 'warning.border' : 'border.subtle'}
              color={workload.unassignedUrgentHighCount > 0 ? 'warning.fg' : 'fg.secondary'}
            >
              {workload.unassignedOpenCount} unassigned
              {workload.unassignedUrgentHighCount > 0
                ? ` (${workload.unassignedUrgentHighCount} high/urgent)`
                : ''}
            </Text>
          ) : (
            <Text fontFamily="mono" fontSize="11px" color="fg.muted">
              All open tasks assigned
            </Text>
          )}
        </HStack>
      </Flex>

      {workload.members.length === 0 ? (
        <Text fontSize="12px" color="fg.muted">
          No project members yet.
        </Text>
      ) : (
        <VStack align="stretch" gap="0" borderTop="1px solid" borderColor="border.subtle">
          {workload.members.map((m) => {
            const meta = LOAD_META[m.loadLevel];
            const widthPct = Math.min(100, Math.round((m.openCount / maxOpen) * 100));
            return (
              <Flex
                key={m.profileId}
                align="center"
                gap="12px"
                py="7px"
                borderBottom="1px solid"
                borderColor="border.subtle"
                wrap="wrap"
              >
                <HStack gap="8px" w={{ base: '100%', sm: '180px' }} flexShrink={0}>
                  <Text fontSize="12.5px" fontWeight="500" truncate>
                    {m.displayName}
                  </Text>
                  <Text
                    fontFamily="mono"
                    fontSize="10px"
                    px="5px"
                    py="1px"
                    borderRadius="xs"
                    bg={meta.bg}
                    border="1px solid"
                    borderColor={meta.border}
                    color={meta.fg}
                  >
                    {meta.label}
                  </Text>
                </HStack>

                <Box flex="1" minW="120px" h="6px" bg="bg.input" borderRadius="full" overflow="hidden">
                  <Box
                    h="100%"
                    w={`${widthPct}%`}
                    bg={meta.bar}
                    borderRadius="full"
                    transition="width 0.2s ease"
                  />
                </Box>

                <HStack gap="12px" fontFamily="mono" fontSize="11px" color="fg.secondary" flexShrink={0}>
                  <Text>{m.openCount} open</Text>
                  <Text color="accent.solid">{m.inProgressCount} active</Text>
                  {m.urgentHighCount > 0 ? (
                    <Text color="priority.high">{m.urgentHighCount} high+</Text>
                  ) : null}
                  {m.overdueCount > 0 ? (
                    <Text color="priority.urgent">{m.overdueCount} overdue</Text>
                  ) : null}
                  <Text color="fg.muted">{m.doneLast14DaysCount} done/14d</Text>
                </HStack>
              </Flex>
            );
          })}
        </VStack>
      )}
    </Box>
  );
}
