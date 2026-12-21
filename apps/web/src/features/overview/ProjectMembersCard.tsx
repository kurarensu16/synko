import { Box, Button, Flex, HStack, Input, Text, VStack } from '@chakra-ui/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { Check, Copy, Globe, LinkSimple, LockSimple, Trash, UserPlus } from '@phosphor-icons/react';
import type { ProjectRole, ProjectVisibility } from '@synko/shared';
import { useMutation, useQuery } from 'convex/react';
import { useState } from 'react';
import { formatConvexError, nativeSelectStyle } from '../../lib/format';

interface ProjectMembersCardProps {
  organizationId: Id<'organizations'>;
  projectId: Id<'projects'>;
}

export function ProjectMembersCard({ organizationId, projectId }: ProjectMembersCardProps) {
  const data = useQuery(api.api.projects.listMembers, { organizationId, projectId });
  const projectInvites = useQuery(
    api.api.organizations.listInvites,
    data?.canManage ? { organizationId, projectId } : 'skip',
  );

  const updateProject = useMutation(api.api.projects.update);
  const addMember = useMutation(api.api.projects.addMember);
  const updateMemberRole = useMutation(api.api.projects.updateMemberRole);
  const removeMember = useMutation(api.api.projects.removeMember);
  const createInvite = useMutation(api.api.organizations.createInvite);
  const revokeInvite = useMutation(api.api.organizations.revokeInvite);

  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const [addRole, setAddRole] = useState<ProjectRole>('member');
  const [inviteRole, setInviteRole] = useState<ProjectRole>('member');
  const [inviteEmail, setInviteEmail] = useState('');
  const [createdInviteUrl, setCreatedInviteUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!data) return null;

  const isPrivate = data.visibility === 'private';

  const handleToggleVisibility = async (next: ProjectVisibility) => {
    if (next === data.visibility || !data.canManage) return;
    setError(null);
    setBusy(true);
    try {
      await updateProject({ organizationId, projectId, visibility: next });
    } catch (err) {
      setError(formatConvexError(err, 'Failed to update project visibility.'));
    } finally {
      setBusy(false);
    }
  };

  const handleAddWorkspaceMember = async () => {
    if (!selectedUserId) return;
    setError(null);
    setBusy(true);
    try {
      await addMember({
        organizationId,
        projectId,
        targetUserId: selectedUserId as Id<'users'>,
        role: addRole,
      });
      setSelectedUserId('');
    } catch (err) {
      setError(formatConvexError(err, 'Failed to add member to project.'));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateProjectInvite = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await createInvite({
        organizationId,
        role: 'viewer',
        projectId,
        projectRole: inviteRole,
        ...(inviteEmail.trim() ? { email: inviteEmail.trim() } : {}),
      });
      const url = `${window.location.origin}/?invite=${encodeURIComponent(res.rawToken)}`;
      setCreatedInviteUrl(url);
      setInviteEmail('');
      setCopied(false);
    } catch (err) {
      setError(formatConvexError(err, 'Failed to create project invite link.'));
    } finally {
      setBusy(false);
    }
  };

  const handleCopyInvite = async () => {
    if (!createdInviteUrl) return;
    try {
      await navigator.clipboard.writeText(createdInviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const activeInvites = (projectInvites ?? []).filter((i) => i.status === 'active');

  return (
    <Box
      id="project-members"
      bg="bg.surface"
      border="1px solid"
      borderColor="border.subtle"
      borderRadius="md"
      p="14px"
    >
      <Flex justify="space-between" align="center" wrap="wrap" gap="10px" mb="12px">
        <HStack gap="8px">
          <Text fontSize="13px" fontWeight="600" letterSpacing="-0.01em">
            Project Access &amp; Members
          </Text>
          <HStack
            gap="4px"
            px="6px"
            py="2px"
            borderRadius="sm"
            bg={isPrivate ? 'bg.input' : 'accent.subtle'}
            border="1px solid"
            borderColor={isPrivate ? 'border.default' : 'accent.border'}
            color={isPrivate ? 'fg.secondary' : 'accent.solid'}
          >
            {isPrivate ? <LockSimple size={11} /> : <Globe size={11} />}
            <Text fontSize="11px" fontWeight="500">
              {isPrivate ? 'Private' : 'Workspace'}
            </Text>
          </HStack>
        </HStack>

        {data.canManage ? (
          <HStack gap="4px">
            <Button
              size="xs"
              h="26px"
              variant={isPrivate ? 'solid' : 'ghost'}
              bg={isPrivate ? 'bg.surface.active' : 'transparent'}
              color={isPrivate ? 'fg.default' : 'fg.muted'}
              border="1px solid"
              borderColor={isPrivate ? 'border.default' : 'transparent'}
              disabled={busy}
              onClick={() => void handleToggleVisibility('private')}
            >
              <LockSimple size={12} />
              Private
            </Button>
            <Button
              size="xs"
              h="26px"
              variant={!isPrivate ? 'solid' : 'ghost'}
              bg={!isPrivate ? 'bg.surface.active' : 'transparent'}
              color={!isPrivate ? 'fg.default' : 'fg.muted'}
              border="1px solid"
              borderColor={!isPrivate ? 'border.default' : 'transparent'}
              disabled={busy}
              onClick={() => void handleToggleVisibility('workspace')}
            >
              <Globe size={12} />
              Workspace
            </Button>
          </HStack>
        ) : null}
      </Flex>

      <Text fontSize="12px" color="fg.muted" mb="12px">
        {isPrivate
          ? 'Only explicit project members (and the workspace owner) can view or edit this project.'
          : 'All members of this workspace can access this project. Explicit roles below override defaults.'}
      </Text>

      {error ? (
        <Text fontSize="12px" color="danger.fg" mb="10px">
          {error}
        </Text>
      ) : null}

      <VStack align="stretch" gap="0" borderTop="1px solid" borderColor="border.subtle" mb="12px">
        {data.members.map((m) => (
          <Flex
            key={m.userId}
            align="center"
            justify="space-between"
            gap="10px"
            py="7px"
            borderBottom="1px solid"
            borderColor="border.subtle"
          >
            <Box minW="0">
              <HStack gap="6px" wrap="wrap">
                <Text fontSize="12.5px" fontWeight="500" truncate>
                  {m.displayName}
                </Text>
                {m.accessScope === 'workspace_owner' ? (
                  <Text
                    fontFamily="mono"
                    fontSize="10px"
                    color="fg.muted"
                    px="5px"
                    py="1px"
                    borderRadius="xs"
                    bg="bg.input"
                    border="1px solid"
                    borderColor="border.subtle"
                    title="Owns this workspace and automatically sees all projects"
                  >
                    WORKSPACE OWNER
                  </Text>
                ) : m.accessScope === 'project_guest' ? (
                  <Text
                    fontFamily="mono"
                    fontSize="10px"
                    color="agent.tint"
                    px="5px"
                    py="1px"
                    borderRadius="xs"
                    bg="agent.subtle"
                    border="1px solid"
                    borderColor="agent.border"
                    title="Invited only to specific project(s); other private projects stay hidden"
                  >
                    PROJECT ONLY
                  </Text>
                ) : (
                  <Text
                    fontFamily="mono"
                    fontSize="10px"
                    color="accent.solid"
                    px="5px"
                    py="1px"
                    borderRadius="xs"
                    bg="accent.subtle"
                    border="1px solid"
                    borderColor="accent.border"
                    title="Core workspace team member"
                  >
                    WORKSPACE TEAM
                  </Text>
                )}
              </HStack>
              <Text fontSize="11.5px" color="fg.muted" truncate>
                {m.email}
              </Text>
            </Box>

            <HStack gap="6px" flexShrink={0}>
              {data.canManage && !m.isWorkspaceOwner ? (
                <>
                  <select
                    value={m.role}
                    disabled={busy}
                    style={{ ...nativeSelectStyle, height: '26px', fontSize: '12px' }}
                    onChange={(e) => {
                      const nextRole = e.target.value as ProjectRole;
                      setError(null);
                      void updateMemberRole({
                        organizationId,
                        projectId,
                        targetUserId: m.userId,
                        newRole: nextRole,
                      }).catch((err) =>
                        setError(formatConvexError(err, 'Failed to update role.')),
                      );
                    }}
                  >
                    <option value="admin">admin</option>
                    <option value="member">member</option>
                    <option value="viewer">viewer</option>
                  </select>
                  <Button
                    size="xs"
                    h="26px"
                    variant="ghost"
                    color="fg.muted"
                    _hover={{ color: 'danger.fg', bg: 'bg.surface.hover' }}
                    disabled={busy}
                    title="Remove from project"
                    onClick={() => {
                      setError(null);
                      void removeMember({
                        organizationId,
                        projectId,
                        targetUserId: m.userId,
                      }).catch((err) =>
                        setError(formatConvexError(err, 'Failed to remove member.')),
                      );
                    }}
                  >
                    <Trash size={13} />
                  </Button>
                </>
              ) : (
                <Text
                  fontFamily="mono"
                  fontSize="11px"
                  color="fg.secondary"
                  px="6px"
                  py="2px"
                  borderRadius="sm"
                  bg="bg.input"
                  border="1px solid"
                  borderColor="border.subtle"
                >
                  {m.role}
                </Text>
              )}
            </HStack>
          </Flex>
        ))}
      </VStack>

      {data.canManage ? (
        <VStack align="stretch" gap="10px">
          {data.availableWorkspaceMembers.length > 0 ? (
            <Flex gap="8px" wrap="wrap" align="center">
              <select
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
                style={{ ...nativeSelectStyle, flex: 1, minWidth: '180px', height: '28px' }}
              >
                <option value="">Add existing workspace member…</option>
                {data.availableWorkspaceMembers.map((wm) => (
                  <option key={wm.userId} value={wm.userId}>
                    {wm.displayName} ({wm.email})
                  </option>
                ))}
              </select>
              <select
                value={addRole}
                onChange={(e) => setAddRole(e.target.value as ProjectRole)}
                style={{ ...nativeSelectStyle, height: '28px' }}
              >
                <option value="member">member</option>
                <option value="viewer">viewer</option>
                <option value="admin">admin</option>
              </select>
              <Button
                size="xs"
                h="28px"
                bg="bg.surface.active"
                border="1px solid"
                borderColor="border.default"
                color="fg.default"
                disabled={!selectedUserId || busy}
                onClick={() => void handleAddWorkspaceMember()}
              >
                <UserPlus size={13} />
                Add
              </Button>
            </Flex>
          ) : null}

          <Box pt="6px" borderTop="1px solid" borderColor="border.subtle">
            <Text fontSize="11.5px" fontWeight="600" color="fg.secondary" mb="6px">
              Invite external collaborator to this project only
            </Text>
            <Flex gap="8px" wrap="wrap" align="center">
              <Input
                size="xs"
                h="28px"
                flex="1"
                minW="180px"
                bg="bg.input"
                borderColor="border.default"
                placeholder="Optional email lock (e.g. classmate@school.edu)"
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
              />
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as ProjectRole)}
                style={{ ...nativeSelectStyle, height: '28px' }}
              >
                <option value="member">member</option>
                <option value="viewer">viewer</option>
                <option value="admin">admin</option>
              </select>
              <Button
                size="xs"
                h="28px"
                bg="accent.solid"
                color="#FFFFFF"
                _hover={{ bg: 'accent.hover' }}
                disabled={busy}
                onClick={() => void handleCreateProjectInvite()}
              >
                <LinkSimple size={13} />
                Create Project Invite
              </Button>
            </Flex>

            {createdInviteUrl ? (
              <Flex
                mt="8px"
                p="8px"
                bg="bg.input"
                border="1px solid"
                borderColor="accent.border"
                borderRadius="sm"
                align="center"
                justify="space-between"
                gap="8px"
              >
                <Text fontFamily="mono" fontSize="11px" color="fg.default" truncate>
                  {createdInviteUrl}
                </Text>
                <Button size="xs" h="24px" variant="ghost" onClick={() => void handleCopyInvite()}>
                  {copied ? <Check size={12} /> : <Copy size={12} />}
                  {copied ? 'Copied' : 'Copy'}
                </Button>
              </Flex>
            ) : null}

            {activeInvites.length > 0 ? (
              <VStack align="stretch" gap="4px" mt="8px">
                {activeInvites.map((inv) => (
                  <Flex
                    key={inv.id}
                    align="center"
                    justify="space-between"
                    px="8px"
                    py="4px"
                    bg="bg.input"
                    borderRadius="sm"
                    border="1px solid"
                    borderColor="border.subtle"
                  >
                    <HStack gap="8px" minW="0">
                      <Text fontFamily="mono" fontSize="11px" color="fg.secondary">
                        {inv.tokenPrefix}…
                      </Text>
                      <Text fontFamily="mono" fontSize="11px" color="accent.solid">
                        {inv.projectRole ?? inv.role}
                      </Text>
                      {inv.email ? (
                        <Text fontSize="11px" color="fg.muted" truncate>
                          {inv.email}
                        </Text>
                      ) : null}
                    </HStack>
                    <Button
                      size="xs"
                      h="22px"
                      variant="ghost"
                      color="fg.muted"
                      _hover={{ color: 'danger.fg' }}
                      onClick={() =>
                        void revokeInvite({ organizationId, inviteId: inv.id }).catch((err) =>
                          setError(formatConvexError(err, 'Failed to revoke invite.')),
                        )
                      }
                    >
                      Revoke
                    </Button>
                  </Flex>
                ))}
              </VStack>
            ) : null}
          </Box>
        </VStack>
      ) : null}
    </Box>
  );
}
