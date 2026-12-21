import { Box, Button, Flex, HStack, Input, Text, VStack } from '@chakra-ui/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import {
  ArrowRight,
  BellSimple,
  Check,
  Copy,
  GearSix,
  GitBranch,
  Keyboard,
  LinkSimple,
  Palette,
  PlugsConnected,
  Plus,
  SignOut,
  Tag,
  Trash,
  UserCircle,
  Users,
} from '@phosphor-icons/react';
import type { OrgRole } from '@synko/shared';
import { useAction, useMutation, useQuery } from 'convex/react';
import { useEffect, useState, type FormEvent } from 'react';
import { formatConvexError, formatRelativeTime, nativeSelectStyle } from '../../lib/format';
import { McpConnectionsView } from '../mcp-settings/McpConnectionsView';
import { AppearanceSettingsSection, SettingsToggleRow } from './AppearanceSettingsSection';
import { LabelsSettingsSection } from './LabelsSettingsSection';

export type SettingsSection =
  | 'profile'
  | 'appearance'
  | 'notifications'
  | 'shortcuts'
  | 'general'
  | 'members'
  | 'labels'
  | 'mcp'
  | 'github';

interface NotificationPrefs {
  taskAssigned: boolean;
  taskCommented: boolean;
  draftProposed: boolean;
  prMerged: boolean;
}

interface SettingsViewProps {
  organization: {
    id: Id<'organizations'>;
    name: string;
    slug: string;
    role: OrgRole;
  };
  profile: {
    id: Id<'profiles'>;
    displayName: string;
    email: string;
    notificationPrefs: NotificationPrefs;
  };
  section: SettingsSection;
  onSelectSection: (section: SettingsSection) => void;
  onSwitchWorkspace: (orgId: Id<'organizations'>) => void;
  onOpenProjectDev: (projectId: Id<'projects'>) => void;
  onSignOut: () => void;
}

const SECTION_META: Record<SettingsSection, { title: string; subtitle: string }> = {
  profile: {
    title: 'Profile',
    subtitle: 'Manage your personal identity across all Synko workspaces.',
  },
  appearance: {
    title: 'Appearance',
    subtitle: 'Choose your interface theme (Dark, Light, or System) and board display defaults.',
  },
  notifications: {
    title: 'Notifications',
    subtitle: 'Control which actionable events appear in your Personal Inbox.',
  },
  shortcuts: {
    title: 'Keyboard Shortcuts',
    subtitle: 'Navigate workspaces, boards, and drawers without leaving the keyboard.',
  },
  general: {
    title: 'Workspace General',
    subtitle: 'Configure workspace identity, create a new workspace, or leave this one.',
  },
  members: {
    title: 'Members & Invites',
    subtitle: 'Generate shareable invite links and manage workspace member roles.',
  },
  labels: {
    title: 'Labels',
    subtitle: 'Create, rename, recolor, and delete shared task labels.',
  },
  mcp: {
    title: 'MCP Connections',
    subtitle: 'Connect external AI agents with scoped, revocable Bearer tokens.',
  },
  github: {
    title: 'GitHub Integration',
    subtitle: 'Manage workspace GitHub App installations and repository access.',
  },
};

