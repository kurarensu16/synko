import { Box, Button, Flex, HStack, Text, VStack } from '@chakra-ui/react';
import { api } from '@convex/_generated/api';
import type { Id } from '@convex/_generated/dataModel';
import { useAuthActions } from '@convex-dev/auth/react';
import {
  ArrowLeft,
  BellSimple,
  CalendarBlank,
  CaretUpDown,
  Check,
  CheckSquare,
  Desktop,
  FileText,
  Flag,
  FolderSimple,
  GearSix,
  GitBranch,
  Kanban,
  MagnifyingGlass,
  Moon,
  PlugsConnected,
  Pulse,
  SidebarSimple,
  SignOut,
  Stack,
  Sun,
  Tray,
  UserCircle,
} from '@phosphor-icons/react';
import type { OrgRole } from '@synko/shared';
import { useConvexAuth, useMutation, useQuery } from 'convex/react';
import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { AppErrorBoundary } from './components/AppErrorBoundary';
import { CommandPalette, type CommandItem } from './components/CommandPalette';
import { NotificationsPopover } from './components/NotificationsPopover';
import { AuthScreen } from './features/auth/AuthScreen';
import { WorkspaceOverview } from './features/overview/WorkspaceOverview';
import { formatConvexError } from './lib/format';

const ActivityFeedView = lazy(() =>
  import('./features/activity/ActivityFeedView').then((m) => ({ default: m.ActivityFeedView })),
);
const ProjectDocumentsView = lazy(() =>
  import('./features/documents/ProjectDocumentsView').then((m) => ({
    default: m.ProjectDocumentsView,
  })),
);
const ProjectDevelopmentView = lazy(() =>
  import('./features/github/ProjectDevelopmentView').then((m) => ({
    default: m.ProjectDevelopmentView,
  })),
);
const InboxView = lazy(() =>
  import('./features/inbox/InboxView').then((m) => ({ default: m.InboxView })),
);
const ProjectOverview = lazy(() =>
  import('./features/overview/ProjectOverview').then((m) => ({ default: m.ProjectOverview })),
);
const ProjectPlanningView = lazy(() =>
  import('./features/planning/ProjectPlanningView').then((m) => ({
    default: m.ProjectPlanningView,
  })),
);
const SettingsView = lazy(() =>
  import('./features/settings/SettingsView').then((m) => ({ default: m.SettingsView })),
);
const ProjectSettingsView = lazy(() =>
  import('./features/settings/ProjectSettingsView').then((m) => ({
    default: m.ProjectSettingsView,
  })),
);
const AgentDraftsView = lazy(() =>
  import('./features/tasks/AgentDraftsView').then((m) => ({ default: m.AgentDraftsView })),
);
const MyTasksView = lazy(() =>
  import('./features/tasks/MyTasksView').then((m) => ({ default: m.MyTasksView })),
);
const ProjectCalendarView = lazy(() =>
  import('./features/tasks/ProjectCalendarView').then((m) => ({ default: m.ProjectCalendarView })),
);
const ProjectTasksView = lazy(() =>
  import('./features/tasks/ProjectTasksView').then((m) => ({ default: m.ProjectTasksView })),
);
const TaskDetailDrawer = lazy(() =>
  import('./features/tasks/TaskDetailDrawer').then((m) => ({ default: m.TaskDetailDrawer })),
);
import { QueryCacheProvider } from './lib/queryCache';
import {
  loadInitialRoute,
  parseRouteFromHash,
  persistRouteToUrl,
  type ViewState,
} from './lib/router';
import { useColorMode } from './theme/ColorModeContext';
import { SynkoMark } from './components/icons/SynkoLogo';

const PENDING_INVITE_KEY = 'synko.pendingInviteToken';
const ACTIVE_ORG_KEY = 'synko.activeOrgId';
const SIDEBAR_OPEN_KEY = 'synko.sidebarOpen';

