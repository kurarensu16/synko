import { Box, Button, Flex, Text } from '@chakra-ui/react';
import { Check, Copy } from '@phosphor-icons/react';
import { Fragment, useState, type ReactNode } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

export interface DocHeading {
  level: number;
  text: string;
  id: string;
}

export function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-');
}

/**
 * Extracts Markdown headings (# to ###) outside fenced code blocks for the TOC rail.
 */
export function extractHeadings(markdown: string): DocHeading[] {
  const headings: DocHeading[] = [];
  const lines = markdown.split(/\r?\n/);
  let inFence = false;

  for (const raw of lines) {
    const line = raw.trim();
    if (line.startsWith('```') || line.startsWith('~~~')) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = /^(#{1,3})\s+(.+)$/.exec(line);
    if (match?.[1] && match[2]) {
      const text = match[2].replace(/[#`*_~]/g, '').trim();
      if (text) {
        headings.push({
          level: match[1].length,
          text,
          id: slugifyHeading(text),
        });
      }
    }
  }
  return headings;
}

function getNodeText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(getNodeText).join('');
  if (node && typeof node === 'object' && 'props' in node) {
    return getNodeText((node as { props?: { children?: ReactNode } }).props?.children);
  }
  return '';
}

const TASK_KEY_SPLIT_RE = /\b([A-Z][A-Z0-9]{1,9}-\d{1,7})\b/g;

function renderWithTaskKeys(children: ReactNode, onOpenTask?: (taskKey: string) => void): ReactNode {
  if (!onOpenTask) return children;
  if (typeof children === 'string') {
    const parts = children.split(TASK_KEY_SPLIT_RE);
    if (parts.length <= 1) return children;
    return parts.map((part, i) =>
      i % 2 === 1 ? (
        <button
          key={`${part}-${i}`}
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenTask(part);
          }}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            padding: '0 5px',
            margin: '0 1px',
            borderRadius: '4px',
            fontFamily: 'var(--chakra-fonts-mono)',
            fontSize: '12px',
            fontWeight: 500,
            background: 'var(--chakra-colors-accent-subtle)',
            border: '1px solid var(--chakra-colors-accent-border)',
            color: 'var(--chakra-colors-accent-solid)',
            cursor: 'pointer',
            verticalAlign: 'baseline',
          }}
          title={`Open task ${part}`}
        >
          {part}
        </button>
      ) : (
        <Fragment key={i}>{part}</Fragment>
      ),
    );
  }
  if (Array.isArray(children)) {
    return children.map((child, idx) => (
      <Fragment key={idx}>{renderWithTaskKeys(child, onOpenTask)}</Fragment>
    ));
  }
  return children;
}

