import type { DocumentType } from '@synko/shared';

export interface DocTemplate {
  id: string;
  label: string;
  documentType: DocumentType;
  defaultTitle: string;
  content: string;
}

export const DOC_TYPE_META: Record<DocumentType, { label: string; order: number }> = {
  architecture: { label: 'Architecture', order: 0 },
  technical_spec: { label: 'Technical Specs', order: 1 },
  requirement: { label: 'Requirements', order: 2 },
  meeting_notes: { label: 'Meeting Notes', order: 3 },
  general: { label: 'General', order: 4 },
};

export const DOC_TEMPLATES: DocTemplate[] = [
  {
    id: 'rfc',
    label: 'Technical Spec (RFC)',
    documentType: 'technical_spec',
    defaultTitle: 'Feature Technical Specification',
    content: `# Feature Technical Specification

## Context & Problem
Describe the problem being solved and why it matters now.

## Goals & Non-Goals
- **Goal:** Define clear scope and acceptance criteria.
- **Non-Goal:** Explicitly note what is deferred.

## Design & Data Model
| Component | Responsibility | Notes |
|---|---|---|
| Schema | Tables & indexes | Keep tenant-scoped |
| Service | Domain logic & RBAC | Atomic mutation + audit log |

## Implementation Checklist
- [ ] Define schema and shared Zod validators [high]
- [ ] Implement domain service and tests [high]
- [ ] Wire UI and verify Dark/Light mode [medium]
`,
  },
  {
    id: 'adr',
    label: 'Architecture Decision (ADR)',
    documentType: 'architecture',
    defaultTitle: 'ADR-001: Architecture Decision',
    content: `# ADR-001: Decision Title

> **Status:** Proposed | Accepted

## Context
What architectural pressure or trade-off drove this decision?

## Decision
State the exact technology or pattern we are committing to.

## Consequences
- **Positive:** Faster iteration, fewer moving parts.
- **Trade-offs:** Document constraints and revisit triggers.
`,
  },
  {
    id: 'prd',
    label: 'Feature Requirement (PRD)',
    documentType: 'requirement',
    defaultTitle: 'Feature Requirements',
    content: `# Feature Requirements

## User Problem
Who encounters this problem and what workflow is blocked?

## Acceptance Criteria
- [ ] User can complete the core workflow end-to-end [high]
- [ ] MCP agents respect workspace roles and scopes [high]
- [ ] Edge cases return clear, actionable errors [medium]
`,
  },
  {
    id: 'stride',
    label: 'Threat Model (STRIDE)',
    documentType: 'architecture',
    defaultTitle: 'STRIDE Threat Model',
    content: `# STRIDE Threat Model

## Scope & Trust Boundaries
- **Assets:** User data, auth tokens, tenant records, external integrations.
- **Trust Boundaries:** Browser client → Convex API / HTTP routes → External webhooks.

## STRIDE Risk Matrix
| Category | Threat Scenario | Mitigation | Status |
|---|---|---|---|
| **S**poofing | Forged token or identity | Enforce \`requireUserContext\` / SHA-256 token lookup | Open |
| **T**ampering | Cross-tenant or unauthorized mutation | Verify \`organizationId\` & \`projectId\` in domain layer | Open |
| **R**epudiation | Unattributed destructive changes | Write \`activityLogs\` atomically in same mutation | Open |
| **I**nformation Disclosure | IDOR / secret leakage in logs | Throw \`NOT_FOUND\` cross-tenant; never log tokens | Open |
| **D**enial of Service | Unbounded payloads or flood | Enforce \`SECURITY_LIMITS\` & rate limiter | Open |
| **E**levation of Privilege | Viewer/agent bypassing role gates | Server-side RBAC + human-only approval checks | Open |

## Security Verification Checklist
- [ ] Cross-tenant isolation tested with negative \`NOT_FOUND\` assertions [high]
- [ ] Role & scope boundaries enforced in domain code (never UI-only) [high]
- [ ] Secrets and PII excluded from error messages and audit metadata [high]
`,
  },
  {
    id: 'postmortem',
    label: 'Incident Post-Mortem',
    documentType: 'general',
    defaultTitle: `Incident Post-Mortem — ${new Date().toISOString().slice(0, 10)}`,
    content: `# Incident Post-Mortem (${new Date().toISOString().slice(0, 10)})

## Summary & Impact
- **Severity:** SEV-2
- **Duration:** Start UTC → Resolved UTC
- **User Impact:** Describe affected workflows or tenants.

## Timeline
- \`HH:MM\` — Alert or report received.
- \`HH:MM\` — Root cause identified.
- \`HH:MM\` — Fix deployed and verified.

## Root Cause
Explain the underlying technical trigger and why existing guards did not catch it.

## Corrective Actions
- [ ] Add regression test covering the failure mode [high]
- [ ] Harden validation, monitoring, or alerting [medium]
`,
  },
  {
    id: 'meeting',
    label: 'Meeting Notes',
    documentType: 'meeting_notes',
    defaultTitle: `Sync Notes — ${new Date().toISOString().slice(0, 10)}`,
    content: `# Sync Notes (${new Date().toISOString().slice(0, 10)})

## Key Decisions
- Document final decisions and owners here.

## Action Items
- [ ] Follow up on open architectural questions [medium]
`,
  },
];

