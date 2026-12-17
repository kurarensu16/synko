# Synko — UI & Design System Specification

> **Aesthetic Direction:** Precision Engineering Workbench (Linear's restraint + GitHub's code literacy + Raycast's keyboard speed)  
> **UI System:** **Chakra UI v3** (`@chakra-ui/react` + `@emotion/react`) with custom `createSystem` tokens, semantic tokens, and compact recipes  
> **Theme:** Dark-mode-first (neutral graphite, zero muddy blue-gray) with crisp light-mode semantic token parity  
> **Fonts:** Geist Sans + Geist Mono  
> **Icons:** `@phosphor-icons/react` + custom 14px SVG status/priority glyphs + GitHub Octicon SVGs

---

## 1. Anti-Slop Design Guardrails (Strictly Enforced)

Every screen and component in `apps/web` must follow these rules:

1. **No gradients, neon glows, or glassmorphism.** Surfaces are flat graphite separated by `1px` hairline borders (`border.subtle`).
2. **No sparkles (`✨`), magic wands, or cartoon robot icons for AI.** AI agents are engineering actors (like CI runners or GitHub bots), represented with crisp monochrome badges (`Agent · cursor-laptop`), geometric diamond glyphs (`◆`), and line diffs.
3. **No puffy `rounded-2xl` / `p-6` KPI card grids.** Prefer high-density inline metric strips, hairline tables, and `4px–6px` border radii (`radii.sm` / `radii.md`).
4. **Earned color only.** 90%+ of chrome is neutral graphite. Accent cobalt (`#3B82F6`) is reserved for primary actions, active focus rings, and `in_progress` states. Semantic color is reserved strictly for urgency, blockers, and GitHub PR state.
5. **No default blue-gray Chakra `gray.*` defaults.** Always use our custom neutral graphite tokens (`bg.canvas`, `bg.sidebar`, `bg.surface`, `fg.default`, `border.subtle`)—never hardcoded blue-tinted slate hues.
6. **Zero fake illustrations or filler copy.** Empty states are compact 2-line keyboard launchpads (e.g. *"No tasks in this project. Press `C` to create a task or connect an MCP client."*).
7. **Live updates must feel calm.** Convex reactive updates from MCP agents trigger a subtle 1.5s hairline highlight (`agent.tint`) and a quiet mono stamp—never confetti, bounce animations, or intrusive banners.

---

## 2. Chakra UI v3 Theme System (`apps/web/src/theme/system.ts`)

Configure a dedicated Chakra v3 system via `createSystem(defaultConfig, defineConfig(...))` wrapped around the app in `<ChakraProvider value={system}>` (using `next-themes` or `data-theme` color-mode toggle defaulting to `dark`):

```ts
import { createSystem, defaultConfig, defineConfig } from '@chakra-ui/react';

export const system = createSystem(defaultConfig, defineConfig({
  globalCss: {
    'html, body': {
      bg: 'bg.canvas',
      color: 'fg.default',
      fontFamily: 'body',
      fontSize: '13px',
      lineHeight: '20px',
      fontVariantNumeric: 'tabular-nums',
      WebkitFontSmoothing: 'antialiased',
    },
  },
  theme: {
    tokens: {
      fonts: {
        heading: { value: "'Geist', -apple-system, BlinkMacSystemFont, sans-serif" },
        body: { value: "'Geist', -apple-system, BlinkMacSystemFont, sans-serif" },
        mono: { value: "'Geist Mono', ui-monospace, SFMono-Regular, monospace" },
      },
      radii: {
        xs: { value: '3px' },
        sm: { value: '4px' },
        md: { value: '6px' },
        lg: { value: '8px' },
      },
      colors: {
        cobalt: {
          500: { value: '#3B82F6' },
          600: { value: '#2563EB' },
        },
        agent: {
          500: { value: '#14B8A6' },
        },
      },
    },
    semanticTokens: {
      colors: {
        'bg.canvas':         { value: { _dark: '#0A0A0B', _light: '#FFFFFF' } },
        'bg.sidebar':        { value: { _dark: '#0F1012', _light: '#F7F7F8' } },
        'bg.surface':        { value: { _dark: '#141518', _light: '#FFFFFF' } },
        'bg.surface.hover':  { value: { _dark: '#1B1D21', _light: '#F2F3F5' } },
        'bg.surface.active': { value: { _dark: '#22242A', _light: '#E9EBEE' } },
        'bg.input':          { value: { _dark: '#111214', _light: '#F9FAFB' } },

        'border.subtle':     { value: { _dark: 'rgba(255, 255, 255, 0.07)', _light: 'rgba(0, 0, 0, 0.07)' } },
        'border.default':    { value: { _dark: 'rgba(255, 255, 255, 0.11)', _light: 'rgba(0, 0, 0, 0.12)' } },
        'border.strong':     { value: { _dark: 'rgba(255, 255, 255, 0.18)', _light: 'rgba(0, 0, 0, 0.20)' } },

        'fg.default':        { value: { _dark: '#EDEDEF', _light: '#111214' } },
        'fg.secondary':      { value: { _dark: '#9A9CA5', _light: '#52555E' } },
        'fg.muted':          { value: { _dark: '#63656F', _light: '#868995' } },

        'accent.solid':      { value: { _dark: '#3B82F6', _light: '#2563EB' } },
        'accent.hover':      { value: { _dark: '#2563EB', _light: '#1D4ED8' } },
        'accent.subtle':     { value: { _dark: 'rgba(59, 130, 246, 0.12)', _light: 'rgba(37, 99, 235, 0.10)' } },

        // Semantic Status & Priority
        'status.backlog':    { value: '#63656F' },
        'status.todo':       { value: { _dark: '#9A9CA5', _light: '#63656F' } },
        'status.inProgress': { value: '#3B82F6' },
        'status.inReview':   { value: '#D97706' },
        'status.done':       { value: '#22C55E' },
        'status.cancelled':  { value: '#52545E' },

        'priority.urgent':   { value: '#EF4444' },
        'priority.high':     { value: '#F97316' },
        'priority.medium':   { value: '#D97706' },
        'priority.low':      { value: '#63656F' },

        // GitHub & Agent Telemetry
        'pr.open':           { value: '#22C55E' },
        'pr.merged':         { value: '#8B5CF6' }, // Reserved strictly for merged GitHub PRs
        'pr.closed':         { value: '#EF4444' },
        'agent.tint':        { value: '#14B8A6' },
        'agent.subtle':      { value: 'rgba(20, 184, 166, 0.10)' },
      },
      shadows: {
        popover: { value: { _dark: '0 8px 24px rgba(0,0,0,0.55), 0 0 0 1px rgba(255,255,255,0.11)', _light: '0 8px 24px rgba(0,0,0,0.10), 0 0 0 1px rgba(0,0,0,0.08)' } },
      },
    },
  },
}));
```

### Chakra Component Recipe Overrides (`apps/web/src/theme/recipes.ts`)
Override default Chakra v3 recipes so controls stay tight and developer-grade (never oversized default SaaS padding):
- **`Button`:** Default size `sm` (`h="30px"`, `px="10px"`, `fontSize="12px"`, `borderRadius="md"`), compact `xs` (`h="26px"`, `px="8px"`). Solid primary uses `accent.solid`; secondary uses `bg.surface` + `1px solid border.default`.
- **`Input` / `Select` / `Textarea`:** `bg="bg.input"`, `borderColor="border.default"`, `h="30px"`, `fontSize="13px"`, focus ring `accent.solid`.
- **`Drawer` / `Dialog` / `Menu` / `Popover`:** `bg="bg.surface"`, `border="1px solid"`, `borderColor="border.default"`, `boxShadow="popover"`, `borderRadius="md"`.
- **`Badge`:** Sharp `borderRadius="sm"`, `fontSize="11px"`, `fontWeight="500"`, `px="6px"`, `py="1px"` (never oversized rounded pills).

---

## 3. Typography & Density System

### Strict Type Scale
| Role | Size / Line-Height | Weight | Letter Spacing | Usage |
|---|---|---|---|---|
| Page / Task Title | `18px / 24px` | `600` | `-0.02em` | View headers, editable task title |
| Section Header | `13px / 18px` | `600` | `-0.01em` | Panel headers, Kanban column titles |
| Body | `13px / 20px` | `400` | `0` | Default copy, descriptions |
| Row Title | `13px / 18px` | `500` | `0` | Task rows, doc titles, PR titles |
| Control Label | `12px / 16px` | `500` | `0` | Buttons, tabs, filter chips, sidebar links |
| Meta Mono (`fontFamily="mono"`) | `11.5px / 16px` | `400` | `0` | `PO-42`, `#88`, `9f3a1c`, `v3`, `sy_live_...`, timestamps |
| Group Label | `11px / 14px` | `500` | `+0.04em` | Uppercase sidebar headings |

### Numeric & Layout Density Rules
- `fontVariantNumeric="tabular-nums"` everywhere counts, dates, or versions appear so live Convex updates never jitter horizontally.
- Top bar height: `44px` (`borderBottom="1px solid"` `borderColor="border.subtle"`).
- Left sidebar width: `224px` (collapsible to `0px` via `[` shortcut).
- Dense table / list rows: `34px` height with `1px solid` `border.subtle` dividers.

---

## 4. Iconography Standard

1. **General UI Icons — `@phosphor-icons/react`:**
   - Default size: `15px` (navigation, buttons, toolbar) or `13px` (inline metadata).
   - Default weight: `regular` (avoid chunky `bold` or decorative `duotone` on chrome).
2. **Custom 14×14px Task Status SVGs (`apps/web/src/components/icons/StatusIcon.tsx`):**
   - `backlog`: dashed circle (`status.backlog`)
   - `todo`: clean hollow circle (`status.todo`)
   - `in_progress`: half-filled progress ring (`status.inProgress`)
   - `in_review`: 75%-filled progress ring (`status.inReview`)
   - `done`: filled circle with crisp checkmark (`status.done`)
   - `cancelled`: circle with diagonal slash (`status.cancelled`)
3. **Custom 14×14px Priority SVGs (`apps/web/src/components/icons/PriorityIcon.tsx`):**
   - `urgent`: sharp rounded-square exclamation glyph (`priority.urgent`)
   - `high`: 3 full vertical signal bars (`priority.high`)
   - `medium`: 2 active + 1 muted signal bars (`priority.medium`)
   - `low`: 1 active + 2 muted signal bars (`priority.low`)
4. **GitHub Octicons (`apps/web/src/components/icons/GitHubIcons.tsx`):**
   - Inline 14×14px official GitHub Octicon SVG paths for `git-pull-request` (`pr.open`), `git-merge` (`pr.merged`), `git-pull-request-closed` (`pr.closed`), `git-commit`, and `git-branch`.
5. **Actor Indicators:**
   - Human (`user`): compact `18px` Chakra `Avatar` / initials.
   - AI Agent (`agent`): crisp mono `Badge` `[◆ Cursor]` (`bg="agent.subtle"`, `color="agent.tint"`, `fontFamily="mono"`).
   - System/GitHub (`system`): muted GitHub Octicon + `GitHub` mono label.

---

## 5. Frontend UI Library Stack (`apps/web`)

| Purpose | Package | Notes |
|---|---|---|
| Component Library & Styling | **`@chakra-ui/react` (v3)** + **`@emotion/react`** | Core layout, theming (`createSystem`), Dialog, Drawer, Menu, Select, Tabs, Tooltip, Popover, and built-in `Toaster` |
| Fonts | `geist` (Geist Sans + Geist Mono) | Self-hosted WOFF2 loaded in `apps/web/src/main.tsx` |
| Icons | `@phosphor-icons/react` | Plus custom `StatusIcon`, `PriorityIcon`, and `GitHubIcons` |
| Command Palette | `cmdk` | Global `Cmd+K` / `Ctrl+K` quick jumper styled with Chakra tokens |
| Kanban DnD | `@dnd-kit/core`, `@dnd-kit/sortable` | `2px` cobalt insertion line, zero tilted card overlays, optimistic Convex `moveCard` |
| Markdown Editor | `@codemirror/view` + `@codemirror/lang-markdown` | Fast monospace-assisted Markdown editing + rendered preview toggle |
| Doc Version Diff | `diff` (`diffLines`) | Crisp unified line diff between any two `documentVersions` |
| Dense Tables | `@tanstack/react-table` | Powers Task List, PR table, and Token table with `J`/`K` keyboard navigation |

---

## 6. Core Screen Blueprints

### 6.1 Global App Shell
```text
┌───────────────────┬─────────────────────────────────────────────────────────────┐
│ Acme Workspace  ▾ │ Acme / PO / Tasks         [Board | List]  [Filter] [+ Task] │ 44px
├───────────────────┤─────────────────────────────────────────────────────────────┤
│ Search       ⌘K   │                                                             │
│                   │                                                             │
│ WORKSPACE         │                   MAIN VIEWPORT                             │
│  Overview         │       (bg.canvas #0A0A0B · Live Convex)                     │
│  My Tasks     (4) │                                                             │
│  Activity         │                                                             │
│                   │                                                             │
│ PROJECTS          │                                                             │
│ ▾ PO  Synko  │                                                             │
│    Overview       │                                                             │
│    Tasks       ●  │                                                             │
│    Documents      │                                                             │
│    Development    │                                                             │
│    Activity       │                                                             │
│ ▸ API Core API    │                                                             │
│                   │                                                             │
│ ───────────────── │                                                             │
│  GitHub           │                                                             │
│  MCP Connections● │  (Subtle agent.tint dot when a token was used < 15m ago)    │
│  Settings         │                                                             │
└───────────────────┴─────────────────────────────────────────────────────────────┘
      224px
```

### 6.2 Tasks Screen (Kanban Board + Dense List View)
- **Toolbar:** Chakra `SegmentGroup` (`Board | List`), filter `Menu` chips (`Priority`, `Assignee`, `Blocked`, `Overdue`), live search `Input`, and `+ New Task (C)` button.
- **Kanban Columns:** `Backlog`, `Todo`, `In Progress`, `In Review`, `Done` (each column header displays `StatusIcon` + title + `tabular-nums` count + subtle `+` `IconButton`).
- **Kanban Card (Compact, max 3 lines):**
  - Top row: `PO-42` (`fontFamily="mono"`, `color="fg.muted"`) + `PriorityIcon` + `18px` Assignee `Avatar`.
  - Middle: 1–2 line task title (`13px`, `fontWeight="500"`).
  - Bottom metadata row (rendered only if non-empty): `Blocked` red micro-badge, PR pill (`#88` with Octicon state color), due date (red if overdue), or subtle `◆ Agent` stamp when last edited by MCP.
- **Live Agent Pulse:** When a card is created/updated by `actorType === 'agent'`, outline pulses `1px solid` `agent.tint` for `1.5s`.

### 6.3 Task Detail Drawer / Split View (Chakra `Drawer` `680px` or `/projects/:slug/tasks/:key`)
- **Left Main Column (65%):**
  - Top bar: `PO-42` (click to copy) · breadcrumb · `Delete` (admin only, Chakra `Dialog` confirm).
  - Editable title (`18px` semibold) + Markdown description (click-to-edit / preview).
  - **Development Strip:** Linked GitHub PRs & commits. If a PR is `merged` while task status `!== 'done'`, display a calm amber callout:
    > `PR #88 merged 12m ago · Task is still in_review` + `[Mark Done]` quick button.
  - **Subtasks list:** Inline quick-add subtask row.
  - **Activity Timeline:** Chronological stream of human, agent (`[◆ Cursor]`), and GitHub events.
- **Right Metadata Rail (35%, `240px`, `borderLeft="1px solid"` `borderColor="border.subtle"`):**
  - Status `Select` (`StatusIcon` + label)
  - Priority `Select` (`PriorityIcon` + label)
  - Assignee `Select`
  - Start / Due date inputs
  - **Dependencies:** `Blocked by` chips (with live status icon of prerequisite) + `Blocks` chips + `+ Add dependency` combobox.

### 6.4 Documentation Screen (Editor + Version Diff Drawer)
- **2-Pane Layout:** Left `240px` doc tree grouped by `documentType` (`Requirements`, `Technical Spec`, `Architecture`, `Meeting Notes`, `General`) + instant `searchIndex` filter; right reading/writing canvas (`maxW="740px"`).
- **Header Strip:** Title, type badge, current version pill (`v4 · edited by ◆ Cursor 5m ago`), `Edit / Preview` toggle, and `History` button.
- **Version History & Diff Drawer (Chakra `Drawer`):**
  - Lists every `documentVersions` entry (`v4`, `v3`, `v2`, `v1`) with `actorType` badge (`Human` / `Agent`), `changeSummary`, and timestamp.
  - Selecting any historical version shows a crisp **line-by-line unified diff** against the current head + a `[Restore v2 as v5]` button.

### 6.5 Development Screen (GitHub Activity)
- Connected repositories strip (`acme/student-portal · main · synced 2m ago` + `+ Connect Repo` for admins).
- Chakra `Tabs` over dense tables: **Pull Requests** (`Open | Merged | Closed`) and **Commits**.
- Each PR row shows: Octicon status icon, `#88`, PR title, branch name (mono), author, linked task chip (`PO-42` clickable, or `+ Link task` popover), and relative time.

### 6.6 MCP Connections Screen (Flagship Settings Page)
- **Top Section — Endpoint & Quick Connect:**
  - Read-only mono input: `https://<deployment>.convex.site/mcp` with one-click Copy.
  - Chakra `Tabs` with copyable JSON config snippets: `Cursor`, `Claude Desktop`, `VS Code`, `Local STDIO`.
- **Middle Section — Scoped API Tokens:**
  - `+ Create Token` opens Chakra `Dialog`: Name, Scope checkboxes (filtered to caller's role ceiling), optional Project allowlist, optional expiry.
  - Post-creation callout shows raw `sy_live_...` token **once** with a mandatory *"I copied this token"* acknowledgment.
  - Dense table: `Name`, `Prefix (sy_live_9f3a...)`, `Scopes`, `Projects`, `Last Used`, and `[Revoke]` destructive action.
- **Bottom Section — Recent Agent Activity:**
  - Live Convex feed filtered to `actorType === 'agent'`, showing token name, action (`task.created`), entity (`PO-43`), and timestamp.

---

## 7. Keyboard Shortcuts (MVP)

| Shortcut | Action |
|---|---|
| `Cmd+K` / `Ctrl+K` | Open Command Palette |
| `C` | Create new task (in active project) |
| `[` | Toggle left sidebar |
| `G` then `T` | Go to My Tasks |
| `G` then `A` | Go to Workspace Activity |
| `G` then `M` | Go to MCP Connections |
| `J` / `K` | Move focus down/up in dense lists |
| `Enter` | Open focused task / document |
| `Esc` | Close drawer / modal / clear selection |