export function SettingsView({
  organization,
  profile,
  section,
  onSelectSection,
  onSwitchWorkspace,
  onOpenProjectDev,
  onSignOut,
}: SettingsViewProps) {
  const canManage = organization.role === 'owner' || organization.role === 'admin';
  const canWrite = organization.role !== 'viewer';
  const meta = SECTION_META[section];

  return (
    <Flex flex="1" overflow="hidden" direction={{ base: 'column', md: 'row' }}>
      {/* Left Settings Rail */}
      <VStack
        w={{ base: '100%', md: '226px' }}
        minW={{ md: '226px' }}
        p="16px 12px"
        align="stretch"
        gap="2px"
        borderRight={{ base: 'none', md: '1px solid' }}
        borderBottom={{ base: '1px solid', md: 'none' }}
        borderColor="border.subtle"
        bg="bg.sidebar"
        overflowY="auto"
      >
        <RailHeading label="Account" />
        <RailItem
          icon={<UserCircle size={16} />}
          label="Profile"
          active={section === 'profile'}
          onClick={() => onSelectSection('profile')}
        />
        <RailItem
          icon={<Palette size={16} />}
          label="Appearance"
          active={section === 'appearance'}
          onClick={() => onSelectSection('appearance')}
        />
        <RailItem
          icon={<BellSimple size={16} />}
          label="Notifications"
          active={section === 'notifications'}
          onClick={() => onSelectSection('notifications')}
        />
        <RailItem
          icon={<Keyboard size={16} />}
          label="Shortcuts"
          active={section === 'shortcuts'}
          onClick={() => onSelectSection('shortcuts')}
        />

        <Box mt="14px">
          <RailHeading label="Workspace" />
        </Box>
        <RailItem
          icon={<GearSix size={16} />}
          label="General"
          active={section === 'general'}
          onClick={() => onSelectSection('general')}
        />
        <RailItem
          icon={<Users size={16} />}
          label="Members & Invites"
          active={section === 'members'}
          onClick={() => onSelectSection('members')}
        />
        <RailItem
          icon={<Tag size={16} />}
          label="Labels"
          active={section === 'labels'}
          onClick={() => onSelectSection('labels')}
        />
        <RailItem
          icon={<PlugsConnected size={16} />}
          label="MCP Connections"
          active={section === 'mcp'}
          onClick={() => onSelectSection('mcp')}
        />
        <RailItem
          icon={<GitBranch size={16} />}
          label="GitHub"
          active={section === 'github'}
          onClick={() => onSelectSection('github')}
        />
      </VStack>

      {/* Active Settings Viewport */}
      <Box flex="1" overflowY="auto">
        {section === 'mcp' ? (
          <McpConnectionsView organizationId={organization.id} role={organization.role} />
        ) : (
          <Box p="28px" maxW="820px">
            <Box mb="22px">
              <Text fontSize="22px" fontWeight="600" letterSpacing="-0.02em">
                {meta.title}
              </Text>
              <Text fontSize="14px" color="fg.secondary" mt="2px">
                {meta.subtitle}
              </Text>
            </Box>

            {section === 'profile' ? (
              <ProfileSection profile={profile} onSignOut={onSignOut} />
            ) : section === 'appearance' ? (
              <AppearanceSettingsSection />
            ) : section === 'notifications' ? (
              <NotificationsSection prefs={profile.notificationPrefs} />
            ) : section === 'shortcuts' ? (
              <ShortcutsSection />
            ) : section === 'general' ? (
              <GeneralWorkspaceSection
                organization={organization}
                canManage={canManage}
                onSwitchWorkspace={onSwitchWorkspace}
              />
            ) : section === 'members' ? (
              <MembersInvitesSection
                organizationId={organization.id}
                role={organization.role}
                canManage={canManage}
                currentProfileId={profile.id}
              />
            ) : section === 'labels' ? (
              <LabelsSettingsSection
                organizationId={organization.id}
                canWrite={canWrite}
                canDelete={canManage}
              />
            ) : (
              <GitHubSettingsSection
                organizationId={organization.id}
                canManage={canManage}
                onOpenProjectDev={onOpenProjectDev}
              />
            )}
          </Box>
        )}
      </Box>
    </Flex>
  );
}

function RailHeading({ label }: { label: string }) {
  return (
    <Text
      px="10px"
      py="5px"
      fontSize="11px"
      fontWeight="600"
      letterSpacing="0.05em"
      color="fg.muted"
      textTransform="uppercase"
    >
      {label}
    </Text>
  );
}

