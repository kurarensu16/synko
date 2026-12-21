import { Box, Button, Flex, HStack, Text, VStack } from '@chakra-ui/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import {
  ArrowRight,
  BellSimple,
  ChatCircle,
  Checks,
  Tray,
  UserCircle,
} from '@phosphor-icons/react';
import { useMutation, useQuery } from 'convex/react';
import { useState } from 'react';
import { formatRelativeTime } from '../lib/format';
import { GitHubPrIcon } from './icons/GitHubIcons';

interface NotificationsPopoverProps {
  organizationId: Id<'organizations'>;
  onClose: () => void;
  onOpenTask: (taskKey: string) => void;
  onOpenDrafts: (projectId: Id<'projects'>) => void;
  onOpenFullInbox: () => void;
}

export function NotificationsPopover({
  organizationId,
  onClose,
  onOpenTask,
  onOpenDrafts,
  onOpenFullInbox,
}: NotificationsPopoverProps) {
  const [unreadOnly, setUnreadOnly] = useState(false);
  const inbox = useQuery(api.api.activity.listInbox, {
    organizationId,
    unreadOnly,
    limit: 15,
  });
  const markRead = useMutation(api.api.activity.markNotificationRead);
  const markAllRead = useMutation(api.api.activity.markAllNotificationsRead);

  const notifications = inbox?.notifications ?? [];
  const unreadCount = inbox?.unreadCount ?? 0;

  return (
    <Box
      position="absolute"
      top="40px"
      right="0"
      w={{ base: '320px', sm: '380px' }}
      bg="bg.surface"
      border="1px solid"
      borderColor="border.default"
      borderRadius="md"
      boxShadow="popover"
      overflow="hidden"
      zIndex="70"
    >
      {/* Header */}
      <Flex
        px="14px"
        h="42px"
        align="center"
        justify="space-between"
        borderBottom="1px solid"
        borderColor="border.subtle"
      >
        <HStack gap="8px">
          <Text fontSize="13px" fontWeight="600">
            Notifications
          </Text>
          {unreadCount > 0 ? (
            <Text
              fontFamily="mono"
              fontSize="10.5px"
              px="6px"
              py="1px"
              borderRadius="full"
              bg="accent.subtle"
              color="accent.solid"
              fontWeight="600"
            >
              {unreadCount}
            </Text>
          ) : null}
        </HStack>

        <HStack gap="6px">
          <HStack
            bg="bg.input"
            border="1px solid"
            borderColor="border.subtle"
            borderRadius="sm"
            p="2px"
            gap="2px"
          >
            <Button
              size="xs"
              h="20px"
              px="6px"
              fontSize="11px"
              bg={!unreadOnly ? 'bg.surface.active' : 'transparent'}
              color={!unreadOnly ? 'fg.default' : 'fg.muted'}
              onClick={() => setUnreadOnly(false)}
            >
              All
            </Button>
            <Button
              size="xs"
              h="20px"
              px="6px"
              fontSize="11px"
              bg={unreadOnly ? 'bg.surface.active' : 'transparent'}
              color={unreadOnly ? 'fg.default' : 'fg.muted'}
              onClick={() => setUnreadOnly(true)}
            >
              Unread
            </Button>
          </HStack>

          {unreadCount > 0 ? (
            <Button
              size="xs"
              variant="ghost"
              h="24px"
              px="6px"
              color="fg.muted"
              title="Mark all read"
              onClick={() => void markAllRead({ organizationId })}
            >
              <Checks size={14} />
            </Button>
          ) : null}
        </HStack>
      </Flex>

      {/* Scrollable Items */}
      <Box maxH="340px" overflowY="auto">
        {!inbox ? (
          <Box p="18px">
            <Text fontSize="12.5px" color="fg.muted">
              Loading notifications…
            </Text>
          </Box>
        ) : notifications.length === 0 ? (
          <VStack py="28px" px="18px" gap="6px" color="fg.muted">
            <BellSimple size={20} />
            <Text fontSize="13px" fontWeight="500" color="fg.secondary">
              {unreadOnly ? 'All caught up' : 'No notifications yet'}
            </Text>
            <Text fontSize="12px" color="fg.muted" textAlign="center">
              Assignments, agent comments, Agent Drafts, and merged PR reminders appear here.
            </Text>
          </VStack>
        ) : (
          <VStack align="stretch" gap="0">
            {notifications.map((n, idx, arr) => {
              const isUnread = n.readAt === null;
              return (
                <Flex
                  key={n.id}
                  px="14px"
                  py="10px"
                  align="flex-start"
                  gap="10px"
                  opacity={isUnread ? 1 : 0.72}
                  borderBottom={idx < arr.length - 1 ? '1px solid' : 'none'}
                  borderColor="border.subtle"
                  cursor="pointer"
                  _hover={{ bg: 'bg.surface.hover', opacity: 1 }}
                  onClick={() => {
                    if (isUnread) {
                      void markRead({ organizationId, notificationId: n.id, read: true });
                    }
                    onClose();
                    if (n.type === 'draft_proposed' && n.projectId) {
                      onOpenDrafts(n.projectId);
                    } else if (n.taskKey) {
                      onOpenTask(n.taskKey);
                    }
                  }}
                >
                  <Box pt="5px" flexShrink={0}>
                    <Box
                      w="6px"
                      h="6px"
                      borderRadius="full"
                      bg={isUnread ? 'accent.solid' : 'transparent'}
                    />
                  </Box>
                  <Box pt="2px" color="fg.secondary" flexShrink={0}>
                    {n.type === 'task_assigned' ? (
                      <UserCircle size={15} />
                    ) : n.type === 'task_commented' ? (
                      <ChatCircle size={15} />
                    ) : n.type === 'draft_proposed' ? (
                      <Tray size={15} color="var(--chakra-colors-agent-tint)" />
                    ) : (
                      <GitHubPrIcon state="merged" size={15} />
                    )}
                  </Box>
                  <Box minW="0" flex="1">
                    <Flex justify="space-between" align="baseline" gap="8px">
                      <Text
                        fontSize="12.5px"
                        fontWeight={isUnread ? '600' : '500'}
                        color="fg.default"
                        truncate
                      >
                        {n.title}
                      </Text>
                      <Text fontFamily="mono" fontSize="10.5px" color="fg.muted" flexShrink={0}>
                        {formatRelativeTime(n.createdAt)}
                      </Text>
                    </Flex>
                    <Text fontSize="12px" color="fg.secondary" lineHeight="17px" truncate>
                      {n.body}
                    </Text>
                  </Box>
                </Flex>
              );
            })}
          </VStack>
        )}
      </Box>

      {/* Footer */}
      <Flex
        px="12px"
        h="36px"
        align="center"
        justify="center"
        borderTop="1px solid"
        borderColor="border.subtle"
        bg="bg.sidebar"
        cursor="pointer"
        color="fg.secondary"
        _hover={{ bg: 'bg.surface.hover', color: 'fg.default' }}
        onClick={() => {
          onClose();
          onOpenFullInbox();
        }}
      >
        <HStack gap="5px" fontSize="12px" fontWeight="500">
          <Text>View full Inbox</Text>
          <ArrowRight size={12} />
        </HStack>
      </Flex>
    </Box>
  );
}
