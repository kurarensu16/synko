import { Box, Button, Flex, HStack, Text } from '@chakra-ui/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { Clock, UserPlus } from '@phosphor-icons/react';
import { useQuery } from 'convex/react';
import { formatRelativeTime } from '../lib/format';

interface MemberPresenceStripProps {
  organizationId: Id<'organizations'>;
  projectId?: Id<'projects'>;
  lastUpdatedAt?: number | null;
  canInvite?: boolean;
  onInviteClick?: () => void;
}

const AVATAR_TONES = [
  { bg: 'accent.subtle', fg: 'accent.solid', border: 'accent.border' },
  { bg: 'agent.subtle', fg: 'agent.tint', border: 'agent.border' },
  { bg: 'warning.bg', fg: 'warning.fg', border: 'warning.border' },
];

export function MemberPresenceStrip({
  organizationId,
  projectId,
  lastUpdatedAt,
  canInvite = false,
  onInviteClick,
}: MemberPresenceStripProps) {
  const orgMembers = useQuery(
    api.api.organizations.listMembers,
    projectId ? 'skip' : { organizationId },
  );
  const projectMembersData = useQuery(
    api.api.projects.listMembers,
    projectId ? { organizationId, projectId } : 'skip',
  );

  const normalizedMembers = projectId
    ? (projectMembersData?.members ?? []).map((m) => ({
        key: m.userId,
        displayName: m.displayName,
        role: m.role,
      }))
    : (orgMembers ?? []).map((m) => ({
        key: m.membershipId,
        displayName: m.displayName,
        role: m.role,
      }));

  const visible = normalizedMembers.slice(0, 3);
  const overflow = Math.max(normalizedMembers.length - 3, 0);

  return (
    <HStack gap="10px" flexShrink={0}>
      {lastUpdatedAt ? (
        <HStack
          gap="4px"
          color="fg.muted"
          fontSize="11.5px"
          fontFamily="mono"
          display={{ base: 'none', lg: 'flex' }}
          title={new Date(lastUpdatedAt).toLocaleString()}
        >
          <Clock size={12} />
          <Text>{formatRelativeTime(lastUpdatedAt)}</Text>
        </HStack>
      ) : null}

      {visible.length > 0 ? (
        <HStack gap="0" display={{ base: 'none', md: 'flex' }}>
          {visible.map((m, idx) => {
            const tone = AVATAR_TONES[idx % AVATAR_TONES.length]!;
            return (
              <Flex
                key={m.key}
                w="26px"
                h="26px"
                ml={idx > 0 ? '-7px' : '0'}
                borderRadius="full"
                bg={tone.bg}
                color={tone.fg}
                border="2px solid"
                borderColor="bg.canvas"
                outline="1px solid"
                outlineColor={tone.border}
                align="center"
                justify="center"
                fontSize="10.5px"
                fontWeight="600"
                title={`${m.displayName} (${m.role})`}
                zIndex={3 - idx}
              >
                {m.displayName.slice(0, 1).toUpperCase()}
              </Flex>
            );
          })}
          {overflow > 0 ? (
            <Flex
              w="26px"
              h="26px"
              ml="-7px"
              borderRadius="full"
              bg="bg.surface.active"
              color="fg.secondary"
              border="2px solid"
              borderColor="bg.canvas"
              align="center"
              justify="center"
              fontFamily="mono"
              fontSize="10px"
              fontWeight="600"
              title={
                projectId
                  ? `${overflow} more project members`
                  : `${overflow} more workspace members`
              }
            >
              +{overflow}
            </Flex>
          ) : null}
        </HStack>
      ) : null}

      {canInvite && onInviteClick ? (
        <Button
          size="xs"
          h="28px"
          px="10px"
          variant="outline"
          onClick={onInviteClick}
          title={
            projectId
              ? 'Manage & invite project members'
              : 'Invite teammates to this workspace'
          }
        >
          <UserPlus size={13} />
          Invite
        </Button>
      ) : null}
    </HStack>
  );
}

export function CompactAvatar({ name, size = 20 }: { name: string; size?: number }) {
  return (
    <Box
      w={`${size}px`}
      h={`${size}px`}
      borderRadius="full"
      bg="bg.surface.active"
      border="1px solid"
      borderColor="border.default"
      display="flex"
      alignItems="center"
      justifyContent="center"
      fontSize={`${Math.max(9, Math.round(size * 0.5))}px`}
      fontWeight="600"
      color="fg.default"
      title={name}
      flexShrink={0}
    >
      {name.slice(0, 1).toUpperCase()}
    </Box>
  );
}
