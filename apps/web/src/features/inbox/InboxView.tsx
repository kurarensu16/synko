import { Box, Button, Flex, HStack, Text, VStack } from '@chakra-ui/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import {
  BellSimple,
  ChatCircle,
  Check,
  Checks,
  Tray,
  UserCircle,
} from '@phosphor-icons/react';
import { useMutation } from 'convex/react';
import { useState } from 'react';
import { ActorBadge } from '../../components/ActorBadge';
import { useToast } from '../../components/ToastProvider';
import { GitHubPrIcon } from '../../components/icons/GitHubIcons';
import { formatConvexError, formatRelativeTime } from '../../lib/format';
import { useCachedQuery } from '../../lib/queryCache';

interface InboxViewProps {
  organizationId: Id<'organizations'>;
  onOpenTask: (taskKey: string) => void;
  onOpenDrafts: (projectId: Id<'projects'>) => void;
}

export function InboxView({ organizationId, onOpenTask, onOpenDrafts }: InboxViewProps) {
  const toast = useToast();
  const [unreadOnly, setUnreadOnly] = useState(false);
  const inbox = useCachedQuery(api.api.activity.listInbox, {
    organizationId,
    unreadOnly,
    limit: 60,
  });

  const markRead = useMutation(api.api.activity.markNotificationRead);
  const markAllRead = useMutation(api.api.activity.markAllNotificationsRead);

  const notifications = inbox?.notifications ?? [];
  const unreadCount = inbox?.unreadCount ?? 0;

  return (
    <Box p="28px" maxW="960px">
      <Flex justify="space-between" align="center" mb="20px" gap="12px" wrap="wrap">
        <HStack gap="10px">
          <Text fontSize="22px" fontWeight="600" letterSpacing="-0.02em">
            Inbox
          </Text>
          <Text
            fontFamily="mono"
            fontSize="12px"
            px="8px"
            py="2px"
            borderRadius="full"
            bg={unreadCount > 0 ? 'accent.subtle' : 'bg.surface'}
            border="1px solid"
            borderColor={unreadCount > 0 ? 'accent.solid' : 'border.subtle'}
            color={unreadCount > 0 ? 'accent.solid' : 'fg.muted'}
          >
            {unreadCount} unread
          </Text>
        </HStack>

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
              h="26px"
              bg={!unreadOnly ? 'bg.surface.active' : 'transparent'}
              color={!unreadOnly ? 'fg.default' : 'fg.secondary'}
              onClick={() => setUnreadOnly(false)}
            >
              All
            </Button>
            <Button
              size="xs"
              h="26px"
              bg={unreadOnly ? 'bg.surface.active' : 'transparent'}
              color={unreadOnly ? 'fg.default' : 'fg.secondary'}
              onClick={() => setUnreadOnly(true)}
            >
              Unread
            </Button>
          </HStack>

          {unreadCount > 0 ? (
            <Button
              size="xs"
              variant="outline"
              onClick={() =>
                void markAllRead({ organizationId }).catch((err) =>
                  toast.error('Failed', formatConvexError(err, 'Could not mark notifications read.')),
                )
              }
            >
              <Checks size={14} />
              Mark all read
            </Button>
          ) : null}
        </HStack>
      </Flex>

      {!inbox ? (
        <Text fontSize="13px" color="fg.muted">
          Loading inbox…
        </Text>
      ) : notifications.length === 0 ? (
        <Box
          p="32px"
          bg="bg.surface"
          border="1px solid"
          borderColor="border.subtle"
          borderRadius="md"
        >
          <VStack align="flex-start" gap="8px">
            <HStack gap="8px" color="fg.secondary">
              <BellSimple size={18} />
              <Text fontSize="15px" fontWeight="600" color="fg.default">
                {unreadOnly ? 'All caught up' : 'Your Inbox is empty'}
              </Text>
            </HStack>
            <Text fontSize="13.5px" color="fg.secondary">
              You&rsquo;ll see notifications here when someone assigns a task to you, an MCP agent
              comments or proposes a draft, or a linked GitHub PR merges on an open task.
            </Text>
          </VStack>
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
          {notifications.map((n, idx, arr) => {
            const isUnread = n.readAt === null;
            return (
              <Flex
                key={n.id}
                px="16px"
                py="12px"
                align="flex-start"
                justify="space-between"
                gap="14px"
                bg={isUnread ? 'bg.surface' : 'transparent'}
                opacity={isUnread ? 1 : 0.72}
                borderBottom={idx < arr.length - 1 ? '1px solid' : 'none'}
                borderColor="border.subtle"
                _hover={{ bg: 'bg.surface.hover', opacity: 1 }}
                cursor="pointer"
                onClick={() => {
                  if (isUnread) {
                    void markRead({ organizationId, notificationId: n.id, read: true });
                  }
                  if (n.type === 'draft_proposed' && n.projectId) {
                    onOpenDrafts(n.projectId);
                  } else if (n.taskKey) {
                    onOpenTask(n.taskKey);
                  }
                }}
              >
                <HStack align="flex-start" gap="12px" minW="0" flex="1">
                  <Box pt="5px" flexShrink={0}>
                    <Box
                      w="7px"
                      h="7px"
                      borderRadius="full"
                      bg={isUnread ? 'accent.solid' : 'transparent'}
                    />
                  </Box>
                  <Box pt="2px" color="fg.secondary" flexShrink={0}>
                    {n.type === 'task_assigned' ? (
                      <UserCircle size={16} />
                    ) : n.type === 'task_commented' ? (
                      <ChatCircle size={16} />
                    ) : n.type === 'draft_proposed' ? (
                      <Tray size={16} color="var(--chakra-colors-agent-tint)" />
                    ) : (
                      <GitHubPrIcon state="merged" size={16} />
                    )}
                  </Box>
                  <Box minW="0" flex="1">
                    <HStack gap="8px" mb="3px" wrap="wrap">
                      <Text fontSize="13.5px" fontWeight={isUnread ? '600' : '500'} color="fg.default">
                        {n.title}
                      </Text>
                      <ActorBadge
                        actorType={n.actorType}
                        label={n.actorLabel ?? undefined}
                      />
                    </HStack>
                    <Text fontSize="12.5px" color="fg.secondary" lineHeight="18px">
                      {n.body}
                    </Text>
                  </Box>
                </HStack>

                <HStack gap="10px" flexShrink={0}>
                  <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                    {formatRelativeTime(n.createdAt)}
                  </Text>
                  <Button
                    size="xs"
                    variant="ghost"
                    px="6px"
                    h="24px"
                    color="fg.muted"
                    title={isUnread ? 'Mark read' : 'Mark unread'}
                    onClick={(e) => {
                      e.stopPropagation();
                      void markRead({
                        organizationId,
                        notificationId: n.id,
                        read: isUnread,
                      });
                    }}
                  >
                    <Check size={13} />
                  </Button>
                </HStack>
              </Flex>
            );
          })}
        </VStack>
      )}
    </Box>
  );
}
