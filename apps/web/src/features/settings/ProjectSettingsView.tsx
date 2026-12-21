import { Box, Button, Flex, HStack, Input, Text, Textarea, VStack } from '@chakra-ui/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { Archive, GearSix, PlugsConnected, Trash } from '@phosphor-icons/react';
import type { OrgRole, ProjectStatus } from '@synko/shared';
import { useMutation, useQuery } from 'convex/react';
import { useEffect, useState, type FormEvent } from 'react';
import { formatConvexError, nativeSelectStyle } from '../../lib/format';
import { McpConnectionsView } from '../mcp-settings/McpConnectionsView';
import { ProjectMembersCard } from '../overview/ProjectMembersCard';

interface ProjectSettingsViewProps {
  organizationId: Id<'organizations'>;
  projectId: Id<'projects'>;
  effectiveRole: OrgRole;
  canAdmin: boolean;
  isWorkspaceOwner: boolean;
  initialSection?: 'general' | 'mcp';
  onProjectDeleted: () => void;
}

export function ProjectSettingsView({
  organizationId,
  projectId,
  effectiveRole,
  canAdmin,
  isWorkspaceOwner,
  initialSection = 'general',
  onProjectDeleted,
}: ProjectSettingsViewProps) {
  const [section, setSection] = useState<'general' | 'mcp'>(initialSection);
  const brief = useQuery(api.api.reporting.getProjectBrief, { organizationId, projectId });
  const membersData = useQuery(api.api.projects.listMembers, { organizationId, projectId });
  const updateProject = useMutation(api.api.projects.update);
  const archiveProject = useMutation(api.api.projects.archive);
  const removeProject = useMutation(api.api.projects.remove);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<ProjectStatus>('active');
  const [leadId, setLeadId] = useState<string>('');
  const [startDate, setStartDate] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [confirmDeleteKey, setConfirmDeleteKey] = useState('');
  const [dangerBusy, setDangerBusy] = useState(false);
  const [dangerError, setDangerError] = useState<string | null>(null);

  useEffect(() => {
    setSection(initialSection);
  }, [initialSection, projectId]);

  useEffect(() => {
    if (!brief) return;
    setName(brief.project.name);
    setDescription(brief.project.description);
    setStatus(brief.project.status);
    setLeadId(brief.project.lead?.profileId ?? '');
    setStartDate(brief.project.startDate ?? '');
    setTargetDate(brief.project.targetDate ?? '');
  }, [
    brief?.project.id,
    brief?.project.name,
    brief?.project.description,
    brief?.project.status,
    brief?.project.lead?.profileId,
    brief?.project.startDate,
    brief?.project.targetDate,
  ]);

  if (!brief) {
    return (
      <Box p="28px">
        <Text fontSize="13px" color="fg.muted">
          Loading project settings…
        </Text>
      </Box>
    );
  }

  const handleSaveGeneral = async (e: FormEvent) => {
    e.preventDefault();
    if (!canAdmin) return;
    setError(null);
    setSaving(true);
    setSavedNotice(false);
    try {
      await updateProject({
        organizationId,
        projectId,
        name: name.trim(),
        description: description.trim(),
        status,
        leadId: leadId ? (leadId as Id<'profiles'>) : null,
        startDate: startDate || null,
        targetDate: targetDate || null,
      });
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2000);
    } catch (err) {
      setError(formatConvexError(err, 'Failed to save project settings.'));
    } finally {
      setSaving(false);
    }
  };

  const handleArchive = async () => {
    setDangerError(null);
    setDangerBusy(true);
    try {
      await archiveProject({ organizationId, projectId });
    } catch (err) {
      setDangerError(formatConvexError(err, 'Failed to archive project.'));
    } finally {
      setDangerBusy(false);
    }
  };

  const handleDelete = async () => {
    setDangerError(null);
    setDangerBusy(true);
    try {
      await removeProject({
        organizationId,
        projectId,
        confirmKey: confirmDeleteKey.trim().toUpperCase(),
      });
      onProjectDeleted();
    } catch (err) {
      setDangerError(formatConvexError(err, 'Failed to delete project.'));
    } finally {
      setDangerBusy(false);
    }
  };

  return (
    <Box p="28px" maxW="920px">
      <HStack gap="8px" mb="4px">
        <GearSix size={18} color="var(--chakra-colors-fg-secondary)" />
        <Text fontSize="22px" fontWeight="600" letterSpacing="-0.02em">
          Project Settings
        </Text>
        <Text
          fontFamily="mono"
          fontSize="11.5px"
          px="7px"
          py="2px"
          borderRadius="sm"
          bg="bg.surface"
          border="1px solid"
          borderColor="border.subtle"
          color="fg.secondary"
        >
          {brief.project.key}
        </Text>
      </HStack>
      <Text fontSize="13.5px" color="fg.secondary" mb="16px">
        Manage access, project-only invites, MCP AI agents, and configuration for{' '}
        <Text as="span" fontWeight="600" color="fg.default">
          {brief.project.name}
        </Text>
        .
      </Text>

      {/* Sub-Tabs: General & Access | MCP & AI Agents */}
      <HStack
        gap="4px"
        p="3px"
        mb="20px"
        w="fit-content"
        bg="bg.surface"
        border="1px solid"
        borderColor="border.subtle"
        borderRadius="md"
      >
        <Button
          size="xs"
          h="28px"
          px="11px"
          variant="ghost"
          fontWeight={section === 'general' ? '600' : '500'}
          bg={section === 'general' ? 'bg.surface.active' : 'transparent'}
          color={section === 'general' ? 'fg.default' : 'fg.secondary'}
          onClick={() => setSection('general')}
        >
          <GearSix size={13} />
          General & Access
        </Button>
        <Button
          size="xs"
          h="28px"
          px="11px"
          variant="ghost"
          fontWeight={section === 'mcp' ? '600' : '500'}
          bg={section === 'mcp' ? 'bg.surface.active' : 'transparent'}
          color={section === 'mcp' ? 'fg.default' : 'fg.secondary'}
          onClick={() => setSection('mcp')}
        >
          <PlugsConnected size={13} />
          MCP & AI Agents
        </Button>
      </HStack>

      {section === 'mcp' ? (
        <McpConnectionsView
          organizationId={organizationId}
          role={effectiveRole}
          projectContext={{
            id: projectId,
            key: brief.project.key,
            name: brief.project.name,
          }}
          embedded
        />
      ) : (
      <VStack align="stretch" gap="18px">
        {/* 1. Access, Visibility & Project-Only Invites */}
        <ProjectMembersCard organizationId={organizationId} projectId={projectId} />

        {/* 2. General Configuration */}
        <Box
          bg="bg.surface"
          border="1px solid"
          borderColor="border.subtle"
          borderRadius="md"
          p="16px"
        >
          <Text fontSize="13px" fontWeight="600" letterSpacing="-0.01em" mb="12px">
            General
          </Text>
          <form onSubmit={(e) => void handleSaveGeneral(e)}>
            <VStack align="stretch" gap="12px">
              <Flex gap="12px" wrap="wrap">
                <Box flex="2" minW="220px">
                  <Text fontSize="11.5px" color="fg.secondary" mb="4px">
                    Project Name
                  </Text>
                  <Input
                    size="sm"
                    bg="bg.input"
                    borderColor="border.default"
                    value={name}
                    disabled={!canAdmin}
                    onChange={(e) => setName(e.target.value)}
                    required
                  />
                </Box>
                <Box flex="1" minW="160px">
                  <Text fontSize="11.5px" color="fg.secondary" mb="4px">
                    Status
                  </Text>
                  <select
                    value={status}
                    disabled={!canAdmin}
                    style={{ ...nativeSelectStyle, width: '100%', height: '32px' }}
                    onChange={(e) => setStatus(e.target.value as ProjectStatus)}
                  >
                    <option value="planning">Planning</option>
                    <option value="active">Active</option>
                    <option value="on_hold">On Hold</option>
                    <option value="completed">Completed</option>
                    <option value="archived">Archived</option>
                  </select>
                </Box>
                <Box flex="1" minW="160px">
                  <Text fontSize="11.5px" color="fg.secondary" mb="4px">
                    Project Lead
                  </Text>
                  <select
                    value={leadId}
                    disabled={!canAdmin}
                    style={{ ...nativeSelectStyle, width: '100%', height: '32px' }}
                    onChange={(e) => setLeadId(e.target.value)}
                  >
                    <option value="">Unassigned</option>
                    {(membersData?.members ?? []).map((m) => (
                      <option key={m.profileId} value={m.profileId}>
                        {m.displayName}
                      </option>
                    ))}
                  </select>
                </Box>
              </Flex>

              <Box>
                <Text fontSize="11.5px" color="fg.secondary" mb="4px">
                  Description
                </Text>
                <Textarea
                  rows={3}
                  fontSize="13px"
                  bg="bg.input"
                  borderColor="border.default"
                  value={description}
                  disabled={!canAdmin}
                  onChange={(e) => setDescription(e.target.value)}
                />
              </Box>

              <Flex gap="12px" wrap="wrap">
                <Box flex="1" minW="160px">
                  <Text fontSize="11.5px" color="fg.secondary" mb="4px">
                    Start Date
                  </Text>
                  <Input
                    type="date"
                    size="sm"
                    bg="bg.input"
                    borderColor="border.default"
                    value={startDate}
                    disabled={!canAdmin}
                    onChange={(e) => setStartDate(e.target.value)}
                  />
                </Box>
                <Box flex="1" minW="160px">
                  <Text fontSize="11.5px" color="fg.secondary" mb="4px">
                    Target Date
                  </Text>
                  <Input
                    type="date"
                    size="sm"
                    bg="bg.input"
                    borderColor="border.default"
                    value={targetDate}
                    disabled={!canAdmin}
                    onChange={(e) => setTargetDate(e.target.value)}
                  />
                </Box>
              </Flex>

              {error ? (
                <Text fontSize="12px" color="danger.fg">
                  {error}
                </Text>
              ) : null}

              {canAdmin ? (
                <Flex align="center" gap="10px">
                  <Button
                    type="submit"
                    size="xs"
                    h="28px"
                    bg="accent.solid"
                    color="#FFFFFF"
                    _hover={{ bg: 'accent.hover' }}
                    disabled={saving}
                  >
                    {saving ? 'Saving…' : 'Save Changes'}
                  </Button>
                  {savedNotice ? (
                    <Text fontSize="12px" color="status.done">
                      Saved
                    </Text>
                  ) : null}
                </Flex>
              ) : null}
            </VStack>
          </form>
        </Box>

        {/* 3. Danger Zone */}
        {canAdmin ? (
          <Box
            bg="bg.surface"
            border="1px solid"
            borderColor="danger.border"
            borderRadius="md"
            p="16px"
          >
            <Text fontSize="13px" fontWeight="600" color="danger.fg" mb="10px">
              Danger Zone
            </Text>

            {dangerError ? (
              <Text fontSize="12px" color="danger.fg" mb="10px">
                {dangerError}
              </Text>
            ) : null}

            <VStack align="stretch" gap="12px">
              {brief.project.status !== 'archived' ? (
                <Flex justify="space-between" align="center" gap="12px" wrap="wrap">
                  <Box>
                    <Text fontSize="12.5px" fontWeight="500">
                      Archive Project
                    </Text>
                    <Text fontSize="12px" color="fg.muted">
                      Hide this project from the default Active view while preserving all data.
                    </Text>
                  </Box>
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={dangerBusy}
                    onClick={() => void handleArchive()}
                  >
                    <Archive size={13} />
                    Archive
                  </Button>
                </Flex>
              ) : null}

              {isWorkspaceOwner ? (
                <Box pt="10px" borderTop="1px solid" borderColor="border.subtle">
                  <Text fontSize="12.5px" fontWeight="500" mb="2px">
                    Delete Project Permanently
                  </Text>
                  <Text fontSize="12px" color="fg.muted" mb="8px">
                    Type{' '}
                    <Text as="span" fontFamily="mono" color="fg.default">
                      {brief.project.key}
                    </Text>{' '}
                    to permanently delete this project, all tasks, documents, and member links.
                  </Text>
                  <HStack gap="8px" maxW="380px">
                    <Input
                      size="xs"
                      h="28px"
                      fontFamily="mono"
                      bg="bg.input"
                      borderColor="border.default"
                      placeholder={brief.project.key}
                      value={confirmDeleteKey}
                      onChange={(e) => setConfirmDeleteKey(e.target.value.toUpperCase())}
                    />
                    <Button
                      size="xs"
                      h="28px"
                      bg="priority.urgent"
                      color="#FFFFFF"
                      disabled={
                        dangerBusy || confirmDeleteKey.trim().toUpperCase() !== brief.project.key
                      }
                      onClick={() => void handleDelete()}
                    >
                      <Trash size={13} />
                      Delete
                    </Button>
                  </HStack>
                </Box>
              ) : null}
            </VStack>
          </Box>
        ) : null}
      </VStack>
      )}
    </Box>
  );
}