function RailItem({
  icon,
  label,
  active,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <Flex
      px="10px"
      h="34px"
      align="center"
      gap="9px"
      borderRadius="md"
      cursor="pointer"
      bg={active ? 'bg.surface.active' : 'transparent'}
      color={active ? 'fg.default' : 'fg.secondary'}
      _hover={{ bg: active ? 'bg.surface.active' : 'bg.surface.hover', color: 'fg.default' }}
      onClick={onClick}
    >
      {icon}
      <Text fontSize="13.5px" fontWeight={active ? '500' : '400'}>
        {label}
      </Text>
    </Flex>
  );
}

function ProfileSection({
  profile,
  onSignOut,
}: {
  profile: { displayName: string; email: string };
  onSignOut: () => void;
}) {
  const updateProfile = useMutation(api.api.organizations.updateProfile);
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDisplayName(profile.displayName);
  }, [profile.displayName]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!displayName.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      await updateProfile({ displayName: displayName.trim() });
      setSaved(true);
      setTimeout(() => setSaved(false), 1800);
    } catch (err) {
      setError(formatConvexError(err, 'Failed to update profile.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <VStack align="stretch" gap="20px">
      <Box
        p="18px"
        bg="bg.surface"
        border="1px solid"
        borderColor="border.subtle"
        borderRadius="md"
      >
        <HStack gap="14px" mb="18px">
          <Flex
            w="48px"
            h="48px"
            borderRadius="full"
            bg="accent.subtle"
            border="1px solid"
            borderColor="accent.solid"
            color="accent.solid"
            align="center"
            justify="center"
            fontSize="18px"
            fontWeight="600"
          >
            {(displayName.trim() || profile.email).slice(0, 1).toUpperCase()}
          </Flex>
          <Box>
            <Text fontSize="15px" fontWeight="600">
              {profile.displayName}
            </Text>
            <Text fontFamily="mono" fontSize="12px" color="fg.muted">
              {profile.email}
            </Text>
          </Box>
        </HStack>

        <form onSubmit={(e) => void handleSave(e)}>
          <VStack align="stretch" gap="14px" maxW="420px">
            <Box>
              <Text fontSize="12px" fontWeight="500" color="fg.secondary" mb="5px">
                Display Name
              </Text>
              <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} required />
            </Box>
            <Box>
              <Text fontSize="12px" fontWeight="500" color="fg.secondary" mb="5px">
                Email / Account ID
              </Text>
              <Input readOnly value={profile.email} opacity={0.75} />
            </Box>
            {error ? (
              <Text fontSize="12px" color="danger.fg">
                {error}
              </Text>
            ) : null}
            <Box>
              <Button
                type="submit"
                size="sm"
                bg="accent.solid"
                color="#FFFFFF"
                _hover={{ bg: 'accent.hover' }}
                disabled={saving || !displayName.trim() || displayName.trim() === profile.displayName}
              >
                {saving ? 'Saving…' : saved ? 'Saved' : 'Save Profile'}
              </Button>
            </Box>
          </VStack>
        </form>
      </Box>

      <Box
        p="18px"
        bg="bg.surface"
        border="1px solid"
        borderColor="border.subtle"
        borderRadius="md"
      >
        <Flex justify="space-between" align="center" gap="12px">
          <Box>
            <Text fontSize="14px" fontWeight="600">
              Session
            </Text>
            <Text fontSize="12.5px" color="fg.secondary">
              Sign out of Synko on this browser.
            </Text>
          </Box>
          <Button size="xs" variant="outline" onClick={onSignOut}>
            <SignOut size={14} />
            Sign out
          </Button>
        </Flex>
      </Box>
    </VStack>
  );
}

