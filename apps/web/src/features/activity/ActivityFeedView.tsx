import { Box, Button, Flex, HStack, Text, VStack } from '@chakra-ui/react';
import { CaretLeft, CaretRight } from '@phosphor-icons/react';
import type { ActorType } from '@synko/shared';
import { useQuery } from 'convex/react';
import { useEffect, useState } from 'react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { ActorBadge } from '../../components/ActorBadge';
import { formatActivitySummary, formatRelativeTime } from '../../lib/format';

interface ActivityFeedViewProps {
  organizationId: Id<'organizations'>;
  projectId?: Id<'projects'>;
  onOpenTask?: (taskKey: string) => void;
}

const PAGE_SIZES = [15, 25, 50] as const;

export function ActivityFeedView({
  organizationId,
  projectId,
  onOpenTask,
}: ActivityFeedViewProps) {
  const [actorFilter, setActorFilter] = useState<ActorType | 'all'>('all');
  const [pageSize, setPageSize] = useState<number>(15);
  const [cursors, setCursors] = useState<Array<string | null>>([null]);
  const [pageIndex, setPageIndex] = useState(0);

  // Reset pagination whenever scope, filter, or page size changes
  useEffect(() => {
    setCursors([null]);
    setPageIndex(0);
  }, [organizationId, projectId, actorFilter, pageSize]);

  const currentCursor = cursors[pageIndex] ?? null;

  const workspacePage = useQuery(
    api.api.activity.listWorkspacePage,
    !projectId
      ? {
          organizationId,
          ...(actorFilter !== 'all' ? { actorType: actorFilter } : {}),
          cursor: currentCursor,
          numItems: pageSize,
        }
      : 'skip',
  );

  const projectPage = useQuery(
    api.api.activity.listByProjectPage,
    projectId
      ? {
          organizationId,
          projectId,
          ...(actorFilter !== 'all' ? { actorType: actorFilter } : {}),
          cursor: currentCursor,
          numItems: pageSize,
        }
      : 'skip',
  );

  const pageResult = projectId ? projectPage : workspacePage;
  const items = pageResult?.page;
  const isDone = pageResult?.isDone ?? true;
  const nextCursor = pageResult?.continueCursor ?? null;

  const canPrev = pageIndex > 0;
  const canNext = !isDone && nextCursor !== null;

  const startNum = items && items.length > 0 ? pageIndex * pageSize + 1 : 0;
  const endNum = items && items.length > 0 ? pageIndex * pageSize + items.length : 0;

  const handlePrev = () => {
    if (!canPrev) return;
    setPageIndex((i) => Math.max(0, i - 1));
  };

  const handleNext = () => {
    if (!canNext || !nextCursor) return;
    setCursors((prev) => {
      const copy = prev.slice(0, pageIndex + 1);
      copy.push(nextCursor);
      return copy;
    });
    setPageIndex((i) => i + 1);
  };

  return (
    <Box
      px={{ base: '20px', md: '28px' }}
      py="24px"
      maxW="1280px"
      w="100%"
      mx="auto"
    >
      <Flex
        justify="space-between"
        align={{ base: 'flex-start', md: 'center' }}
        direction={{ base: 'column', md: 'row' }}
        gap="12px"
        mb="20px"
      >
        <Box>
          <Text fontSize="22px" fontWeight="600" letterSpacing="-0.02em">
            {projectId ? 'Project Activity' : 'Workspace Activity'}
          </Text>
          <Text fontSize="13.5px" color="fg.secondary" mt="2px">
            Immutable audit trail of human, AI agent, and GitHub events.
          </Text>
        </Box>

        <HStack
          bg="bg.surface"
          border="1px solid"
          borderColor="border.subtle"
          borderRadius="6px"
          p="2px"
          gap="2px"
        >
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'user', label: 'Humans' },
              { id: 'agent', label: 'AI Agents' },
              { id: 'system', label: 'GitHub' },
            ] as const
          ).map((opt) => (
            <Button
              key={opt.id}
              size="xs"
              h="26px"
              px="10px"
              fontSize="12px"
              fontWeight={actorFilter === opt.id ? '600' : '500'}
              variant="ghost"
              bg={actorFilter === opt.id ? 'bg.surface.active' : 'transparent'}
              color={actorFilter === opt.id ? 'fg.default' : 'fg.secondary'}
              _hover={{
                bg: actorFilter === opt.id ? 'bg.surface.active' : 'bg.surface.hover',
              }}
              onClick={() => setActorFilter(opt.id)}
            >
              {opt.label}
            </Button>
          ))}
        </HStack>
      </Flex>

      <VStack
        align="stretch"
        bg="bg.surface"
        border="1px solid"
        borderColor="border.subtle"
        borderRadius="8px"
        gap="0"
      >
        {pageResult === undefined ? (
          <Box px="14px" py="24px">
            <Text fontSize="12.5px" color="fg.muted">
              Loading activity…
            </Text>
          </Box>
        ) : !items || items.length === 0 ? (
          <Box px="14px" py="24px">
            <Text fontSize="12.5px" color="fg.muted">
              No matching activity events on this page.
            </Text>
          </Box>
        ) : (
          items.map((ev, idx, arr) => {
            const summaryLine = formatActivitySummary(ev.action, ev.metadata);

            return (
              <Flex
                key={ev.id}
                minH="42px"
                px="14px"
                py="8px"
                align="center"
                justify="space-between"
                gap="12px"
                borderBottom={idx < arr.length - 1 ? '1px solid' : 'none'}
                borderColor="border.subtle"
              >
                <HStack gap="8px" minW="0" flex="1">
                  <ActorBadge
                    actorType={ev.actorType}
                    label={ev.mcpToken?.name ?? ev.actor?.displayName}
                  />
                  <Text fontSize="13px" color="fg.secondary" truncate>
                    {summaryLine.text}
                  </Text>
                  {summaryLine.taskKey ? (
                    onOpenTask ? (
                      <button
                        type="button"
                        onClick={() => onOpenTask(summaryLine.taskKey!)}
                        style={{
                          fontFamily: 'var(--chakra-fonts-mono)',
                          fontSize: '11.5px',
                          padding: '1px 6px',
                          borderRadius: '4px',
                          background: 'var(--chakra-colors-bg-canvas)',
                          border: '1px solid var(--chakra-colors-border-subtle)',
                          color: 'var(--chakra-colors-fg-default)',
                          cursor: 'pointer',
                          flexShrink: 0,
                        }}
                      >
                        {summaryLine.taskKey}
                      </button>
                    ) : (
                      <Text
                        fontFamily="mono"
                        fontSize="11.5px"
                        px="6px"
                        py="1px"
                        borderRadius="4px"
                        bg="bg.canvas"
                        border="1px solid"
                        borderColor="border.subtle"
                        color="fg.default"
                        flexShrink={0}
                      >
                        {summaryLine.taskKey}
                      </Text>
                    )
                  ) : null}
                </HStack>

                <Text
                  fontFamily="mono"
                  fontSize="11px"
                  color="fg.muted"
                  flexShrink={0}
                  title={new Date(ev.createdAt).toLocaleString()}
                >
                  {formatRelativeTime(ev.createdAt)}
                </Text>
              </Flex>
            );
          })
        )}
      </VStack>

      {/* Pagination Bar */}
      <Flex
        mt="12px"
        justify="space-between"
        align="center"
        wrap="wrap"
        gap="10px"
      >
        <HStack gap="10px" fontSize="12px" color="fg.muted">
          <Text fontFamily="mono">
            {startNum > 0 ? `Showing ${startNum}–${endNum}` : '0 events'}
          </Text>
          <Text>·</Text>
          <Text fontFamily="mono">Page {pageIndex + 1}</Text>
        </HStack>

        <HStack gap="12px">
          <HStack gap="4px">
            <Text fontSize="12px" color="fg.muted">
              Rows
            </Text>
            <HStack
              gap="2px"
              p="2px"
              bg="bg.surface"
              border="1px solid"
              borderColor="border.subtle"
              borderRadius="6px"
            >
              {PAGE_SIZES.map((sz) => (
                <Button
                  key={sz}
                  size="xs"
                  h="22px"
                  minW="28px"
                  px="6px"
                  fontFamily="mono"
                  fontSize="11.5px"
                  variant="ghost"
                  bg={pageSize === sz ? 'bg.surface.active' : 'transparent'}
                  color={pageSize === sz ? 'fg.default' : 'fg.muted'}
                  _hover={{
                    bg: pageSize === sz ? 'bg.surface.active' : 'bg.surface.hover',
                  }}
                  onClick={() => setPageSize(sz)}
                >
                  {sz}
                </Button>
              ))}
            </HStack>
          </HStack>

          <HStack gap="6px">
            <Button
              size="xs"
              h="28px"
              px="10px"
              variant="outline"
              borderColor="border.default"
              bg="bg.surface"
              color={canPrev ? 'fg.default' : 'fg.muted'}
              _hover={{ bg: 'bg.surface.hover' }}
              disabled={!canPrev}
              onClick={handlePrev}
            >
              <CaretLeft size={13} />
              Previous
            </Button>
            <Button
              size="xs"
              h="28px"
              px="10px"
              variant="outline"
              borderColor="border.default"
              bg="bg.surface"
              color={canNext ? 'fg.default' : 'fg.muted'}
              _hover={{ bg: 'bg.surface.hover' }}
              disabled={!canNext}
              onClick={handleNext}
            >
              Next
              <CaretRight size={13} />
            </Button>
          </HStack>
        </HStack>
      </Flex>
    </Box>
  );
}
