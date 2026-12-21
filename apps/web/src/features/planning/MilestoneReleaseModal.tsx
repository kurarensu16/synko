import { Box, Button, Flex, HStack, Text, VStack } from '@chakra-ui/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import {
  Check,
  CheckCircle,
  Copy,
  FileText,
  ShieldCheck,
  ShieldWarning,
  Warning,
  X,
} from '@phosphor-icons/react';
import { useMutation, useQuery } from 'convex/react';
import { useEffect, useState } from 'react';
import { MarkdownRenderer } from '../../components/MarkdownRenderer';
import { formatConvexError } from '../../lib/format';

interface MilestoneReleaseModalProps {
  organizationId: Id<'organizations'>;
  milestoneId: Id<'milestones'> | null;
  onClose: () => void;
  onOpenTask?: (taskKey: string) => void;
  onOpenDocument?: (docId: Id<'documents'>) => void;
}

const READINESS_META = {
  ready: {
    label: 'Ready to Ship',
    bg: 'success.bg',
    border: 'success.border',
    fg: 'success.fg',
    icon: CheckCircle,
  },
  warnings: {
    label: 'Warnings',
    bg: 'warning.bg',
    border: 'warning.border',
    fg: 'warning.fg',
    icon: Warning,
  },
  blocked: {
    label: 'Blocked (Security)',
    bg: 'danger.bg',
    border: 'danger.border',
    fg: 'danger.fg',
    icon: ShieldWarning,
  },
} as const;