function NotificationsSection({ prefs }: { prefs: NotificationPrefs }) {
  const updateProfile = useMutation(api.api.organizations.updateProfile);
  const [savingKey, setSavingKey] = useState<string | null>(null);

  const toggle = async (key: keyof NotificationPrefs) => {
    setSavingKey(key);
    try {
      await updateProfile({
        notificationPrefs: { ...prefs, [key]: !prefs[key] },
      });
    } finally {
      setSavingKey(null);
    }
  };

  return (
    <Box
      p="18px"
      bg="bg.surface"
      border="1px solid"
      borderColor="border.subtle"
      borderRadius="md"
    >
      <Text fontSize="14px" fontWeight="600" mb="4px">
        Personal Inbox Delivery
      </Text>
      <Text fontSize="13px" color="fg.secondary" mb="14px">
        Changes take effect immediately and are enforced server-side across all your workspaces.
      </Text>
      <VStack
        align="stretch"
        bg="bg.input"
        border="1px solid"
        borderColor="border.subtle"
        borderRadius="md"
        gap="0"
      >
        <SettingsToggleRow
          label="Task assigned to you"
          description="Notify when a teammate or MCP agent assigns a task to you."
          checked={prefs.taskAssigned}
          disabled={savingKey === 'taskAssigned'}
          onToggle={() => void toggle('taskAssigned')}
        />
        <SettingsToggleRow
          label="Comments & agent handoffs"
          description="Notify when someone or an MCP agent comments on a task you own or reported."
          checked={prefs.taskCommented}
          disabled={savingKey === 'taskCommented'}
          onToggle={() => void toggle('taskCommented')}
        />
        <SettingsToggleRow
          label="New Agent Drafts"
          description="Notify workspace admins/owners when an agent proposes tasks into Agent Drafts."
          checked={prefs.draftProposed}
          disabled={savingKey === 'draftProposed'}
          onToggle={() => void toggle('draftProposed')}
        />
        <SettingsToggleRow
          label="Merged GitHub PR reminders"
          description="Notify when a linked PR merges on a still-open task so you can review and mark it done."
          checked={prefs.prMerged}
          disabled={savingKey === 'prMerged'}
          onToggle={() => void toggle('prMerged')}
          isLast
        />
      </VStack>
    </Box>
  );
}

function ShortcutsSection() {
  const rows = [
    { keys: '⌘ K / Ctrl K', action: 'Open Command Palette (jump, switch theme, open settings)' },
    { keys: '[', action: 'Toggle left navigation sidebar' },
    { keys: 'C', action: 'Create a new task (inside a project)' },
    { keys: '⌘ ↵ / Ctrl ↵', action: 'Submit comment inside Task Detail drawer' },
    { keys: 'Esc', action: 'Close active drawer, modal, or dropdown' },
  ];

  return (
    <VStack
      align="stretch"
      bg="bg.surface"
      border="1px solid"
      borderColor="border.subtle"
      borderRadius="md"
      gap="0"
    >
      {rows.map((r, idx, arr) => (
        <Flex
          key={r.keys}
          px="16px"
          py="12px"
          align="center"
          justify="space-between"
          gap="12px"
          borderBottom={idx < arr.length - 1 ? '1px solid' : 'none'}
          borderColor="border.subtle"
        >
          <Text fontSize="13.5px" color="fg.default">
            {r.action}
          </Text>
          <Text
            fontFamily="mono"
            fontSize="11.5px"
            px="8px"
            py="2px"
            borderRadius="sm"
            bg="bg.input"
            border="1px solid"
            borderColor="border.default"
            color="fg.secondary"
            flexShrink={0}
          >
            {r.keys}
          </Text>
        </Flex>
      ))}
    </VStack>
  );
}

