import { Box, Button, Flex, HStack, Input, Text, VStack } from '@chakra-ui/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { Check, Copy, LinkSimple, Trash, UserPlus } from '@phosphor-icons/react';
import type { OrgRole } from '@synko/shared';
import { useMutation, useQuery } from 'convex/react';
import { useEffect, useState, type FormEvent } from 'react';
import { formatConvexError, formatRelativeTime, nativeSelectStyle } from '../../lib/format';

interface WorkspaceSettingsViewProps {
  organizationId: Id<'organizations'>;
  currentName: string;
  role: OrgRole;
  currentProfileId?: Id<'profiles'>;
}

export function WorkspaceSettingsView({
  organizationId,
  currentName,
  role,
  currentProfileId,
}: WorkspaceSettingsViewProps) {
  const canManage = role === 'owner' || role === 'admin';
  const members = useQuery(api.api.organizations.listMembers, { organizationId });
  const invites = useQuery(
    api.api.organizations.listInvites,
    canManage ? { organizationId } : 'skip',
  );

  const updateOrg = useMutation(api.api.organizations.update);
  const updateMemberRole = useMutation(api.api.organizations.updateMemberRole);
  const removeMember = useMutation(api.api.organizations.removeMember);
  const createInvite = useMutation(api.api.organizations.createInvite);
  const revokeInvite = useMutation(api.api.organizations.revokeInvite);

  const [name, setName] = useState(currentName);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Invite creation state
  const [inviteRole, setInviteRole] = useState<'admin' | 'member' | 'viewer'>('member');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteDays, setInviteDays] = useState('7');
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [createdInviteUrl, setCreatedInviteUrl] = useState<string | null>(null);
  const [inviteCopied, setInviteCopied] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [memberError, setMemberError] = useState<string | null>(null);

  useEffect(() => {
    setName(currentName);
  }, [currentName]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!canManage || !name.trim()) return;
    setError(null);
    setSaved(false);
    setSaving(true);
    try {
      await updateOrg({ organizationId, name: name.trim() });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      setError(formatConvexError(err, 'Failed to rename workspace.'));
    } finally {
      setSaving(false);
    }
  };

  const handleCreateInvite = async (e: FormEvent) => {
    e.preventDefault();
    if (!canManage || creatingInvite) return;
    setInviteError(null);
    setCreatingInvite(true);
    try {
      const res = await createInvite({
        organizationId,
        role: inviteRole,
        ...(inviteEmail.trim() ? { email: inviteEmail.trim() } : {}),
        expiresInDays: Number.parseInt(inviteDays, 10) || 7,
      });
      const url = `${window.location.origin}/?invite=${encodeURIComponent(res.rawToken)}`;
      setCreatedInviteUrl(url);
      setInviteEmail('');
      setInviteCopied(false);
    } catch (err) {
      setInviteError(formatConvexError(err, 'Failed to generate invite link.'));
    } finally {
      setCreatingInvite(false);
    }
  };

  return (
    <Box p="28px" maxW="860px">
      <Box mb="24px">
        <Text fontSize="22px" fontWeight="600" letterSpacing="-0.02em">
          Workspace Settings
        </Text>
        <Text fontSize="14px" color="fg.secondary" mt="2px">
          Manage workspace identity, shareable team invite links, and member roles.
        </Text>
      </Box>

      {/* Workspace Name */}
      <Box
        mb="24px"
        p="16px"
        bg="bg.surface"
        border="1px solid"
        borderColor="border.subtle"
        borderRadius="md"
      >
        <form onSubmit={handleSave}>
          <Text fontSize="13px" fontWeight="600" mb="10px">
            Workspace Name
          </Text>
          <HStack gap="8px">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={!canManage || saving}
              maxW="340px"
            />
            <Button
              type="submit"
              bg="accent.solid"
              color="#FFFFFF"
              _hover={{ bg: 'accent.hover' }}
              disabled={!canManage || saving || !name.trim() || name.trim() === currentName}
            >
              {saving ? 'Saving…' : saved ? 'Saved' : 'Save'}
            </Button>
          </HStack>
          {error ? (
            <Text fontSize="12px" color="danger.fg" mt="8px">
              {error}
            </Text>
          ) : null}
        </form>
      </Box>

      {/* Team Invite Links (Admin/Owner only) */}
      {canManage ? (
        <Box
          mb="24px"
          p="16px"
          bg="bg.surface"
          border="1px solid"
          borderColor="border.subtle"
          borderRadius="md"
        >
          <HStack gap="7px" mb="6px">
            <UserPlus size={15} />
            <Text fontSize="13.5px" fontWeight="600">
              Team Invite Links
            </Text>
          </HStack>
          <Text fontSize="12.5px" color="fg.secondary" mb="12px">
            Generate a single-use invite link to bring teammates into this workspace. Tokens are
            hashed at rest and shown once.
          </Text>

          {createdInviteUrl ? (
            <Box
              mb="14px"
              p="12px"
              bg="agent.subtle"
              border="1px solid"
              borderColor="agent.border"
              borderRadius="md"
            >
              <Flex justify="space-between" align="center" mb="6px">
                <Text fontSize="12px" fontWeight="600" color="agent.tint">
                  Copy and share this one-time invite link — it will not be displayed again.
                </Text>
                <Button
                  size="xs"
                  variant="ghost"
                  color="fg.secondary"
                  onClick={() => setCreatedInviteUrl(null)}
                >
                  Dismiss
                </Button>
              </Flex>
              <HStack gap="8px">
                <Input readOnly fontFamily="mono" fontSize="11.5px" value={createdInviteUrl} bg="bg.input" />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    void navigator.clipboard.writeText(createdInviteUrl);
                    setInviteCopied(true);
                    setTimeout(() => setInviteCopied(false), 1800);
                  }}
                >
                  {inviteCopied ? <Check size={14} /> : <Copy size={14} />}
                  {inviteCopied ? 'Copied' : 'Copy Link'}
                </Button>
              </HStack>
            </Box>
          ) : null}

          <form onSubmit={(e) => void handleCreateInvite(e)}>
            <Flex gap="8px" wrap="wrap" align="flex-end" mb="12px">
              <Box w="132px">
                <Text fontSize="11px" color="fg.muted" mb="4px">
                  ROLE
                </Text>
                <select
                  value={inviteRole}
                  onChange={(e) => setInviteRole(e.target.value as 'admin' | 'member' | 'viewer')}
                  style={nativeSelectStyle}
                >
                  <option value="member">Member</option>
                  <option value="admin">Admin</option>
                  <option value="viewer">Viewer</option>
                </select>
              </Box>
              <Box flex="1" minW="190px">
                <Text fontSize="11px" color="fg.muted" mb="4px">
                  RESTRICT TO EMAIL (OPTIONAL)
                </Text>
                <Input
                  type="email"
                  placeholder="teammate@company.dev"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                />
              </Box>
              <Box w="124px">
                <Text fontSize="11px" color="fg.muted" mb="4px">
                  EXPIRES IN
                </Text>
                <select
                  value={inviteDays}
                  onChange={(e) => setInviteDays(e.target.value)}
                  style={nativeSelectStyle}
                >
                  <option value="1">1 day</option>
                  <option value="7">7 days</option>
                  <option value="14">14 days</option>
                  <option value="30">30 days</option>
                </select>
              </Box>
              <Button
                type="submit"
                bg="accent.solid"
                color="#FFFFFF"
                _hover={{ bg: 'accent.hover' }}
                disabled={creatingInvite}
              >
                <LinkSimple size={14} />
                {creatingInvite ? 'Generating…' : 'Create Invite Link'}
              </Button>
            </Flex>
          </form>

          {inviteError ? (
            <Text fontSize="12px" color="danger.fg" mb="10px">
              {inviteError}
            </Text>
          ) : null}

          {invites && invites.length > 0 ? (
            <VStack
              align="stretch"
              bg="bg.input"
              border="1px solid"
              borderColor="border.subtle"
              borderRadius="md"
              gap="0"
            >
              {invites.map((inv, idx, arr) => (
                <Flex
                  key={inv.id}
                  px="12px"
                  py="8px"
                  align="center"
                  justify="space-between"
                  gap="10px"
                  opacity={inv.status === 'active' ? 1 : 0.6}
                  borderBottom={idx < arr.length - 1 ? '1px solid' : 'none'}
                  borderColor="border.subtle"
                >
                  <HStack gap="8px" minW="0" wrap="wrap">
                    <Text fontFamily="mono" fontSize="11.5px" color="fg.default">
                      {inv.tokenPrefix}…
                    </Text>
                    <Text
                      fontFamily="mono"
                      fontSize="10.5px"
                      px="6px"
                      py="1px"
                      borderRadius="xs"
                      bg="bg.surface"
                      color="fg.secondary"
                    >
                      {inv.role}
                    </Text>
                    {inv.email ? (
                      <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                        {inv.email}
                      </Text>
                    ) : null}
                    <Text
                      fontFamily="mono"
                      fontSize="10.5px"
                      color={
                        inv.status === 'active'
                          ? 'accent.solid'
                          : inv.status === 'accepted'
                            ? 'success.fg'
                            : 'fg.muted'
                      }
                    >
                      {inv.status}
                      {inv.acceptedByName ? ` by ${inv.acceptedByName}` : ''}
                    </Text>
                  </HStack>

                  <HStack gap="8px" flexShrink={0}>
                    <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                      {formatRelativeTime(inv.createdAt)}
                    </Text>
                    {inv.status === 'active' ? (
                      <Button
                        size="xs"
                        variant="ghost"
                        color="danger.fg"
                        _hover={{ bg: 'danger.bg' }}
                        onClick={() => void revokeInvite({ organizationId, inviteId: inv.id })}
                      >
                        <Trash size={12} />
                        Revoke
                      </Button>
                    ) : null}
                  </HStack>
                </Flex>
              ))}
            </VStack>
          ) : null}
        </Box>
      ) : null}

      {/* Members List — split cleanly into Workspace Team vs Project-Only Collaborators */}
      <Box mb="18px">
        <Flex justify="space-between" align="center" mb="4px">
          <Text fontSize="13px" fontWeight="600">
            Workspace Team
          </Text>
          <Text fontFamily="mono" fontSize="11px" color="fg.muted">
            {members
              ? `${members.filter((m) => m.accessScope !== 'project_guest').length} workspace · ${members.filter((m) => m.accessScope === 'project_guest').length} project-only`
              : 'Loading…'}
          </Text>
        </Flex>
        <Text fontSize="12px" color="fg.muted" mb="8px">
          Core teammates with workspace-level access. For project-only invites, use a project&rsquo;s{' '}
          <Text as="span" fontWeight="600" color="fg.secondary">
            Settings → Access &amp; Members
          </Text>{' '}
          tab.
        </Text>
        {memberError ? (
          <Text fontSize="12px" color="danger.fg" mb="8px">
            {memberError}
          </Text>
        ) : null}
        <VStack
          align="stretch"
          bg="bg.surface"
          border="1px solid"
          borderColor="border.subtle"
          borderRadius="md"
          gap="0"
        >
          {(members ?? [])
            .filter((m) => m.accessScope !== 'project_guest')
            .map((m, idx, arr) => {
              const isSelf = currentProfileId === m.profileId;
              const canEditThisMember =
                canManage && !isSelf && (role === 'owner' || m.role !== 'owner');
              return (
                <Flex
                  key={m.membershipId}
                  minH="44px"
                  px="12px"
                  py="6px"
                  align="center"
                  justify="space-between"
                  gap="10px"
                  borderBottom={idx < arr.length - 1 ? '1px solid' : 'none'}
                  borderColor="border.subtle"
                >
                  <HStack gap="8px" minW="0" wrap="wrap">
                    <Text fontSize="13px" fontWeight="500">
                      {m.displayName}
                    </Text>
                    {isSelf ? (
                      <Text fontFamily="mono" fontSize="10.5px" color="fg.muted">
                        (you)
                      </Text>
                    ) : null}
                    <Text
                      fontFamily="mono"
                      fontSize="10px"
                      px="5px"
                      py="1px"
                      borderRadius="xs"
                      bg="accent.subtle"
                      border="1px solid"
                      borderColor="accent.border"
                      color="accent.solid"
                    >
                      WORKSPACE
                    </Text>
                    <Text fontFamily="mono" fontSize="11px" color="fg.muted" truncate>
                      {m.email}
                    </Text>
                  </HStack>

                  <HStack gap="8px" flexShrink={0}>
                    {canEditThisMember ? (
                      <>
                        <select
                          value={m.role}
                          onChange={async (e) => {
                            setMemberError(null);
                            try {
                              await updateMemberRole({
                                organizationId,
                                targetUserId: m.userId,
                                newRole: e.target.value as OrgRole,
                              });
                            } catch (err) {
                              setMemberError(formatConvexError(err, 'Cannot update role.'));
                            }
                          }}
                          style={{ ...nativeSelectStyle, width: '104px', height: '28px', fontSize: '12px' }}
                        >
                          {role === 'owner' ? <option value="owner">owner</option> : null}
                          <option value="admin">admin</option>
                          <option value="member">member</option>
                          <option value="viewer">viewer</option>
                        </select>
                        <Button
                          size="xs"
                          variant="ghost"
                          color="danger.fg"
                          _hover={{ bg: 'danger.bg' }}
                          onClick={async () => {
                            setMemberError(null);
                            try {
                              await removeMember({ organizationId, targetUserId: m.userId });
                            } catch (err) {
                              setMemberError(formatConvexError(err, 'Cannot remove member.'));
                            }
                          }}
                        >
                          <Trash size={12} />
                        </Button>
                      </>
                    ) : (
                      <Text fontFamily="mono" fontSize="11.5px" color="fg.secondary">
                        {m.role}
                      </Text>
                    )}
                  </HStack>
                </Flex>
              );
            })}
        </VStack>
      </Box>

      {(members ?? []).some((m) => m.accessScope === 'project_guest') ? (
        <Box>
          <Flex justify="space-between" align="center" mb="4px">
            <Text fontSize="13px" fontWeight="600">
              Project-Only Collaborators
            </Text>
            <Text fontFamily="mono" fontSize="11px" color="agent.tint">
              {(members ?? []).filter((m) => m.accessScope === 'project_guest').length} scoped
            </Text>
          </Flex>
          <Text fontSize="12px" color="fg.muted" mb="8px">
            Restricted strictly to the project(s) shown below; other private projects stay hidden.
          </Text>
          <VStack
            align="stretch"
            bg="bg.surface"
            border="1px solid"
            borderColor="border.subtle"
            borderRadius="md"
            gap="0"
          >
            {(members ?? [])
              .filter((m) => m.accessScope === 'project_guest')
              .map((m, idx, arr) => {
                const isSelf = currentProfileId === m.profileId;
                const canEditThisMember = canManage && !isSelf;
                return (
                  <Flex
                    key={m.membershipId}
                    minH="44px"
                    px="12px"
                    py="7px"
                    align="center"
                    justify="space-between"
                    gap="10px"
                    borderBottom={idx < arr.length - 1 ? '1px solid' : 'none'}
                    borderColor="border.subtle"
                  >
                    <Box minW="0">
                      <HStack gap="7px" wrap="wrap">
                        <Text fontSize="13px" fontWeight="500">
                          {m.displayName}
                        </Text>
                        <Text
                          fontFamily="mono"
                          fontSize="10px"
                          px="5px"
                          py="1px"
                          borderRadius="xs"
                          bg="agent.subtle"
                          border="1px solid"
                          borderColor="agent.border"
                          color="agent.tint"
                        >
                          PROJECT ONLY
                        </Text>
                        <Text fontFamily="mono" fontSize="11px" color="fg.muted" truncate>
                          {m.email}
                        </Text>
                      </HStack>
                      <HStack gap="5px" mt="4px" wrap="wrap">
                        {m.projects.map((p) => (
                          <Text
                            key={p.projectId}
                            fontFamily="mono"
                            fontSize="10.5px"
                            px="5px"
                            py="1px"
                            borderRadius="xs"
                            bg="bg.input"
                            border="1px solid"
                            borderColor="border.subtle"
                            color="fg.default"
                          >
                            {p.key} · {p.name} ({p.role})
                          </Text>
                        ))}
                      </HStack>
                    </Box>
                    {canEditThisMember ? (
                      <Button
                        size="xs"
                        variant="ghost"
                        color="danger.fg"
                        _hover={{ bg: 'danger.bg' }}
                        onClick={async () => {
                          setMemberError(null);
                          try {
                            await removeMember({ organizationId, targetUserId: m.userId });
                          } catch (err) {
                            setMemberError(formatConvexError(err, 'Cannot remove collaborator.'));
                          }
                        }}
                      >
                        <Trash size={12} />
                      </Button>
                    ) : null}
                  </Flex>
                );
              })}
          </VStack>
        </Box>
      ) : null}
    </Box>
  );
}
