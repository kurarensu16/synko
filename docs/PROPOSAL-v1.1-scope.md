# [PROPOSAL] Synko v1.1 — Product Scope & MCP Expansion

> **Status:** PROPOSAL — Pending Review & Approval (Not yet locked for implementation)  
> **Baseline:** Synko MVP (Phases 1–6 complete: Workspaces, Projects, Kanban/List Tasks, Dependencies, Versioned Docs, GitHub App/Webhooks, 14 MCP Tools, 6 Resources, 5 Prompts)  
> **Goal:** Benchmark Synko against leading developer PM platforms (Linear, Jira, GitHub Projects, Notion/Plane) and select high-leverage features that multiply both **human velocity** and **MCP AI-agent capability**.

---

## 1. Strategic Thesis

Synko should **not** try to out-Jira Jira. Its unfair advantage is being the **shared human + AI-agent control plane** where planning, specs, tasks, and GitHub activity live in one real-time Convex graph.

**Selection Filter for Every Proposed Feature:**
1. Does it close an everyday workflow gap that developers expect from Linear / GitHub Projects / Notion?
2. Does it directly improve **MCP agent context quality, safety, or human-in-the-loop control**?
3. Does it stay lightweight and clean inside our Chakra UI v3 Precision Workbench?

---

## 2. Competitive Benchmark Matrix

| Capability | Linear | Jira | GitHub Projects | Notion / Plane | Synko (MVP Today) | Synko (Proposed v1.1) |
|---|---|---|---|---|---|---|
| Projects & Keys (`PO-123`) | Yes | Yes | Partial | Yes | **Shipped** | Shipped |
| Kanban + Dense List View | Yes | Yes | Yes | Yes | **Shipped** | Shipped |
| Dependencies & Blockers | Yes | Yes | No | Partial | **Shipped** (cycle-safe) | Shipped |
| Versioned Markdown Docs + Diff | Basic | Confluence | Wiki (separate) | **Strong** | **Shipped** (diff + restore) | Shipped |
| GitHub PR & Commit Linking | **Strong** | Plugin | **Native** | Partial | **Shipped** (no auto-done) | Shipped |
| First-Class MCP + Audit Trail | Limited | Limited | Repo-only | Limited | **Shipped** (14 tools) | **Expanded** |
| Task Comments / Threads | Yes | Yes | Yes | Yes | Not yet | **Proposed (Wave A)** |
| Task ↔ Spec Doc Linking | Partial | Plugin | No | **Strong** | Not yet | **Proposed (Wave A)** |
| Labels / Tags | Yes | Yes | Yes | Yes | Not yet | **Proposed (Wave A)** |
| Subtasks UI | Yes | Yes | Yes | Yes | Schema only | **Proposed (Wave A)** |
| Agent Drafts / Approval Queue | Triage | No | Drafts | Intake | Not yet | **Proposed (Wave B)** |
| Cycles (Sprints) & Milestones | **Strong** | Sprints | Iterations | Cycles | Not yet | **Proposed (Wave B)** |
| Team Invites & Personal Inbox | **Strong** | Yes | Yes | Yes | Not yet | **Proposed (Wave C)** |
| Roadmap / Timeline View | Yes | Yes | Yes | Yes | Not yet | Deferred (v1.5) |
| File Attachments | Yes | Yes | Yes | Yes | Not yet | Deferred (v1.5) |
| Custom Workflow Builders | No | Yes | Partial | Partial | Excluded | **Permanently Excluded** |
| Time Tracking & Invoicing | No | Plugin | No | Partial | Excluded | **Permanently Excluded** |

---

## 3. Proposed Tier 1 Features (v1.1 Scope)

### 3.1 Task Comments & Agent Handoff Threads
- **Human Value:** Essential discussion thread inside every Task Detail drawer for review notes, questions, and decisions.
- **MCP Superpower:** AI agents can post structured implementation summaries, test results, or *"Blocked — need human decision on X"* comments via `add_task_comment` **without overwriting the task description**.
- **Schema Impact:**
  - `taskComments` (`organizationId`, `projectId`, `taskId`, `body`, `actorType`, `authorProfileId`, `mcpTokenId?`, `updatedAt`) indexed by `by_task`.
- **MCP Impact:**
  - Add tool `add_task_comment(task_ref, body)` (`tasks:write` or `tasks:comment`).
  - Hydrate latest 15 comments inside `get_task_context(task_ref)`.