function GeneralWorkspaceSection({
  organization,
  canManage,
  onSwitchWorkspace,
}: {
  organization: { id: Id<'organizations'>; name: string; slug: string; role: OrgRole };
  canManage: boolean;
  onSwitchWorkspace: (orgId: Id<'organizations'>) => void;
}) {
  const updateOrg = useMutation(api.api.organizations.update);
  const createOrg = useMutation(api.api.organizations.create);
  const leaveOrg = useMutation(api.api.organizations.leave);

  const [name, setName] = useState(organization.name);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [newWsName, setNewWsName] = useState('');
  const [creatingWs, setCreatingWs] = useState(false);
  const [wsError, setWsError] = useState<string | null>(null);
  const [leaveError, setLeaveError] = useState<string | null>(null);

  useEffect(() => {
    setName(organization.name);
  }, [organization.name]);

  return (
    <VStack align="stretch" gap="20px">
      <Box
        p="18px"
        bg="bg.surface"
        border="1px solid"
        borderColor="border.subtle"
        borderRadius="md"
      >
        <Text fontSize="14px" fontWeight="600" mb="12px">
          Workspace Identity
        </Text>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!canManage || !name.trim()) return;
            setSaving(true);
            setError(null);
            try {
              await updateOrg({ organizationId: organization.id, name: name.trim() });
              setSaved(true);
              setTimeout(() => setSaved(false), 1800);
            } catch (err) {
              setError(formatConvexError(err, 'Failed to rename workspace.'));
            } finally {
              setSaving(false);
            }
          }}
        >
          <HStack gap="8px" mb="14px">
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={!canManage || saving}
              maxW="360px"
            />
            <Button
              type="submit"
              size="sm"
              bg="accent.solid"
              color="#FFFFFF"
              _hover={{ bg: 'accent.hover' }}
              disabled={!canManage || saving || !name.trim() || name.trim() === organization.name}
            >
              {saving ? 'Saving…' : saved ? 'Saved' : 'Save'}
            </Button>
          </HStack>
        </form>
        {error ? (
          <Text fontSize="12px" color="danger.fg" mb="10px">
            {error}
          </Text>
        ) : null}

        <HStack gap="16px" wrap="wrap" pt="8px" borderTop="1px solid" borderColor="border.subtle">
          <Box>
            <Text fontSize="11px" color="fg.muted">
              SLUG
            </Text>
            <Text fontFamily="mono" fontSize="12.5px">
              {organization.slug}
            </Text>
          </Box>
          <Box>
            <Text fontSize="11px" color="fg.muted">
              WORKSPACE ID
            </Text>
            <HStack gap="6px">
              <Text fontFamily="mono" fontSize="12px" color="fg.secondary">
                {organization.id}
              </Text>
              <Button
                size="xs"
                variant="ghost"
                px="5px"
                h="22px"
                onClick={() => {
                  void navigator.clipboard.writeText(organization.id);
                  setCopiedId(true);
                  setTimeout(() => setCopiedId(false), 1400);
                }}
              >
                {copiedId ? <Check size={12} /> : <Copy size={12} />}
              </Button>
            </HStack>
          </Box>
        </HStack>
      </Box>

      {/* Create New Workspace */}
      <Box
        p="18px"
        bg="bg.surface"
        border="1px solid"
        borderColor="border.subtle"
        borderRadius="md"
      >
        <Text fontSize="14px" fontWeight="600" mb="4px">
          Create New Workspace
        </Text>
        <Text fontSize="13px" color="fg.secondary" mb="12px">
          Start a separate isolated workspace for another team or client. You can switch between
          workspaces from the top bar.
        </Text>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!newWsName.trim() || creatingWs) return;
            setCreatingWs(true);
            setWsError(null);
            try {
              const created = await createOrg({ name: newWsName.trim() });
              setNewWsName('');
              onSwitchWorkspace(created.id);
            } catch (err) {
              setWsError(formatConvexError(err, 'Failed to create workspace.'));
            } finally {
              setCreatingWs(false);
            }
          }}
        >
          <HStack gap="8px">
            <Input
              placeholder="Acme Engineering"
              value={newWsName}
              onChange={(e) => setNewWsName(e.target.value)}
              maxW="320px"
            />
            <Button type="submit" size="sm" variant="outline" disabled={creatingWs || !newWsName.trim()}>
              <Plus size={14} />
              {creatingWs ? 'Creating…' : 'Create Workspace'}
            </Button>
          </HStack>
        </form>
        {wsError ? (
          <Text fontSize="12px" color="danger.fg" mt="6px">
            {wsError}
          </Text>
        ) : null}
      </Box>

      {/* Danger Zone */}
      <Box
        p="18px"
        bg="bg.surface"
        border="1px solid"
        borderColor="danger.border"
        borderRadius="md"
      >
        <Flex justify="space-between" align="center" gap="12px" wrap="wrap">
          <Box>
            <Text fontSize="14px" fontWeight="600" color="danger.fg">
              Leave Workspace
            </Text>
            <Text fontSize="12.5px" color="fg.secondary">
              Remove yourself from {organization.name}. Blocked if you are the last owner.
            </Text>
          </Box>
          <Button
            size="xs"
            variant="outline"
            borderColor="danger.border"
            color="danger.fg"
            _hover={{ bg: 'danger.bg' }}
            onClick={async () => {
              setLeaveError(null);
              try {
                await leaveOrg({ organizationId: organization.id });
                window.location.reload();
              } catch (err) {
                setLeaveError(formatConvexError(err, 'Cannot leave workspace.'));
              }
            }}
          >
            Leave Workspace
          </Button>
        </Flex>
        {leaveError ? (
          <Text fontSize="12px" color="danger.fg" mt="8px">
            {leaveError}
          </Text>
        ) : null}
      </Box>
    </VStack>
  );
}