export function MilestoneReleaseModal({
  organizationId,
  milestoneId,
  onClose,
  onOpenTask,
  onOpenDocument,
}: MilestoneReleaseModalProps) {
  const readiness = useQuery(
    api.api.projects.getMilestoneReleaseReadiness,
    milestoneId ? { organizationId, milestoneId } : 'skip',
  );
  const publishChangelog = useMutation(api.api.projects.publishMilestoneChangelog);

  const [copied, setCopied] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishError, setPublishError] = useState<string | null>(null);
  const [publishedDocId, setPublishedDocId] = useState<Id<'documents'> | null>(null);

  useEffect(() => {
    if (!milestoneId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [milestoneId, onClose]);

  if (!milestoneId) return null;

  const statusMeta = readiness ? READINESS_META[readiness.readinessStatus] : null;
  const StatusIconComp = statusMeta?.icon ?? ShieldCheck;

  const handleCopy = async () => {
    if (!readiness) return;
    try {
      await navigator.clipboard.writeText(readiness.changelogMarkdown);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handlePublishDoc = async () => {
    if (!milestoneId || publishing) return;
    setPublishError(null);
    setPublishing(true);
    try {
      const res = await publishChangelog({ organizationId, milestoneId });
      setPublishedDocId(res.documentId);
    } catch (err) {
      setPublishError(formatConvexError(err, 'Failed to save release changelog document.'));
    } finally {
      setPublishing(false);
    }
  };

  return (
    <Flex
      position="fixed"
      inset="0"
      zIndex="90"
      bg="rgba(0, 0, 0, 0.60)"
      align="flex-start"
      justify="center"
      pt={{ base: '20px', md: '6vh' }}
      pb="20px"
      px="16px"
      onClick={onClose}
    >
      <Box
        w="100%"
        maxW="720px"
        maxH="86vh"
        display="flex"
        flexDirection="column"
        bg="bg.surface"
        border="1px solid"
        borderColor="border.default"
        borderRadius="lg"
        boxShadow="popover"
        overflow="hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <Flex
          px="18px"
          h="48px"
          align="center"
          justify="space-between"
          borderBottom="1px solid"
          borderColor="border.subtle"
          flexShrink={0}
        >
          <HStack gap="8px" minW="0">
            <ShieldCheck size={16} color="var(--chakra-colors-accent-solid)" />
            <Text fontSize="14px" fontWeight="600" truncate>
              Release Readiness {readiness ? `— ${readiness.milestone.name}` : ''}
            </Text>
            {statusMeta ? (
              <HStack
                gap="4px"
                px="7px"
                py="1px"
                borderRadius="full"
                bg={statusMeta.bg}
                border="1px solid"
                borderColor={statusMeta.border}
                color={statusMeta.fg}
                fontFamily="mono"
                fontSize="10.5px"
                fontWeight="600"
                flexShrink={0}
              >
                <StatusIconComp size={11} />
                <Text>{statusMeta.label}</Text>
              </HStack>
            ) : null}
          </HStack>

          <Button size="xs" variant="ghost" color="fg.muted" px="6px" onClick={onClose}>
            <X size={15} />
          </Button>
        </Flex>

        {/* Body */}
        {!readiness ? (
          <Box p="24px">
            <Text fontSize="13px" color="fg.muted">
              Evaluating release readiness and generating changelog…
            </Text>
          </Box>
        ) : (
          <VStack align="stretch" p="18px" gap="16px" overflowY="auto" flex="1">
            {/* Summary Strip */}
            <Flex
              gap="12px"
              p="12px"
              borderRadius="md"
              bg="bg.canvas"
              border="1px solid"
              borderColor="border.subtle"
              wrap="wrap"
              justify="space-between"
              align="center"
            >
              <HStack gap="16px" wrap="wrap" fontFamily="mono" fontSize="12px">
                <Text color="fg.default" fontWeight="600">
                  {readiness.summary.doneTasks}/{readiness.summary.totalTasks} tasks done (
                  {readiness.summary.completionPct}%)
                </Text>
                <Text
                  color={
                    readiness.checks.openSecurityTasks.length > 0 ||
                    readiness.checks.incompleteSecurityChecks.length > 0
                      ? 'danger.fg'
                      : 'success.fg'
                  }
                >
                  {readiness.checks.openSecurityTasks.length} open security ·{' '}
                  {readiness.checks.incompleteSecurityChecks.length} incomplete SSDLC
                </Text>
                <Text
                  color={readiness.checks.openBugTasks.length > 0 ? 'warning.fg' : 'fg.muted'}
                >
                  {readiness.checks.openBugTasks.length} open bugs
                </Text>
                <Text
                  color={
                    readiness.checks.unapprovedLinkedDocs.length > 0 ? 'warning.fg' : 'fg.muted'
                  }
                >
                  {readiness.checks.unapprovedLinkedDocs.length} unapproved specs
                </Text>
              </HStack>
            </Flex>

            {/* Gate Findings */}
            {(readiness.checks.openSecurityTasks.length > 0 ||
              readiness.checks.incompleteSecurityChecks.length > 0 ||
              readiness.checks.openBugTasks.length > 0 ||
              readiness.checks.unapprovedLinkedDocs.length > 0) && (
              <VStack align="stretch" gap="8px">
                <Text
                  fontFamily="mono"
                  fontSize="10.5px"
                  fontWeight="600"
                  color="fg.muted"
                  textTransform="uppercase"
                >
                  SDLC & SSDLC Gate Findings
                </Text>

                {readiness.checks.openSecurityTasks.map((t) => (
                  <Flex
                    key={t.id}
                    px="10px"
                    py="7px"
                    borderRadius="sm"
                    bg="danger.bg"
                    border="1px solid"
                    borderColor="danger.border"
                    justify="space-between"
                    align="center"
                    gap="8px"
                    cursor={onOpenTask ? 'pointer' : 'default'}
                    onClick={() => {
                      if (onOpenTask) {
                        onClose();
                        onOpenTask(t.key);
                      }
                    }}
                  >
                    <HStack gap="7px" minW="0">
                      <Text fontFamily="mono" fontSize="11px" fontWeight="600" color="danger.fg">
                        OPEN SEC · {t.key}
                      </Text>
                      <Text fontSize="12.5px" color="fg.default" truncate>
                        {t.title}
                      </Text>
                    </HStack>
                    <Text fontFamily="mono" fontSize="10.5px" color="fg.muted" flexShrink={0}>
                      {t.status}
                    </Text>
                  </Flex>
                ))}

                {readiness.checks.incompleteSecurityChecks.map((item) => (
                  <Flex
                    key={item.taskId}
                    px="10px"
                    py="7px"
                    borderRadius="sm"
                    bg="danger.bg"
                    border="1px solid"
                    borderColor="danger.border"
                    justify="space-between"
                    align="center"
                    gap="8px"
                    cursor={onOpenTask ? 'pointer' : 'default'}
                    onClick={() => {
                      if (onOpenTask) {
                        onClose();
                        onOpenTask(item.key);
                      }
                    }}
                  >
                    <HStack gap="7px" minW="0">
                      <Text fontFamily="mono" fontSize="11px" fontWeight="600" color="danger.fg">
                        SSDLC CHECK · {item.key}
                      </Text>
                      <Text fontSize="12.5px" color="fg.default" truncate>
                        {item.title}
                      </Text>
                    </HStack>
                    <Text fontFamily="mono" fontSize="10.5px" color="danger.fg" flexShrink={0}>
                      {item.remainingCount}/{item.totalCount} unchecked
                    </Text>
                  </Flex>
                ))}

                {readiness.checks.openBugTasks.map((t) => (
                  <Flex
                    key={t.id}
                    px="10px"
                    py="7px"
                    borderRadius="sm"
                    bg="warning.bg"
                    border="1px solid"
                    borderColor="warning.border"
                    justify="space-between"
                    align="center"
                    gap="8px"
                    cursor={onOpenTask ? 'pointer' : 'default'}
                    onClick={() => {
                      if (onOpenTask) {
                        onClose();
                        onOpenTask(t.key);
                      }
                    }}
                  >
                    <HStack gap="7px" minW="0">
                      <Text fontFamily="mono" fontSize="11px" fontWeight="600" color="warning.fg">
                        OPEN BUG · {t.key}
                      </Text>
                      <Text fontSize="12.5px" color="fg.default" truncate>
                        {t.title}
                      </Text>
                    </HStack>
                    <Text fontFamily="mono" fontSize="10.5px" color="fg.muted" flexShrink={0}>
                      {t.status}
                    </Text>
                  </Flex>
                ))}

                {readiness.checks.unapprovedLinkedDocs.map((d) => (
                  <Flex
                    key={d.id}
                    px="10px"
                    py="7px"
                    borderRadius="sm"
                    bg="warning.bg"
                    border="1px solid"
                    borderColor="warning.border"
                    justify="space-between"
                    align="center"
                    gap="8px"
                    cursor={onOpenDocument ? 'pointer' : 'default'}
                    onClick={() => {
                      if (onOpenDocument) {
                        onClose();
                        onOpenDocument(d.id);
                      }
                    }}
                  >
                    <HStack gap="7px" minW="0">
                      <FileText size={13} color="var(--chakra-colors-warning-fg)" />
                      <Text fontFamily="mono" fontSize="11px" fontWeight="600" color="warning.fg">
                        UNAPPROVED SPEC
                      </Text>
                      <Text fontSize="12.5px" color="fg.default" truncate>
                        {d.title}
                      </Text>
                    </HStack>
                    <Text fontFamily="mono" fontSize="10.5px" color="warning.fg" flexShrink={0}>
                      {d.approvalStatus}
                    </Text>
                  </Flex>
                ))}
              </VStack>
            )}

            {/* Auto-Generated Changelog Preview */}
            <Box>
              <Flex justify="space-between" align="center" mb="6px">
                <Text
                  fontFamily="mono"
                  fontSize="10.5px"
                  fontWeight="600"
                  color="fg.muted"
                  textTransform="uppercase"
                >
                  Auto-Generated Release Notes
                </Text>
                <Button size="xs" h="24px" variant="outline" onClick={() => void handleCopy()}>
                  {copied ? <Check size={12} /> : <Copy size={12} />}
                  {copied ? 'Copied Markdown' : 'Copy Markdown'}
                </Button>
              </Flex>
              <Box
                p="14px"
                borderRadius="md"
                bg="bg.input"
                border="1px solid"
                borderColor="border.subtle"
                fontSize="13px"
                maxH="300px"
                overflowY="auto"
              >
                <MarkdownRenderer content={readiness.changelogMarkdown} />
              </Box>
            </Box>

            {publishError ? (
              <Text fontSize="12px" color="danger.fg">
                {publishError}
              </Text>
            ) : null}

            {publishedDocId ? (
              <Flex
                px="12px"
                py="8px"
                borderRadius="md"
                bg="success.bg"
                border="1px solid"
                borderColor="success.border"
                justify="space-between"
                align="center"
              >
                <Text fontSize="12.5px" color="success.fg" fontWeight="500">
                  Saved release notes to Project Documents.
                </Text>
                {onOpenDocument ? (
                  <Button
                    size="xs"
                    h="24px"
                    variant="outline"
                    onClick={() => {
                      onClose();
                      onOpenDocument(publishedDocId);
                    }}
                  >
                    Open Doc
                  </Button>
                ) : null}
              </Flex>
            ) : null}
          </VStack>
        )}

        {/* Footer */}
        <Flex
          px="18px"
          h="50px"
          align="center"
          justify="flex-end"
          gap="8px"
          borderTop="1px solid"
          borderColor="border.subtle"
          flexShrink={0}
        >
          <Button size="xs" variant="ghost" onClick={onClose}>
            Close
          </Button>
          {readiness ? (
            <Button
              size="xs"
              bg="accent.solid"
              color="#FFFFFF"
              _hover={{ bg: 'accent.hover' }}
              disabled={publishing}
              onClick={() => void handlePublishDoc()}
            >
              <FileText size={13} />
              {publishing ? 'Saving…' : 'Save as Release Doc'}
            </Button>
          ) : null}
        </Flex>
      </Box>
    </Flex>
  );
}
