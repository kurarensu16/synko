import { Box, Button, chakra, Flex, HStack, Input, Text, Textarea, VStack } from '@chakra-ui/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import {
  ArrowElbowLeftUp,
  ChatCircle,
  Check,
  CheckSquare,
  Copy,
  FileText,
  GitBranch,
  LinkBreak,
  PaperPlaneRight,
  Plus,
  ShieldCheck,
  Tag,
  Trash,
  X,
} from '@phosphor-icons/react';
import {
  LABEL_COLOR_PALETTE,
  type TaskChecklistKind,
  type TaskPriority,
  type TaskStatus,
  type TaskType,
} from '@synko/shared';
import { useMutation } from 'convex/react';
import { useEffect, useState, type FormEvent } from 'react';
import { ActorBadge } from '../../components/ActorBadge';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { MarkdownRenderer } from '../../components/MarkdownRenderer';
import { useToast } from '../../components/ToastProvider';
import { GitHubCommitIcon, GitHubPrIcon } from '../../components/icons/GitHubIcons';
import { PriorityIcon } from '../../components/icons/PriorityIcon';
import { StatusIcon } from '../../components/icons/StatusIcon';
import { formatConvexError, formatRelativeTime, nativeSelectStyle } from '../../lib/format';
import { useCachedQuery } from '../../lib/queryCache';

interface TaskDetailDrawerProps {
  organizationId: Id<'organizations'>;
  taskRef: string | null;
  canWrite?: boolean;
  canDelete: boolean;
  onClose: () => void;
  onOpenTask: (taskKey: string) => void;
  onOpenDocument?: (projectId: Id<'projects'>, docId: Id<'documents'>) => void;
}

const STARTER_LABELS = [
  { name: 'bug', color: '#F43F5E' },
  { name: 'feature', color: '#3B82F6' },
  { name: 'security', color: '#F59E0B' },
  { name: 'docs', color: '#14B8A6' },
];

const SSDLC_STARTER_CHECKS: Array<{ text: string; kind: TaskChecklistKind }> = [
  { text: 'AuthZ & tenant/project isolation verified', kind: 'security' },
  { text: 'Inputs validated & size limits enforced', kind: 'security' },
  { text: 'No secrets or PII logged or exposed', kind: 'security' },
  { text: 'Negative-path automated tests passing', kind: 'security' },
];