function MembersInvitesSection({
  organizationId,
  role,
  canManage,
  currentProfileId,
}: {
  organizationId: Id<'organizations'>;
  role: OrgRole;
  canManage: boolean;
  currentProfileId: Id<'profiles'>;
}) {
  const members = useQuery(api.api.organizations.listMembers, { organizationId });
  const invites = useQuery(
    api.api.organizations.listInvites,
    canManage ? { organizationId } : 'skip',
  );
  const updateMemberRole = useMutation(api.api.organizations.updateMemberRole);
  const removeMember = useMutation(api.api.organizations.removeMember);
  const createInvite = useMutation(api.api.organizations.createInvite);
  const revokeInvite = useMutation(api.api.organizations.revokeInvite);

  const [inviteRole, setInviteRole] = useState<'admin' | 'member' | 'viewer'>('member');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteDays, setInviteDays] = useState('7');
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [createdInviteUrl, setCreatedInviteUrl] = useState<string | null>(null);
  const [inviteCopied, setInviteCopied] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [memberError, setMemberError] = useState<string | null>(null);

  return (
    <VStack align="stretch" gap="22px">
      {canManage ? (
        <Box
          p="18px"
          bg="bg.surface"
          border="1px solid"
          borderColor="border.subtle"
          borderRadius="md"
        >
          <Text fontSize="14px" fontWeight="600" mb="4px">
            Shareable Invite Links
          </Text>
          <Text fontSize="12.5px" color="fg.secondary" mb="12px">
            Single-use invite tokens are hashed with SHA-256 at rest and shown once at creation.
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
                  Copy this one-time invite link now — it will not be shown again.
                </Text>
                <Button size="xs" variant="ghost" onClick={() => setCreatedInviteUrl(null)}>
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
                    setTimeout(() => setInviteCopied(false), 1600);
                  }}
                >
                  {inviteCopied ? <Check size={14} /> : <Copy size={14} />}
                  {inviteCopied ? 'Copied' : 'Copy'}
                </Button>
              </HStack>
            </Box>
          ) : null}

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (creatingInvite) return;
              setInviteError(null);
              setCreatingInvite(true);
              try {
                const res = await createInvite({
                  organizationId,
                  role: inviteRole,
                  ...(inviteEmail.trim() ? { email: inviteEmail.trim() } : {}),
                  expiresInDays: Number.parseInt(inviteDays, 10) || 7,
                });
                setCreatedInviteUrl(
                  `${window.location.origin}/?invite=${encodeURIComponent(res.rawToken)}`,
                );
                setInviteEmail('');
                setInviteCopied(false);
              } catch (err) {
                setInviteError(formatConvexError(err, 'Failed to generate invite link.'));
              } finally {
                setCreatingInvite(false);
              }
            }}
          >
            <Flex gap="8px" wrap="wrap" align="flex-end" mb="12px">
              <Box w="128px">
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
              <Box flex="1" minW="180px">
                <Text fontSize="11px" color="fg.muted" mb="4px">
                  RESTRICT EMAIL (OPTIONAL)
                </Text>
                <Input
                  type="email"
                  placeholder="teammate@company.dev"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                />
              </Box>
              <Box w="116px">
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
                {creatingInvite ? 'Generating…' : 'Create Link'}
              </Button>
            </Flex>
          </form>

          {inviteError ? (
            <Text fontSize="12px" color="danger.fg" mb="8px">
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
                  gap="8px"
                  opacity={inv.status === 'active' ? 1 : 0.6}
                  borderBottom={idx < arr.length - 1 ? '1px solid' : 'none'}
                  borderColor="border.subtle"
                >
                  <HStack gap="8px" wrap="wrap">
                    <Text fontFamily="mono" fontSize="11.5px">
                      {inv.tokenPrefix}…
                    </Text>
                    <Text fontFamily="mono" fontSize="10.5px" color="fg.secondary">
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
                      color={inv.status === 'active' ? 'accent.solid' : 'fg.muted'}
                    >
                      {inv.status}
                    </Text>
                  </HStack>
                  <HStack gap="8px">
                    <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                      {formatRelativeTime(inv.createdAt)}
                    </Text>
                    {inv.status === 'active' ? (
                      <Button
                        size="xs"
                        variant="ghost"
                        color="danger.fg"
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

      <Box>
        <Flex justify="space-between" align="center" mb="4px">
          <Text fontSize="13.5px" fontWeight="600">
            Workspace Team
          </Text>
          <Text fontFamily="mono" fontSize="11px" color="fg.muted">
            {members
              ? `${members.filter((m) => m.accessScope !== 'project_guest').length} workspace · ${members.filter((m) => m.accessScope === 'project_guest').length} project-only`
              : 'Loading…'}
          </Text>
        </Flex>
        <Text fontSize="12px" color="fg.muted" mb="10px">
          Core teammates who share Workspace-visible projects. To invite someone to a single project
          only, use that project&rsquo;s <Text as="span" fontWeight="600" color="fg.secondary">Settings → Access &amp; Members</Text> tab.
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
              const canEdit = canManage && !isSelf && (role === 'owner' || m.role !== 'owner');
              return (
                <Flex
                  key={m.membershipId}
                  minH="46px"
                  px="14px"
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
                    {m.projects.length > 0 ? (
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
                            color="fg.secondary"
                          >
                            {p.key} · {p.role}
                          </Text>
                        ))}
                      </HStack>
                    ) : null}
                  </Box>
                  <HStack gap="8px" flexShrink={0}>
                    {canEdit ? (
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
            <Text fontSize="13.5px" fontWeight="600">
              Project-Only Collaborators
            </Text>
            <Text fontFamily="mono" fontSize="11px" color="agent.tint">
              {(members ?? []).filter((m) => m.accessScope === 'project_guest').length} scoped
            </Text>
          </Flex>
          <Text fontSize="12px" color="fg.muted" mb="10px">
            External collaborators (e.g. classmates or clients) restricted strictly to the projects
            listed below. Other private projects remain hidden.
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
                const canEdit = canManage && !isSelf;
                return (
                  <Flex
                    key={m.membershipId}
                    minH="46px"
                    px="14px"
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
                            px="6px"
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
                    <HStack gap="8px" flexShrink={0}>
                      {canEdit ? (
                        <Button
                          size="xs"
                          variant="ghost"
                          color="danger.fg"
                          title="Remove from workspace and all projects"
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
                    </HStack>
                  </Flex>
                );
              })}
          </VStack>
        </Box>
      ) : null}
    </VStack>
  );
}

