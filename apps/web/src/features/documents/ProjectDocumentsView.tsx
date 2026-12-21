import { Box, Button, Flex, HStack, Input, Text, Textarea, VStack } from '@chakra-ui/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import {
  CaretDown,
  CaretRight,
  Check,
  CheckSquare,
  ClockCounterClockwise,
  Copy,
  DownloadSimple,
  FileText,
  Link,
  LinkBreak,
  MagnifyingGlass,
  Plus,
  ShieldCheck,
  Trash,
  UploadSimple,
  X,
} from '@phosphor-icons/react';
import type { DocumentApprovalStatus, DocumentType } from '@synko/shared';
import { useMutation, useQuery } from 'convex/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActorBadge } from '../../components/ActorBadge';
import { MarkdownRenderer, extractHeadings } from '../../components/MarkdownRenderer';
import { StatusIcon } from '../../components/icons/StatusIcon';
import {
  computeLineDiff,
  formatConvexError,
  formatRelativeTime,
  nativeSelectStyle,
} from '../../lib/format';
import { ImportTasksModal } from '../tasks/ImportTasksModal';
import {
  DOC_TEMPLATES,
  DOC_TYPE_META,
  extractChecklistMarkdown,
  inferDocFromMarkdownFile,
} from './docTemplates';

interface ProjectDocumentsViewProps {
  organizationId: Id<'organizations'>;
  projectId: Id<'projects'>;
  canWrite?: boolean;
  canDelete: boolean;
  initialDocId?: Id<'documents'> | null;
  onOpenTask: (taskKey: string) => void;
}

const APPROVAL_META: Record<
  DocumentApprovalStatus,
  { label: string; bg: string; border: string; fg: string }
> = {
  draft: {
    label: 'Draft',
    bg: 'bg.input',
    border: 'border.subtle',
    fg: 'fg.muted',
  },
  in_review: {
    label: 'In Review',
    bg: 'warning.bg',
    border: 'warning.border',
    fg: 'warning.fg',
  },
  approved: {
    label: 'Approved',
    bg: 'success.bg',
    border: 'success.border',
    fg: 'success.fg',
  },
};

