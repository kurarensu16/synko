import { Box, Button, chakra, Flex, HStack, Input, Text, Textarea, VStack } from '@chakra-ui/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import {
  CaretDown,
  CaretRight,
  Check,
  CheckSquare,
  ClockCounterClockwise,
  Code,
  Copy,
  CopySimple,
  DownloadSimple,
  FileText,
  Link,
  LinkBreak,
  MagnifyingGlass,
  PencilSimple,
  Plus,
  Quotes,
  ShieldCheck,
  SidebarSimple,
  Table,
  TextB,
  TextHOne,
  TextHTwo,
  TextItalic,
  Trash,
  UploadSimple,
  X,
} from '@phosphor-icons/react';
import type { DocumentApprovalStatus, DocumentType } from '@synko/shared';
import { useMutation } from 'convex/react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActorBadge } from '../../components/ActorBadge';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { MarkdownRenderer, extractHeadings } from '../../components/MarkdownRenderer';
import { useToast } from '../../components/ToastProvider';
import { StatusIcon } from '../../components/icons/StatusIcon';
import {
  computeLineDiff,
  formatConvexError,
  formatRelativeTime,
  nativeSelectStyle,
} from '../../lib/format';
import { useCachedQuery } from '../../lib/queryCache';
import { ImportTasksModal } from '../tasks/ImportTasksModal';
import {
  DOC_TEMPLATES,
  DOC_TYPE_META,
  extractChecklistMarkdown,
  extractTitleFromMarkdown,
  getDocumentReadingStats,
  getMarkdownChecklistStats,
  inferDocFromMarkdownFile,
  toggleMarkdownCheckbox,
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
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const [pendingConfirm, setPendingConfirm] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    tone: 'danger' | 'primary';
    onConfirm: () => Promise<void> | void;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const [search, setSearch] = useState('');
  const [approvalFilter, setApprovalFilter] = useState<'all' | DocumentApprovalStatus>('all');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [dragOverFiles, setDragOverFiles] = useState(false);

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
  const [editorMode, setEditorMode] = useState<'write' | 'split' | 'preview'>('write');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedToast, setSavedToast] = useState(false);
  const [copiedMd, setCopiedMd] = useState(false);
  const [togglingCheck, setTogglingCheck] = useState(false);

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

  const docs = useCachedQuery(api.api.documents.list, {
    organizationId,
    projectId,
    ...(search.trim() ? { query: search.trim() } : {}),
  });

  const filteredDocs = useMemo(() => {
    const list = docs ?? [];
    if (approvalFilter === 'all') return list;
    return list.filter((d) => (d.approvalStatus ?? 'draft') === approvalFilter);
  }, [docs, approvalFilter]);

  const activeDocId = selectedDocId ?? filteredDocs[0]?.id ?? docs?.[0]?.id ?? null;

  const activeDoc = useCachedQuery(
    api.api.documents.get,
    !creatingNew && activeDocId ? { organizationId, documentId: activeDocId } : 'skip',
  );

  const versions = useCachedQuery(
    api.api.documents.listVersions,
    historyOpen && activeDocId ? { organizationId, documentId: activeDocId } : 'skip',
  );

  const comparedVersion = useCachedQuery(
    api.api.documents.getVersion,
    historyOpen && activeDocId && compareVersionNum !== null
      ? { organizationId, documentId: activeDocId, versionNumber: compareVersionNum }
      : 'skip',
  );

  const prevVersionNum =
    diffMode === 'previous' && compareVersionNum !== null && compareVersionNum > 1
      ? compareVersionNum - 1
      : null;

  const previousVersion = useCachedQuery(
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
    if (activeDoc && !creatingNew && !editing) {
      setTitleDraft(activeDoc.title);
      setTypeDraft(activeDoc.documentType);
      setContentDraft(activeDoc.content);
      setSummaryDraft('');
      setSaveError(null);
    }
  }, [activeDoc?.id, activeDoc?.currentVersion, creatingNew, editing]);

  const isDirty = useMemo(() => {
    if (!editing) return false;
    if (creatingNew) return titleDraft.trim().length > 0 || contentDraft.trim().length > 0;
    if (!activeDoc) return false;
    return (
      titleDraft !== activeDoc.title ||
      typeDraft !== activeDoc.documentType ||
      contentDraft !== activeDoc.content
    );
  }, [editing, creatingNew, activeDoc, titleDraft, typeDraft, contentDraft]);

  // Group filtered docs by documentType cleanly
  const groupedDocs = useMemo(() => {
    const groups = new Map<DocumentType, typeof filteredDocs>();
    for (const doc of filteredDocs) {
      const arr = groups.get(doc.documentType) ?? [];
      arr.push(doc);
      groups.set(doc.documentType, arr);
    }
    return Array.from(groups.entries()).sort(
      (a, b) => DOC_TYPE_META[a[0]].order - DOC_TYPE_META[b[0]].order,
    );
  }, [filteredDocs]);

  const headings = useMemo(() => {
    if (!activeDoc || editing || creatingNew) return [];
    return extractHeadings(activeDoc.content);
  }, [activeDoc, editing, creatingNew]);

  const activeContentForStats = editing ? contentDraft : (activeDoc?.content ?? '');
  const readingStats = useMemo(
    () => getDocumentReadingStats(activeContentForStats),
    [activeContentForStats],
  );
  const checklistStats = useMemo(
    () => getMarkdownChecklistStats(activeContentForStats),
    [activeContentForStats],
  );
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

  // Persist unsaved document draft in sessionStorage (cleared on save/cancel/tab close)
  const draftStorageKey = `synko.docDraft:${projectId}:${creatingNew ? 'new' : (activeDocId ?? 'none')}`;

  useEffect(() => {
    if (!editing) return;
    try {
      window.sessionStorage.setItem(
        draftStorageKey,
        JSON.stringify({ titleDraft, typeDraft, contentDraft, summaryDraft }),
      );
    } catch {
      // Ignore storage errors
    }
  }, [editing, draftStorageKey, titleDraft, typeDraft, contentDraft, summaryDraft]);

  const clearDraftStorage = useCallback(() => {
    try {
      window.sessionStorage.removeItem(draftStorageKey);
    } catch {
      // Ignore storage errors
    }
  }, [draftStorageKey]);

  const runWithDiscardGuard = (action: () => void) => {
    if (!isDirty) {
      action();
      return;
    }
    setPendingConfirm({
      title: 'Discard unsaved changes?',
      description: 'Your edits to this document have not been saved yet.',
      confirmLabel: 'Discard',
      tone: 'danger',
      onConfirm: () => {
        clearDraftStorage();
        action();
      },
    });
  };

  const startNewDoc = (opts?: {
    title?: string;
    documentType?: DocumentType;
    content?: string;
    summary?: string;
  }) => {
    runWithDiscardGuard(() => {
      setTemplateMenuOpen(false);
      setCreatingNew(true);
      setEditing(true);
      setEditorMode('write');
      setTitleDraft(opts?.title ?? '');
      setTypeDraft(opts?.documentType ?? 'technical_spec');
      setContentDraft(opts?.content ?? '');
      setSummaryDraft(opts?.summary ?? '');
      setSaveError(null);
      setTimeout(() => titleInputRef.current?.focus(), 20);
    });
  };

  const handleContentChange = (nextContent: string) => {
    setContentDraft(nextContent);
    if (saveError) setSaveError(null);
    // Auto-extract title from pasted/typed Markdown # Heading when title is still blank
    if (!titleDraft.trim() && nextContent.trim().length > 0) {
      const inferred = extractTitleFromMarkdown(nextContent);
      if (inferred) {
        setTitleDraft(inferred);
      }
    }
  };

  const handleSave = useCallback(async () => {
    if (saving) return;
    let resolvedTitle = titleDraft.trim();
    if (!resolvedTitle && contentDraft.trim()) {
      resolvedTitle = extractTitleFromMarkdown(contentDraft);
      if (resolvedTitle) setTitleDraft(resolvedTitle);
    }
    if (!resolvedTitle) {
      setSaveError('Add a document title before saving.');
      titleInputRef.current?.focus();
      return;
    }

    setSaveError(null);
    setSaving(true);
    try {
      const res = await upsertDoc({
        organizationId,
        projectId,
        ...(!creatingNew && activeDocId ? { documentId: activeDocId } : {}),
        title: resolvedTitle,
        content: contentDraft,
        documentType: typeDraft,
        changeSummary:
          summaryDraft.trim() || (creatingNew ? 'Initial version' : 'Updated document'),
      });
      setSelectedDocId(res.document.id);
      setCreatingNew(false);
      setEditing(false);
      setSummaryDraft('');
      clearDraftStorage();
      setSavedToast(true);
      setTimeout(() => setSavedToast(false), 1800);
    } catch (err) {
      const msg = formatConvexError(err, 'Failed to save document.');
      setSaveError(msg);
      toast.error('Save failed', msg);
    } finally {
      setSaving(false);
    }
  }, [
    saving,
    titleDraft,
    contentDraft,
    upsertDoc,
    organizationId,
    projectId,
    creatingNew,
    activeDocId,
    typeDraft,
    summaryDraft,
    clearDraftStorage,
    toast,
  ]);

  // Ctrl/Cmd + S shortcut while editing
  useEffect(() => {
    if (!editing) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [editing, handleSave]);

  const insertFormatting = (prefix: string, suffix = '', placeholder = '') => {
    const el = textareaRef.current;
    if (!el) {
      handleContentChange(`${contentDraft}${prefix}${placeholder}${suffix}`);
      return;
    }
    const start = el.selectionStart ?? contentDraft.length;
    const end = el.selectionEnd ?? contentDraft.length;
    const selected = contentDraft.slice(start, end) || placeholder;
    const next = `${contentDraft.slice(0, start)}${prefix}${selected}${suffix}${contentDraft.slice(end)}`;
    handleContentChange(next);
    setTimeout(() => {
      el.focus();
      const cursorStart = start + prefix.length;
      el.setSelectionRange(cursorStart, cursorStart + selected.length);
    }, 0);
  };

  const handleToggleReadCheckbox = async (checkboxIndex: number) => {
    if (!activeDoc || !canWrite || togglingCheck) return;
    const nextContent = toggleMarkdownCheckbox(activeDoc.content, checkboxIndex);
    if (nextContent === activeDoc.content) return;
    setTogglingCheck(true);
    try {
      await upsertDoc({
        organizationId,
        projectId,
        documentId: activeDoc.id,
        title: activeDoc.title,
        content: nextContent,
        documentType: activeDoc.documentType,
        changeSummary: 'Toggled checklist item',
      });
    } catch (err) {
      toast.error('Could not update checklist', formatConvexError(err, 'Save failed.'));
    } finally {
      setTogglingCheck(false);
    }
  };

  const handleDuplicateDoc = async () => {
    if (!activeDoc || !canWrite) return;
    try {
      const res = await upsertDoc({
        organizationId,
        projectId,
        title: `${activeDoc.title} (Copy)`,
        content: activeDoc.content,
        documentType: activeDoc.documentType,
        changeSummary: `Duplicated from ${activeDoc.title}`,
      });
      setSelectedDocId(res.document.id);
      setCreatingNew(false);
      setEditing(false);
      toast.success('Document duplicated');
    } catch (err) {
      toast.error('Duplicate failed', formatConvexError(err, 'Could not duplicate document.'));
    }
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

  return (
    <Flex
      flex="1"
      overflow="hidden"
      position="relative"
      onClick={() => {
        if (templateMenuOpen) setTemplateMenuOpen(false);
      }}
    >
      {/* Hidden .md Upload Input (always mounted even when sidebar collapsed) */}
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

      {/* Collapsible Left 264px Grouped Document Tree + Visible .md Dropzone */}
      {sidebarOpen ? (
        <VStack
          w="264px"
          minW="264px"
          bg={dragOverFiles ? 'accent.subtle' : 'bg.sidebar'}
          borderRight="1px solid"
          borderColor={dragOverFiles ? 'accent.solid' : 'border.subtle'}
          align="stretch"
          gap="0"
          position="relative"
          transition="background-color 120ms, border-color 120ms"
          onDragOver={(e) => {
            e.preventDefault();
            if (!dragOverFiles) setDragOverFiles(true);
          }}
          onDragLeave={() => setDragOverFiles(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOverFiles(false);
            if (e.dataTransfer.files?.length) {
              void handleUploadMarkdownFiles(e.dataTransfer.files);
            }
          }}
        >
          {/* Top Search + Upload + New Doc */}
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
              <MagnifyingGlass size={13} color="var(--chakra-colors-fg-muted)" />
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

            {canWrite ? (
              <>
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
                      w="240px"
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
                          h="32px"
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
                          <Text fontSize="12.5px" color="fg.default" truncate>
                            {tpl.label}
                          </Text>
                        </Flex>
                      ))}
                    </Box>
                  ) : null}
                </Box>
              </>
            ) : null}
          </Flex>

          {/* Compact Approval Filter Pills */}
          <HStack
            px="10px"
            py="7px"
            gap="4px"
            borderBottom="1px solid"
            borderColor="border.subtle"
            wrap="wrap"
          >
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'draft', label: 'Draft' },
                { id: 'in_review', label: 'Review' },
                { id: 'approved', label: 'Approved' },
              ] as const
            ).map((opt) => {
              const active = approvalFilter === opt.id;
              return (
                <Button
                  key={opt.id}
                  size="xs"
                  h="22px"
                  px="7px"
                  fontSize="11px"
                  fontWeight={active ? '600' : '500'}
                  variant="ghost"
                  bg={active ? 'bg.surface.active' : 'transparent'}
                  color={active ? 'fg.default' : 'fg.muted'}
                  border="1px solid"
                  borderColor={active ? 'border.strong' : 'transparent'}
                  onClick={() => setApprovalFilter(opt.id)}
                >
                  {opt.label}
                </Button>
              );
            })}
          </HStack>

          {/* Grouped Doc List */}
          <VStack align="stretch" flex="1" overflowY="auto" p="8px" gap="10px">
            {dragOverFiles ? (
              <Flex
                p="14px"
                borderRadius="md"
                border="1px dashed"
                borderColor="accent.solid"
                bg="bg.surface"
                align="center"
                justify="center"
                gap="8px"
              >
                <UploadSimple size={15} color="var(--chakra-colors-accent-solid)" />
                <Text fontSize="12px" fontWeight="600" color="accent.solid">
                  Drop .md files to import
                </Text>
              </Flex>
            ) : null}

            {!docs ? (
              <Text fontSize="12.5px" color="fg.muted" px="6px">
                Loading documents…
              </Text>
            ) : groupedDocs.length === 0 ? (
              <Box px="6px" py="10px">
                <Text fontSize="12.5px" color="fg.muted" mb="6px">
                  {docs.length === 0
                    ? 'No documents yet. Click + or drop a .md file here.'
                    : 'No documents match your filter.'}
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
                          <CaretRight size={11} color="var(--chakra-colors-fg-muted)" />
                        ) : (
                          <CaretDown size={11} color="var(--chakra-colors-fg-muted)" />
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
                              _hover={{
                                bg: isSelected ? 'bg.surface.active' : 'bg.surface.hover',
                                color: 'fg.default',
                              }}
                              onClick={() => {
                                runWithDiscardGuard(() => {
                                  setCreatingNew(false);
                                  setEditing(false);
                                  setSelectedDocId(doc.id);
                                  setCompareVersionNum(null);
                                });
                              }}
                            >
                              <HStack gap="7px" minW="0">
                                <FileText size={14} />
                                <Text
                                  fontSize="13px"
                                  fontWeight={isSelected ? '500' : '400'}
                                  truncate
                                >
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
                                      doc.approvalStatus === 'approved'
                                        ? 'success.fg'
                                        : 'warning.fg'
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
      ) : null}

      {/* Center: Studio Reading / Writing Canvas */}
      <Flex flex="1" direction="column" overflow="hidden" bg="bg.canvas">
        {creatingNew || activeDoc ? (
          <>
            {/* Crisp Top Action Bar */}
            <Flex
              h="48px"
              px="16px"
              align="center"
              justify="space-between"
              gap="10px"
              bg="bg.surface"
              borderBottom="1px solid"
              borderColor="border.subtle"
              flexShrink={0}
            >
              <HStack gap="8px" minW="0">
                <Button
                  size="xs"
                  variant="ghost"
                  px="6px"
                  h="28px"
                  color="fg.secondary"
                  title={sidebarOpen ? 'Hide docs sidebar (Focus Mode)' : 'Show docs sidebar'}
                  onClick={() => setSidebarOpen((v) => !v)}
                >
                  <SidebarSimple size={15} />
                </Button>

                {creatingNew ? (
                  <HStack gap="7px">
                    <Text fontSize="13.5px" fontWeight="600" color="fg.default">
                      New Document
                    </Text>
                    {isDirty ? (
                      <Text
                        fontFamily="mono"
                        fontSize="10px"
                        px="6px"
                        py="1px"
                        borderRadius="full"
                        bg="warning.bg"
                        color="warning.fg"
                      >
                        Unsaved
                      </Text>
                    ) : null}
                  </HStack>
                ) : activeDoc ? (
                  <>
                    <Text fontSize="13.5px" fontWeight="600" truncate>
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
                    <Text fontFamily="mono" fontSize="11px" color="fg.muted" flexShrink={0}>
                      v{activeDoc.currentVersion}
                    </Text>
                    {isDirty ? (
                      <Text
                        fontFamily="mono"
                        fontSize="10px"
                        px="6px"
                        py="1px"
                        borderRadius="full"
                        bg="warning.bg"
                        color="warning.fg"
                        flexShrink={0}
                      >
                        Unsaved
                      </Text>
                    ) : savedToast ? (
                      <HStack gap="3px" color="success.fg" fontSize="11.5px" flexShrink={0}>
                        <Check size={12} weight="bold" />
                        <Text>Saved</Text>
                      </HStack>
                    ) : null}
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
                    >
                      {(['write', 'split', 'preview'] as const).map((m) => (
                        <Button
                          key={m}
                          size="xs"
                          h="24px"
                          px="8px"
                          bg={editorMode === m ? 'bg.surface.active' : 'transparent'}
                          color={editorMode === m ? 'fg.default' : 'fg.secondary'}
                          textTransform="capitalize"
                          onClick={() => {
                            setEditorMode(m);
                            if (m === 'split') setSidebarOpen(false);
                          }}
                        >
                          {m}
                        </Button>
                      ))}
                    </HStack>

                    <Button
                      size="xs"
                      h="28px"
                      variant="ghost"
                      onClick={() => {
                        runWithDiscardGuard(() => {
                          setEditing(false);
                          setCreatingNew(false);
                          setSaveError(null);
                        });
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      size="xs"
                      h="28px"
                      px="12px"
                      bg="accent.solid"
                      color="#FFFFFF"
                      _hover={{ bg: 'accent.hover' }}
                      disabled={saving}
                      onClick={() => void handleSave()}
                      title="Save document (Ctrl/Cmd + S)"
                    >
                      {saving ? 'Saving…' : 'Save'}
                    </Button>
                  </>
                ) : activeDoc ? (
                  <>
                    {canWrite && (activeDoc.approvalStatus ?? 'draft') === 'draft' ? (
                      <Button
                        size="xs"
                        h="28px"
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
                        h="28px"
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
                        Approve
                      </Button>
                    ) : null}

                    {canWrite && (activeDoc.approvalStatus ?? 'draft') !== 'draft' ? (
                      <Button
                        size="xs"
                        h="28px"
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

                    <Button
                      size="xs"
                      h="28px"
                      variant="ghost"
                      px="7px"
                      title="Copy raw Markdown"
                      onClick={() => {
                        void navigator.clipboard.writeText(activeDoc.content);
                        setCopiedMd(true);
                        setTimeout(() => setCopiedMd(false), 1400);
                      }}
                    >
                      {copiedMd ? <Check size={14} /> : <Copy size={14} />}
                    </Button>

                    <Button
                      size="xs"
                      h="28px"
                      variant="ghost"
                      px="7px"
                      title="Download .md file"
                      onClick={handleExportMarkdown}
                    >
                      <DownloadSimple size={14} />
                    </Button>

                    {canWrite ? (
                      <Button
                        size="xs"
                        h="28px"
                        variant="ghost"
                        px="7px"
                        title="Duplicate document"
                        onClick={() => void handleDuplicateDoc()}
                      >
                        <CopySimple size={14} />
                      </Button>
                    ) : null}

                    <Button
                      size="xs"
                      h="28px"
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
                        h="28px"
                        variant="ghost"
                        px="7px"
                        color="danger.fg"
                        _hover={{ bg: 'danger.bg' }}
                        title="Delete document"
                        onClick={() => {
                          setPendingConfirm({
                            title: `Delete “${activeDoc.title}”?`,
                            description:
                              'This permanently removes the document and all of its version history.',
                            confirmLabel: 'Delete Document',
                            tone: 'danger',
                            onConfirm: async () => {
                              try {
                                await deleteDoc({ organizationId, documentId: activeDoc.id });
                                setSelectedDocId(null);
                                setHistoryOpen(false);
                                toast.success('Document deleted');
                              } catch (err) {
                                toast.error(
                                  'Delete failed',
                                  formatConvexError(err, 'Could not delete document.'),
                                );
                              }
                            },
                          });
                        }}
                      >
                        <Trash size={14} />
                      </Button>
                    ) : null}

                    {canWrite ? (
                      <Button
                        size="xs"
                        h="28px"
                        px="11px"
                        bg="accent.solid"
                        color="#FFFFFF"
                        _hover={{ bg: 'accent.hover' }}
                        onClick={() => {
                          let nextTitle = activeDoc.title;
                          let nextType = activeDoc.documentType;
                          let nextContent = activeDoc.content;
                          let nextSummary = '';
                          try {
                            const savedDraft = window.sessionStorage.getItem(
                              `synko.docDraft:${projectId}:${activeDoc.id}`,
                            );
                            if (savedDraft) {
                              const parsed = JSON.parse(savedDraft) as {
                                titleDraft?: string;
                                typeDraft?: DocumentType;
                                contentDraft?: string;
                                summaryDraft?: string;
                              };
                              if (parsed.contentDraft !== undefined) {
                                nextTitle = parsed.titleDraft ?? nextTitle;
                                nextType = parsed.typeDraft ?? nextType;
                                nextContent = parsed.contentDraft;
                                nextSummary = parsed.summaryDraft ?? '';
                                toast.info('Restored unsaved draft from this session');
                              }
                            }
                          } catch {
                            // ignore
                          }
                          setTitleDraft(nextTitle);
                          setTypeDraft(nextType);
                          setContentDraft(nextContent);
                          setSummaryDraft(nextSummary);
                          setSaveError(null);
                          setEditorMode('write');
                          setEditing(true);
                        }}
                      >
                        <PencilSimple size={13} />
                        Edit
                      </Button>
                    ) : null}
                  </>
                ) : null}
              </HStack>
            </Flex>

            {/* Editor Mode: Clean Notion/Linear Document Canvas */}
            {editing ? (
              <Flex flex="1" direction="column" overflow="hidden">
                <Flex
                  flex="1"
                  direction="column"
                  overflow="hidden"
                  px={editorMode === 'split' ? '18px' : { base: '18px', md: '32px' }}
                  pt="18px"
                  pb="12px"
                  maxW={editorMode === 'split' ? '100%' : '940px'}
                  w="100%"
                  mx="auto"
                  gap="10px"
                >
                  {/* Borderless Prominent Title + Inline Meta Row */}
                  <Box>
                    <Input
                      ref={titleInputRef}
                      placeholder="Untitled document (or paste Markdown with a # Heading)…"
                      value={titleDraft}
                      onChange={(e) => {
                        setTitleDraft(e.target.value);
                        if (saveError) setSaveError(null);
                      }}
                      fontSize="24px"
                      fontWeight="600"
                      letterSpacing="-0.02em"
                      h="40px"
                      px="0"
                      bg="transparent"
                      border="none"
                      _focusVisible={{ outline: 'none', boxShadow: 'none' }}
                    />
                    {saveError ? (
                      <Text fontSize="12px" color="danger.fg" mt="2px">
                        {saveError}
                      </Text>
                    ) : null}

                    <Flex
                      align="center"
                      justify="space-between"
                      gap="10px"
                      wrap="wrap"
                      mt="6px"
                      pb="10px"
                      borderBottom="1px solid"
                      borderColor="border.subtle"
                    >
                      <HStack gap="8px" wrap="wrap">
                        <select
                          aria-label="Document type"
                          value={typeDraft}
                          onChange={(e) => setTypeDraft(e.target.value as DocumentType)}
                          style={{
                            ...nativeSelectStyle,
                            width: '150px',
                            height: '28px',
                            fontSize: '12px',
                          }}
                        >
                          <option value="architecture">Architecture</option>
                          <option value="technical_spec">Technical Spec</option>
                          <option value="requirement">Requirement</option>
                          <option value="meeting_notes">Meeting Notes</option>
                          <option value="general">General / QA</option>
                        </select>
                        <Input
                          h="28px"
                          w={{ base: '180px', md: '260px' }}
                          fontSize="12px"
                          placeholder="Optional version note (e.g. Added QA sign-off)…"
                          value={summaryDraft}
                          onChange={(e) => setSummaryDraft(e.target.value)}
                        />
                      </HStack>

                      {/* Lightweight Markdown Formatting Toolbar */}
                      {editorMode !== 'preview' ? (
                        <HStack gap="2px" wrap="wrap">
                          <Button
                            type="button"
                            size="xs"
                            h="26px"
                            px="6px"
                            variant="ghost"
                            title="Heading 1"
                            onClick={() => insertFormatting('# ', '', 'Heading')}
                          >
                            <TextHOne size={14} />
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            h="26px"
                            px="6px"
                            variant="ghost"
                            title="Heading 2"
                            onClick={() => insertFormatting('## ', '', 'Section')}
                          >
                            <TextHTwo size={14} />
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            h="26px"
                            px="6px"
                            variant="ghost"
                            title="Bold"
                            onClick={() => insertFormatting('**', '**', 'bold text')}
                          >
                            <TextB size={14} />
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            h="26px"
                            px="6px"
                            variant="ghost"
                            title="Italic"
                            onClick={() => insertFormatting('*', '*', 'italic')}
                          >
                            <TextItalic size={14} />
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            h="26px"
                            px="6px"
                            variant="ghost"
                            title="Code block"
                            onClick={() => insertFormatting('\n```ts\n', '\n```\n', '// code')}
                          >
                            <Code size={14} />
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            h="26px"
                            px="6px"
                            variant="ghost"
                            title="Checklist item"
                            onClick={() => insertFormatting('\n- [ ] ', '', 'Checklist item')}
                          >
                            <CheckSquare size={14} />
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            h="26px"
                            px="6px"
                            variant="ghost"
                            title="Insert table"
                            onClick={() =>
                              insertFormatting(
                                '\n| Column 1 | Column 2 | Status |\n|---|---|---|\n| ',
                                ' | Details | Pending |\n',
                                'Item',
                              )
                            }
                          >
                            <Table size={14} />
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            h="26px"
                            px="6px"
                            variant="ghost"
                            title="Callout / Quote"
                            onClick={() => insertFormatting('\n> ', '', 'Important note')}
                          >
                            <Quotes size={14} />
                          </Button>
                        </HStack>
                      ) : null}
                    </Flex>
                  </Box>

                  {/* Main Editor / Split / Preview Panes */}
                  <Flex flex="1" gap="16px" overflow="hidden" minH="0">
                    {editorMode !== 'preview' ? (
                      <Textarea
                        ref={textareaRef}
                        flex="1"
                        minW="0"
                        h="100%"
                        p="16px"
                        bg="bg.surface"
                        border="1px solid"
                        borderColor="border.subtle"
                        borderRadius="md"
                        fontFamily="mono"
                        fontSize="13.5px"
                        lineHeight="22px"
                        resize="none"
                        placeholder="Write or paste Markdown here… (GFM tables, checklists - [ ], code blocks, and SYNK-12 task keys are supported)"
                        value={contentDraft}
                        onChange={(e) => handleContentChange(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Tab') {
                            e.preventDefault();
                            insertFormatting('  ');
                          }
                        }}
                        _focusVisible={{ borderColor: 'accent.solid', outline: 'none' }}
                      />
                    ) : null}

                    {editorMode !== 'write' ? (
                      <Box
                        flex="1"
                        minW="0"
                        h="100%"
                        overflowY="auto"
                        p="22px"
                        bg="bg.surface"
                        border="1px solid"
                        borderColor="border.subtle"
                        borderRadius="md"
                      >
                        <MarkdownRenderer content={contentDraft} onOpenTask={onOpenTask} />
                      </Box>
                    ) : null}
                  </Flex>
                </Flex>

                {/* Crisp Bottom Status Footer */}
                <Flex
                  h="32px"
                  px="18px"
                  align="center"
                  justify="space-between"
                  bg="bg.surface"
                  borderTop="1px solid"
                  borderColor="border.subtle"
                  fontFamily="mono"
                  fontSize="11px"
                  color="fg.muted"
                  flexShrink={0}
                >
                  <HStack gap="12px">
                    <Text>{readingStats.words} words</Text>
                    <Text>·</Text>
                    <Text>{readingStats.minutes} min read</Text>
                    {checklistStats.total > 0 ? (
                      <>
                        <Text>·</Text>
                        <Text color="fg.secondary">
                          {checklistStats.checked}/{checklistStats.total} checks
                        </Text>
                      </>
                    ) : null}
                  </HStack>
                  <Text>Ctrl/Cmd + S to save</Text>
                </Flex>
              </Flex>
            ) : activeDoc ? (
              /* Reading Mode: Spacious Living Document Canvas + Optional TOC Rail */
              <Flex flex="1" overflow="hidden">
                <Box flex="1" overflowY="auto" px={{ base: '20px', md: '36px' }} py="28px">
                  <Box maxW="860px" mx="auto">
                    {/* Prominent Document Header */}
                    <Box mb="20px" pb="16px" borderBottom="1px solid" borderColor="border.subtle">
                      <HStack gap="8px" mb="8px" wrap="wrap">
                        <Text
                          px="7px"
                          py="1px"
                          borderRadius="xs"
                          bg="bg.surface"
                          border="1px solid"
                          borderColor="border.subtle"
                          fontFamily="mono"
                          fontSize="10.5px"
                          color="fg.secondary"
                        >
                          {DOC_TYPE_META[activeDoc.documentType].label}
                        </Text>
                        <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                          /{activeDoc.slug}
                        </Text>
                        <Text color="fg.muted">·</Text>
                        <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                          {readingStats.words} words ({readingStats.minutes} min read)
                        </Text>
                        <Text color="fg.muted">·</Text>
                        <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                          updated {formatRelativeTime(activeDoc.updatedAt)}
                        </Text>
                      </HStack>

                      <Text
                        fontSize="28px"
                        fontWeight="600"
                        letterSpacing="-0.025em"
                        lineHeight="36px"
                        color="fg.default"
                        mb="10px"
                      >
                        {activeDoc.title}
                      </Text>

                      <HStack gap="10px" wrap="wrap">
                        <ActorBadge
                          actorType={activeDoc.lastActorType}
                          label={activeDoc.updatedBy?.displayName}
                        />
                        {activeDoc.approvalStatus === 'approved' && activeDoc.approvedBy ? (
                          <HStack gap="5px" fontSize="12px" color="success.fg">
                            <ShieldCheck size={13} />
                            <Text>
                              Approved by {activeDoc.approvedBy.displayName}
                              {activeDoc.approvedAt
                                ? ` · ${formatRelativeTime(activeDoc.approvedAt)}`
                                : ''}
                            </Text>
                          </HStack>
                        ) : null}
                      </HStack>
                    </Box>

                    {/* Living Checklist Progress Bar (for QA checklists & specs with - [ ]) */}
                    {checklistStats.total > 0 ? (
                      <Box
                        mb="18px"
                        p="12px 14px"
                        bg="bg.surface"
                        border="1px solid"
                        borderColor="border.subtle"
                        borderRadius="md"
                      >
                        <Flex
                          justify="space-between"
                          align="center"
                          gap="10px"
                          wrap="wrap"
                          mb="8px"
                        >
                          <HStack gap="8px">
                            <CheckSquare size={15} color="var(--chakra-colors-accent-solid)" />
                            <Text fontSize="12.5px" fontWeight="600" color="fg.default">
                              Checklist Progress
                            </Text>
                            <Text fontFamily="mono" fontSize="11.5px" color="fg.secondary">
                              {checklistStats.checked}/{checklistStats.total} (
                              {Math.round((checklistStats.checked / checklistStats.total) * 100)}%)
                            </Text>
                            {canWrite ? (
                              <Text fontSize="11.5px" color="fg.muted">
                                · Click any checkbox below to toggle
                              </Text>
                            ) : null}
                          </HStack>

                          {checklistInfo.checklistCount > 0 && canWrite ? (
                            <Button
                              size="xs"
                              h="24px"
                              bg="accent.subtle"
                              color="accent.solid"
                              border="1px solid"
                              borderColor="accent.border"
                              onClick={() => setChecklistImportOpen(true)}
                            >
                              <CheckSquare size={12} />
                              Extract {checklistInfo.checklistCount} Task
                              {checklistInfo.checklistCount === 1 ? '' : 's'}
                            </Button>
                          ) : null}
                        </Flex>
                        <Box h="5px" borderRadius="full" bg="bg.canvas" overflow="hidden">
                          <Box
                            h="100%"
                            borderRadius="full"
                            bg={
                              checklistStats.checked === checklistStats.total
                                ? 'status.done'
                                : 'accent.solid'
                            }
                            w={`${Math.round((checklistStats.checked / checklistStats.total) * 100)}%`}
                            transition="width 180ms ease"
                          />
                        </Box>
                      </Box>
                    ) : null}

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
                          <Link size={14} color="var(--chakra-colors-fg-muted)" />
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
                              {canWrite ? (
                                <chakra.button
                                  type="button"
                                  cursor="pointer"
                                  color="fg.muted"
                                  bg="transparent"
                                  border="none"
                                  p="0"
                                  display="inline-flex"
                                  alignItems="center"
                                  _hover={{ color: 'danger.fg' }}
                                  title="Unlink task"
                                  onClick={() =>
                                    void linkTaskMutation({
                                      organizationId,
                                      action: 'remove',
                                      taskRef: lt.key,
                                      documentId: activeDoc.id,
                                    }).catch((err) =>
                                      toast.error(
                                        'Unlink failed',
                                        formatConvexError(err, 'Could not unlink task.'),
                                      ),
                                    )
                                  }
                                >
                                  <LinkBreak size={11} />
                                </chakra.button>
                              ) : null}
                            </HStack>
                          ))}
                        </HStack>

                        {canWrite ? (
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
                        ) : null}
                      </Flex>

                      {taskLinkError ? (
                        <Text fontSize="11.5px" color="danger.fg" mt="6px">
                          {taskLinkError}
                        </Text>
                      ) : null}
                    </Box>

                    {/* Rendered GFM Markdown (interactive checkboxes + wide-table scroll + clickable task keys) */}
                    <Box
                      p={{ base: '18px', md: '28px' }}
                      bg="bg.surface"
                      border="1px solid"
                      borderColor="border.subtle"
                      borderRadius="lg"
                    >
                      <MarkdownRenderer
                        content={activeDoc.content}
                        onToggleCheckbox={
                          canWrite ? (idx) => void handleToggleReadCheckbox(idx) : undefined
                        }
                        onOpenTask={onOpenTask}
                      />
                    </Box>
                  </Box>
                </Box>

                {/* Right-Rail Table of Contents (auto-shown for specs with 2+ headings) */}
                {!historyOpen && headings.length >= 2 ? (
                  <Box
                    w="210px"
                    minW="210px"
                    p="20px 14px"
                    bg="bg.surface"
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
                    <VStack align="stretch" gap="5px">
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
            <VStack gap="12px" maxW="420px" textAlign="center">
              <FileText size={28} color="var(--chakra-colors-fg-muted)" />
              <Text fontSize="15px" fontWeight="600" color="fg.default">
                Project Knowledge Base
              </Text>
              <Text fontSize="13px" color="fg.muted">
                Write specs, QA checklists, ADRs, or STRIDE threat models — or drag &amp; drop
                existing `.md` files directly into the sidebar.
              </Text>
              {canWrite ? (
                <HStack gap="8px" pt="4px">
                  <Button
                    size="sm"
                    bg="accent.solid"
                    color="#FFFFFF"
                    _hover={{ bg: 'accent.hover' }}
                    onClick={() => startNewDoc()}
                  >
                    <Plus size={14} />
                    New Document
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
              ) : null}
            </VStack>
          </Flex>
        )}
      </Flex>

      {/* Version History & Diff Drawer (vN vs vN-1 OR vs Head) */}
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
            h="48px"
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

                  {canWrite && comparedVersion.versionNumber !== activeDoc.currentVersion ? (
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

      <ConfirmDialog
        open={Boolean(pendingConfirm)}
        title={pendingConfirm?.title ?? ''}
        description={pendingConfirm?.description ?? ''}
        confirmLabel={pendingConfirm?.confirmLabel}
        tone={pendingConfirm?.tone}
        busy={confirmBusy}
        onCancel={() => setPendingConfirm(null)}
        onConfirm={async () => {
          if (!pendingConfirm) return;
          setConfirmBusy(true);
          try {
            await pendingConfirm.onConfirm();
            setPendingConfirm(null);
          } finally {
            setConfirmBusy(false);
          }
        }}
      />
    </Flex>
  );
}