function GitHubSettingsSection({
  organizationId,
  canManage,
  onOpenProjectDev,
}: {
  organizationId: Id<'organizations'>;
  canManage: boolean;
  onOpenProjectDev: (projectId: Id<'projects'>) => void;
}) {
  const installations = useQuery(api.api.github.listInstallations, { organizationId });
  const projects = useQuery(api.api.projects.list, { organizationId });
  const getInstallUrl = useAction(api.api.github.getInstallUrl);
  const [error, setError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);

  return (
    <VStack align="stretch" gap="20px">
      <Box
        p="18px"
        bg="bg.surface"
        border="1px solid"
        borderColor="border.subtle"
        borderRadius="md"
      >
        <Flex justify="space-between" align="center" gap="12px" mb="12px" wrap="wrap">
          <Box>
            <Text fontSize="14px" fontWeight="600">
              GitHub App Installations
            </Text>
            <Text fontSize="12.5px" color="fg.secondary">
              Connect a GitHub account or organization once, then attach repositories per project.
            </Text>
          </Box>
          {canManage ? (
            <Button
              size="xs"
              bg="accent.solid"
              color="#FFFFFF"
              disabled={connecting}
              onClick={async () => {
                setError(null);
                setConnecting(true);
                try {
                  const res = await getInstallUrl({ organizationId });
                  window.location.href = res.url;
                } catch (err) {
                  setError(
                    formatConvexError(
                      err,
                      'GitHub App env vars (GITHUB_APP_SLUG, APP_SIGNING_SECRET) are not configured yet.',
                    ),
                  );
                } finally {
                  setConnecting(false);
                }
              }}
            >
              <GitBranch size={13} />
              {connecting ? 'Redirecting…' : 'Connect GitHub App'}
            </Button>
          ) : null}
        </Flex>

        {error ? (
          <Text fontSize="12px" color="warning.fg" mb="10px">
            {error}
          </Text>
        ) : null}

        {!installations ? (
          <Text fontSize="12.5px" color="fg.muted">
            Loading installations…
          </Text>
        ) : installations.length === 0 ? (
          <Box
            p="16px"
            bg="bg.input"
            border="1px dashed"
            borderColor="border.default"
            borderRadius="md"
          >
            <Text fontSize="12.5px" color="fg.muted">
              No GitHub App installations connected to this workspace yet.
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
            {installations.map((inst, idx, arr) => (
              <Flex
                key={inst.id}
                px="12px"
                py="9px"
                align="center"
                justify="space-between"
                borderBottom={idx < arr.length - 1 ? '1px solid' : 'none'}
                borderColor="border.subtle"
              >
                <HStack gap="8px">
                  <GitBranch size={14} />
                  <Text fontWeight="600" fontSize="13px">
                    {inst.accountLogin}
                  </Text>
                  <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                    {inst.accountType} · #{inst.installationId}
                  </Text>
                </HStack>
                <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                  connected {formatRelativeTime(inst.createdAt)}
                </Text>
              </Flex>
            ))}
          </VStack>
        )}
      </Box>

      {projects && projects.length > 0 ? (
        <Box>
          <Text fontSize="13.5px" fontWeight="600" mb="8px">
            Project Repositories
          </Text>
          <VStack
            align="stretch"
            bg="bg.surface"
            border="1px solid"
            borderColor="border.subtle"
            borderRadius="md"
            gap="0"
          >
            {projects.map((p, idx, arr) => (
              <Flex
                key={p.id}
                px="14px"
                h="40px"
                align="center"
                justify="space-between"
                borderBottom={idx < arr.length - 1 ? '1px solid' : 'none'}
                borderColor="border.subtle"
                cursor="pointer"
                _hover={{ bg: 'bg.surface.hover' }}
                onClick={() => onOpenProjectDev(p.id)}
              >
                <HStack gap="8px">
                  <Text fontFamily="mono" fontSize="11.5px" color="fg.muted">
                    {p.key}
                  </Text>
                  <Text fontSize="13px" fontWeight="500">
                    {p.name}
                  </Text>
                </HStack>
                <HStack gap="4px" color="fg.secondary" fontSize="12px">
                  <Text>Development</Text>
                  <ArrowRight size={12} />
                </HStack>
              </Flex>
            ))}
          </VStack>
        </Box>
      ) : null}
    </VStack>
  );
}