function CodeBlock({
  className,
  children,
}: {
  className?: string;
  children?: ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const langMatch = /language-([\w-]+)/.exec(className ?? '');
  const lang = langMatch?.[1] ?? 'text';
  const codeText = String(children ?? '').replace(/\n$/, '');

  return (
    <Box
      my="14px"
      borderRadius="md"
      border="1px solid"
      borderColor="border.subtle"
      bg="bg.input"
      overflow="hidden"
    >
      <Flex
        h="32px"
        px="12px"
        align="center"
        justify="space-between"
        bg="bg.sidebar"
        borderBottom="1px solid"
        borderColor="border.subtle"
      >
        <Text fontFamily="mono" fontSize="11px" color="fg.muted">
          {lang}
        </Text>
        <Button
          size="xs"
          variant="ghost"
          h="22px"
          px="6px"
          onClick={() => {
            void navigator.clipboard.writeText(codeText);
            setCopied(true);
            setTimeout(() => setCopied(false), 1400);
          }}
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </Flex>
      <Box
        as="pre"
        p="12px"
        overflowX="auto"
        fontFamily="mono"
        fontSize="12.5px"
        lineHeight="20px"
        color="fg.default"
        m="0"
      >
        <code>{codeText}</code>
      </Box>
    </Box>
  );
}

interface MarkdownRendererProps {
  content: string;
  onToggleCheckbox?: (checkboxIndex: number, nextChecked: boolean) => void;
  onOpenTask?: (taskKey: string) => void;
}

export function MarkdownRenderer({
  content,
  onToggleCheckbox,
  onOpenTask,
}: MarkdownRendererProps) {
  if (!content.trim()) {
    return (
      <Text fontSize="13.5px" color="fg.muted">
        Empty document — click Edit to start writing Markdown.
      </Text>
    );
  }

  let checkboxCounter = 0;

  return (
    <Box fontSize="14.5px" lineHeight="24px" color="fg.default">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => {
            const id = slugifyHeading(getNodeText(children));
            return (
              <Text
                as="h1"
                id={id}
                fontSize="24px"
                fontWeight="600"
                letterSpacing="-0.025em"
                lineHeight="32px"
                mt="26px"
                mb="12px"
                pb="8px"
                borderBottom="1px solid"
                borderColor="border.subtle"
                _first={{ mt: '0' }}
              >
                {children}
              </Text>
            );
          },
          h2: ({ children }) => {
            const id = slugifyHeading(getNodeText(children));
            return (
              <Text
                as="h2"
                id={id}
                fontSize="18px"
                fontWeight="600"
                letterSpacing="-0.015em"
                lineHeight="26px"
                mt="24px"
                mb="10px"
                pb="6px"
                borderBottom="1px solid"
                borderColor="border.subtle"
              >
                {children}
              </Text>
            );
          },
          h3: ({ children }) => {
            const id = slugifyHeading(getNodeText(children));
            return (
              <Text
                as="h3"
                id={id}
                fontSize="15.5px"
                fontWeight="600"
                lineHeight="22px"
                mt="18px"
                mb="8px"
              >
                {children}
              </Text>
            );
          },
          h4: ({ children }) => (
            <Text as="h4" fontSize="14px" fontWeight="600" mt="14px" mb="6px">
              {children}
            </Text>
          ),
          p: ({ children }) => (
            <Text as="p" mb="12px" color="fg.default">
              {renderWithTaskKeys(children, onOpenTask)}
            </Text>
          ),
          ul: ({ className, children }) => {
            const isTaskList = className?.includes('contains-task-list');
            return (
              <Box
                as="ul"
                pl={isTaskList ? '4px' : '22px'}
                mb="12px"
                listStyleType={isTaskList ? 'none' : 'disc'}
              >
                {children}
              </Box>
            );
          },
          ol: ({ children }) => (
            <Box as="ol" pl="22px" mb="12px" listStyleType="decimal">
              {children}
            </Box>
          ),
          li: ({ className, children }) => {
            const isTaskItem = className?.includes('task-list-item');
            return (
              <Box
                as="li"
                mb="5px"
                listStyleType={isTaskItem ? 'none' : undefined}
                display={isTaskItem ? 'flex' : undefined}
                alignItems={isTaskItem ? 'flex-start' : undefined}
                gap={isTaskItem ? '8px' : undefined}
              >
                {renderWithTaskKeys(children, onOpenTask)}
              </Box>
            );
          },
          blockquote: ({ children }) => (
            <Box
              as="blockquote"
              my="14px"
              pl="14px"
              py="6px"
              borderLeft="3px solid"
              borderColor="accent.solid"
              color="fg.secondary"
              bg="bg.sidebar"
              borderRadius="0 4px 4px 0"
            >
              {children}
            </Box>
          ),
          hr: () => (
            <Box as="hr" my="20px" border="none" borderTop="1px solid" borderColor="border.subtle" />
          ),
          a: ({ href, children }) => (
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              style={{
                color: 'var(--chakra-colors-accent-solid)',
                textDecoration: 'underline',
                textUnderlineOffset: '2px',
              }}
            >
              {children}
            </a>
          ),
          pre: ({ children }) => <>{children}</>,
          code: ({ className, children }) => {
            const isBlock = Boolean(className) || String(children).includes('\n');
            if (isBlock) {
              return <CodeBlock className={className}>{children}</CodeBlock>;
            }
            return (
              <Box
                as="code"
                px="5px"
                py="1px"
                borderRadius="xs"
                bg="bg.sidebar"
                border="1px solid"
                borderColor="border.subtle"
                fontFamily="mono"
                fontSize="12.5px"
                color="fg.default"
              >
                {children}
              </Box>
            );
          },
          table: ({ children }) => (
            <Box
              my="16px"
              maxW="100%"
              overflowX="auto"
              bg="bg.surface"
              border="1px solid"
              borderColor="border.default"
              borderRadius="md"
            >
              <Box
                as="table"
                w="100%"
                minW="max-content"
                style={{ borderCollapse: 'collapse', fontSize: '13px' }}
              >
                {children}
              </Box>
            </Box>
          ),
          thead: ({ children }) => (
            <Box as="thead" bg="bg.sidebar">
              {children}
            </Box>
          ),
          th: ({ children }) => (
            <Box
              as="th"
              textAlign="left"
              px="12px"
              py="8px"
              fontWeight="600"
              fontSize="12px"
              whiteSpace="nowrap"
              color="fg.secondary"
              borderBottom="1px solid"
              borderColor="border.default"
            >
              {children}
            </Box>
          ),
          td: ({ children }) => (
            <Box
              as="td"
              px="12px"
              py="8px"
              minW="96px"
              maxW="320px"
              verticalAlign="top"
              lineHeight="20px"
              borderBottom="1px solid"
              borderColor="border.subtle"
              color="fg.default"
            >
              {renderWithTaskKeys(children, onOpenTask)}
            </Box>
          ),
          input: ({ type, checked }) => {
            if (type === 'checkbox') {
              const currentIdx = checkboxCounter++;
              const isChecked = Boolean(checked);
              const interactive = Boolean(onToggleCheckbox);
              return (
                <input
                  type="checkbox"
                  checked={isChecked}
                  readOnly={!interactive}
                  onChange={() => {
                    if (onToggleCheckbox) {
                      onToggleCheckbox(currentIdx, !isChecked);
                    }
                  }}
                  style={{
                    marginTop: '4px',
                    width: '15px',
                    height: '15px',
                    flexShrink: 0,
                    accentColor: 'var(--chakra-colors-accent-solid)',
                    cursor: interactive ? 'pointer' : 'default',
                  }}
                  title={interactive ? 'Click to toggle check' : undefined}
                />
              );
            }
            return null;
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </Box>
  );
}