function captureInviteFromUrl(): string | null {
  try {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('invite');
    if (token && token.trim().startsWith('sy_inv_')) {
      window.sessionStorage.setItem(PENDING_INVITE_KEY, token.trim());
      params.delete('invite');
      const nextSearch = params.toString();
      const cleanUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash}`;
      window.history.replaceState({}, '', cleanUrl);
      return token.trim();
    }
    return window.sessionStorage.getItem(PENDING_INVITE_KEY);
  } catch {
    return null;
  }
}

export function App() {
  const { isLoading, isAuthenticated } = useConvexAuth();

  // Capture ?invite=sy_inv_... before AuthScreen even renders so it survives sign-in/sign-up
  useEffect(() => {
    captureInviteFromUrl();
  }, []);

  if (isLoading) {
    return (
      <Flex minH="100vh" bg="bg.canvas" align="center" justify="center">
        <Text fontFamily="mono" fontSize="12px" color="fg.muted">
          Connecting to Synko…
        </Text>
      </Flex>
    );
  }

  if (!isAuthenticated) {
    return <AuthScreen />;
  }

  return <AuthenticatedWorkbench />;
}

function AuthenticatedWorkbench() {
  const { signOut } = useAuthActions();
  const { themePreference, setThemePreference } = useColorMode();
  const me = useQuery(api.api.organizations.getMe, {});
  const bootstrapMe = useMutation(api.api.organizations.bootstrapMe);
  const acceptInvite = useMutation(api.api.organizations.acceptInvite);
  const [bootstrapping, setBootstrapping] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(SIDEBAR_OPEN_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [orgSwitcherOpen, setOrgSwitcherOpen] = useState(false);
  const [projectSwitcherOpen, setProjectSwitcherOpen] = useState(false);
  const [notifPopoverOpen, setNotifPopoverOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem(ACTIVE_ORG_KEY);
    } catch {
      return null;
    }
  });
  const [pendingInviteToken, setPendingInviteToken] = useState<string | null>(() =>
    captureInviteFromUrl(),
  );
  const [acceptingInvite, setAcceptingInvite] = useState(false);
  const [inviteAcceptError, setInviteAcceptError] = useState<string | null>(null);
  const initialRoute = useMemo(() => loadInitialRoute(), []);
  const [view, setView] = useState<ViewState>(initialRoute.view);
  const [openTaskRef, setOpenTaskRef] = useState<string | null>(initialRoute.taskRef);
  const [createTaskOpen, setCreateTaskOpen] = useState(false);

  // Persist sidebar toggle
  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_OPEN_KEY, String(sidebarOpen));
    } catch {
      // ignore storage errors
    }
  }, [sidebarOpen]);

  // Keep URL hash in sync with active screen + open task so F5 reload stays put
  useEffect(() => {
    persistRouteToUrl(view, openTaskRef);
  }, [view, openTaskRef]);

  // Support native browser Back / Forward buttons
  useEffect(() => {
    const onHashChange = () => {
      const parsed = parseRouteFromHash(window.location.hash);
      if (parsed) {
        setView(parsed.view);
        setOpenTaskRef(parsed.taskRef);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const invitePreview = useQuery(
    api.api.organizations.previewInvite,
    pendingInviteToken ? { rawToken: pendingInviteToken } : 'skip',
  );

  useEffect(() => {
    if (me && !me.bootstrapped && !bootstrapping) {
      setBootstrapping(true);
      let pendingName: string | undefined;
      try {
        pendingName = window.localStorage.getItem('synko.pendingDisplayName') ?? undefined;
        if (pendingName) window.localStorage.removeItem('synko.pendingDisplayName');
      } catch {
        // Ignore storage errors
      }
      void bootstrapMe({
        ...(pendingName ? { displayName: pendingName } : {}),
      }).finally(() => setBootstrapping(false));
    }
  }, [me, bootstrapping, bootstrapMe]);

  const activeOrg =
    (me?.organizations ?? []).find((o) => o.id === selectedOrgId) ??
    me?.organizations[0] ??
    null;

  const selectWorkspace = (orgId: Id<'organizations'>) => {
    setSelectedOrgId(orgId);
    try {
      window.localStorage.setItem(ACTIVE_ORG_KEY, orgId);
    } catch {
      // ignore storage errors
    }
    setOrgSwitcherOpen(false);
    setProjectSwitcherOpen(false);
    setOpenTaskRef(null);
    setView({ kind: 'workspace-projects' });
  };

  const clearPendingInvite = () => {
    setPendingInviteToken(null);
    setInviteAcceptError(null);
    try {
      window.sessionStorage.removeItem(PENDING_INVITE_KEY);
    } catch {
      // ignore
    }
  };

  const projects = useQuery(
    api.api.projects.list,
    activeOrg ? { organizationId: activeOrg.id } : 'skip',
  );
  const inboxSummary = useQuery(
    api.api.activity.listInbox,
    activeOrg ? { organizationId: activeOrg.id, unreadOnly: true, limit: 1 } : 'skip',
  );
  const unreadInboxCount = inboxSummary?.unreadCount ?? 0;

  // If a bookmarked/reloaded project URL belongs to another workspace or was deleted, recover cleanly
  useEffect(() => {
    if (view.kind === 'project' && projects !== undefined) {
      const exists = projects.some((p) => p.id === view.projectId);
      if (!exists) {
        setView({ kind: 'workspace-projects' });
        setOpenTaskRef(null);
      }
    }
  }, [view, projects]);

  // Global keyboard shortcuts (Cmd+K, [, C, Esc)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }

      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === '[') {
        e.preventDefault();
        setSidebarOpen((v) => !v);
      } else if (
        e.key.toLowerCase() === 'c' &&
        view.kind === 'project' &&
        (activeProject?.myRole ?? activeOrg?.role) !== 'viewer'
      ) {
        e.preventDefault();
        setView({ kind: 'project', projectId: view.projectId, tab: 'tasks' });
        setCreateTaskOpen(true);
      } else if (e.key === 'Escape') {
        setProjectSwitcherOpen(false);
        setOrgSwitcherOpen(false);
        setNotifPopoverOpen(false);
        setProfileMenuOpen(false);
        if (openTaskRef) setOpenTaskRef(null);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view, openTaskRef]);

  const commandItems: CommandItem[] = useMemo(() => {
    const items: CommandItem[] = [
      {
        id: 'nav-projects',
        group: 'Workspace',
        label: 'All Projects',
        onSelect: () => setView({ kind: 'workspace-projects' }),
      },
      {
        id: 'nav-my-tasks',
        group: 'Workspace',
        label: 'My Tasks',
        onSelect: () => setView({ kind: 'workspace-my-tasks' }),
      },
      {
        id: 'nav-inbox',
        group: 'Workspace',
        label: 'Personal Inbox',
        onSelect: () => setView({ kind: 'workspace-inbox' }),
      },
      {
        id: 'nav-activity',
        group: 'Workspace',
        label: 'Workspace Activity',
        onSelect: () => setView({ kind: 'workspace-activity' }),
      },
      {
        id: 'nav-settings-appearance',
        group: 'Settings',
        label: 'Appearance (Dark / Light / System)',
        onSelect: () => setView({ kind: 'workspace-settings', section: 'appearance' }),
      },
      {
        id: 'nav-settings-profile',
        group: 'Settings',
        label: 'Profile & Account Settings',
        onSelect: () => setView({ kind: 'workspace-settings', section: 'profile' }),
      },
      {
        id: 'nav-settings-members',
        group: 'Settings',
        label: 'Members & Team Invite Links',
        onSelect: () => setView({ kind: 'workspace-settings', section: 'members' }),
      },
      {
        id: 'nav-settings-labels',
        group: 'Settings',
        label: 'Manage Workspace Labels',
        onSelect: () => setView({ kind: 'workspace-settings', section: 'labels' }),
      },
      {
        id: 'nav-mcp',
        group: 'Settings',
        label: 'MCP Connections & Scoped Tokens',
        onSelect: () => setView({ kind: 'workspace-settings', section: 'mcp' }),
      },
      {
        id: 'nav-settings',
        group: 'Settings',
        label: 'Workspace General Settings',
        onSelect: () => setView({ kind: 'workspace-settings', section: 'general' }),
      },
      {
        id: 'theme-dark',
        group: 'Theme',
        label: 'Theme: Dark (Graphite)',
        onSelect: () => setThemePreference('dark'),
      },
      {
        id: 'theme-light',
        group: 'Theme',
        label: 'Theme: Light',
        onSelect: () => setThemePreference('light'),
      },
      {
        id: 'theme-system',
        group: 'Theme',
        label: 'Theme: System (Auto)',
        onSelect: () => setThemePreference('system'),
      },
    ];

    for (const p of projects ?? []) {
      items.push({
        id: `proj-${p.id}`,
        group: 'Project',
        label: `${p.key} · ${p.name}`,
        hint: 'Tasks',
        onSelect: () => setView({ kind: 'project', projectId: p.id, tab: 'tasks' }),
      });
    }

    return items;
  }, [projects, setThemePreference]);

  if (!me || !me.bootstrapped || !activeOrg) {
    return (
      <Flex minH="100vh" bg="bg.canvas" align="center" justify="center">
        <Text fontFamily="mono" fontSize="12px" color="fg.muted">
          Initializing workspace…
        </Text>
      </Flex>
    );
  }

  const activeProject =
    view.kind === 'project'
      ? (projects ?? []).find((p) => p.id === view.projectId) ?? null
      : null;

  return (
    <QueryCacheProvider namespace={`${me.profile.id}::${activeOrg.id}`}>
    <Flex direction="column" h="100vh" bg="bg.canvas" color="fg.default" overflow="hidden">
      {/* Full-Width Supabase-Style 52px Top Context Bar */}
      <Flex
        h="52px"
        px="18px"
        bg="bg.sidebar"
        borderBottom="1px solid"
        borderColor="border.subtle"
        align="center"
        justify="space-between"
        flexShrink={0}
        position="relative"
        zIndex="40"
      >
        {/* Left: Brand / Workspace / Project Context Switcher */}
        <HStack gap="10px" minW="0">
          <Button
            size="xs"
            variant="ghost"
            px="6px"
            color="fg.secondary"
            onClick={() => setSidebarOpen((v) => !v)}
            title="Toggle sidebar ([)"
          >
            <SidebarSimple size={17} />
          </Button>

          <HStack
            gap="8px"
            cursor="pointer"
            px="8px"
            h="32px"
            borderRadius="sm"
            _hover={{ bg: 'bg.surface.hover' }}
            onClick={() => {
              setProjectSwitcherOpen(false);
              setView({ kind: 'workspace-projects' });
            }}
          >
            <SynkoMark size={18} />
            <Text fontWeight="600" fontSize="14.5px" letterSpacing="-0.01em">
              Synko
            </Text>
          </HStack>

          <Text color="fg.muted" fontSize="14px">
            /
          </Text>

          <Box position="relative">
            <HStack
              gap="7px"
              cursor="pointer"
              px="8px"
              h="32px"
              borderRadius="sm"
              _hover={{ bg: 'bg.surface.hover' }}
              onClick={() => {
                setProjectSwitcherOpen(false);
                if (me.organizations.length > 1) {
                  setOrgSwitcherOpen((v) => !v);
                } else {
                  setView({ kind: 'workspace-projects' });
                }
              }}
            >
              <Text
                fontSize="13.5px"
                fontWeight={view.kind !== 'project' ? '600' : '400'}
                color={view.kind !== 'project' ? 'fg.default' : 'fg.secondary'}
                maxW="200px"
                truncate
              >
                {activeOrg.name}
              </Text>
              <Text
                fontFamily="mono"
                fontSize="11px"
                px="6px"
                py="1px"
                borderRadius="xs"
                bg="bg.surface"
                border="1px solid"
                borderColor="border.subtle"
                color="fg.muted"
              >
                {activeOrg.role}
              </Text>
              {me.organizations.length > 1 ? <CaretUpDown size={13} /> : null}
            </HStack>

            {orgSwitcherOpen && me.organizations.length > 1 ? (
              <Box
                position="absolute"
                top="38px"
                left="0"
                w="250px"
                bg="bg.surface"
                border="1px solid"
                borderColor="border.default"
                borderRadius="md"
                boxShadow="popover"
                p="8px"
                zIndex="60"
              >
                <Text
                  px="8px"
                  py="4px"
                  fontSize="11px"
                  fontFamily="mono"
                  color="fg.muted"
                  textTransform="uppercase"
                >
                  Switch Workspace
                </Text>
                <VStack align="stretch" gap="2px">
                  {me.organizations.map((org) => (
                    <Flex
                      key={org.id}
                      px="10px"
                      h="34px"
                      align="center"
                      justify="space-between"
                      borderRadius="sm"
                      cursor="pointer"
                      bg={org.id === activeOrg.id ? 'bg.surface.active' : 'transparent'}
                      _hover={{ bg: 'bg.surface.hover' }}
                      onClick={() => selectWorkspace(org.id)}
                    >
                      <HStack gap="8px" minW="0">
                        <Text fontSize="13px" fontWeight="500" truncate>
                          {org.name}
                        </Text>
                        <Text fontFamily="mono" fontSize="10.5px" color="fg.muted">
                          {org.role}
                        </Text>
                      </HStack>
                      {org.id === activeOrg.id ? <Check size={14} /> : null}
                    </Flex>
                  ))}
                </VStack>
              </Box>
            ) : null}
          </Box>

          {activeProject ? (
            <>
              <Text color="fg.muted" fontSize="14px">
                /
              </Text>
              <Box position="relative">
                <Button
                  size="xs"
                  h="32px"
                  px="10px"
                  bg="bg.surface"
                  border="1px solid"
                  borderColor="border.default"
                  color="fg.default"
                  _hover={{ bg: 'bg.surface.hover' }}
                  onClick={() => setProjectSwitcherOpen((v) => !v)}
                >
                  <Text fontFamily="mono" fontSize="12px" color="fg.muted">
                    {activeProject.key}
                  </Text>
                  <Text fontSize="13.5px" fontWeight="600">
                    {activeProject.name}
                  </Text>
                  <CaretUpDown size={14} />
                </Button>

                {projectSwitcherOpen ? (
                  <Box
                    position="absolute"
                    top="38px"
                    left="0"
                    w="260px"
                    bg="bg.surface"
                    border="1px solid"
                    borderColor="border.default"
                    borderRadius="md"
                    boxShadow="popover"
                    p="8px"
                    zIndex="60"
                  >
                    <Text
                      px="8px"
                      py="4px"
                      fontSize="11px"
                      fontFamily="mono"
                      color="fg.muted"
                      textTransform="uppercase"
                    >
                      Switch Project
                    </Text>
                    <VStack align="stretch" gap="2px" maxH="260px" overflowY="auto">
                      {(projects ?? []).map((p) => (
                        <Flex
                          key={p.id}
                          px="10px"
                          h="34px"
                          align="center"
                          justify="space-between"
                          borderRadius="sm"
                          cursor="pointer"
                          bg={p.id === activeProject.id ? 'bg.surface.active' : 'transparent'}
                          _hover={{ bg: 'bg.surface.hover' }}
                          onClick={() => {
                            setProjectSwitcherOpen(false);
                            setView({
                              kind: 'project',
                              projectId: p.id,
                              tab: view.kind === 'project' ? view.tab : 'tasks',
                            });
                          }}
                        >
                          <HStack gap="8px" minW="0">
                            <Text fontFamily="mono" fontSize="12px" color="fg.muted">
                              {p.key}
                            </Text>
                            <Text fontSize="13.5px" fontWeight="500" truncate>
                              {p.name}
                            </Text>
                          </HStack>
                          {p.id === activeProject.id ? <Check size={14} /> : null}
                        </Flex>
                      ))}
                    </VStack>
                    <Box mt="6px" pt="6px" borderTop="1px solid" borderColor="border.subtle">
                      <Flex
                        px="10px"
                        h="34px"
                        align="center"
                        gap="8px"
                        borderRadius="sm"
                        cursor="pointer"
                        color="fg.secondary"
                        _hover={{ bg: 'bg.surface.hover', color: 'fg.default' }}
                        onClick={() => {
                          setProjectSwitcherOpen(false);
                          setView({ kind: 'workspace-projects' });
                        }}
                      >
                        <ArrowLeft size={14} />
                        <Text fontSize="13px">All Projects</Text>
                      </Flex>
                    </Box>
                  </Box>
                ) : null}
              </Box>
            </>
          ) : null}
        </HStack>

        {/* Right: Cmd+K Search + MCP Telemetry + Light/Dark Toggle */}
        <HStack gap="10px">
          <Flex
            h="32px"
            px="10px"
            align="center"
            gap="12px"
            borderRadius="md"
            bg="bg.input"
            border="1px solid"
            borderColor="border.default"
            cursor="pointer"
            _hover={{ borderColor: 'border.strong' }}
            onClick={() => setPaletteOpen(true)}
          >
            <HStack gap="6px">
              <MagnifyingGlass size={14} color="var(--chakra-colors-fg-muted)" />
              <Text fontSize="13px" color="fg.muted" display={{ base: 'none', sm: 'block' }}>
                Search…
              </Text>
            </HStack>
            <Text fontFamily="mono" fontSize="11.5px" color="fg.muted">
              ⌘K
            </Text>
          </Flex>

          {/* Notifications Bell Popover */}
          <Box position="relative">
            <Button
              size="xs"
              h="32px"
              px="10px"
              bg={notifPopoverOpen ? 'bg.surface.active' : 'bg.surface'}
              border="1px solid"
              borderColor={unreadInboxCount > 0 ? 'accent.solid' : 'border.default'}
              color={unreadInboxCount > 0 ? 'accent.solid' : 'fg.default'}
              _hover={{ borderColor: 'border.strong', bg: 'bg.surface.hover' }}
              onClick={() => {
                setOrgSwitcherOpen(false);
                setProjectSwitcherOpen(false);
                setProfileMenuOpen(false);
                setNotifPopoverOpen((v) => !v);
              }}
              title="Notifications"
            >
              <BellSimple size={15} />
              {unreadInboxCount > 0 ? (
                <Text fontFamily="mono" fontSize="11.5px" fontWeight="600">
                  {unreadInboxCount}
                </Text>
              ) : null}
            </Button>

            {notifPopoverOpen ? (
              <NotificationsPopover
                organizationId={activeOrg.id}
                onClose={() => setNotifPopoverOpen(false)}
                onOpenTask={(key) => setOpenTaskRef(key)}
                onOpenDrafts={(projectId) =>
                  setView({ kind: 'project', projectId, tab: 'drafts' })
                }
                onOpenFullInbox={() => setView({ kind: 'workspace-inbox' })}
              />
            ) : null}
          </Box>

          {/* Avatar Profile Menu Popover */}
          <Box position="relative">
            <Button
              size="xs"
              h="32px"
              w="32px"
              minW="32px"
              p="0"
              borderRadius="full"
              bg={profileMenuOpen ? 'accent.subtle' : 'bg.surface'}
              border="1px solid"
              borderColor={profileMenuOpen ? 'accent.solid' : 'border.default'}
              color={profileMenuOpen ? 'accent.solid' : 'fg.default'}
              fontWeight="600"
              fontSize="12px"
              _hover={{ borderColor: 'border.strong', bg: 'bg.surface.hover' }}
              onClick={() => {
                setOrgSwitcherOpen(false);
                setProjectSwitcherOpen(false);
                setNotifPopoverOpen(false);
                setProfileMenuOpen((v) => !v);
              }}
              title={`${me.profile.displayName} — Account & Settings`}
            >
              {me.profile.displayName.slice(0, 1).toUpperCase()}
            </Button>

            {profileMenuOpen ? (
              <Box
                position="absolute"
                top="40px"
                right="0"
                w="244px"
                bg="bg.surface"
                border="1px solid"
                borderColor="border.default"
                borderRadius="md"
                boxShadow="popover"
                overflow="hidden"
                zIndex="70"
              >
                {/* User Identity Header */}
                <Box px="14px" py="12px" borderBottom="1px solid" borderColor="border.subtle">
                  <Text fontSize="13.5px" fontWeight="600" truncate>
                    {me.profile.displayName}
                  </Text>
                  <Text fontFamily="mono" fontSize="11px" color="fg.muted" truncate>
                    {me.profile.email}
                  </Text>
                </Box>

                {/* Quick Theme Switcher */}
                <Box px="10px" py="8px" borderBottom="1px solid" borderColor="border.subtle">
                  <HStack
                    bg="bg.input"
                    border="1px solid"
                    borderColor="border.subtle"
                    borderRadius="md"
                    p="2px"
                    gap="2px"
                  >
                    {(
                      [
                        { id: 'dark', label: 'Dark', icon: <Moon size={12} /> },
                        { id: 'light', label: 'Light', icon: <Sun size={12} /> },
                        { id: 'system', label: 'Auto', icon: <Desktop size={12} /> },
                      ] as const
                    ).map((opt) => {
                      const active = themePreference === opt.id;
                      return (
                        <Button
                          key={opt.id}
                          size="xs"
                          flex="1"
                          h="24px"
                          px="4px"
                          fontSize="11.5px"
                          bg={active ? 'bg.surface.active' : 'transparent'}
                          color={active ? 'fg.default' : 'fg.muted'}
                          onClick={() => setThemePreference(opt.id)}
                        >
                          {opt.icon}
                          {opt.label}
                        </Button>
                      );
                    })}
                  </HStack>
                </Box>

                {/* Minimal Links */}
                <VStack align="stretch" p="6px" gap="2px">
                  <ProfileMenuItem
                    icon={<UserCircle size={15} />}
                    label="Settings"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      setView({ kind: 'workspace-settings', section: 'profile' });
                    }}
                  />
                  <ProfileMenuItem
                    icon={<PlugsConnected size={15} />}
                    label="MCP Connections"
                    onClick={() => {
                      setProfileMenuOpen(false);
                      setView({ kind: 'workspace-settings', section: 'mcp' });
                    }}
                  />
                </VStack>

                {/* Sign Out */}
                <Box p="6px" borderTop="1px solid" borderColor="border.subtle">
                  <ProfileMenuItem
                    icon={<SignOut size={15} />}
                    label="Sign out"
                    danger
                    onClick={() => {
                      setProfileMenuOpen(false);
                      void signOut();
                    }}
                  />
                </Box>
              </Box>
            ) : null}
          </Box>
        </HStack>
      </Flex>

      {/* Body: Context-Aware Sidebar + Active Content Viewport */}
      <Flex flex="1" overflow="hidden">
        {sidebarOpen ? (
          <VStack
            w="244px"
            minW="244px"
            bg="bg.sidebar"
            borderRight="1px solid"
            borderColor="border.subtle"
            align="stretch"
            gap="0"
          >
            {view.kind === 'project' && activeProject ? (
              /* PROJECT-SCOPED SIDEBAR (Supabase style — zero workspace clutter) */
              <VStack align="stretch" p="12px" gap="3px" flex="1" overflowY="auto">
                <Flex
                  px="10px"
                  h="34px"
                  mb="8px"
                  align="center"
                  gap="7px"
                  borderRadius="md"
                  cursor="pointer"
                  color="fg.secondary"
                  _hover={{ bg: 'bg.surface.hover', color: 'fg.default' }}
                  onClick={() => setView({ kind: 'workspace-projects' })}
                >
                  <ArrowLeft size={15} />
                  <Text fontSize="13px" fontWeight="500">
                    All Projects
                  </Text>
                </Flex>

                <Box
                  px="10px"
                  pb="10px"
                  mb="8px"
                  borderBottom="1px solid"
                  borderColor="border.subtle"
                >
                  <Text fontFamily="mono" fontSize="11.5px" color="fg.muted">
                    {activeProject.key}
                  </Text>
                  <Text fontSize="15px" fontWeight="600" truncate>
                    {activeProject.name}
                  </Text>
                </Box>

                <SidebarItem
                  icon={<Stack size={17} />}
                  label="Overview"
                  active={view.tab === 'overview'}
                  onClick={() =>
                    setView({ kind: 'project', projectId: activeProject.id, tab: 'overview' })
                  }
                />
                <SidebarItem
                  icon={<Kanban size={17} />}
                  label="Tasks"
                  active={view.tab === 'tasks'}
                  onClick={() =>
                    setView({ kind: 'project', projectId: activeProject.id, tab: 'tasks' })
                  }
                />
                <SidebarItem
                  icon={<CalendarBlank size={17} />}
                  label="Calendar"
                  active={view.tab === 'calendar'}
                  onClick={() =>
                    setView({ kind: 'project', projectId: activeProject.id, tab: 'calendar' })
                  }
                />
                <SidebarItem
                  icon={<Tray size={17} />}
                  label="Agent Drafts"
                  active={view.tab === 'drafts'}
                  badgeCount={activeProject.taskCounts.draft}
                  onClick={() =>
                    setView({ kind: 'project', projectId: activeProject.id, tab: 'drafts' })
                  }
                />
                <SidebarItem
                  icon={<Flag size={17} />}
                  label="Planning"
                  active={view.tab === 'planning'}
                  onClick={() =>
                    setView({ kind: 'project', projectId: activeProject.id, tab: 'planning' })
                  }
                />
                <SidebarItem
                  icon={<FileText size={17} />}
                  label="Documents"
                  active={view.tab === 'documents'}
                  onClick={() =>
                    setView({ kind: 'project', projectId: activeProject.id, tab: 'documents' })
                  }
                />
                <SidebarItem
                  icon={<GitBranch size={17} />}
                  label="Development"
                  active={view.tab === 'development'}
                  onClick={() =>
                    setView({ kind: 'project', projectId: activeProject.id, tab: 'development' })
                  }
                />
                <SidebarItem
                  icon={<Pulse size={17} />}
                  label="Activity"
                  active={view.tab === 'activity'}
                  onClick={() =>
                    setView({ kind: 'project', projectId: activeProject.id, tab: 'activity' })
                  }
                />
                <SidebarItem
                  icon={<GearSix size={17} />}
                  label="Settings"
                  active={view.tab === 'settings'}
                  onClick={() =>
                    setView({ kind: 'project', projectId: activeProject.id, tab: 'settings' })
                  }
                />
              </VStack>
            ) : (
              /* WORKSPACE-SCOPED SIDEBAR (Clean top-level org navigation) */
              <VStack align="stretch" p="12px" gap="3px" flex="1" overflowY="auto">
                <Text
                  px="10px"
                  py="5px"
                  fontSize="11.5px"
                  fontWeight="600"
                  letterSpacing="0.04em"
                  color="fg.muted"
                  textTransform="uppercase"
                >
                  Workspace
                </Text>
                <SidebarItem
                  icon={<FolderSimple size={17} />}
                  label="Projects"
                  active={view.kind === 'workspace-projects'}
                  onClick={() => setView({ kind: 'workspace-projects' })}
                />
                <SidebarItem
                  icon={<CheckSquare size={17} />}
                  label="My Tasks"
                  active={view.kind === 'workspace-my-tasks'}
                  onClick={() => setView({ kind: 'workspace-my-tasks' })}
                />
                <SidebarItem
                  icon={<Pulse size={17} />}
                  label="Activity"
                  active={view.kind === 'workspace-activity'}
                  onClick={() => setView({ kind: 'workspace-activity' })}
                />
                <SidebarItem
                  icon={<GearSix size={17} />}
                  label="Settings"
                  active={view.kind === 'workspace-settings'}
                  onClick={() => setView({ kind: 'workspace-settings', section: 'appearance' })}
                />
              </VStack>
            )}
          </VStack>
        ) : null}

        {/* Active View Canvas */}
        <Flex
          flex="1"
          overflow="auto"
          direction="column"
          onClick={() => {
            setProjectSwitcherOpen(false);
            setOrgSwitcherOpen(false);
            setNotifPopoverOpen(false);
            setProfileMenuOpen(false);
          }}
        >
          <AppErrorBoundary
            scopeLabel={
              view.kind === 'project' ? `${activeProject?.name ?? 'Project'} (${view.tab})` : view.kind
            }
            resetKey={`${activeOrg.id}:${view.kind}:${view.kind === 'project' ? `${view.projectId}:${view.tab}` : ''}`}
            onResetNavigate={() => {
              setOpenTaskRef(null);
              setView({ kind: 'workspace-projects' });
            }}
          >
          <Suspense
            fallback={
              <Flex flex="1" align="center" justify="center" p="32px">
                <Text fontFamily="mono" fontSize="12px" color="fg.muted">
                  Loading view…
                </Text>
              </Flex>
            }
          >
          {view.kind === 'workspace-projects' ? (
            <WorkspaceOverview
              organizationId={activeOrg.id}
              role={activeOrg.role}
              canInvite={activeOrg.role === 'owner' || activeOrg.role === 'admin'}
              onSelectProject={(projectId) =>
                setView({ kind: 'project', projectId, tab: 'tasks' })
              }
              onOpenProjectDrafts={(projectId) =>
                setView({ kind: 'project', projectId, tab: 'drafts' })
              }
              onOpenTask={(key) => setOpenTaskRef(key)}
              onOpenMyTasks={() => setView({ kind: 'workspace-my-tasks' })}
              onOpenActivity={() => setView({ kind: 'workspace-activity' })}
              onInviteClick={() =>
                setView({ kind: 'workspace-settings', section: 'members' })
              }
            />
          ) : view.kind === 'workspace-my-tasks' ? (
            <MyTasksView
              organizationId={activeOrg.id}
              onOpenTask={(key) => setOpenTaskRef(key)}
              onOpenProject={(projectId) =>
                setView({ kind: 'project', projectId, tab: 'tasks' })
              }
            />
          ) : view.kind === 'workspace-inbox' ? (
            <InboxView
              organizationId={activeOrg.id}
              onOpenTask={(key) => setOpenTaskRef(key)}
              onOpenDrafts={(projectId) =>
                setView({ kind: 'project', projectId, tab: 'drafts' })
              }
            />
          ) : view.kind === 'workspace-activity' ? (
            <ActivityFeedView
              organizationId={activeOrg.id}
              onOpenTask={(key) => setOpenTaskRef(key)}
            />
          ) : view.kind === 'workspace-settings' ? (
            <SettingsView
              organization={activeOrg}
              profile={me.profile}
              section={view.section}
              onSelectSection={(section) =>
                setView({ kind: 'workspace-settings', section })
              }
              onSwitchWorkspace={selectWorkspace}
              onOpenProjectDev={(projectId) =>
                setView({ kind: 'project', projectId, tab: 'development' })
              }
              onSignOut={() => void signOut()}
            />
          ) : view.tab === 'overview' ? (
            <ProjectOverview
              organizationId={activeOrg.id}
              projectId={view.projectId}
              canWrite={(activeProject?.myRole ?? activeOrg.role) !== 'viewer'}
              canEdit={
                (activeProject?.myRole ?? activeOrg.role) === 'owner' ||
                (activeProject?.myRole ?? activeOrg.role) === 'admin'
              }
              canInvite={
                (activeProject?.myRole ?? activeOrg.role) === 'owner' ||
                (activeProject?.myRole ?? activeOrg.role) === 'admin'
              }
              onOpenTask={(key) => setOpenTaskRef(key)}
              onOpenDocument={(docId) =>
                setView({ kind: 'project', projectId: view.projectId, tab: 'documents', docId })
              }
              onOpenBoardForCycle={(cycleId) =>
                setView({ kind: 'project', projectId: view.projectId, tab: 'tasks', cycleId })
              }
              onOpenBoardForMilestone={(milestoneId) =>
                setView({ kind: 'project', projectId: view.projectId, tab: 'tasks', milestoneId })
              }
              onInviteClick={() =>
                setView({ kind: 'project', projectId: view.projectId, tab: 'settings', settingsSection: 'general' })
              }
              onConnectMcp={() =>
                setView({ kind: 'project', projectId: view.projectId, tab: 'settings', settingsSection: 'mcp' })
              }
              onNavigateTab={(tab) => setView({ kind: 'project', projectId: view.projectId, tab })}
            />
          ) : view.tab === 'tasks' ? (
            <ProjectTasksView
              organizationId={activeOrg.id}
              projectId={view.projectId}
              projectKey={activeProject?.key}
              currentProfileId={me.profile.id}
              canWrite={(activeProject?.myRole ?? activeOrg.role) !== 'viewer'}
              initialCycleId={view.cycleId ?? null}
              initialMilestoneId={view.milestoneId ?? null}
              onOpenTask={(key) => setOpenTaskRef(key)}
              createOpen={createTaskOpen}
              onOpenCreate={() => setCreateTaskOpen(true)}
              onCloseCreate={() => setCreateTaskOpen(false)}
            />
          ) : view.tab === 'calendar' ? (
            <ProjectCalendarView
              organizationId={activeOrg.id}
              projectId={view.projectId}
              projectKey={activeProject?.key}
              onOpenTask={(key) => setOpenTaskRef(key)}
            />
          ) : view.tab === 'drafts' ? (
            <AgentDraftsView
              organizationId={activeOrg.id}
              projectId={view.projectId}
              onOpenTask={(key) => setOpenTaskRef(key)}
              onOpenMcpSettings={() =>
                setView({
                  kind: 'project',
                  projectId: view.projectId,
                  tab: 'settings',
                  settingsSection: 'mcp',
                })
              }
            />
          ) : view.tab === 'planning' ? (
            <ProjectPlanningView
              organizationId={activeOrg.id}
              projectId={view.projectId}
              canWrite={(activeProject?.myRole ?? activeOrg.role) !== 'viewer'}
              canDelete={
                (activeProject?.myRole ?? activeOrg.role) === 'owner' ||
                (activeProject?.myRole ?? activeOrg.role) === 'admin'
              }
              onOpenBoardForCycle={(cycleId) =>
                setView({ kind: 'project', projectId: view.projectId, tab: 'tasks', cycleId })
              }
              onOpenBoardForMilestone={(milestoneId) =>
                setView({ kind: 'project', projectId: view.projectId, tab: 'tasks', milestoneId })
              }
              onOpenTask={(key) => setOpenTaskRef(key)}
              onOpenDocument={(docId) =>
                setView({ kind: 'project', projectId: view.projectId, tab: 'documents', docId })
              }
            />
          ) : view.tab === 'documents' ? (
            <ProjectDocumentsView
              organizationId={activeOrg.id}
              projectId={view.projectId}
              canWrite={(activeProject?.myRole ?? activeOrg.role) !== 'viewer'}
              canDelete={
                (activeProject?.myRole ?? activeOrg.role) === 'owner' ||
                (activeProject?.myRole ?? activeOrg.role) === 'admin'
              }
              initialDocId={view.docId ?? null}
              onOpenTask={(key) => setOpenTaskRef(key)}
            />
          ) : view.tab === 'development' ? (
            <ProjectDevelopmentView
              organizationId={activeOrg.id}
              projectId={view.projectId}
              canWrite={(activeProject?.myRole ?? activeOrg.role) !== 'viewer'}
              onOpenTask={(key) => setOpenTaskRef(key)}
            />
          ) : view.tab === 'settings' ? (
            <ProjectSettingsView
              organizationId={activeOrg.id}
              projectId={view.projectId}
              effectiveRole={(activeProject?.myRole ?? activeOrg.role) as OrgRole}
              canAdmin={
                (activeProject?.myRole ?? activeOrg.role) === 'owner' ||
                (activeProject?.myRole ?? activeOrg.role) === 'admin'
              }
              isWorkspaceOwner={activeOrg.role === 'owner'}
              initialSection={view.settingsSection ?? 'general'}
              onProjectDeleted={() => setView({ kind: 'workspace-projects' })}
            />
          ) : (
            <ActivityFeedView
              organizationId={activeOrg.id}
              projectId={view.projectId}
              onOpenTask={(key) => setOpenTaskRef(key)}
            />
          )}
          </Suspense>
          </AppErrorBoundary>
        </Flex>
      </Flex>

      {openTaskRef ? (
        <Suspense fallback={null}>
          <TaskDetailDrawer
            organizationId={activeOrg.id}
            taskRef={openTaskRef}
            canWrite={(activeProject?.myRole ?? activeOrg.role) !== 'viewer'}
            canDelete={
              (activeProject?.myRole ?? activeOrg.role) === 'owner' ||
              (activeProject?.myRole ?? activeOrg.role) === 'admin'
            }
            onClose={() => setOpenTaskRef(null)}
            onOpenTask={(key) => setOpenTaskRef(key)}
            onOpenDocument={(projectId, docId) =>
              setView({ kind: 'project', projectId, tab: 'documents', docId })
            }
          />
        </Suspense>
      ) : null}

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        items={commandItems}
      />

      {/* Pending Workspace Invite Acceptance Modal */}
      {pendingInviteToken && invitePreview ? (
        <Flex
          position="fixed"
          inset="0"
          zIndex="100"
          bg="rgba(0, 0, 0, 0.65)"
          align="center"
          justify="center"
          p="20px"
          onClick={clearPendingInvite}
        >
          <Box
            w="100%"
            maxW="440px"
            bg="bg.surface"
            border="1px solid"
            borderColor="border.default"
            borderRadius="md"
            boxShadow="popover"
            p="20px"
            onClick={(e) => e.stopPropagation()}
          >
            {invitePreview.valid ? (
              <VStack align="stretch" gap="12px">
                <Text fontSize="16px" fontWeight="600">
                  {invitePreview.projectName ? 'Project Invitation' : 'Workspace Invitation'}
                </Text>
                <Text fontSize="13.5px" color="fg.secondary" lineHeight="20px">
                  {invitePreview.alreadyMember ? (
                    <>
                      You are already a member of{' '}
                      <Text as="span" fontWeight="600" color="fg.default">
                        {invitePreview.projectName ?? invitePreview.organizationName}
                      </Text>
                      .
                    </>
                  ) : invitePreview.projectName ? (
                    <>
                      You&rsquo;ve been invited to join project{' '}
                      <Text as="span" fontWeight="600" color="fg.default">
                        {invitePreview.projectName}
                      </Text>{' '}
                      in{' '}
                      <Text as="span" fontWeight="500" color="fg.default">
                        {invitePreview.organizationName}
                      </Text>{' '}
                      as{' '}
                      <Text as="span" fontFamily="mono" color="accent.solid">
                        {invitePreview.role}
                      </Text>
                      . Other private projects in this workspace remain hidden.
                    </>
                  ) : (
                    <>
                      You&rsquo;ve been invited to join{' '}
                      <Text as="span" fontWeight="600" color="fg.default">
                        {invitePreview.organizationName}
                      </Text>{' '}
                      as{' '}
                      <Text as="span" fontFamily="mono" color="accent.solid">
                        {invitePreview.role}
                      </Text>
                      .
                    </>
                  )}
                </Text>
                {inviteAcceptError ? (
                  <Text fontSize="12px" color="danger.fg">
                    {inviteAcceptError}
                  </Text>
                ) : null}
                <Flex justify="flex-end" gap="8px" pt="4px">
                  <Button size="xs" variant="ghost" onClick={clearPendingInvite}>
                    Dismiss
                  </Button>
                  {invitePreview.alreadyMember ? (
                    <Button
                      size="xs"
                      bg="accent.solid"
                      color="#FFFFFF"
                      onClick={() => {
                        selectWorkspace(invitePreview.organizationId);
                        if (invitePreview.projectId) {
                          setView({
                            kind: 'project',
                            projectId: invitePreview.projectId,
                            tab: 'overview',
                          });
                        }
                        clearPendingInvite();
                      }}
                    >
                      {invitePreview.projectName ? 'Open Project' : 'Switch to Workspace'}
                    </Button>
                  ) : (
                    <Button
                      size="xs"
                      bg="accent.solid"
                      color="#FFFFFF"
                      disabled={acceptingInvite}
                      onClick={async () => {
                        setAcceptingInvite(true);
                        setInviteAcceptError(null);
                        try {
                          const res = await acceptInvite({ rawToken: pendingInviteToken });
                          selectWorkspace(res.organizationId);
                          if (res.projectId) {
                            setView({
                              kind: 'project',
                              projectId: res.projectId,
                              tab: 'overview',
                            });
                          }
                          clearPendingInvite();
                        } catch (err) {
                          setInviteAcceptError(
                            formatConvexError(err, 'Failed to accept invitation.'),
                          );
                        } finally {
                          setAcceptingInvite(false);
                        }
                      }}
                    >
                      {acceptingInvite
                        ? 'Joining…'
                        : invitePreview.projectName
                          ? 'Accept & Join Project'
                          : 'Accept & Join Workspace'}
                    </Button>
                  )}
                </Flex>
              </VStack>
            ) : (
              <VStack align="stretch" gap="12px">
                <Text fontSize="15px" fontWeight="600">
                  Invite Unavailable
                </Text>
                <Text fontSize="13px" color="fg.secondary">
                  {invitePreview.reason}
                </Text>
                <Flex justify="flex-end">
                  <Button size="xs" variant="outline" onClick={clearPendingInvite}>
                    Close
                  </Button>
                </Flex>
              </VStack>
            )}
          </Box>
        </Flex>
      ) : null}
    </Flex>
    </QueryCacheProvider>
  );
}

function SidebarItem({
  icon,
  label,
  active,
  trailingDot,
  badgeCount,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  active: boolean;
  trailingDot?: boolean;
  badgeCount?: number;
  onClick: () => void;
}) {
  return (
    <Flex
      px="10px"
      h="35px"
      align="center"
      justify="space-between"
      borderRadius="md"
      cursor="pointer"
      bg={active ? 'bg.surface.active' : 'transparent'}
      color={active ? 'fg.default' : 'fg.secondary'}
      _hover={{ bg: active ? 'bg.surface.active' : 'bg.surface.hover', color: 'fg.default' }}
      onClick={onClick}
    >
      <HStack gap="10px">
        {icon}
        <Text fontSize="13.5px" fontWeight={active ? '500' : '400'}>
          {label}
        </Text>
      </HStack>
      {badgeCount && badgeCount > 0 ? (
        <Text
          fontFamily="mono"
          fontSize="11px"
          px="6px"
          py="1px"
          borderRadius="full"
          bg="agent.subtle"
          border="1px solid"
          borderColor="agent.border"
          color="agent.tint"
        >
          {badgeCount}
        </Text>
      ) : trailingDot ? (
        <Box w="7px" h="7px" borderRadius="full" bg="agent.tint" />
      ) : null}
    </Flex>
  );
}

function ProfileMenuItem({
  icon,
  label,
  danger,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <Flex
      px="10px"
      h="32px"
      align="center"
      gap="9px"
      borderRadius="sm"
      cursor="pointer"
      color={danger ? 'danger.fg' : 'fg.secondary'}
      _hover={{
        bg: danger ? 'danger.bg' : 'bg.surface.hover',
        color: danger ? 'danger.fg' : 'fg.default',
      }}
      onClick={onClick}
    >
      {icon}
      <Text fontSize="13px" fontWeight="450">
        {label}
      </Text>
    </Flex>
  );
}
