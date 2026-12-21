import { Box, Button, Flex, HStack, Text } from '@chakra-ui/react';
import type { Id } from '@convex/_generated/dataModel';
import { Check, Copy, PlugsConnected, TerminalWindow } from '@phosphor-icons/react';
import { useState } from 'react';

interface AgentPlaybooksBarProps {
  projectId: Id<'projects'>;
  projectKey: string;
  projectName: string;
  onConnectMcp?: () => void;
}

interface PlaybookDef {
  id: string;
  label: string;
  promptName: string;
  description: string;
  buildInstruction: (projectId: string, projectKey: string, projectName: string) => string;
}

const PLAYBOOKS: PlaybookDef[] = [
  {
    id: 'overview',
    label: 'Project Overview',
    promptName: 'project_overview',
    description: 'Summarize progress, goals, blockers, repos, and recent activity',
    buildInstruction: (id, _key, name) =>
      `Use Synko MCP prompt project_overview (or call get_project_brief and get_project_blockers) for project "${name}" (project_id="${id}"). Summarize active progress, goals met, key blockers, and recent human vs. agent changes.`,
  },
  {
    id: 'breakdown',
    label: 'Breakdown Feature',
    promptName: 'breakdown_feature',
    description: 'Read specs & tasks, then propose structured tasks/dependencies for review',
    buildInstruction: (id, _key, name) =>
      `Use Synko MCP prompt breakdown_feature for project "${name}" (project_id="${id}"). Read project brief, milestones, and specs first, then propose concrete tasks with dependencies and wait for approval before calling bulk_create_tasks.`,
  },
  {
    id: 'sprint',
    label: 'Sprint Planning',
    promptName: 'sprint_planning',
    description: 'Balance backlog tasks across members using workload & cycle pace',
    buildInstruction: (id, _key, name) =>
      `Use Synko MCP prompt sprint_planning for project "${name}" (project_id="${id}"). Inspect memberWorkload, cyclePace, backlog/todo tasks, and blockers from get_project_report, and recommend a balanced plan for the active/upcoming cycle.`,
  },
  {
    id: 'health',
    label: 'Health Review',
    promptName: 'project_health_review',
    description: 'Audit stale tasks, overloaded members, cycle pace, and overdue risks',
    buildInstruction: (id, _key, name) =>
      `Use Synko MCP prompt project_health_review for project "${name}" (project_id="${id}"). Review riskSignals (staleInProgress, staleInReview, unassignedUrgent, overloadedMembers), cyclePace, and goals from get_project_report, and propose unblocking actions.`,
  },
  {
    id: 'review',
    label: 'Code Review Context',
    promptName: 'code_review_context',
    description: 'Assemble task spec, dependencies, and linked PRs into a review checklist',
    buildInstruction: (_id, key) =>
      `Use Synko MCP prompt code_review_context for task ${key}-1 (replace with target task key). Call get_task_context and read linked spec docs to build a concise code review checklist.`,
  },
  {
    id: 'security_review',
    label: 'Security Review (SSDLC)',
    promptName: 'security_review_context',
    description: 'Audit AuthZ, tenant isolation, validation, secrets, and linked STRIDE specs',
    buildInstruction: (_id, key) =>
      `Use Synko MCP prompt security_review_context for task ${key}-1 (replace with target task key). Inspect taskType, security checklist, linked STRIDE/spec approval status, and PRs against SSDLC controls.`,
  },
];

export function AgentPlaybooksBar({
  projectId,
  projectKey,
  projectName,
  onConnectMcp,
}: AgentPlaybooksBarProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const selected = PLAYBOOKS.find((p) => p.id === selectedId) ?? null;

  const handleCopy = async (pb: PlaybookDef) => {
    const text = pb.buildInstruction(projectId, projectKey, projectName);
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(pb.id);
      setTimeout(() => setCopiedId((cur) => (cur === pb.id ? null : cur)), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <Box
      bg="bg.surface"
      border="1px solid"
      borderColor="border.subtle"
      borderRadius="md"
      p="14px"
    >
      <Flex justify="space-between" align="center" gap="10px" wrap="wrap" mb="10px">
        <HStack gap="7px">
          <Box color="agent.tint" display="flex">
            <TerminalWindow size={14} />
          </Box>
          <Text fontSize="13px" fontWeight="600" letterSpacing="-0.01em">
            Agent Playbooks (MCP)
          </Text>
          <Text fontFamily="mono" fontSize="10.5px" color="fg.muted">
            Copy prompt into Cursor, Claude, or Windsurf
          </Text>
        </HStack>
        {onConnectMcp ? (
          <Button size="xs" h="24px" variant="outline" onClick={onConnectMcp}>
            <PlugsConnected size={12} />
            Connect MCP
          </Button>
        ) : null}
      </Flex>

      <Flex gap="6px" wrap="wrap">
        {PLAYBOOKS.map((pb) => {
          const isOpen = selectedId === pb.id;
          return (
            <Button
              key={pb.id}
              size="xs"
              h="26px"
              variant="ghost"
              bg={isOpen ? 'agent.subtle' : 'bg.input'}
              border="1px solid"
              borderColor={isOpen ? 'agent.border' : 'border.subtle'}
              color={isOpen ? 'agent.tint' : 'fg.secondary'}
              _hover={{ borderColor: 'border.default', color: 'fg.default' }}
              onClick={() => setSelectedId((cur) => (cur === pb.id ? null : pb.id))}
            >
              <Text fontFamily="mono" fontSize="11px">
                /{pb.promptName}
              </Text>
            </Button>
          );
        })}
      </Flex>

      {selected ? (
        <Box
          mt="10px"
          p="10px"
          bg="bg.input"
          border="1px solid"
          borderColor="border.default"
          borderRadius="sm"
        >
          <Flex justify="space-between" align="center" gap="8px" mb="6px" wrap="wrap">
            <Box>
              <Text fontSize="12.5px" fontWeight="600" color="fg.default">
                {selected.label}
              </Text>
              <Text fontSize="11.5px" color="fg.muted">
                {selected.description}
              </Text>
            </Box>
            <Button
              size="xs"
              h="26px"
              bg="accent.solid"
              color="#FFFFFF"
              _hover={{ bg: 'accent.hover' }}
              onClick={() => void handleCopy(selected)}
            >
              {copiedId === selected.id ? <Check size={12} /> : <Copy size={12} />}
              {copiedId === selected.id ? 'Copied Prompt' : 'Copy Prompt'}
            </Button>
          </Flex>
          <Text
            fontFamily="mono"
            fontSize="11px"
            color="fg.secondary"
            lineHeight="17px"
            whiteSpace="pre-wrap"
          >
            {selected.buildInstruction(projectId, projectKey, projectName)}
          </Text>
        </Box>
      ) : null}
    </Box>
  );
}
