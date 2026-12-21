import type { Id } from '@convex/_generated/dataModel';
import type { SettingsSection } from '../features/settings/SettingsView';

export type ProjectTab =
  | 'overview'
  | 'tasks'
  | 'calendar'
  | 'drafts'
  | 'planning'
  | 'documents'
  | 'development'
  | 'activity'
  | 'settings';

export type ViewState =
  | { kind: 'workspace-projects' }
  | { kind: 'workspace-my-tasks' }
  | { kind: 'workspace-inbox' }
  | { kind: 'workspace-activity' }
  | { kind: 'workspace-settings'; section: SettingsSection }
  | {
      kind: 'project';
      projectId: Id<'projects'>;
      tab: ProjectTab;
      docId?: Id<'documents'>;
      cycleId?: Id<'cycles'>;
      milestoneId?: Id<'milestones'>;
      settingsSection?: 'general' | 'mcp';
    };

export interface ParsedRoute {
  view: ViewState;
  taskRef: string | null;
}

const VALID_PROJECT_TABS = new Set<ProjectTab>([
  'overview',
  'tasks',
  'calendar',
  'drafts',
  'planning',
  'documents',
  'development',
  'activity',
  'settings',
]);

const VALID_SETTINGS_SECTIONS = new Set<SettingsSection>([
  'profile',
  'appearance',
  'notifications',
  'shortcuts',
  'general',
  'members',
  'labels',
  'mcp',
  'github',
]);

const LAST_ROUTE_STORAGE_KEY = 'synko.lastHashRoute';

export function serializeRoute(view: ViewState, taskRef: string | null): string {
  const params = new URLSearchParams();
  if (taskRef) params.set('task', taskRef);

  let path = '/projects';
  switch (view.kind) {
    case 'workspace-projects':
      path = '/projects';
      break;
    case 'workspace-my-tasks':
      path = '/my-tasks';
      break;
    case 'workspace-inbox':
      path = '/inbox';
      break;
    case 'workspace-activity':
      path = '/activity';
      break;
    case 'workspace-settings':
      path = `/settings/${view.section}`;
      break;
    case 'project':
      path = `/projects/${view.projectId}/${view.tab}`;
      if (view.docId) params.set('doc', view.docId);
      if (view.cycleId) params.set('cycle', view.cycleId);
      if (view.milestoneId) params.set('milestone', view.milestoneId);
      if (view.tab === 'settings' && view.settingsSection && view.settingsSection !== 'general') {
        params.set('section', view.settingsSection);
      }
      break;
  }

  const query = params.toString();
  return `#${path}${query ? `?${query}` : ''}`;
}

export function parseRouteFromHash(rawHash: string): ParsedRoute | null {
  const trimmed = rawHash.replace(/^#/, '').trim();
  if (!trimmed || trimmed === '/') return null;

  const [rawPath, rawQuery = ''] = trimmed.split('?');
  const segments = (rawPath ?? '').split('/').filter(Boolean);
  const params = new URLSearchParams(rawQuery);
  const taskRef = params.get('task')?.trim() || null;

  if (segments.length === 0) return null;

  if (segments[0] === 'my-tasks') {
    return { view: { kind: 'workspace-my-tasks' }, taskRef };
  }
  if (segments[0] === 'inbox') {
    return { view: { kind: 'workspace-inbox' }, taskRef };
  }
  if (segments[0] === 'activity') {
    return { view: { kind: 'workspace-activity' }, taskRef };
  }
  if (segments[0] === 'settings') {
    const sec = segments[1] as SettingsSection | undefined;
    const section: SettingsSection =
      sec && VALID_SETTINGS_SECTIONS.has(sec) ? sec : 'appearance';
    return { view: { kind: 'workspace-settings', section }, taskRef };
  }
  if (segments[0] === 'projects') {
    if (segments.length === 1) {
      return { view: { kind: 'workspace-projects' }, taskRef };
    }
    const projectId = segments[1] as Id<'projects'>;
    const rawTab = segments[2] as ProjectTab | undefined;
    const tab: ProjectTab = rawTab && VALID_PROJECT_TABS.has(rawTab) ? rawTab : 'tasks';
    const docId = (params.get('doc')?.trim() || undefined) as Id<'documents'> | undefined;
    const cycleId = (params.get('cycle')?.trim() || undefined) as Id<'cycles'> | undefined;
    const milestoneId = (params.get('milestone')?.trim() || undefined) as
      | Id<'milestones'>
      | undefined;
    const sec = params.get('section');
    const settingsSection = sec === 'mcp' ? 'mcp' : sec === 'general' ? 'general' : undefined;

    return {
      view: {
        kind: 'project',
        projectId,
        tab,
        ...(docId ? { docId } : {}),
        ...(cycleId ? { cycleId } : {}),
        ...(milestoneId ? { milestoneId } : {}),
        ...(settingsSection ? { settingsSection } : {}),
      },
      taskRef,
    };
  }

  return null;
}

export function loadInitialRoute(): ParsedRoute {
  try {
    const fromHash = parseRouteFromHash(window.location.hash);
    if (fromHash) return fromHash;
    const stored = window.sessionStorage.getItem(LAST_ROUTE_STORAGE_KEY);
    if (stored) {
      const parsed = parseRouteFromHash(stored);
      if (parsed) return parsed;
    }
  } catch {
    // Ignore storage/hash read errors
  }
  return { view: { kind: 'workspace-projects' }, taskRef: null };
}

export function persistRouteToUrl(view: ViewState, taskRef: string | null) {
  const nextHash = serializeRoute(view, taskRef);
  try {
    window.sessionStorage.setItem(LAST_ROUTE_STORAGE_KEY, nextHash);
    if (window.location.hash !== nextHash) {
      window.history.pushState(null, '', nextHash);
    }
  } catch {
    // Ignore history errors
  }
}