/**
 * Infers a clean title and documentType when uploading a local .md file.
 */
export function inferDocFromMarkdownFile(
  fileName: string,
  content: string,
): { title: string; documentType: DocumentType } {
  const h1Match = /^#\s+(.+)$/m.exec(content);
  const cleanFileName = fileName
    .replace(/\.(md|markdown|txt)$/i, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  const title = (h1Match?.[1]?.replace(/[*`]/g, '').trim() || cleanFileName || 'Untitled Doc').slice(
    0,
    200,
  );

  const lower = `${fileName} ${title}`.toLowerCase();
  let documentType: DocumentType = 'general';
  if (lower.includes('arch') || lower.includes('adr')) {
    documentType = 'architecture';
  } else if (
    lower.includes('spec') ||
    lower.includes('rfc') ||
    lower.includes('contract') ||
    lower.includes('schema') ||
    lower.includes('api')
  ) {
    documentType = 'technical_spec';
  } else if (lower.includes('req') || lower.includes('prd') || lower.includes('proposal')) {
    documentType = 'requirement';
  } else if (lower.includes('meeting') || lower.includes('notes') || lower.includes('sync')) {
    documentType = 'meeting_notes';
  }

  return { title, documentType };
}

/**
 * Extracts Markdown checklist items (- [ ] / - [x]) and their nearest status headings
 * so a spec document can be converted straight into Synko tasks via ImportTasksModal.
 */
export function extractChecklistMarkdown(content: string): {
  checklistCount: number;
  markdown: string;
} {
  const lines = content.split(/\r?\n/);
  let inFence = false;
  let checklistCount = 0;
  const out: string[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    if (/^#{1,4}\s+/.test(trimmed)) {
      out.push(trimmed);
    } else if (/^\s*[-*+]\s+\[[ xX]\]\s+/.test(line)) {
      checklistCount++;
      out.push(line);
    }
  }

  return { checklistCount, markdown: out.join('\n') };
}

/**
 * Counts total and completed GFM task-list checkboxes outside fenced code blocks.
 */
export function getMarkdownChecklistStats(content: string): { total: number; checked: number } {
  const lines = content.split(/\r?\n/);
  let inFence = false;
  let total = 0;
  let checked = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const match = /^\s*[-*+]\s+\[([ xX])\]\s+/.exec(line);
    if (match?.[1]) {
      total++;
      if (match[1].toLowerCase() === 'x') checked++;
    }
  }

  return { total, checked };
}

/**
 * Toggles the Nth (0-based) GFM checklist checkbox outside fenced code blocks.
 */
export function toggleMarkdownCheckbox(content: string, targetIndex: number): string {
  const lines = content.split(/\r?\n/);
  let inFence = false;
  let idx = 0;

  const updated = lines.map((line) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('```') || trimmed.startsWith('~~~')) {
      inFence = !inFence;
      return line;
    }
    if (inFence) return line;

    const match = /^(\s*[-*+]\s+\[)([ xX])(\]\s+.*)$/.exec(line);
    if (!match) return line;

    const currentIndex = idx++;
    if (currentIndex !== targetIndex) return line;
    const nextMark = match[2]!.toLowerCase() === 'x' ? ' ' : 'x';
    return `${match[1]}${nextMark}${match[3]}`;
  });

  return updated.join('\n');
}

/**
 * Extracts a clean document title from the first Markdown H1/H2 heading (or first non-empty line).
 */
export function extractTitleFromMarkdown(content: string): string {
  const h1 = /^#\s+(.+)$/m.exec(content);
  if (h1?.[1]) {
    return h1[1].replace(/[#*_`~]/g, '').trim().slice(0, 200);
  }
  const h2 = /^##\s+(.+)$/m.exec(content);
  if (h2?.[1]) {
    return h2[1].replace(/[#*_`~]/g, '').trim().slice(0, 200);
  }
  return '';
}

export function getDocumentReadingStats(content: string): { words: number; minutes: number } {
  const cleaned = content.replace(/```[\s\S]*?```/g, ' ').trim();
  if (!cleaned) return { words: 0, minutes: 0 };
  const words = cleaned.split(/\s+/).filter(Boolean).length;
  return { words, minutes: Math.max(1, Math.ceil(words / 220)) };
}