export function TaskDetailDrawer({
  organizationId,
  taskRef,
  canWrite = true,
  canDelete,
  onClose,
  onOpenTask,
  onOpenDocument,
}: TaskDetailDrawerProps) {
  const toast = useToast();
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletingTask, setDeletingTask] = useState(false);

  const detail = useCachedQuery(
    api.api.tasks.getContext,
    taskRef ? { organizationId, taskRef } : 'skip',
  );
  const projectDocs = useCachedQuery(
    api.api.documents.list,
    detail ? { organizationId, projectId: detail.task.projectId } : 'skip',
  );
  const workspaceLabels = useCachedQuery(
    api.api.tasks.listLabels,
    detail ? { organizationId, projectId: detail.task.projectId } : 'skip',
  );
  const projectCycles = useCachedQuery(
    api.api.projects.listCycles,
    detail ? { organizationId, projectId: detail.task.projectId } : 'skip',
  );
  const projectMilestones = useCachedQuery(
    api.api.projects.listMilestones,
    detail ? { organizationId, projectId: detail.task.projectId } : 'skip',
  );
  const projectMembersData = useCachedQuery(
    api.api.projects.listMembers,
    detail ? { organizationId, projectId: detail.task.projectId } : 'skip',
  );
  const members = projectMembersData?.members;

  const createTask = useMutation(api.api.tasks.create);
  const updateTask = useMutation(api.api.tasks.update);
  const updateChecklist = useMutation(api.api.tasks.updateChecklist);
  const removeTask = useMutation(api.api.tasks.remove);
  const reviewDraft = useMutation(api.api.tasks.reviewDraft);
  const addComment = useMutation(api.api.tasks.addComment);
  const deleteComment = useMutation(api.api.tasks.deleteComment);
  const createLabel = useMutation(api.api.tasks.createLabel);
  const toggleLabel = useMutation(api.api.tasks.toggleLabel);
  const addDep = useMutation(api.api.dependencies.add);
  const removeDep = useMutation(api.api.dependencies.remove);
  const linkDoc = useMutation(api.api.documents.linkTask);

  const [titleDraft, setTitleDraft] = useState('');
  const [descDraft, setDescDraft] = useState('');
  const [editingDesc, setEditingDesc] = useState(false);
  const [depInput, setDepInput] = useState('');
  const [depError, setDepError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);

  // Subtasks inline state
  const [subtaskTitle, setSubtaskTitle] = useState('');
  const [addingSubtask, setAddingSubtask] = useState(false);

  // Acceptance & Security Checklist state
  const [newCheckText, setNewCheckText] = useState('');
  const [newCheckKind, setNewCheckKind] = useState<TaskChecklistKind>('acceptance');
  const [checklistBusy, setChecklistBusy] = useState(false);

  // Comments state
  const [commentBody, setCommentBody] = useState('');
  const [commentSubmitting, setCommentSubmitting] = useState(false);
  const [commentError, setCommentError] = useState<string | null>(null);

  // Labels inline create state
  const [newLabelName, setNewLabelName] = useState('');
  const [newLabelColor, setNewLabelColor] = useState<string>(LABEL_COLOR_PALETTE[1]);
  const [creatingLabel, setCreatingLabel] = useState(false);

  useEffect(() => {
    if (detail) {
      setTitleDraft(detail.task.title);
      setDescDraft(detail.task.description);
      setEditingDesc(false);
      setDepError(null);
      setCommentError(null);
    }
  }, [detail?.task.id, detail?.task.updatedAt]);

  if (!taskRef) return null;

  const mergedPrStillOpen =
    detail &&
    detail.task.status !== 'done' &&
    detail.task.status !== 'cancelled' &&
    detail.linkedPullRequests.find((pr) => pr.state === 'merged');

  const subtaskDoneCount = detail
    ? detail.subtasks.filter((s) => s.status === 'done').length
    : 0;

  const checklistItems = detail?.task.checklist ?? [];
  const checklistDoneCount = checklistItems.filter((c) => c.done).length;
  const securityChecks = checklistItems.filter((c) => c.kind === 'security');
  const securityDoneCount = securityChecks.filter((c) => c.done).length;

  const saveChecklist = async (
    nextItems: Array<{ id: string; text: string; done: boolean; kind: TaskChecklistKind }>,
  ) => {
    if (!detail || checklistBusy) return;
    setChecklistBusy(true);
    try {
      await updateChecklist({
        organizationId,
        taskRef: detail.task.key,
        checklist: nextItems,
      });
    } catch (err) {
      toast.error('Checklist update failed', formatConvexError(err, 'Permission denied.'));
    } finally {
      setChecklistBusy(false);
    }
  };

  const handleAddCheckItem = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !newCheckText.trim() || checklistItems.length >= 20) return;
    const next = [
      ...checklistItems,
      {
        id: `chk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        text: newCheckText.trim(),
        done: false,
        kind: newCheckKind,
      },
    ];
    setNewCheckText('');
    await saveChecklist(next);
  };

  const handleAddSsdlcChecks = async () => {
    if (!detail) return;
    const existingLower = new Set(checklistItems.map((i) => i.text.toLowerCase()));
    const toAdd = SSDLC_STARTER_CHECKS.filter(
      (c) => !existingLower.has(c.text.toLowerCase()),
    ).slice(0, Math.max(0, 20 - checklistItems.length));
    if (toAdd.length === 0) return;
    const next = [
      ...checklistItems,
      ...toAdd.map((c, idx) => ({
        id: `sec-${Date.now()}-${idx}`,
        text: c.text,
        done: false,
        kind: c.kind,
      })),
    ];
    await saveChecklist(next);
  };

  const handleAddSubtask = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !subtaskTitle.trim() || addingSubtask) return;
    setAddingSubtask(true);
    try {
      await createTask({
        organizationId,
        projectId: detail.task.projectId,
        parentTaskId: detail.task.id,
        title: subtaskTitle.trim(),
        status: 'todo',
        priority: 'medium',
      });
      setSubtaskTitle('');
    } finally {
      setAddingSubtask(false);
    }
  };

  const handleAddComment = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!detail || !commentBody.trim() || commentSubmitting) return;
    setCommentSubmitting(true);
    setCommentError(null);
    try {
      await addComment({
        organizationId,
        taskRef: detail.task.key,
        body: commentBody.trim(),
      });
      setCommentBody('');
    } catch (err) {
      setCommentError(formatConvexError(err, 'Failed to post comment.'));
    } finally {
      setCommentSubmitting(false);
    }
  };

  const handleQuickCreateLabel = async (e: FormEvent) => {
    e.preventDefault();
    if (!detail || !newLabelName.trim() || creatingLabel) return;
    setCreatingLabel(true);
    try {
      const created = await createLabel({
        organizationId,
        name: newLabelName.trim(),
        color: newLabelColor,
      });
      await toggleLabel({
        organizationId,
        taskRef: detail.task.key,
        labelId: created.label.id,
        action: 'add',
      });
      setNewLabelName('');
    } finally {
      setCreatingLabel(false);
    }
  };

  const handleSeedStarterLabel = async (starter: { name: string; color: string }) => {
    if (!detail) return;
    const res = await createLabel({
      organizationId,
      name: starter.name,
      color: starter.color,
    });
    await toggleLabel({
      organizationId,
      taskRef: detail.task.key,
      labelId: res.label.id,
      action: 'add',
    });
  };

  return (
    <Flex
      position="fixed"
      inset="0"
      zIndex="80"
      bg="rgba(0, 0, 0, 0.50)"
      justify="flex-end"
      onClick={onClose}
    >
      <Flex
        w="100%"
        maxW="880px"
        h="100vh"
        bg="bg.surface"
        borderLeft="1px solid"
        borderColor="border.default"
        direction="column"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Drawer Bar */}
        <Flex
          h="52px"
          px="20px"
          align="center"
          justify="space-between"
          borderBottom="1px solid"
          borderColor="border.subtle"
          flexShrink={0}
        >
          <HStack gap="8px" minW="0">
            {detail ? (
              <>
                {detail.parentTask ? (
                  <>
                    <Button
                      size="xs"
                      variant="ghost"
                      color="fg.muted"
                      px="6px"
                      h="24px"
                      onClick={() => onOpenTask(detail.parentTask!.key)}
                    >
                      <ArrowElbowLeftUp size={13} />
                      <Text fontFamily="mono" fontSize="11.5px">
                        {detail.parentTask.key}
                      </Text>
                    </Button>
                    <Text color="fg.muted" fontSize="12px">
                      /
                    </Text>
                  </>
                ) : null}
                <StatusIcon status={detail.task.status} />
                <Text fontFamily="mono" fontSize="12.5px" fontWeight="500">
                  {detail.task.key}
                </Text>
                <Button
                  size="xs"
                  variant="ghost"
                  color="fg.muted"
                  onClick={() => {
                    void navigator.clipboard.writeText(detail.task.key);
                    setCopiedKey(true);
                    setTimeout(() => setCopiedKey(false), 1200);
                  }}
                >
                  <Copy size={13} />
                  {copiedKey ? 'Copied' : 'Copy'}
                </Button>
              </>
            ) : (
              <Text fontFamily="mono" fontSize="12px" color="fg.muted">
                Loading {taskRef}…
              </Text>
            )}
          </HStack>

          <HStack gap="6px">
            {detail && canDelete ? (
              <Button
                size="xs"
                variant="ghost"
                color="danger.fg"
                _hover={{ bg: 'danger.bg' }}
                onClick={() => setConfirmDeleteOpen(true)}
              >
                <Trash size={13} />
                Delete
              </Button>
            ) : null}
            <Button size="xs" variant="ghost" color="fg.secondary" onClick={onClose}>
              <X size={15} />
            </Button>
          </HStack>
        </Flex>

        {!detail ? (
          <Box p="24px">
            <Text color="fg.muted">Loading task context…</Text>
          </Box>
        ) : (
          <Flex flex="1" overflow="hidden" direction={{ base: 'column', md: 'row' }}>
            {/* Main Column */}
            <Box flex="1" overflowY="auto" p="22px">
              {/* Agent Draft Approval Banner */}
              {detail.task.status === 'draft' ? (
                <Flex
                  mb="14px"
                  px="12px"
                  py="10px"
                  borderRadius="md"
                  bg="agent.subtle"
                  border="1px solid"
                  borderColor="agent.border"
                  align="center"
                  justify="space-between"
                  gap="10px"
                  wrap="wrap"
                >
                  <Box>
                    <HStack gap="8px" mb="2px">
                      <ActorBadge
                        actorType={detail.task.draftSource ?? 'agent'}
                        label={detail.task.draftTokenName ?? undefined}
                      />
                      <Text fontSize="12.5px" fontWeight="600" color="agent.tint">
                        Agent Draft pending your approval
                      </Text>
                    </HStack>
                    {detail.task.draftNote ? (
                      <Text fontSize="12px" color="fg.secondary">
                        {detail.task.draftNote}
                      </Text>
                    ) : null}
                  </Box>
                  <HStack gap="6px">
                    <Button
                      size="xs"
                      bg="accent.solid"
                      color="#FFFFFF"
                      onClick={() =>
                        void reviewDraft({
                          organizationId,
                          taskRef: detail.task.key,
                          decision: 'approve_todo',
                        })
                      }
                    >
                      Approve → Todo
                    </Button>
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() =>
                        void reviewDraft({
                          organizationId,
                          taskRef: detail.task.key,
                          decision: 'approve_backlog',
                        })
                      }
                    >
                      Backlog
                    </Button>
                    <Button
                      size="xs"
                      variant="ghost"
                      color="danger.fg"
                      onClick={async () => {
                        await reviewDraft({
                          organizationId,
                          taskRef: detail.task.key,
                          decision: 'decline',
                        });
                        onClose();
                      }}
                    >
                      Decline
                    </Button>
                  </HStack>
                </Flex>
              ) : null}

              {/* Calm Merged-PR Reminder Banner (Anti-Slop Guardrail #6) */}
              {mergedPrStillOpen ? (
                <Flex
                  mb="14px"
                  px="12px"
                  py="8px"
                  borderRadius="md"
                  bg="warning.bg"
                  border="1px solid"
                  borderColor="warning.border"
                  align="center"
                  justify="space-between"
                  gap="10px"
                >
                  <HStack gap="8px">
                    <GitHubPrIcon state="merged" />
                    <Text fontSize="12px" color="warning.fg">
                      PR{' '}
                      <Text as="span" fontFamily="mono">
                        #{mergedPrStillOpen.number}
                      </Text>{' '}
                      merged · task is still{' '}
                      <Text as="span" fontFamily="mono">
                        {detail.task.status}
                      </Text>
                    </Text>
                  </HStack>
                  <Button
                    size="xs"
                    bg="bg.surface.active"
                    color="fg.default"
                    border="1px solid"
                    borderColor="border.default"
                    onClick={() =>
                      updateTask({
                        organizationId,
                        taskRef: detail.task.key,
                        status: 'done',
                      })
                    }
                  >
                    Mark Done
                  </Button>
                </Flex>
              ) : null}

              {/* Editable Title */}
              <Input
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={() => {
                  const trimmed = titleDraft.trim();
                  if (trimmed && trimmed !== detail.task.title) {
                    void updateTask({
                      organizationId,
                      taskRef: detail.task.key,
                      title: trimmed,
                    });
                  }
                }}
                fontSize="20px"
                fontWeight="600"
                letterSpacing="-0.02em"
                h="42px"
                px="8px"
                ml="-8px"
                bg="transparent"
                border="1px solid transparent"
                _hover={{ borderColor: 'border.subtle' }}
                _focusVisible={{ bg: 'bg.input', borderColor: 'accent.solid' }}
                mb="14px"
              />

              {/* Markdown Description */}
              <Box mb="24px">
                <Flex justify="space-between" align="center" mb="6px">
                  <Text fontSize="12px" fontWeight="600" color="fg.secondary">
                    Description
                  </Text>
                  <Button
                    size="xs"
                    variant="ghost"
                    color="fg.muted"
                    onClick={() => setEditingDesc((v) => !v)}
                  >
                    {editingDesc ? 'Cancel' : 'Edit'}
                  </Button>
                </Flex>

                {editingDesc ? (
                  <VStack align="stretch" gap="8px">
                    <Textarea
                      bg="bg.input"
                      borderColor="border.default"
                      fontFamily="mono"
                      fontSize="12.5px"
                      rows={7}
                      value={descDraft}
                      onChange={(e) => setDescDraft(e.target.value)}
                    />
                    <HStack gap="8px">
                      <Button
                        size="xs"
                        bg="accent.solid"
                        color="#FFFFFF"
                        onClick={async () => {
                          await updateTask({
                            organizationId,
                            taskRef: detail.task.key,
                            description: descDraft,
                          });
                          setEditingDesc(false);
                        }}
                      >
                        Save Description
                      </Button>
                    </HStack>
                  </VStack>
                ) : detail.task.description ? (
                  <Box
                    p="12px"
                    borderRadius="md"
                    bg="bg.input"
                    border="1px solid"
                    borderColor="border.subtle"
                    fontSize="13.5px"
                  >
                    <MarkdownRenderer content={detail.task.description} />
                  </Box>
                ) : (
                  <Box
                    p="10px"
                    borderRadius="md"
                    bg="bg.input"
                    border="1px dashed"
                    borderColor="border.default"
                    fontSize="13px"
                    color="fg.muted"
                    cursor="pointer"
                    onClick={() => setEditingDesc(true)}
                  >
                    Click to add Markdown technical notes…
                  </Box>
                )}
              </Box>

              {/* Acceptance & Security Checklist (SDLC / SSDLC) */}
              <Box mb="24px">
                <Flex justify="space-between" align="center" mb="8px" gap="8px" wrap="wrap">
                  <HStack gap="7px">
                    <CheckSquare size={14} />
                    <Text fontSize="12px" fontWeight="600" color="fg.secondary">
                      Checklist ({checklistDoneCount}/{checklistItems.length})
                    </Text>
                    {securityChecks.length > 0 ? (
                      <HStack
                        gap="4px"
                        px="6px"
                        py="1px"
                        borderRadius="xs"
                        bg={
                          securityDoneCount === securityChecks.length
                            ? 'success.bg'
                            : 'warning.bg'
                        }
                        border="1px solid"
                        borderColor={
                          securityDoneCount === securityChecks.length
                            ? 'success.border'
                            : 'warning.border'
                        }
                        color={
                          securityDoneCount === securityChecks.length
                            ? 'success.fg'
                            : 'warning.fg'
                        }
                        fontFamily="mono"
                        fontSize="10.5px"
                      >
                        <ShieldCheck size={11} />
                        <Text>
                          {securityDoneCount}/{securityChecks.length} SSDLC
                        </Text>
                      </HStack>
                    ) : null}
                  </HStack>
                  {checklistItems.length < 20 ? (
                    <Button
                      size="xs"
                      h="22px"
                      px="7px"
                      variant="outline"
                      fontSize="11px"
                      disabled={checklistBusy}
                      onClick={() => void handleAddSsdlcChecks()}
                    >
                      <ShieldCheck size={11} />+ Add SSDLC checks
                    </Button>
                  ) : null}
                </Flex>

                {checklistItems.length > 0 ? (
                  <VStack
                    align="stretch"
                    bg="bg.input"
                    border="1px solid"
                    borderColor="border.subtle"
                    borderRadius="md"
                    gap="0"
                    mb="8px"
                  >
                    {checklistItems.map((item, idx, arr) => (
                      <Flex
                        key={item.id}
                        px="10px"
                        py="7px"
                        align="center"
                        justify="space-between"
                        gap="8px"
                        borderBottom={idx < arr.length - 1 ? '1px solid' : 'none'}
                        borderColor="border.subtle"
                        _hover={{ bg: 'bg.surface.hover' }}
                      >
                        <HStack gap="8px" minW="0" flex="1">
                          <Button
                            size="xs"
                            variant="outline"
                            w="18px"
                            minW="18px"
                            h="18px"
                            p="0"
                            borderRadius="xs"
                            bg={item.done ? 'accent.solid' : 'transparent'}
                            borderColor={item.done ? 'accent.solid' : 'border.default'}
                            color="#FFFFFF"
                            disabled={checklistBusy}
                            onClick={() => {
                              const next = checklistItems.map((c) =>
                                c.id === item.id ? { ...c, done: !c.done } : c,
                              );
                              void saveChecklist(next);
                            }}
                          >
                            {item.done ? <Check size={11} weight="bold" /> : null}
                          </Button>
                          <Text
                            fontSize="12.5px"
                            color={item.done ? 'fg.muted' : 'fg.default'}
                            textDecoration={item.done ? 'line-through' : 'none'}
                            flex="1"
                          >
                            {item.text}
                          </Text>
                        </HStack>
                        <HStack gap="6px" flexShrink={0}>
                          {item.kind === 'security' ? (
                            <Text
                              fontFamily="mono"
                              fontSize="9.5px"
                              fontWeight="600"
                              px="5px"
                              py="1px"
                              borderRadius="xs"
                              bg="warning.bg"
                              color="warning.fg"
                              border="1px solid"
                              borderColor="warning.border"
                            >
                              SEC
                            </Text>
                          ) : null}
                          <Button
                            size="xs"
                            variant="ghost"
                            h="20px"
                            px="4px"
                            color="fg.muted"
                            _hover={{ color: 'danger.fg', bg: 'danger.bg' }}
                            disabled={checklistBusy}
                            onClick={() => {
                              const next = checklistItems.filter((c) => c.id !== item.id);
                              void saveChecklist(next);
                            }}
                            title="Remove check"
                          >
                            <Trash size={11} />
                          </Button>
                        </HStack>
                      </Flex>
                    ))}
                  </VStack>
                ) : null}

                <form onSubmit={(e) => void handleAddCheckItem(e)}>
                  <HStack gap="6px">
                    <Input
                      h="28px"
                      fontSize="12.5px"
                      placeholder="Add acceptance or security check…"
                      value={newCheckText}
                      onChange={(e) => setNewCheckText(e.target.value)}
                      disabled={checklistBusy || checklistItems.length >= 20}
                    />
                    <select
                      aria-label="Checklist item kind"
                      value={newCheckKind}
                      onChange={(e) => setNewCheckKind(e.target.value as TaskChecklistKind)}
                      style={{ ...nativeSelectStyle, width: '112px', height: '28px', fontSize: '11.5px' }}
                    >
                      <option value="acceptance">Acceptance</option>
                      <option value="security">Security</option>
                    </select>
                    <Button
                      type="submit"
                      size="xs"
                      h="28px"
                      variant="outline"
                      disabled={checklistBusy || !newCheckText.trim() || checklistItems.length >= 20}
                    >
                      <Plus size={12} />
                      Add
                    </Button>
                  </HStack>
                </form>
              </Box>

              {/* Inline Subtasks */}
              <Box mb="24px">
                <Flex justify="space-between" align="center" mb="8px">
                  <HStack gap="8px">
                    <GitBranch size={14} />
                    <Text fontSize="12px" fontWeight="600" color="fg.secondary">
                      Subtasks ({subtaskDoneCount}/{detail.subtasks.length})
                    </Text>
                  </HStack>
                  {detail.subtasks.length > 0 ? (
                    <Box
                      w="96px"
                      h="4px"
                      borderRadius="full"
                      bg="bg.surface.active"
                      overflow="hidden"
                    >
                      <Box
                        h="100%"
                        bg="accent.solid"
                        w={`${Math.round((subtaskDoneCount / detail.subtasks.length) * 100)}%`}
                        transition="width 150ms"
                      />
                    </Box>
                  ) : null}
                </Flex>

                {detail.subtasks.length > 0 ? (
                  <VStack
                    align="stretch"
                    bg="bg.input"
                    border="1px solid"
                    borderColor="border.subtle"
                    borderRadius="md"
                    gap="0"
                    mb="8px"
                  >
                    {detail.subtasks.map((sub, idx, arr) => {
                      const isDone = sub.status === 'done';
                      return (
                        <Flex
                          key={sub.id}
                          px="10px"
                          py="7px"
                          align="center"
                          justify="space-between"
                          gap="8px"
                          borderBottom={idx < arr.length - 1 ? '1px solid' : 'none'}
                          borderColor="border.subtle"
                          _hover={{ bg: 'bg.surface.hover' }}
                        >
                          <HStack gap="8px" minW="0" flex="1">
                            <Button
                              size="xs"
                              variant="outline"
                              w="18px"
                              minW="18px"
                              h="18px"
                              p="0"
                              borderRadius="xs"
                              bg={isDone ? 'accent.solid' : 'transparent'}
                              borderColor={isDone ? 'accent.solid' : 'border.default'}
                              color="#FFFFFF"
                              title={isDone ? 'Mark todo' : 'Mark done'}
                              onClick={() =>
                                void updateTask({
                                  organizationId,
                                  taskRef: sub.key,
                                  status: isDone ? 'todo' : 'done',
                                })
                              }
                            >
                              {isDone ? <Check size={11} weight="bold" /> : null}
                            </Button>
                            <HStack
                              gap="7px"
                              minW="0"
                              flex="1"
                              cursor="pointer"
                              onClick={() => onOpenTask(sub.key)}
                            >
                              <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                                {sub.key}
                              </Text>
                              <Text
                                fontSize="12.5px"
                                fontWeight="500"
                                color={isDone ? 'fg.muted' : 'fg.default'}
                                textDecoration={isDone ? 'line-through' : 'none'}
                                truncate
                              >
                                {sub.title}
                              </Text>
                            </HStack>
                          </HStack>
                          <HStack gap="6px" flexShrink={0}>
                            <StatusIcon status={sub.status} size={12} />
                            <PriorityIcon priority={sub.priority} size={12} />
                          </HStack>
                        </Flex>
                      );
                    })}
                  </VStack>
                ) : null}

                <form onSubmit={(e) => void handleAddSubtask(e)}>
                  <HStack gap="6px">
                    <Input
                      h="30px"
                      fontSize="12.5px"
                      placeholder="+ Add a subtask and press Enter…"
                      value={subtaskTitle}
                      onChange={(e) => setSubtaskTitle(e.target.value)}
                      disabled={addingSubtask}
                    />
                    <Button
                      type="submit"
                      size="xs"
                      variant="outline"
                      h="30px"
                      disabled={addingSubtask || !subtaskTitle.trim()}
                    >
                      <Plus size={12} />
                      Add
                    </Button>
                  </HStack>
                </form>
              </Box>

              {/* Linked Spec Documents Strip */}
              <Box mb="24px">
                <Flex justify="space-between" align="center" mb="8px">
                  <Text fontSize="12px" fontWeight="600" color="fg.secondary">
                    Linked Specs &amp; Docs ({detail.linkedDocuments.length})
                  </Text>
                  {projectDocs && projectDocs.length > 0 ? (
                    <select
                      value=""
                      onChange={(e) => {
                        if (!e.target.value) return;
                        void linkDoc({
                          organizationId,
                          action: 'add',
                          taskRef: detail.task.key,
                          documentId: e.target.value as Id<'documents'>,
                        });
                      }}
                      style={{ ...nativeSelectStyle, width: '190px', height: '26px', fontSize: '11.5px' }}
                    >
                      <option value="">+ Link spec doc…</option>
                      {projectDocs
                        .filter((d) => !detail.linkedDocuments.some((ld) => ld.id === d.id))
                        .map((d) => (
                          <option key={d.id} value={d.id}>
                            {d.title} (v{d.currentVersion})
                          </option>
                        ))}
                    </select>
                  ) : null}
                </Flex>

                {detail.linkedDocuments.length === 0 ? (
                  <Box
                    p="10px"
                    borderRadius="md"
                    border="1px dashed"
                    borderColor="border.default"
                  >
                    <Text fontSize="12px" color="fg.muted">
                      Link a technical spec or requirement doc so MCP agents receive it automatically
                      via{' '}
                      <Text as="span" fontFamily="mono" color="fg.secondary">
                        get_task_context
                      </Text>
                      .
                    </Text>
                  </Box>
                ) : (
                  <VStack
                    align="stretch"
                    bg="bg.input"
                    border="1px solid"
                    borderColor="border.subtle"
                    borderRadius="md"
                    gap="0"
                  >
                    {detail.linkedDocuments.map((doc, idx, arr) => (
                      <Flex
                        key={doc.id}
                        px="10px"
                        py="8px"
                        align="center"
                        justify="space-between"
                        gap="8px"
                        borderBottom={idx < arr.length - 1 ? '1px solid' : 'none'}
                        borderColor="border.subtle"
                      >
                        <HStack
                          gap="8px"
                          minW="0"
                          cursor={onOpenDocument ? 'pointer' : 'default'}
                          onClick={() => {
                            if (onOpenDocument) {
                              onOpenDocument(detail.task.projectId, doc.id);
                              onClose();
                            }
                          }}
                        >
                          <FileText size={14} />
                          <Text fontSize="12.5px" fontWeight="500" truncate>
                            {doc.title}
                          </Text>
                          <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                            v{doc.currentVersion}
                          </Text>
                        </HStack>
                        <Button
                          size="xs"
                          variant="ghost"
                          px="5px"
                          h="22px"
                          onClick={() =>
                            void linkDoc({
                              organizationId,
                              action: 'remove',
                              taskRef: detail.task.key,
                              documentId: doc.id,
                            })
                          }
                        >
                          <LinkBreak size={12} />
                        </Button>
                      </Flex>
                    ))}
                  </VStack>
                )}
              </Box>

              {/* Linked GitHub Development Strip */}
              <Box mb="24px">
                <Text fontSize="12px" fontWeight="600" color="fg.secondary" mb="8px">
                  GitHub Development
                </Text>
                {detail.linkedPullRequests.length === 0 && detail.linkedCommits.length === 0 ? (
                  <Box
                    p="10px"
                    borderRadius="md"
                    border="1px dashed"
                    borderColor="border.default"
                  >
                    <Text fontSize="12px" color="fg.muted">
                      Include{' '}
                      <Text as="span" fontFamily="mono" color="fg.secondary">
                        {detail.task.key}
                      </Text>{' '}
                      in a branch name, commit, or PR title to auto-link.
                    </Text>
                  </Box>
                ) : (
                  <VStack
                    align="stretch"
                    bg="bg.input"
                    border="1px solid"
                    borderColor="border.subtle"
                    borderRadius="md"
                    gap="0"
                  >
                    {detail.linkedPullRequests.map((pr) => (
                      <Flex
                        key={pr.id}
                        px="10px"
                        py="7px"
                        align="center"
                        justify="space-between"
                        borderBottom="1px solid"
                        borderColor="border.subtle"
                      >
                        <HStack gap="8px" minW="0">
                          <GitHubPrIcon state={pr.state} />
                          <Text fontFamily="mono" fontSize="11.5px" color="fg.muted">
                            #{pr.number}
                          </Text>
                          <a
                            href={pr.htmlUrl}
                            target="_blank"
                            rel="noreferrer"
                            style={{
                              color: 'var(--chakra-colors-fg-default)',
                              fontWeight: 500,
                              fontSize: '12.5px',
                            }}
                          >
                            {pr.title}
                          </a>
                        </HStack>
                        <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                          {pr.state}
                        </Text>
                      </Flex>
                    ))}
                    {detail.linkedCommits.map((c) => (
                      <Flex
                        key={c.id}
                        px="10px"
                        py="7px"
                        align="center"
                        justify="space-between"
                        borderBottom="1px solid"
                        borderColor="border.subtle"
                      >
                        <HStack gap="8px" minW="0">
                          <GitHubCommitIcon />
                          <Text fontFamily="mono" fontSize="11.5px" color="fg.muted">
                            {c.sha.slice(0, 7)}
                          </Text>
                          <Text fontSize="12px" truncate>
                            {c.message.split('\n')[0]}
                          </Text>
                        </HStack>
                        <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                          {c.branch}
                        </Text>
                      </Flex>
                    ))}
                  </VStack>
                )}
              </Box>

              {/* Comments & Agent Handoff Thread */}
              <Box mb="24px">
                <HStack gap="6px" mb="10px">
                  <ChatCircle size={14} />
                  <Text fontSize="12px" fontWeight="600" color="fg.secondary">
                    Comments &amp; Agent Handoffs ({detail.comments.length})
                  </Text>
                </HStack>

                {detail.comments.length > 0 ? (
                  <VStack align="stretch" gap="10px" mb="12px">
                    {detail.comments.map((c) => (
                      <Box
                        key={c.id}
                        p="12px"
                        borderRadius="md"
                        bg={c.actorType === 'agent' ? 'agent.subtle' : 'bg.input'}
                        border="1px solid"
                        borderColor={c.actorType === 'agent' ? 'agent.border' : 'border.subtle'}
                      >
                        <Flex justify="space-between" align="center" mb="6px">
                          <HStack gap="8px">
                            <ActorBadge
                              actorType={c.actorType}
                              label={
                                c.actorType === 'agent'
                                  ? c.mcpTokenName ?? undefined
                                  : c.author?.displayName ?? 'Member'
                              }
                            />
                            <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                              {formatRelativeTime(c.createdAt)}
                            </Text>
                          </HStack>
                          {canDelete ? (
                            <Button
                              size="xs"
                              variant="ghost"
                              px="5px"
                              h="22px"
                              color="fg.muted"
                              _hover={{ color: 'danger.fg', bg: 'danger.bg' }}
                              onClick={() =>
                                void deleteComment({ organizationId, commentId: c.id })
                              }
                            >
                              <Trash size={12} />
                            </Button>
                          ) : null}
                        </Flex>
                        <Box fontSize="13px">
                          <MarkdownRenderer content={c.body} />
                        </Box>
                      </Box>
                    ))}
                  </VStack>
                ) : null}

                <form onSubmit={(e) => void handleAddComment(e)}>
                  <Box
                    border="1px solid"
                    borderColor="border.default"
                    borderRadius="md"
                    bg="bg.input"
                    p="8px"
                  >
                    <Textarea
                      bg="transparent"
                      border="none"
                      p="2px"
                      rows={3}
                      fontSize="13px"
                      placeholder="Add a comment or handoff note (Markdown supported · Ctrl+Enter to post)…"
                      value={commentBody}
                      onChange={(e) => setCommentBody(e.target.value)}
                      onKeyDown={(e) => {
                        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                          e.preventDefault();
                          void handleAddComment();
                        }
                      }}
                      _focusVisible={{ outline: 'none' }}
                    />
                    <Flex justify="space-between" align="center" pt="6px">
                      <Text fontFamily="mono" fontSize="10.5px" color="fg.muted">
                        MCP tool: add_task_comment
                      </Text>
                      <Button
                        type="submit"
                        size="xs"
                        bg="accent.solid"
                        color="#FFFFFF"
                        _hover={{ bg: 'accent.hover' }}
                        disabled={commentSubmitting || !commentBody.trim()}
                      >
                        <PaperPlaneRight size={12} />
                        {commentSubmitting ? 'Posting…' : 'Comment'}
                      </Button>
                    </Flex>
                  </Box>
                  {commentError ? (
                    <Text fontSize="11.5px" color="danger.fg" mt="4px">
                      {commentError}
                    </Text>
                  ) : null}
                </form>
              </Box>

              {/* Task Activity Timeline */}
              <Box>
                <Text fontSize="12px" fontWeight="600" color="fg.secondary" mb="8px">
                  Activity
                </Text>
                <VStack align="stretch" gap="6px">
                  {detail.recentActivity.map((ev) => (
                    <Flex key={ev.id} align="center" justify="space-between" fontSize="12px">
                      <HStack gap="8px">
                        <ActorBadge actorType={ev.actorType} />
                        <Text fontFamily="mono" fontSize="11.5px" color="fg.secondary">
                          {ev.action}
                        </Text>
                      </HStack>
                      <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                        {formatRelativeTime(ev.createdAt)}
                      </Text>
                    </Flex>
                  ))}
                </VStack>
              </Box>
            </Box>

            {/* Right Metadata Rail */}
            <VStack
              w={{ base: '100%', md: '280px' }}
              p="18px"
              align="stretch"
              gap="16px"
              borderLeft={{ base: 'none', md: '1px solid' }}
              borderTop={{ base: '1px solid', md: 'none' }}
              borderColor="border.subtle"
              bg="bg.sidebar"
              overflowY="auto"
            >
              <Box>
                <Text fontSize="11px" fontWeight="500" color="fg.muted" mb="5px">
                  STATUS
                </Text>
                <HStack gap="6px">
                  <StatusIcon status={detail.task.status} />
                  <select
                    value={detail.task.status}
                    onChange={(e) =>
                      updateTask({
                        organizationId,
                        taskRef: detail.task.key,
                        status: e.target.value as TaskStatus,
                      })
                    }
                    style={{ ...nativeSelectStyle, flex: 1, height: '28px', fontSize: '12px' }}
                  >
                    {detail.task.status === 'draft' ? <option value="draft">Draft</option> : null}
                    <option value="backlog">Backlog</option>
                    <option value="todo">Todo</option>
                    <option value="in_progress">In Progress</option>
                    <option value="in_review">In Review</option>
                    <option value="done">Done</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </HStack>
              </Box>

              <Box>
                <Text fontSize="11px" fontWeight="500" color="fg.muted" mb="5px">
                  PRIORITY
                </Text>
                <HStack gap="6px">
                  <PriorityIcon priority={detail.task.priority} />
                  <select
                    value={detail.task.priority}
                    onChange={(e) =>
                      updateTask({
                        organizationId,
                        taskRef: detail.task.key,
                        priority: e.target.value as TaskPriority,
                      })
                    }
                    style={{ ...nativeSelectStyle, flex: 1, height: '28px', fontSize: '12px' }}
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </HStack>
              </Box>

              <Box>
                <Text fontSize="11px" fontWeight="500" color="fg.muted" mb="5px">
                  TYPE
                </Text>
                <select
                  value={detail.task.taskType ?? 'feature'}
                  onChange={(e) =>
                    updateTask({
                      organizationId,
                      taskRef: detail.task.key,
                      taskType: e.target.value as TaskType,
                    })
                  }
                  style={{ ...nativeSelectStyle, height: '28px', fontSize: '12px' }}
                >
                  <option value="feature">Feature</option>
                  <option value="bug">Bug</option>
                  <option value="chore">Chore</option>
                  <option value="security">Security</option>
                </select>
              </Box>

              <Box>
                <Text fontSize="11px" fontWeight="500" color="fg.muted" mb="5px">
                  ASSIGNEE
                </Text>
                <select
                  value={detail.task.assignee?.id ?? ''}
                  onChange={(e) =>
                    updateTask({
                      organizationId,
                      taskRef: detail.task.key,
                      assigneeId: e.target.value ? (e.target.value as Id<'profiles'>) : null,
                    })
                  }
                  style={{ ...nativeSelectStyle, height: '28px', fontSize: '12px' }}
                >
                  <option value="">Unassigned</option>
                  {members?.map((m) => (
                    <option key={m.profileId} value={m.profileId}>
                      {m.displayName}
                    </option>
                  ))}
                </select>
              </Box>

              <Box>
                <Text fontSize="11px" fontWeight="500" color="fg.muted" mb="5px">
                  DUE DATE
                </Text>
                <Input
                  type="date"
                  h="28px"
                  fontSize="12px"
                  value={detail.task.dueDate ?? ''}
                  onChange={(e) =>
                    updateTask({
                      organizationId,
                      taskRef: detail.task.key,
                      dueDate: e.target.value || null,
                    })
                  }
                />
              </Box>

              <Box>
                <Text fontSize="11px" fontWeight="500" color="fg.muted" mb="5px">
                  CYCLE (SPRINT)
                </Text>
                <select
                  value={detail.task.cycle?.id ?? ''}
                  onChange={(e) =>
                    updateTask({
                      organizationId,
                      taskRef: detail.task.key,
                      cycleId: e.target.value ? (e.target.value as Id<'cycles'>) : null,
                    })
                  }
                  style={{ ...nativeSelectStyle, height: '28px', fontSize: '12px' }}
                >
                  <option value="">No cycle</option>
                  {(projectCycles ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.status})
                    </option>
                  ))}
                </select>
              </Box>

              <Box>
                <Text fontSize="11px" fontWeight="500" color="fg.muted" mb="5px">
                  MILESTONE
                </Text>
                <select
                  value={detail.task.milestone?.id ?? ''}
                  onChange={(e) =>
                    updateTask({
                      organizationId,
                      taskRef: detail.task.key,
                      milestoneId: e.target.value ? (e.target.value as Id<'milestones'>) : null,
                    })
                  }
                  style={{ ...nativeSelectStyle, height: '28px', fontSize: '12px' }}
                >
                  <option value="">No milestone</option>
                  {(projectMilestones ?? []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} {m.targetDate ? `(${m.targetDate})` : ''}
                    </option>
                  ))}
                </select>
              </Box>

              {/* Labels Section */}
              <Box pt="8px" borderTop="1px solid" borderColor="border.subtle">
                <HStack gap="5px" mb="6px">
                  <Tag size={12} />
                  <Text fontSize="11px" fontWeight="500" color="fg.muted">
                    LABELS ({detail.labels.length})
                  </Text>
                </HStack>

                {detail.labels.length > 0 ? (
                  <Flex wrap="wrap" gap="5px" mb="8px">
                    {detail.labels.map((label) => (
                      <HStack
                        key={label.id}
                        px="7px"
                        h="22px"
                        gap="5px"
                        borderRadius="full"
                        bg="bg.surface"
                        border="1px solid"
                        borderColor="border.default"
                      >
                        <Box
                          w="7px"
                          h="7px"
                          borderRadius="full"
                          style={{ backgroundColor: label.color }}
                        />
                        <Text fontSize="11.5px" fontWeight="500" color="fg.default">
                          {label.name}
                        </Text>
                        {canWrite ? (
                          <chakra.button
                            type="button"
                            cursor="pointer"
                            bg="transparent"
                            border="none"
                            p="0"
                            display="inline-flex"
                            alignItems="center"
                            color="fg.muted"
                            _hover={{ color: 'fg.default' }}
                            onClick={() =>
                              void toggleLabel({
                                organizationId,
                                taskRef: detail.task.key,
                                labelId: label.id,
                                action: 'remove',
                              }).catch((err) =>
                                toast.error('Label update failed', formatConvexError(err, 'Error')),
                              )
                            }
                          >
                            <X size={10} />
                          </chakra.button>
                        ) : null}
                      </HStack>
                    ))}
                  </Flex>
                ) : null}

                {/* Attach existing workspace label */}
                {workspaceLabels &&
                workspaceLabels.some((wl) => !detail.labels.some((dl) => dl.id === wl.id)) ? (
                  <select
                    value=""
                    onChange={(e) => {
                      if (!e.target.value) return;
                      void toggleLabel({
                        organizationId,
                        taskRef: detail.task.key,
                        labelId: e.target.value as Id<'labels'>,
                        action: 'add',
                      });
                    }}
                    style={{ ...nativeSelectStyle, height: '26px', fontSize: '11.5px', marginBottom: '6px' }}
                  >
                    <option value="">+ Attach label…</option>
                    {workspaceLabels
                      .filter((wl) => !detail.labels.some((dl) => dl.id === wl.id))
                      .map((wl) => (
                        <option key={wl.id} value={wl.id}>
                          {wl.name}
                        </option>
                      ))}
                  </select>
                ) : null}

                {/* Quick-create new label */}
                <form onSubmit={(e) => void handleQuickCreateLabel(e)}>
                  <HStack gap="4px" mb="6px">
                    <Input
                      h="26px"
                      fontSize="11.5px"
                      placeholder="New label…"
                      value={newLabelName}
                      onChange={(e) => setNewLabelName(e.target.value)}
                      disabled={creatingLabel}
                    />
                    <Button
                      type="submit"
                      size="xs"
                      variant="outline"
                      h="26px"
                      disabled={creatingLabel || !newLabelName.trim()}
                    >
                      <Plus size={12} />
                    </Button>
                  </HStack>
                  {newLabelName.trim().length > 0 ? (
                    <HStack gap="5px" mb="6px">
                      {LABEL_COLOR_PALETTE.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          aria-label={`Select label color ${hex}`}
                          onClick={() => setNewLabelColor(hex)}
                          style={{
                            width: '14px',
                            height: '14px',
                            borderRadius: '9999px',
                            backgroundColor: hex,
                            border: 'none',
                            padding: 0,
                            cursor: 'pointer',
                            outline:
                              newLabelColor === hex
                                ? '2px solid var(--chakra-colors-fg-default)'
                                : 'none',
                            outlineOffset: '1px',
                          }}
                        />
                      ))}
                    </HStack>
                  ) : null}
                </form>

                {/* Starter label suggestions when workspace has none */}
                {workspaceLabels && workspaceLabels.length === 0 ? (
                  <Flex wrap="wrap" gap="4px">
                    {STARTER_LABELS.map((st) => (
                      <Button
                        key={st.name}
                        size="xs"
                        variant="ghost"
                        h="22px"
                        px="6px"
                        fontSize="11px"
                        color="fg.muted"
                        onClick={() => void handleSeedStarterLabel(st)}
                      >
                        <Box
                          w="6px"
                          h="6px"
                          borderRadius="full"
                          style={{ backgroundColor: st.color }}
                        />
                        +{st.name}
                      </Button>
                    ))}
                  </Flex>
                ) : null}
              </Box>

              {/* Dependencies */}
              <Box pt="8px" borderTop="1px solid" borderColor="border.subtle">
                <Text fontSize="11px" fontWeight="500" color="fg.muted" mb="6px">
                  BLOCKED BY ({detail.blockedBy.length})
                </Text>
                <VStack align="stretch" gap="4px" mb="8px">
                  {detail.blockedBy.map((b) => (
                    <Flex
                      key={b.id}
                      px="6px"
                      h="26px"
                      borderRadius="sm"
                      bg="bg.surface"
                      border="1px solid"
                      borderColor="border.subtle"
                      align="center"
                      justify="space-between"
                    >
                      <HStack
                        gap="6px"
                        cursor="pointer"
                        onClick={() => onOpenTask(b.key)}
                      >
                        <StatusIcon status={b.status} size={12} />
                        <Text fontFamily="mono" fontSize="11px">
                          {b.key}
                        </Text>
                      </HStack>
                      <Button
                        size="xs"
                        variant="ghost"
                        px="4px"
                        h="20px"
                        color="fg.muted"
                        onClick={() =>
                          removeDep({
                            organizationId,
                            taskRef: detail.task.key,
                            dependsOnTaskRef: b.key,
                          })
                        }
                      >
                        <LinkBreak size={12} />
                      </Button>
                    </Flex>
                  ))}
                </VStack>

                <HStack gap="4px">
                  <Input
                    h="26px"
                    fontSize="11.5px"
                    fontFamily="mono"
                    placeholder="Add blocker (PO-1)"
                    value={depInput}
                    onChange={(e) => setDepInput(e.target.value.toUpperCase())}
                  />
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={async () => {
                      if (!depInput.trim()) return;
                      setDepError(null);
                      try {
                        await addDep({
                          organizationId,
                          taskRef: detail.task.key,
                          dependsOnTaskRef: depInput.trim(),
                        });
                        setDepInput('');
                      } catch (err) {
                        setDepError(formatConvexError(err, 'Cannot add dependency.'));
                      }
                    }}
                  >
                    <Plus size={12} />
                  </Button>
                </HStack>
                {depError ? (
                  <Text fontSize="11px" color="danger.fg" mt="4px">
                    {depError}
                  </Text>
                ) : null}

                {detail.blocks.length > 0 ? (
                  <Box mt="12px">
                    <Text fontSize="11px" fontWeight="500" color="fg.muted" mb="6px">
                      BLOCKS ({detail.blocks.length})
                    </Text>
                    <VStack align="stretch" gap="4px">
                      {detail.blocks.map((b) => (
                        <HStack
                          key={b.id}
                          px="6px"
                          h="26px"
                          borderRadius="sm"
                          bg="bg.surface"
                          border="1px solid"
                          borderColor="border.subtle"
                          cursor="pointer"
                          onClick={() => onOpenTask(b.key)}
                        >
                          <StatusIcon status={b.status} size={12} />
                          <Text fontFamily="mono" fontSize="11px">
                            {b.key}
                          </Text>
                          <Text fontSize="11.5px" color="fg.secondary" truncate>
                            {b.title}
                          </Text>
                        </HStack>
                      ))}
                    </VStack>
                  </Box>
                ) : null}
              </Box>
            </VStack>
          </Flex>
        )}
      </Flex>

      <ConfirmDialog
        open={confirmDeleteOpen && Boolean(detail)}
        title={`Delete ${detail?.task.key ?? 'task'}?`}
        description={`This permanently removes “${detail?.task.title ?? ''}”, its comments, dependencies, and links.`}
        confirmLabel="Delete Task"
        tone="danger"
        busy={deletingTask}
        onCancel={() => setConfirmDeleteOpen(false)}
        onConfirm={async () => {
          if (!detail) return;
          setDeletingTask(true);
          try {
            await removeTask({ organizationId, taskRef: detail.task.key });
            toast.success(`Deleted ${detail.task.key}`);
            setConfirmDeleteOpen(false);
            onClose();
          } catch (err) {
            toast.error('Delete failed', formatConvexError(err, 'Could not delete task.'));
          } finally {
            setDeletingTask(false);
          }
        }}
      />
    </Flex>
  );
}