### 3.2 Task ↔ Document Spec Linking (`Spec Links`)
- **Human Value:** Pin the exact architecture spec, RFC, or requirement doc directly to `PO-42` so developers never hunt for specs.
- **MCP Superpower (Key Differentiator):** Calling `get_task_context("PO-42")` automatically returns linked spec document summaries (and optionally full content), giving coding agents **task + blockers + exact spec + linked PRs** in one call.
- **Schema Impact:**
  - `taskDocumentLinks` (`organizationId`, `projectId`, `taskId`, `documentId`, `createdBy`) indexed by `by_task`, `by_document`, `by_pair`.
- **MCP Impact:**
  - Add tool `link_task_document(action: 'add' | 'remove', task_ref, document_id)` (`tasks:write`).
  - Hydrate `linkedDocuments` inside `get_task_context`.

### 3.3 Labels / Tags
- **Human Value:** Fast categorization (`bug`, `feature`, `security`, `frontend`, `backend`, `docs`) with crisp monochrome/muted color dots and 1-click board/list filtering.
- **MCP Superpower:** Agents filter `list_tasks(labels=["bug"])` and auto-tag newly created tasks during `breakdown_feature`.
- **Schema Impact:**
  - `labels` (`organizationId`, `projectId?`, `name`, `color`, `createdBy`)
  - `taskLabels` join table (`organizationId`, `projectId`, `taskId`, `labelId`) indexed by `by_task`, `by_label`, `by_pair` (follows Convex's join-table recommendation for array membership queries).
- **MCP Impact:**
  - Extend `create_task`, `update_task`, and `list_tasks` with optional `labels: string[]`.

### 3.4 Inline Subtasks UI (Exposing Existing Schema)
- **Human Value:** `tasks.parentTaskId` already exists in `convex/schema.ts` and `get_task_context`. Adding an inline Subtasks section inside `TaskDetailDrawer` lets humans break down tasks and check off subtasks without leaving the drawer.
- **MCP Superpower:** Agents already support `parent_task_id` on `create_task`; humans immediately see agent-generated subtask trees with live progress counters (`3/5 subtasks done`).
- **Schema Impact:** None (reuses existing `parentTaskId` + `by_project_parent` index).

### 3.5 Agent Drafts (Human-in-the-Loop Approval Queue)
- **Human Value:** Proposed agent work never pollutes the active Kanban board without human sign-off.
- **MCP Superpower:** Introduce a safe `tasks:draft` token scope! An agent with `tasks:draft` can call `create_task` / `bulk_create_tasks` (automatically placed into `status: 'draft'`), and humans review the **Agent Drafts** queue with 1-click **Approve to Todo**, **Approve to Backlog**, **Edit**, or **Decline**.
- **Schema Impact:**
  - Add `'draft'` to `taskStatusValidator` + optional `draftNote` field on `tasks`.
- **UI Impact:** Dedicated **Agent Drafts** tab/badge inside each project sidebar showing count of pending agent-proposed tasks.

### 3.6 Cycles (Sprints) & Milestones
- **Human Value:** Gives engineering teams real delivery rhythm beyond an endless Kanban board:
  - **Milestones:** Target checkpoints (`v1.0 Launch`, `Auth Beta`) with target dates and completion percentage.
  - **Cycles:** Timeboxed 1–2 week sprints (`Cycle 12 · Dec 16 – Dec 29`) with an **Active Cycle** view and automatic carry-over of unfinished tasks.
- **MCP Superpower:** Upgrades `sprint_planning` and `get_project_report` to operate on real Cycles & Milestones rather than manual `start_date`/`end_date` guesses.
- **Schema Impact:**
  - `milestones` (`organizationId`, `projectId`, `name`, `description`, `targetDate?`, `status: 'open' | 'completed'`, `updatedAt`)
  - `cycles` (`organizationId`, `projectId`, `number`, `name`, `startDate`, `endDate`, `status: 'upcoming' | 'active' | 'completed'`)
  - Optional `milestoneId` and `cycleId` fields + indexes on `tasks`.
- **MCP Impact:**
  - Add `list_cycles`, `list_milestones`, and optional `cycle_id` / `milestone_id` filters on `list_tasks`, `create_task`, `update_task`, and `get_project_report`.

### 3.7 Team Invites & Personal Inbox
- **Human Value:**
  - **Invites:** Invite teammates to a workspace via shareable one-time invite link (`organizationInvites` table) with explicit role (`admin`, `member`, `viewer`).
  - **Inbox:** Actionable personal notifications (e.g., *"Assigned to PO-42"*, *"Agent · Cursor commented on PO-42"*, *"PR #12 merged on PO-1 — ready to review & mark done"*, *"2 new tasks in Agent Drafts"*).
- **Schema Impact:**
  - `organizationInvites` (`organizationId`, `email?`, `role`, `tokenHash`, `expiresAt`, `acceptedBy?`, `acceptedAt?`)
  - `notifications` (`organizationId`, `recipientProfileId`, `type`, `entityType`, `entityId`, `title`, `body`, `readAt?`)

---

## 4. Proposed MCP Token Scope Redesign

To fix current scope friction (8 raw checkboxes + unredacted cross-section fields in `get_project_brief`/`get_task_context`):

1. **Add 1-Click Presets in `MCP Connections` UI:**
   - **Read-Only Analyst:** `projects:read`, `tasks:read`, `documents:read`, `github:read`
   - **Draft Agent (Safest Write Mode):** `*:read` + `tasks:draft` *(can propose draft tasks into Agent Drafts, cannot mutate live board or docs)*
   - **Coding Agent (Recommended):** `*:read` + `tasks:write` + `documents:write` + `github:write`
   - **Workspace Admin:** All scopes (capped to caller's role)
   - **Custom:** Manual granular checkboxes
2. **Strict Read Redaction:**
   - In `get_project_brief`, omit `documents` if token lacks `documents:read`, and omit `repositories` if token lacks `github:read`.
   - In `get_task_context`, omit `linkedPullRequests`/`linkedCommits` if token lacks `github:read`, and omit `linkedDocuments` if token lacks `documents:read`.

---

## 5. Proposed Tier 2 Backlog (v1.5 — Post-v1.1)

- **Roadmap / Timeline View:** Horizontal bar chart over Milestones, Cycles, and task `startDate`–`dueDate`.
- **File & Screenshot Attachments:** Powered by Convex File Storage (`ctx.storage.generateUploadUrl`) on tasks and comments.
- **Saved Custom Views:** Persist filtered queries (e.g., *"Urgent Unassigned"*, *"Agent-Created Tasks"*).
- **Task & Document Templates:** Pre-filled Bug Report, Feature RFC, and ADR Markdown templates.
- **OAuth 2.1 + Dynamic Client Registration:** Zero-config remote MCP connectors (for web-hosted Claude/ChatGPT clients).
- **Google OAuth Sign-In:** Add Google OAuth alongside Argon2id username/password via `@convex-dev/auth`.

---

## 6. Permanent Non-Goals (Scope Guardrails)

To protect Synko's speed, clarity, and anti-slop UX, the following remain **explicitly out of scope**:
- Custom Jira-style workflow state-machine editors
- Time tracking, timesheets, billing, and invoicing
- Arbitrary EAV custom-field engines
- Bidirectional Jira / Linear / GitHub Issues synchronization
- Built-in LLM chat sidebar or autonomous multi-agent orchestration inside Synko

---

## 7. Suggested Implementation Waves (If Approved)

| Wave | Focus | Included Features | Effort Estimate |
|---|---|---|---|
| **Wave A** | **Daily Dev & Agent Context** | Task Comments (`add_task_comment`), Task ↔ Doc Spec Linking, Labels/Tags, Inline Subtasks UI, MCP Scope Presets & Strict Read Redaction | ~1–2 weeks |
| **Wave B** | **Planning Rhythm & AI Safety** | **Agent Drafts** approval queue (`draft` status + `tasks:draft` scope), Cycles (Sprints) & Milestones, upgraded `sprint_planning` & `get_project_report` | ~1–2 weeks |
| **Wave C** | **Team Collaboration** | Shareable Workspace Invite Links, Personal Inbox / Notifications (assignments, agent comments, merged-PR reminders) | ~1 week |

---

## 8. Open Decisions for Review

Before locking this proposal into `docs/architecture.md` and `docs/database-schema.md`:
1. **Wave selection:** Do we approve all 3 waves (**A → B → C**), or start strictly with **Wave A**?
2. **Draft scope:** Should **Draft Agent** (`tasks:draft`) be the default recommended preset for external AI agents, or keep **Coding Agent** (`tasks:write`) as default?
3. **Cycles & Milestones:** Do we want both **Cycles** (sprints) and **Milestones**, or just **Milestones** first?
4. **Labels scope:** Workspace-wide shared labels (like Linear) or per-project labels (like GitHub)?
