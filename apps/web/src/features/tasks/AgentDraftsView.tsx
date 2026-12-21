import { Box, Button, Flex, HStack, Text, VStack } from '@chakra-ui/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import {
  Check,
  CheckCircle,
  NotePencil,
  PlugsConnected,
  Tray,
  X,
} from '@phosphor-icons/react';
import { useMutation } from 'convex/react';
import { useState } from 'react';
import { ActorBadge } from '../../components/ActorBadge';
import { useToast } from '../../components/ToastProvider';
import { PriorityIcon } from '../../components/icons/PriorityIcon';
import { StatusIcon } from '../../components/icons/StatusIcon';
import { formatConvexError, formatRelativeTime } from '../../lib/format';
import { useCachedQuery } from '../../lib/queryCache';

interface AgentDraftsViewProps {
  organizationId: Id<'organizations'>;
  projectId: Id<'projects'>;
  onOpenTask: (taskKey: string) => void;
  onOpenMcpSettings?: () => void;
}

export function AgentDraftsView({
  organizationId,
  projectId,
  onOpenTask,
  onOpenMcpSettings,
}: AgentDraftsViewProps) {
  const toast = useToast();
  const draftsData = useCachedQuery(api.api.tasks.listByProject, {
    organizationId,
    projectId,
    status: ['draft'],
    limit: 100,
  });

  const reviewDraft = useMutation(api.api.tasks.reviewDraft);
  const approveAllDrafts = useMutation(api.api.tasks.approveAllDrafts);
  const batchReviewDrafts = useMutation(api.api.tasks.batchReviewDrafts);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);

  const drafts = draftsData?.tasks ?? [];
  const validSelectedKeys = selectedKeys.filter((k) => drafts.some((d) => d.key === k));
  const allSelected = drafts.length > 0 && validSelectedKeys.length === drafts.length;

  const toggleSelect = (key: string) => {
    setSelectedKeys((cur) =>
      cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key],
    );
  };

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedKeys([]);
    } else {
      setSelectedKeys(drafts.map((d) => d.key));
    }
  };

  const handleBatchDecision = async (
    decision: 'approve_todo' | 'approve_backlog' | 'decline',
  ) => {
    if (validSelectedKeys.length === 0) return;
    setBulkBusy(true);
    try {
      await batchReviewDrafts({
        organizationId,
        projectId,
        taskRefs: validSelectedKeys,
        decision,
      });
      setSelectedKeys([]);
    } catch (err) {
      toast.error('Batch review failed', formatConvexError(err, 'Permission denied.'));
    } finally {
      setBulkBusy(false);
    }
  };

  const handleDecision = async (
    taskKey: string,
    decision: 'approve_todo' | 'approve_backlog' | 'decline',
  ) => {
    setBusyKey(taskKey);
    try {
      await reviewDraft({ organizationId, taskRef: taskKey, decision });
    } catch (err) {
      toast.error('Review failed', formatConvexError(err, 'Could not update draft.'));
    } finally {
      setBusyKey(null);
    }
  };

  const handleBulkApprove = async (targetStatus: 'todo' | 'backlog') => {
    setBulkBusy(true);
    try {
      await approveAllDrafts({ organizationId, projectId, targetStatus });
    } catch (err) {
      toast.error('Approve all failed', formatConvexError(err, 'Could not approve drafts.'));
    } finally {
      setBulkBusy(false);
    }
  };

  return (
    <Box p="28px" maxW="1040px">
      <Flex justify="space-between" align="flex-start" mb="22px" gap="14px" wrap="wrap">
        <Box>
          <HStack gap="10px" mb="4px">
            <Text fontSize="22px" fontWeight="600" letterSpacing="-0.02em">
              Agent Drafts
            </Text>
            <Text
              fontFamily="mono"
              fontSize="12px"
              px="8px"
              py="2px"
              borderRadius="full"
              bg={drafts.length > 0 ? 'agent.subtle' : 'bg.surface'}
              border="1px solid"
              borderColor={drafts.length > 0 ? 'agent.border' : 'border.subtle'}
              color={drafts.length > 0 ? 'agent.tint' : 'fg.muted'}
            >
              {drafts.length} pending
            </Text>
          </HStack>
          <Text fontSize="14px" color="fg.secondary">
            Tasks proposed by MCP agents land here for human sign-off before entering your active
            board.
          </Text>
        </Box>

        {drafts.length > 0 ? (
          <HStack gap="8px" wrap="wrap">
            <Button size="xs" variant="ghost" onClick={toggleSelectAll}>
              {allSelected ? 'Clear Selection' : `Select All (${drafts.length})`}
            </Button>
            {validSelectedKeys.length > 0 ? (
              <>
                <Button
                  size="xs"
                  variant="outline"
                  disabled={bulkBusy}
                  onClick={() => void handleBatchDecision('approve_backlog')}
                >
                  <CheckCircle size={14} />
                  Approve {validSelectedKeys.length} → Backlog
                </Button>
                <Button
                  size="xs"
                  bg="accent.solid"
                  color="#FFFFFF"
                  _hover={{ bg: 'accent.hover' }}
                  disabled={bulkBusy}
                  onClick={() => void handleBatchDecision('approve_todo')}
                >
                  <Check size={14} />
                  Approve {validSelectedKeys.length} → Todo
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  color="danger.fg"
                  borderColor="danger.border"
                  disabled={bulkBusy}
                  onClick={() => void handleBatchDecision('decline')}
                >
                  <X size={14} />
                  Decline {validSelectedKeys.length}
                </Button>
              </>
            ) : drafts.length > 1 ? (
              <>
                <Button
                  size="xs"
                  variant="outline"
                  disabled={bulkBusy}
                  onClick={() => void handleBulkApprove('backlog')}
                >
                  <CheckCircle size={14} />
                  Approve All → Backlog
                </Button>
                <Button
                  size="xs"
                  bg="accent.solid"
                  color="#FFFFFF"
                  _hover={{ bg: 'accent.hover' }}
                  disabled={bulkBusy}
                  onClick={() => void handleBulkApprove('todo')}
                >
                  <Check size={14} />
                  Approve All → Todo
                </Button>
              </>
            ) : null}
          </HStack>
        ) : null}
      </Flex>

      {!draftsData ? (
        <Text fontSize="13px" color="fg.muted">
          Loading agent drafts…
        </Text>
      ) : drafts.length === 0 ? (
        <Box
          p="32px"
          bg="bg.surface"
          border="1px solid"
          borderColor="border.subtle"
          borderRadius="md"
        >
          <VStack align="flex-start" gap="10px" maxW="580px">
            <HStack gap="8px" color="fg.secondary">
              <Tray size={18} />
              <Text fontSize="15px" fontWeight="600" color="fg.default">
                No pending Agent Drafts
              </Text>
            </HStack>
            <Text fontSize="13.5px" color="fg.secondary" lineHeight="21px">
              Mint a{' '}
              <Text as="span" fontFamily="mono" color="agent.tint">
                Draft Agent (tasks:draft)
              </Text>{' '}
              token in MCP Connections so Cursor, Claude, or Windsurf can propose tasks safely
              without modifying live Kanban lanes. Every proposed task waits here for your approval.
            </Text>
            {onOpenMcpSettings ? (
              <Button size="xs" variant="outline" mt="4px" onClick={onOpenMcpSettings}>
                <PlugsConnected size={14} />
                Open MCP Connections
              </Button>
            ) : null}
          </VStack>
        </Box>
      ) : (
        <VStack align="stretch" gap="12px">
          {drafts.map((draft) => {
            const isBusy = busyKey === draft.key;
            const isSelected = validSelectedKeys.includes(draft.key);
            return (
              <Box
                key={draft.id}
                p="16px"
                bg="bg.surface"
                border="1px solid"
                borderColor={isSelected ? 'accent.solid' : 'border.subtle'}
                borderRadius="md"
                _hover={{ borderColor: isSelected ? 'accent.solid' : 'border.default' }}
                transition="border-color 120ms"
              >
                <Flex justify="space-between" align="flex-start" gap="12px" mb="8px" wrap="wrap">
                  <HStack gap="8px" wrap="wrap">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      aria-label={`Select draft ${draft.key}`}
                      onChange={() => toggleSelect(draft.key)}
                      style={{ cursor: 'pointer' }}
                    />
                    <StatusIcon status="draft" size={14} />
                    <Text fontFamily="mono" fontSize="12px" color="fg.muted">
                      {draft.key}
                    </Text>
                    <ActorBadge
                      actorType={draft.draftSource ?? 'agent'}
                      label={draft.draftTokenName ?? undefined}
                    />
                    <PriorityIcon priority={draft.priority} size={13} />
                    {draft.labels.map((lbl) => (
                      <HStack
                        key={lbl.id}
                        px="7px"
                        h="20px"
                        gap="5px"
                        borderRadius="full"
                        bg="bg.input"
                        border="1px solid"
                        borderColor="border.subtle"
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
                    {draft.milestone ? (
                      <Text
                        fontFamily="mono"
                        fontSize="11px"
                        px="6px"
                        py="1px"
                        borderRadius="xs"
                        bg="bg.input"
                        color="fg.secondary"
                      >
                        ◆ {draft.milestone.name}
                      </Text>
                    ) : null}
                  </HStack>
                  <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                    {formatRelativeTime(draft.createdAt)}
                  </Text>
                </Flex>

                <Text
                  fontSize="15px"
                  fontWeight="600"
                  color="fg.default"
                  mb={draft.draftNote || draft.descriptionExcerpt ? '6px' : '12px'}
                  cursor="pointer"
                  onClick={() => onOpenTask(draft.key)}
                >
                  {draft.title}
                </Text>

                {draft.draftNote ? (
                  <Box
                    mb="8px"
                    px="10px"
                    py="6px"
                    borderRadius="sm"
                    bg="agent.subtle"
                    border="1px solid"
                    borderColor="agent.border"
                  >
                    <Text fontSize="12px" color="agent.tint">
                      Rationale: {draft.draftNote}
                    </Text>
                  </Box>
                ) : null}

                {draft.descriptionExcerpt ? (
                  <Text fontSize="13px" color="fg.secondary" mb="12px" whiteSpace="pre-wrap">
                    {draft.descriptionExcerpt}
                  </Text>
                ) : null}

                <Flex
                  justify="space-between"
                  align="center"
                  pt="10px"
                  borderTop="1px solid"
                  borderColor="border.subtle"
                  gap="8px"
                  wrap="wrap"
                >
                  <HStack gap="8px">
                    <Button
                      size="xs"
                      bg="accent.solid"
                      color="#FFFFFF"
                      _hover={{ bg: 'accent.hover' }}
                      disabled={isBusy}
                      onClick={() => void handleDecision(draft.key, 'approve_todo')}
                    >
                      <Check size={13} />
                      Approve → Todo
                    </Button>
                    <Button
                      size="xs"
                      variant="outline"
                      disabled={isBusy}
                      onClick={() => void handleDecision(draft.key, 'approve_backlog')}
                    >
                      Approve → Backlog
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      color="fg.secondary"
                      disabled={isBusy}
                      onClick={() => onOpenTask(draft.key)}
                    >
                      <NotePencil size={13} />
                      Inspect / Edit
                    </Button>
                  </HStack>

                  <Button
                    size="xs"
                    variant="ghost"
                    color="danger.fg"
                    _hover={{ bg: 'danger.bg' }}
                    disabled={isBusy}
                    onClick={() => void handleDecision(draft.key, 'decline')}
                  >
                    <X size={13} />
                    Decline
                  </Button>
                </Flex>
              </Box>
            );
          })}
        </VStack>
      )}
    </Box>
  );
}
