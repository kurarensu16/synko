import { Box, HStack, Text } from '@chakra-ui/react';
import type { ActorType } from '@synko/shared';
import { GitHubCommitIcon } from './icons/GitHubIcons';

interface ActorBadgeProps {
  actorType: ActorType;
  label?: string | null;
}

/**
 * Anti-slop actor telemetry badge:
 * - agent: crisp mono chip with geometric diamond glyph (no sparkles/robots)
 * - system: subtle GitHub Octicon label
 * - user: compact neutral initial pill
 */
export function ActorBadge({ actorType, label }: ActorBadgeProps) {
  if (actorType === 'agent') {
    return (
      <HStack
        display="inline-flex"
        px="6px"
        h="19px"
        gap="4px"
        borderRadius="sm"
        bg="agent.subtle"
        border="1px solid"
        borderColor="agent.border"
      >
        <Text fontFamily="mono" fontSize="10px" color="agent.tint" lineHeight="1">
          ◆
        </Text>
        <Text fontFamily="mono" fontSize="11px" color="agent.tint" fontWeight="500">
          {label ? `Agent · ${label}` : 'Agent'}
        </Text>
      </HStack>
    );
  }

  if (actorType === 'system') {
    return (
      <HStack
        display="inline-flex"
        px="6px"
        h="19px"
        gap="4px"
        borderRadius="sm"
        bg="bg.surface.hover"
        border="1px solid"
        borderColor="border.subtle"
      >
        <GitHubCommitIcon size={11} />
        <Text fontFamily="mono" fontSize="11px" color="fg.secondary">
          {label ?? 'GitHub'}
        </Text>
      </HStack>
    );
  }

  const display = label?.trim() || 'Human';
  const initial = display.slice(0, 1).toUpperCase();
  return (
    <HStack display="inline-flex" gap="6px">
      <Box
        w="18px"
        h="18px"
        borderRadius="full"
        bg="bg.surface.active"
        border="1px solid"
        borderColor="border.default"
        display="flex"
        alignItems="center"
        justifyContent="center"
        fontSize="10px"
        fontWeight="600"
        color="fg.default"
      >
        {initial}
      </Box>
      <Text fontSize="12px" color="fg.secondary">
        {display}
      </Text>
    </HStack>
  );
}