export function ProjectDocumentsView({
  organizationId,
  projectId,
  canWrite = true,
  canDelete,
  initialDocId,
  onOpenTask,
}: ProjectDocumentsViewProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [search, setSearch] = useState('');
  const [selectedDocId, setSelectedDocId] = useState<Id<'documents'> | null>(
    initialDocId ?? null,
  );
  const [creatingNew, setCreatingNew] = useState(false);
  const [templateMenuOpen, setTemplateMenuOpen] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});

  // Editor state
  const [titleDraft, setTitleDraft] = useState('');
  const [typeDraft, setTypeDraft] = useState<DocumentType>('technical_spec');
  const [contentDraft, setContentDraft] = useState('');
  const [summaryDraft, setSummaryDraft] = useState('');
  const [editing, setEditing] = useState(false);
  const [editorMode, setEditorMode] = useState<'write' | 'split' | 'preview'>('split');
  const [saving, setSaving] = useState(false);
  const [copiedMd, setCopiedMd] = useState(false);

  // Task link input
  const [taskLinkInput, setTaskLinkInput] = useState('');
  const [taskLinkError, setTaskLinkError] = useState<string | null>(null);

  // Checklist -> Import Tasks bridge
  const [checklistImportOpen, setChecklistImportOpen] = useState(false);

  // Version History & Diff Drawer
  const [historyOpen, setHistoryOpen] = useState(false);
  const [compareVersionNum, setCompareVersionNum] = useState<number | null>(null);
  const [diffMode, setDiffMode] = useState<'previous' | 'head'>('previous');

  useEffect(() => {
    if (initialDocId) {
      setSelectedDocId(initialDocId);
      setCreatingNew(false);
      setEditing(false);
    }
  }, [initialDocId]);

  const docs = useQuery(api.api.documents.list, {
    organizationId,
    projectId,
    ...(search.trim() ? { query: search.trim() } : {}),
  });

  const activeDocId = selectedDocId ?? docs?.[0]?.id ?? null;

  const activeDoc = useQuery(
    api.api.documents.get,
    !creatingNew && activeDocId ? { organizationId, documentId: activeDocId } : 'skip',
  );

  const versions = useQuery(
    api.api.documents.listVersions,
    historyOpen && activeDocId ? { organizationId, documentId: activeDocId } : 'skip',
  );

  const comparedVersion = useQuery(
    api.api.documents.getVersion,
    historyOpen && activeDocId && compareVersionNum !== null
      ? { organizationId, documentId: activeDocId, versionNumber: compareVersionNum }
      : 'skip',
  );

  const prevVersionNum =
    diffMode === 'previous' && compareVersionNum !== null && compareVersionNum > 1
      ? compareVersionNum - 1
      : null;

  const previousVersion = useQuery(
    api.api.documents.getVersion,
    historyOpen && activeDocId && prevVersionNum !== null
      ? { organizationId, documentId: activeDocId, versionNumber: prevVersionNum }
      : 'skip',
  );

  const upsertDoc = useMutation(api.api.documents.upsert);
  const deleteDoc = useMutation(api.api.documents.remove);
  const restoreVersion = useMutation(api.api.documents.restoreVersion);
  const linkTaskMutation = useMutation(api.api.documents.linkTask);
  const setApproval = useMutation(api.api.documents.setApproval);
  const [approvalBusy, setApprovalBusy] = useState(false);

  useEffect(() => {
    if (activeDoc && !creatingNew) {
      setTitleDraft(activeDoc.title);
      setTypeDraft(activeDoc.documentType);
      setContentDraft(activeDoc.content);
      setSummaryDraft('');
    }
  }, [activeDoc?.id, activeDoc?.currentVersion, creatingNew]);

  // Group docs by documentType cleanly
  const groupedDocs = useMemo(() => {
    const groups = new Map<DocumentType, NonNullable<typeof docs>>();
    for (const doc of docs ?? []) {
      const arr = groups.get(doc.documentType) ?? [];
      arr.push(doc);
      groups.set(doc.documentType, arr);
    }
    return Array.from(groups.entries()).sort(
      (a, b) => DOC_TYPE_META[a[0]].order - DOC_TYPE_META[b[0]].order,
    );
  }, [docs]);

  const headings = useMemo(() => {
    if (!activeDoc || editing || creatingNew) return [];
    return extractHeadings(activeDoc.content);
  }, [activeDoc, editing, creatingNew]);

  const checklistInfo = useMemo(() => {
    if (!activeDoc || creatingNew) return { checklistCount: 0, markdown: '' };
    return extractChecklistMarkdown(activeDoc.content);
  }, [activeDoc, creatingNew]);

  const diffData = useMemo(() => {
    if (!comparedVersion || !activeDoc) {
      return { lines: [], added: 0, removed: 0, label: '' };
    }
    let oldText: string;
    let newText: string;
    let label: string;

    if (diffMode === 'previous') {
      oldText = comparedVersion.versionNumber > 1 ? (previousVersion?.content ?? '') : '';
      newText = comparedVersion.content;
      label =
        comparedVersion.versionNumber > 1
          ? `v${comparedVersion.versionNumber - 1} → v${comparedVersion.versionNumber}`
          : `Initial v1`;
    } else {
      oldText = comparedVersion.content;
      newText = activeDoc.content;
      label = `v${comparedVersion.versionNumber} → v${activeDoc.currentVersion}`;
    }

    const lines = computeLineDiff(oldText, newText);
    let added = 0;
    let removed = 0;
    for (const l of lines) {
      if (l.type === 'add') added++;
      if (l.type === 'remove') removed++;
    }
    return { lines, added, removed, label };
  }, [comparedVersion, previousVersion, activeDoc, diffMode]);

  const startNewDoc = (opts?: {
    title?: string;
    documentType?: DocumentType;
    content?: string;
    summary?: string;
  }) => {
    setTemplateMenuOpen(false);
    setCreatingNew(true);
    setEditing(true);
    setEditorMode('split');
    setTitleDraft(opts?.title ?? '');
    setTypeDraft(opts?.documentType ?? 'technical_spec');
    setContentDraft(opts?.content ?? '# Overview\n\n');
    setSummaryDraft(opts?.summary ?? 'Initial version');
  };

  const handleUploadMarkdownFiles = async (files: FileList | File[]) => {
    const fileArray = Array.from(files).filter((f) => /\.(md|markdown|txt)$/i.test(f.name));
    if (fileArray.length === 0) return;

    let lastCreatedId: Id<'documents'> | null = null;
    for (const file of fileArray) {
      const content = await file.text();
      const inferred = inferDocFromMarkdownFile(file.name, content);
      const res = await upsertDoc({
        organizationId,
        projectId,
        title: inferred.title,
        content,
        documentType: inferred.documentType,
        changeSummary: `Imported from ${file.name}`,
      });
      lastCreatedId = res.document.id;
    }

    if (lastCreatedId) {
      setSelectedDocId(lastCreatedId);
      setCreatingNew(false);
      setEditing(false);
    }
  };

  const handleExportMarkdown = () => {
    if (!activeDoc) return;
    const blob = new Blob([activeDoc.content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeDoc.slug}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSave = async () => {
    if (!titleDraft.trim()) return;
    setSaving(true);
    try {
      const res = await upsertDoc({
        organizationId,
        projectId,
        ...(!creatingNew && activeDocId ? { documentId: activeDocId } : {}),
        title: titleDraft.trim(),
        content: contentDraft,
        documentType: typeDraft,
        changeSummary: summaryDraft.trim() || (creatingNew ? 'Initial version' : 'Updated spec'),
      });
      setSelectedDocId(res.document.id);
      setCreatingNew(false);
      setEditing(false);
      setSummaryDraft('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Flex
      flex="1"
      overflow="hidden"
      position="relative"
      onClick={() => {
        if (templateMenuOpen) setTemplateMenuOpen(false);
      }}
    >
      {/* Left 272px Grouped Document Tree + .md Dropzone */}
      <VStack
        w="272px"
        minW="272px"
        bg="bg.sidebar"
        borderRight="1px solid"
        borderColor="border.subtle"
        align="stretch"
        gap="0"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          if (e.dataTransfer.files?.length) {
            void handleUploadMarkdownFiles(e.dataTransfer.files);
          }
        }}
      >
        <Flex
          p="10px"
          gap="6px"
          borderBottom="1px solid"
          borderColor="border.subtle"
          align="center"
        >
          <HStack
            flex="1"
            px="8px"
            h="30px"
            bg="bg.input"
            border="1px solid"
            borderColor="border.default"
            borderRadius="md"
            gap="6px"
          >
            <MagnifyingGlass size={13} color="#71747F" />
            <Input
              variant="subtle"
              bg="transparent"
              border="none"
              px="0"
              h="26px"
              fontSize="12.5px"
              placeholder="Search docs…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              _focusVisible={{ outline: 'none' }}
            />
          </HStack>

          <input
            ref={fileInputRef}
            type="file"
            accept=".md,.markdown,.txt"
            multiple
            style={{ display: 'none' }}
            onChange={(e) => {
              if (e.target.files?.length) {
                void handleUploadMarkdownFiles(e.target.files);
              }
              e.target.value = '';
            }}
          />

          <Button
            size="xs"
            variant="outline"
            px="7px"
            title="Upload .md file(s)"
            onClick={() => fileInputRef.current?.click()}
          >
            <UploadSimple size={14} />
          </Button>

          {/* + New Doc / Template Picker */}
          <Box position="relative" onClick={(e) => e.stopPropagation()}>
            <Button
              size="xs"
              bg="accent.solid"
              color="#FFFFFF"
              _hover={{ bg: 'accent.hover' }}
              px="7px"
              title="New document or template"
              onClick={() => setTemplateMenuOpen((v) => !v)}
            >
              <Plus size={14} />
            </Button>

            {templateMenuOpen ? (
              <Box
                position="absolute"
                top="36px"
                right="0"
                w="230px"
                bg="bg.surface"
                border="1px solid"
                borderColor="border.default"
                borderRadius="md"
                boxShadow="popover"
                p="6px"
                zIndex="60"
              >
                <Flex
                  px="8px"
                  h="32px"
                  align="center"
                  gap="8px"
                  borderRadius="sm"
                  cursor="pointer"
                  _hover={{ bg: 'bg.surface.hover' }}
                  onClick={() => startNewDoc()}
                >
                  <FileText size={14} />
                  <Text fontSize="13px" fontWeight="500">
                    Blank Document
                  </Text>
                </Flex>

                <Text
                  px="8px"
                  pt="8px"
                  pb="4px"
                  mt="4px"
                  borderTop="1px solid"
                  borderColor="border.subtle"
                  fontFamily="mono"
                  fontSize="10.5px"
                  color="fg.muted"
                  textTransform="uppercase"
                >
                  Starter Templates
                </Text>

                {DOC_TEMPLATES.map((tpl) => (
                  <Flex
                    key={tpl.id}
                    px="8px"
                    h="30px"
                    align="center"
                    justify="space-between"
                    borderRadius="sm"
                    cursor="pointer"
                    _hover={{ bg: 'bg.surface.hover' }}
                    onClick={() =>
                      startNewDoc({
                        title: tpl.defaultTitle,
                        documentType: tpl.documentType,
                        content: tpl.content,
                        summary: `Created from ${tpl.label} template`,
                      })
                    }
                  >
                    <Text fontSize="12.5px">{tpl.label}</Text>
                  </Flex>
                ))}
              </Box>
            ) : null}
          </Box>
        </Flex>

        {/* Grouped Sidebar Tree */}
        <VStack align="stretch" p="8px" gap="6px" flex="1" overflowY="auto">
          {!docs || docs.length === 0 ? (
            <Box p="10px">
              <Text fontSize="12.5px" color="fg.muted" mb="8px">
                No documents yet. Drop a{' '}
                <Text as="span" fontFamily="mono" color="fg.default">
                  .md
                </Text>{' '}
                file here, click{' '}
                <Text as="span" fontFamily="mono" color="fg.default">
                  +
                </Text>{' '}
                for a template, or let an MCP agent call{' '}
                <Text as="span" fontFamily="mono" color="fg.default">
                  upsert_document
                </Text>
                .
              </Text>
            </Box>
          ) : (
            groupedDocs.map(([docType, groupItems]) => {
              const isCollapsed = Boolean(collapsedGroups[docType]);
              return (
                <Box key={docType}>
                  <Flex
                    px="6px"
                    h="26px"
                    align="center"
                    justify="space-between"
                    cursor="pointer"
                    borderRadius="sm"
                    _hover={{ bg: 'bg.surface.hover' }}
                    onClick={() =>
                      setCollapsedGroups((prev) => ({ ...prev, [docType]: !prev[docType] }))
                    }
                  >
                    <HStack gap="5px">
                      {isCollapsed ? (
                        <CaretRight size={11} color="#71747F" />
                      ) : (
                        <CaretDown size={11} color="#71747F" />
                      )}
                      <Text
                        fontSize="11px"
                        fontWeight="600"
                        letterSpacing="0.03em"
                        textTransform="uppercase"
                        color="fg.muted"
                      >
                        {DOC_TYPE_META[docType].label}
                      </Text>
                    </HStack>
                    <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                      {groupItems.length}
                    </Text>
                  </Flex>

                  {!isCollapsed ? (
                    <VStack align="stretch" gap="2px" mt="2px">
                      {groupItems.map((doc) => {
                        const isSelected = !creatingNew && doc.id === activeDocId;
                        return (
                          <Flex
                            key={doc.id}
                            px="10px"
                            h="32px"
                            align="center"
                            justify="space-between"
                            gap="6px"
                            borderRadius="sm"
                            cursor="pointer"
                            bg={isSelected ? 'bg.surface.active' : 'transparent'}
                            color={isSelected ? 'fg.default' : 'fg.secondary'}
                            _hover={{ bg: isSelected ? 'bg.surface.active' : 'bg.surface.hover', color: 'fg.default' }}
                            onClick={() => {
                              setCreatingNew(false);
                              setEditing(false);
                              setSelectedDocId(doc.id);
                              setCompareVersionNum(null);
                            }}
                          >
                            <HStack gap="7px" minW="0">
                              <FileText size={14} />
                              <Text fontSize="13px" fontWeight={isSelected ? '500' : '400'} truncate>
                                {doc.title}
                              </Text>
                            </HStack>
                            <HStack gap="5px" flexShrink={0}>
                              {(doc.approvalStatus ?? 'draft') !== 'draft' ? (
                                <Box
                                  w="6px"
                                  h="6px"
                                  borderRadius="full"
                                  bg={
                                    doc.approvalStatus === 'approved' ? 'success.fg' : 'warning.fg'
                                  }
                                  title={APPROVAL_META[doc.approvalStatus ?? 'draft'].label}
                                />
                              ) : null}
                              <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                                v{doc.currentVersion}
                              </Text>
                            </HStack>
                          </Flex>
                        );
                      })}
                    </VStack>
                  ) : null}
                </Box>
              );
            })
          )}
        </VStack>
      </VStack>

      {/* Center: Reading / Split-Editing Canvas */}
      <Flex flex="1" direction="column" overflow="hidden">
        {creatingNew || activeDoc ? (
          <>
            {/* Top Document Header Bar */}
            <Flex
              h="50px"
              px="20px"
              align="center"
              justify="space-between"
              gap="12px"
              borderBottom="1px solid"
              borderColor="border.subtle"
              flexShrink={0}
            >
              <HStack gap="10px" minW="0">
                {creatingNew ? (
                  <Text fontSize="14px" fontWeight="600">
                    New Document
                  </Text>
                ) : activeDoc ? (
                  <>
                    <Text fontSize="14px" fontWeight="600" truncate>
                      {activeDoc.title}
                    </Text>
                    {(() => {
                      const st: DocumentApprovalStatus = activeDoc.approvalStatus ?? 'draft';
                      const meta = APPROVAL_META[st];
                      return (
                        <Text
                          fontFamily="mono"
                          fontSize="10.5px"
                          fontWeight="600"
                          px="7px"
                          py="1px"
                          borderRadius="full"
                          bg={meta.bg}
                          color={meta.fg}
                          border="1px solid"
                          borderColor={meta.border}
                          flexShrink={0}
                          title={
                            st === 'approved' && activeDoc.approvedBy
                              ? `Approved by ${activeDoc.approvedBy.displayName}`
                              : meta.label
                          }
                        >
                          {meta.label}
                        </Text>
                      );
                    })()}
                    <Text fontFamily="mono" fontSize="11.5px" color="fg.muted">
                      v{activeDoc.currentVersion}
                    </Text>
                    <ActorBadge
                      actorType={activeDoc.lastActorType}
                      label={activeDoc.updatedBy?.displayName}
                    />
                  </>
                ) : null}
              </HStack>

              <HStack gap="6px" flexShrink={0}>
                {editing ? (
                  <>
                    <HStack
                      bg="bg.sidebar"
                      border="1px solid"
                      borderColor="border.subtle"
                      borderRadius="md"
                      p="2px"
                      gap="2px"
                      mr="4px"
                    >
                      {(['write', 'split', 'preview'] as const).map((m) => (
                        <Button
                          key={m}
                          size="xs"
                          h="24px"
                          bg={editorMode === m ? 'bg.surface.active' : 'transparent'}
                          color={editorMode === m ? 'fg.default' : 'fg.secondary'}
                          textTransform="capitalize"
                          onClick={() => setEditorMode(m)}
                        >
                          {m}
                        </Button>
                      ))}
                    </HStack>

                    <Button
                      size="xs"
                      variant="ghost"
                      onClick={() => {
                        setEditing(false);
                        setCreatingNew(false);
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      size="xs"
                      bg="accent.solid"
                      color="#FFFFFF"
                      _hover={{ bg: 'accent.hover' }}
                      disabled={saving || !titleDraft.trim()}
                      onClick={() => void handleSave()}
                    >
                      {saving ? 'Saving…' : 'Save Snapshot'}
                    </Button>
                  </>
                ) : activeDoc ? (
                  <>
                    {canWrite && (activeDoc.approvalStatus ?? 'draft') === 'draft' ? (
                      <Button
                        size="xs"
                        variant="outline"
                        disabled={approvalBusy}
                        onClick={async () => {
                          setApprovalBusy(true);
                          try {
                            await setApproval({
                              organizationId,
                              documentId: activeDoc.id,
                              approvalStatus: 'in_review',
                            });
                          } finally {
                            setApprovalBusy(false);
                          }
                        }}
                      >
                        Request Review
                      </Button>
                    ) : null}

                    {canDelete && (activeDoc.approvalStatus ?? 'draft') !== 'approved' ? (
                      <Button
                        size="xs"
                        bg="success.bg"
                        color="success.fg"
                        border="1px solid"
                        borderColor="success.border"
                        disabled={approvalBusy}
                        onClick={async () => {
                          setApprovalBusy(true);
                          try {
                            await setApproval({
                              organizationId,
                              documentId: activeDoc.id,
                              approvalStatus: 'approved',
                            });
                          } finally {
                            setApprovalBusy(false);
                          }
                        }}
                      >
                        <ShieldCheck size={13} />
                        Approve Spec
                      </Button>
                    ) : null}

                    {canWrite && (activeDoc.approvalStatus ?? 'draft') !== 'draft' ? (
                      <Button
                        size="xs"
                        variant="ghost"
                        color="fg.muted"
                        disabled={approvalBusy}
                        onClick={async () => {
                          setApprovalBusy(true);
                          try {
                            await setApproval({
                              organizationId,
                              documentId: activeDoc.id,
                              approvalStatus: 'draft',
                            });
                          } finally {
                            setApprovalBusy(false);
                          }
                        }}
                      >
                        Reopen Draft
                      </Button>
                    ) : null}

                    {checklistInfo.checklistCount > 0 ? (
                      <Button
                        size="xs"
                        bg="accent.subtle"
                        color="accent.solid"
                        border="1px solid"
                        borderColor="accent.solid"
                        onClick={() => setChecklistImportOpen(true)}
                      >
                        <CheckSquare size={14} />
                        Extract {checklistInfo.checklistCount} Task
                        {checklistInfo.checklistCount === 1 ? '' : 's'}
                      </Button>
                    ) : null}

                    <Button
                      size="xs"
                      variant="ghost"
                      title="Copy raw Markdown"
                      onClick={() => {
                        void navigator.clipboard.writeText(activeDoc.content);
                        setCopiedMd(true);
                        setTimeout(() => setCopiedMd(false), 1400);
                      }}
                    >
                      {copiedMd ? <Check size={14} /> : <Copy size={14} />}
                      {copiedMd ? 'Copied' : 'Copy MD'}
                    </Button>

                    <Button
                      size="xs"
                      variant="ghost"
                      title="Download .md file"
                      onClick={handleExportMarkdown}
                    >
                      <DownloadSimple size={14} />
                    </Button>

                    <Button
                      size="xs"
                      variant="outline"
                      bg={historyOpen ? 'bg.surface.active' : 'bg.surface'}
                      onClick={() => {
                        setHistoryOpen((v) => !v);
                        setCompareVersionNum(activeDoc.currentVersion);
                      }}
                    >
                      <ClockCounterClockwise size={14} />
                      History
                    </Button>

                    {canDelete ? (
                      <Button
                        size="xs"
                        variant="ghost"
                        color="danger.fg"
                        _hover={{ bg: 'danger.bg' }}
                        title="Delete document"
                        onClick={async () => {
                          if (!window.confirm(`Delete "${activeDoc.title}" and all version history?`))
                            return;
                          await deleteDoc({ organizationId, documentId: activeDoc.id });
                          setSelectedDocId(null);
                          setHistoryOpen(false);
                        }}
                      >
                        <Trash size={14} />
                      </Button>
                    ) : null}

                    <Button
                      size="xs"
                      bg="accent.solid"
                      color="#FFFFFF"
                      _hover={{ bg: 'accent.hover' }}
                      onClick={() => setEditing(true)}
                    >
                      Edit
                    </Button>
                  </>
                ) : null}
              </HStack>
            </Flex>

            {/* Editor Mode: Write | Split | Preview */}
            {editing ? (
              <Flex flex="1" direction="column" overflow="hidden" p="20px" gap="12px">
                <HStack gap="10px">
                  <Input
                    flex="2"
                    placeholder="Document title"
                    value={titleDraft}
                    onChange={(e) => setTitleDraft(e.target.value)}
                  />
                  <select
                    value={typeDraft}
                    onChange={(e) => setTypeDraft(e.target.value as DocumentType)}
                    style={{ ...nativeSelectStyle, width: '180px' }}
                  >
                    <option value="architecture">Architecture</option>
                    <option value="technical_spec">Technical Spec</option>
                    <option value="requirement">Requirement</option>
                    <option value="meeting_notes">Meeting Notes</option>
                    <option value="general">General</option>
                  </select>
                  <Input
                    flex="1"
                    placeholder="Change summary (version note)"
                    value={summaryDraft}
                    onChange={(e) => setSummaryDraft(e.target.value)}
                  />
                </HStack>

                <Flex flex="1" gap="14px" overflow="hidden">
                  {editorMode !== 'preview' ? (
                    <Textarea
                      flex="1"
                      h="100%"
                      bg="bg.input"
                      borderColor="border.default"
                      fontFamily="mono"
                      fontSize="13px"
                      lineHeight="21px"
                      resize="none"
                      value={contentDraft}
                      onChange={(e) => setContentDraft(e.target.value)}
                    />
                  ) : null}

                  {editorMode !== 'write' ? (
                    <Box
                      flex="1"
                      h="100%"
                      overflowY="auto"
                      p="20px"
                      bg="bg.surface"
                      border="1px solid"
                      borderColor="border.subtle"
                      borderRadius="md"
                    >
                      <MarkdownRenderer content={contentDraft} />
                    </Box>
                  ) : null}
                </Flex>
              </Flex>
            ) : activeDoc ? (
              /* Reading Mode: Linked Tasks Strip + GFM Canvas + Optional TOC Rail */
              <Flex flex="1" overflow="hidden">
                <Box flex="1" overflowY="auto" p="28px">
                  <Box maxW="780px" mx="auto">
                    {/* Metadata + Linked Tasks Strip */}
                    <Flex
                      align="center"
                      justify="space-between"
                      wrap="wrap"
                      gap="8px"
                      mb="16px"
                      pb="14px"
                      borderBottom="1px solid"
                      borderColor="border.subtle"
                    >
                      <HStack gap="8px" wrap="wrap">
                        <Text
                          px="7px"
                          py="2px"
                          borderRadius="sm"
                          bg="bg.sidebar"
                          border="1px solid"
                          borderColor="border.subtle"
                          fontFamily="mono"
                          fontSize="11px"
                          color="fg.secondary"
                        >
                          {DOC_TYPE_META[activeDoc.documentType].label}
                        </Text>
                        <Text fontFamily="mono" fontSize="11.5px" color="fg.muted">
                          /{activeDoc.slug} · updated {formatRelativeTime(activeDoc.updatedAt)}
                        </Text>
                      </HStack>
                    </Flex>

                    {/* Linked Tasks Strip (Task <-> Spec Bidirectional Context) */}
                    <Box
                      mb="22px"
                      p="10px 12px"
                      bg="bg.surface"
                      border="1px solid"
                      borderColor="border.subtle"
                      borderRadius="md"
                    >
                      <Flex align="center" justify="space-between" wrap="wrap" gap="8px">
                        <HStack gap="6px" wrap="wrap">
                          <Link size={14} color="#71747F" />
                          <Text fontSize="12px" fontWeight="600" color="fg.secondary">
                            Linked Tasks ({activeDoc.linkedTasks.length})
                          </Text>

                          {activeDoc.linkedTasks.map((lt) => (
                            <HStack
                              key={lt.id}
                              h="24px"
                              px="7px"
                              gap="5px"
                              borderRadius="sm"
                              bg="bg.sidebar"
                              border="1px solid"
                              borderColor="border.default"
                            >
                              <HStack
                                gap="5px"
                                cursor="pointer"
                                onClick={() => onOpenTask(lt.key)}
                              >
                                <StatusIcon status={lt.status} size={12} />
                                <Text fontFamily="mono" fontSize="11.5px" fontWeight="500">
                                  {lt.key}
                                </Text>
                              </HStack>
                              <Box
                                as="button"
                                cursor="pointer"
                                color="fg.muted"
                                _hover={{ color: 'danger.fg' }}
                                title="Unlink task"
                                onClick={() =>
                                  void linkTaskMutation({
                                    organizationId,
                                    action: 'remove',
                                    taskRef: lt.key,
                                    documentId: activeDoc.id,
                                  })
                                }
                              >
                                <LinkBreak size={11} />
                              </Box>
                            </HStack>
                          ))}
                        </HStack>

                        <HStack gap="4px">
                          <Input
                            h="26px"
                            w="120px"
                            fontSize="11.5px"
                            fontFamily="mono"
                            placeholder="Link PO-1…"
                            value={taskLinkInput}
                            onChange={(e) => setTaskLinkInput(e.target.value.toUpperCase())}
                            onKeyDown={async (e) => {
                              if (e.key === 'Enter' && taskLinkInput.trim()) {
                                setTaskLinkError(null);
                                try {
                                  await linkTaskMutation({
                                    organizationId,
                                    action: 'add',
                                    taskRef: taskLinkInput.trim(),
                                    documentId: activeDoc.id,
                                  });
                                  setTaskLinkInput('');
                                } catch (err) {
                                  setTaskLinkError(formatConvexError(err, 'Task not found.'));
                                }
                              }
                            }}
                          />
                          <Button
                            size="xs"
                            h="26px"
                            variant="outline"
                            onClick={async () => {
                              if (!taskLinkInput.trim()) return;
                              setTaskLinkError(null);
                              try {
                                await linkTaskMutation({
                                  organizationId,
                                  action: 'add',
                                  taskRef: taskLinkInput.trim(),
                                  documentId: activeDoc.id,
                                });
                                setTaskLinkInput('');
                              } catch (err) {
                                setTaskLinkError(formatConvexError(err, 'Task not found.'));
                              }
                            }}
                          >
                            Link
                          </Button>
                        </HStack>
                      </Flex>

                      {taskLinkError ? (
                        <Text fontSize="11.5px" color="danger.fg" mt="6px">
                          {taskLinkError}
                        </Text>
                      ) : null}
                    </Box>

                    {/* Rendered GFM Markdown */}
                    <MarkdownRenderer content={activeDoc.content} />
                  </Box>
                </Box>

                {/* Right-Rail Table of Contents (auto-shown for specs with 2+ headings) */}
                {!historyOpen && headings.length >= 2 ? (
                  <Box
                    w="210px"
                    minW="210px"
                    p="20px 14px"
                    borderLeft="1px solid"
                    borderColor="border.subtle"
                    overflowY="auto"
                    display={{ base: 'none', xl: 'block' }}
                  >
                    <Text
                      fontFamily="mono"
                      fontSize="10.5px"
                      fontWeight="600"
                      letterSpacing="0.04em"
                      textTransform="uppercase"
                      color="fg.muted"
                      mb="10px"
                    >
                      On this page
                    </Text>
                    <VStack align="stretch" gap="4px">
                      {headings.map((h, i) => (
                        <Text
                          key={`${h.id}-${i}`}
                          fontSize="12px"
                          color="fg.secondary"
                          pl={h.level === 3 ? '18px' : h.level === 2 ? '8px' : '0'}
                          cursor="pointer"
                          truncate
                          _hover={{ color: 'fg.default' }}
                          onClick={() => {
                            document
                              .getElementById(h.id)
                              ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                          }}
                        >
                          {h.text}
                        </Text>
                      ))}
                    </VStack>
                  </Box>
                ) : null}
              </Flex>
            ) : null}
          </>
        ) : (
          <Flex flex="1" align="center" justify="center" p="28px">
            <VStack gap="10px">
              <Text fontSize="14px" color="fg.muted">
                Select a document, upload a `.md` file, or start from a spec template.
              </Text>
              <HStack gap="8px">
                <Button
                  size="sm"
                  bg="accent.solid"
                  color="#FFFFFF"
                  _hover={{ bg: 'accent.hover' }}
                  onClick={() =>
                    startNewDoc({
                      title: DOC_TEMPLATES[0]!.defaultTitle,
                      documentType: DOC_TEMPLATES[0]!.documentType,
                      content: DOC_TEMPLATES[0]!.content,
                      summary: 'Created from Technical Spec template',
                    })
                  }
                >
                  <Plus size={14} />
                  New Technical Spec
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <UploadSimple size={14} />
                  Upload .md
                </Button>
              </HStack>
            </VStack>
          </Flex>
        )}
      </Flex>

      {/* Upgraded Version History & Diff Drawer (vN vs vN-1 OR vs Head) */}
      {historyOpen && activeDoc ? (
        <Flex
          w="420px"
          minW="420px"
          bg="bg.sidebar"
          borderLeft="1px solid"
          borderColor="border.default"
          direction="column"
        >
          <Flex
            h="50px"
            px="14px"
            align="center"
            justify="space-between"
            borderBottom="1px solid"
            borderColor="border.subtle"
          >
            <Text fontSize="13.5px" fontWeight="600">
              Version History &amp; Diff
            </Text>
            <Button size="xs" variant="ghost" onClick={() => setHistoryOpen(false)}>
              <X size={15} />
            </Button>
          </Flex>

          {/* Diff Mode Switcher */}
          <Flex
            px="12px"
            py="8px"
            align="center"
            justify="space-between"
            borderBottom="1px solid"
            borderColor="border.subtle"
          >
            <Text fontSize="11.5px" color="fg.muted">
              Diff mode
            </Text>
            <HStack
              bg="bg.surface"
              border="1px solid"
              borderColor="border.subtle"
              borderRadius="sm"
              p="2px"
              gap="2px"
            >
              <Button
                size="xs"
                h="22px"
                bg={diffMode === 'previous' ? 'bg.surface.active' : 'transparent'}
                color={diffMode === 'previous' ? 'fg.default' : 'fg.secondary'}
                onClick={() => setDiffMode('previous')}
              >
                vs Previous
              </Button>
              <Button
                size="xs"
                h="22px"
                bg={diffMode === 'head' ? 'bg.surface.active' : 'transparent'}
                color={diffMode === 'head' ? 'fg.default' : 'fg.secondary'}
                onClick={() => setDiffMode('head')}
              >
                vs Head (v{activeDoc.currentVersion})
              </Button>
            </HStack>
          </Flex>

          <VStack
            align="stretch"
            p="10px"
            gap="5px"
            maxH="230px"
            overflowY="auto"
            borderBottom="1px solid"
            borderColor="border.subtle"
          >
            {(versions ?? []).map((ver) => (
              <Box
                key={ver.id}
                p="9px"
                borderRadius="sm"
                cursor="pointer"
                bg={compareVersionNum === ver.versionNumber ? 'bg.surface.active' : 'bg.surface'}
                border="1px solid"
                borderColor={
                  compareVersionNum === ver.versionNumber ? 'accent.solid' : 'border.subtle'
                }
                onClick={() => setCompareVersionNum(ver.versionNumber)}
              >
                <Flex justify="space-between" align="center" mb="4px">
                  <HStack gap="6px">
                    <Text fontFamily="mono" fontSize="12px" fontWeight="600">
                      v{ver.versionNumber}
                    </Text>
                    <ActorBadge
                      actorType={ver.actorType}
                      label={ver.createdBy?.displayName}
                    />
                  </HStack>
                  <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                    {formatRelativeTime(ver.createdAt)}
                  </Text>
                </Flex>
                <Text fontSize="12px" color="fg.secondary" truncate>
                  {ver.changeSummary}
                </Text>
              </Box>
            ))}
          </VStack>

          {/* Unified Line Diff Viewer with + / - stats */}
          <Box flex="1" overflowY="auto" p="12px">
            {compareVersionNum === null ? (
              <Text fontSize="12.5px" color="fg.muted">
                Select a revision above to inspect its line-by-line diff.
              </Text>
            ) : !comparedVersion ? (
              <Text fontSize="12.5px" color="fg.muted">
                Loading v{compareVersionNum}…
              </Text>
            ) : (
              <VStack align="stretch" gap="10px">
                <Flex justify="space-between" align="center" gap="8px">
                  <HStack gap="8px">
                    <Text fontFamily="mono" fontSize="11.5px" color="fg.secondary">
                      {diffData.label}
                    </Text>
                    <Text fontFamily="mono" fontSize="11px" color="success.fg">
                      +{diffData.added}
                    </Text>
                    <Text fontFamily="mono" fontSize="11px" color="danger.fg">
                      -{diffData.removed}
                    </Text>
                  </HStack>

                  {comparedVersion.versionNumber !== activeDoc.currentVersion ? (
                    <Button
                      size="xs"
                      bg="accent.solid"
                      color="#FFFFFF"
                      _hover={{ bg: 'accent.hover' }}
                      onClick={async () => {
                        await restoreVersion({
                          organizationId,
                          documentId: activeDoc.id,
                          versionNumber: comparedVersion.versionNumber,
                        });
                        setCompareVersionNum(null);
                      }}
                    >
                      Restore v{comparedVersion.versionNumber}
                    </Button>
                  ) : null}
                </Flex>

                <Box
                  bg="bg.input"
                  border="1px solid"
                  borderColor="border.subtle"
                  borderRadius="sm"
                  p="8px"
                  fontFamily="mono"
                  fontSize="11.5px"
                  lineHeight="18px"
                  overflowX="auto"
                >
                  {diffData.lines.map((line, i) => (
                    <Box
                      key={i}
                      px="4px"
                      bg={
                        line.type === 'add'
                          ? 'success.bg'
                          : line.type === 'remove'
                            ? 'danger.bg'
                            : 'transparent'
                      }
                      color={
                        line.type === 'add'
                          ? 'success.fg'
                          : line.type === 'remove'
                            ? 'danger.fg'
                            : 'fg.secondary'
                      }
                      whiteSpace="pre"
                    >
                      {line.type === 'add' ? '+ ' : line.type === 'remove' ? '- ' : '  '}
                      {line.text}
                    </Box>
                  ))}
                </Box>
              </VStack>
            )}
          </Box>
        </Flex>
      ) : null}

      {/* Checklist -> Import Tasks Modal Bridge */}
      <ImportTasksModal
        open={checklistImportOpen}
        organizationId={organizationId}
        projectId={projectId}
        initialInput={checklistInfo.markdown}
        initialFormat="markdown"
        onClose={() => setChecklistImportOpen(false)}
      />
    </Flex>
  );
}
