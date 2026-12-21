import { Box, Button, Flex, HStack, Text, Textarea, VStack } from '@chakra-ui/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { DownloadSimple, UploadSimple, X } from '@phosphor-icons/react';
import {
  SAMPLE_CSV_TEMPLATE,
  SAMPLE_JSON_TEMPLATE,
  SAMPLE_MARKDOWN_TEMPLATE,
  parseBulkTasks,
  type ImportFormat,
} from '@synko/shared';
import { useMutation } from 'convex/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PriorityIcon } from '../../components/icons/PriorityIcon';
import { StatusIcon } from '../../components/icons/StatusIcon';
import { formatConvexError } from '../../lib/format';

interface ImportTasksModalProps {
  open: boolean;
  organizationId: Id<'organizations'>;
  projectId: Id<'projects'>;
  initialInput?: string;
  initialFormat?: 'auto' | ImportFormat;
  onClose: () => void;
}

export function ImportTasksModal({
  open,
  organizationId,
  projectId,
  initialInput,
  initialFormat,
  onClose,
}: ImportTasksModalProps) {
  const bulkCreate = useMutation(api.api.tasks.bulkCreate);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [rawInput, setRawInput] = useState(initialInput ?? '');
  const [fileName, setFileName] = useState<string | undefined>(undefined);
  const [selectedFormat, setSelectedFormat] = useState<'auto' | ImportFormat>(
    initialFormat ?? 'auto',
  );
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (open && initialInput !== undefined) {
      setRawInput(initialInput);
      setSelectedFormat(initialFormat ?? 'markdown');
      setFileName(undefined);
      setSubmitError(null);
    }
  }, [open, initialInput, initialFormat]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const parsed = useMemo(() => {
    if (!rawInput.trim()) return null;
    return parseBulkTasks(
      rawInput,
      selectedFormat === 'auto' ? undefined : selectedFormat,
      fileName,
    );
  }, [rawInput, selectedFormat, fileName]);

  if (!open) return null;

  const handleFileRead = (file: File) => {
    setFileName(file.name);
    setSubmitError(null);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRawInput(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const handleDownloadCsvTemplate = () => {
    const blob = new Blob([SAMPLE_CSV_TEMPLATE], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'synko-tasks-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImport = async () => {
    if (!parsed || parsed.tasks.length === 0 || parsed.errors.length > 0) return;
    setSubmitError(null);
    setSubmitting(true);
    try {
      await bulkCreate({
        organizationId,
        projectId,
        sourceFormat: parsed.format,
        tasks: parsed.tasks.map((t) => ({
          ...(t.ref ? { ref: t.ref } : {}),
          ...(t.parentRef ? { parentRef: t.parentRef } : {}),
          ...(t.dependsOnRefs ? { dependsOnRefs: t.dependsOnRefs } : {}),
          title: t.title,
          description: t.description,
          status: t.status,
          priority: t.priority,
          ...(t.startDate ? { startDate: t.startDate } : {}),
          ...(t.dueDate ? { dueDate: t.dueDate } : {}),
          ...(t.idempotencyKey ? { idempotencyKey: t.idempotencyKey } : {}),
        })),
      });
      setRawInput('');
      setFileName(undefined);
      onClose();
    } catch (err) {
      setSubmitError(formatConvexError(err, 'Failed to import tasks.'));
    } finally {
      setSubmitting(false);
    }
  };

  const canImport = Boolean(parsed && parsed.tasks.length > 0 && parsed.errors.length === 0);

  return (
    <Flex
      position="fixed"
      inset="0"
      zIndex="90"
      bg="rgba(0, 0, 0, 0.65)"
      align="center"
      justify="center"
      p="20px"
      onClick={onClose}
    >
      <Flex
        w="100%"
        maxW="780px"
        maxH="88vh"
        bg="bg.surface"
        border="1px solid"
        borderColor="border.default"
        borderRadius="md"
        boxShadow="popover"
        direction="column"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <Flex
          h="52px"
          px="20px"
          align="center"
          justify="space-between"
          borderBottom="1px solid"
          borderColor="border.subtle"
          flexShrink={0}
        >
          <HStack gap="10px">
            <UploadSimple size={16} />
            <Text fontSize="15px" fontWeight="600">
              Import Tasks
            </Text>
            <Text fontFamily="mono" fontSize="11.5px" color="fg.muted">
              CSV · Markdown · JSON (max 100)
            </Text>
          </HStack>
          <Button size="xs" variant="ghost" onClick={onClose}>
            <X size={16} />
          </Button>
        </Flex>

        {/* Body */}
        <VStack align="stretch" p="20px" gap="14px" flex="1" overflowY="auto">
          {/* Format Selector + File Upload + Sample Templates */}
          <Flex justify="space-between" align="center" gap="10px" wrap="wrap">
            <HStack
              bg="bg.sidebar"
              border="1px solid"
              borderColor="border.subtle"
              borderRadius="md"
              p="2px"
              gap="2px"
            >
              {(
                [
                  { id: 'auto', label: 'Auto' },
                  { id: 'csv', label: 'CSV' },
                  { id: 'markdown', label: 'Markdown' },
                  { id: 'json', label: 'JSON' },
                ] as const
              ).map((fmt) => (
                <Button
                  key={fmt.id}
                  size="xs"
                  h="26px"
                  bg={selectedFormat === fmt.id ? 'bg.surface.active' : 'transparent'}
                  color={selectedFormat === fmt.id ? 'fg.default' : 'fg.secondary'}
                  onClick={() => setSelectedFormat(fmt.id)}
                >
                  {fmt.label}
                </Button>
              ))}
            </HStack>

            <HStack gap="6px" wrap="wrap">
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.md,.markdown,.txt,.json"
                style={{ display: 'none' }}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFileRead(file);
                  e.target.value = '';
                }}
              />
              <Button
                size="xs"
                variant="outline"
                onClick={() => fileInputRef.current?.click()}
              >
                <UploadSimple size={14} />
                Upload File
              </Button>
              <Button
                size="xs"
                variant="ghost"
                onClick={() => {
                  setFileName(undefined);
                  setSelectedFormat('markdown');
                  setRawInput(SAMPLE_MARKDOWN_TEMPLATE);
                }}
              >
                Sample MD
              </Button>
              <Button
                size="xs"
                variant="ghost"
                onClick={() => {
                  setFileName(undefined);
                  setSelectedFormat('csv');
                  setRawInput(SAMPLE_CSV_TEMPLATE);
                }}
              >
                Sample CSV
              </Button>
              <Button
                size="xs"
                variant="ghost"
                onClick={() => {
                  setFileName(undefined);
                  setSelectedFormat('json');
                  setRawInput(SAMPLE_JSON_TEMPLATE);
                }}
              >
                Sample JSON
              </Button>
              <Button
                size="xs"
                variant="ghost"
                onClick={handleDownloadCsvTemplate}
                title="Download CSV template"
              >
                <DownloadSimple size={14} />
                CSV Template
              </Button>
            </HStack>
          </Flex>

          {/* Drop / Paste Input Area */}
          <Box
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const file = e.dataTransfer.files?.[0];
              if (file) handleFileRead(file);
            }}
          >
            <Textarea
              bg="bg.input"
              borderColor="border.default"
              fontFamily="mono"
              fontSize="12.5px"
              lineHeight="19px"
              rows={7}
              placeholder={`Paste CSV (from Linear/Jira/Sheets), Markdown checklist (- [ ] Task [high]), or JSON here — or drag & drop a file…`}
              value={rawInput}
              onChange={(e) => {
                setFileName(undefined);
                setRawInput(e.target.value);
              }}
            />
          </Box>

          {/* Parse Errors / Warnings */}
          {parsed && parsed.errors.length > 0 ? (
            <Box
              p="10px"
              borderRadius="md"
              bg="danger.bg"
              border="1px solid"
              borderColor="danger.border"
            >
              {parsed.errors.slice(0, 5).map((err, i) => (
                <Text key={i} fontSize="12px" color="danger.fg">
                  Line {err.line}: {err.message}
                </Text>
              ))}
            </Box>
          ) : null}

          {parsed && parsed.warnings.length > 0 ? (
            <Box
              p="10px"
              borderRadius="md"
              bg="warning.bg"
              border="1px solid"
              borderColor="warning.border"
            >
              {parsed.warnings.slice(0, 3).map((warn, i) => (
                <Text key={i} fontSize="12px" color="warning.fg">
                  Line {warn.line}: {warn.message}
                </Text>
              ))}
            </Box>
          ) : null}

          {/* Live Preview Table */}
          {parsed && parsed.tasks.length > 0 ? (
            <Box>
              <Flex justify="space-between" align="center" mb="8px">
                <HStack gap="8px">
                  <Text fontSize="13px" fontWeight="600">
                    Preview ({parsed.tasks.length} tasks)
                  </Text>
                  <Text
                    px="6px"
                    py="1px"
                    borderRadius="xs"
                    bg="bg.sidebar"
                    border="1px solid"
                    borderColor="border.subtle"
                    fontFamily="mono"
                    fontSize="11px"
                    color="fg.secondary"
                    textTransform="uppercase"
                  >
                    {parsed.format}
                  </Text>
                </HStack>
                <Text fontFamily="mono" fontSize="11.5px" color="fg.muted">
                  Sequential keys allocated on import
                </Text>
              </Flex>

              <VStack
                align="stretch"
                maxH="220px"
                overflowY="auto"
                bg="bg.input"
                border="1px solid"
                borderColor="border.subtle"
                borderRadius="md"
                gap="0"
              >
                {parsed.tasks.map((task, idx) => (
                  <Flex
                    key={idx}
                    minH="36px"
                    px="12px"
                    py="6px"
                    align="center"
                    justify="space-between"
                    gap="10px"
                    borderBottom={idx < parsed.tasks.length - 1 ? '1px solid' : 'none'}
                    borderColor="border.subtle"
                  >
                    <HStack gap="8px" minW="0" pl={task.parentRef ? '18px' : '0'}>
                      {task.parentRef ? (
                        <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                          ↳
                        </Text>
                      ) : null}
                      <StatusIcon status={task.status} size={14} />
                      <Text fontSize="13px" fontWeight="500" truncate>
                        {task.title}
                      </Text>
                    </HStack>

                    <HStack gap="8px" flexShrink={0}>
                      {task.dependsOnRefs && task.dependsOnRefs.length > 0 ? (
                        <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                          waits: {task.dependsOnRefs.join(', ')}
                        </Text>
                      ) : null}
                      {task.dueDate ? (
                        <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                          {task.dueDate}
                        </Text>
                      ) : null}
                      <PriorityIcon priority={task.priority} size={13} />
                    </HStack>
                  </Flex>
                ))}
              </VStack>
            </Box>
          ) : null}

          {submitError ? (
            <Text fontSize="12.5px" color="danger.fg">
              {submitError}
            </Text>
          ) : null}
        </VStack>

        {/* Footer */}
        <Flex
          px="20px"
          py="12px"
          borderTop="1px solid"
          borderColor="border.subtle"
          justify="flex-end"
          gap="8px"
          flexShrink={0}
        >
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            bg="accent.solid"
            color="#FFFFFF"
            _hover={{ bg: 'accent.hover' }}
            disabled={!canImport || submitting}
            onClick={() => void handleImport()}
          >
            {submitting
              ? 'Importing…'
              : `Import ${parsed?.tasks.length ?? 0} Task${parsed?.tasks.length === 1 ? '' : 's'}`}
          </Button>
        </Flex>
      </Flex>
    </Flex>
  );
}
