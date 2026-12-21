import { Box, Flex, HStack, Input, Text, VStack } from '@chakra-ui/react';
import { MagnifyingGlass } from '@phosphor-icons/react';
import { useEffect, useMemo, useState } from 'react';

export interface CommandItem {
  id: string;
  group: string;
  label: string;
  hint?: string;
  onSelect: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  items: CommandItem[];
}

export function CommandPalette({ open, onClose, items }: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (i) =>
        i.label.toLowerCase().includes(q) ||
        i.group.toLowerCase().includes(q) ||
        (i.hint?.toLowerCase().includes(q) ?? false),
    );
  }, [items, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((idx) => (filtered.length ? (idx + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((idx) =>
          filtered.length ? (idx - 1 + filtered.length) % filtered.length : 0,
        );
      } else if (e.key === 'Enter' && filtered[selectedIndex]) {
        e.preventDefault();
        filtered[selectedIndex]!.onSelect();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, filtered, selectedIndex, onClose]);

  if (!open) return null;

  return (
    <Flex
      position="fixed"
      inset="0"
      zIndex="100"
      bg="rgba(0, 0, 0, 0.65)"
      align="flex-start"
      justify="center"
      pt="12vh"
      onClick={onClose}
    >
      <Box
        w="100%"
        maxW="520px"
        bg="bg.surface"
        border="1px solid"
        borderColor="border.default"
        borderRadius="md"
        boxShadow="popover"
        overflow="hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <HStack
          px="12px"
          h="42px"
          borderBottom="1px solid"
          borderColor="border.subtle"
          gap="8px"
        >
          <MagnifyingGlass size={15} color="var(--chakra-colors-fg-muted)" />
          <Input
            autoFocus
            variant="subtle"
            bg="transparent"
            border="none"
            px="0"
            h="36px"
            placeholder="Jump to project, view, or command…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            _focusVisible={{ outline: 'none', border: 'none' }}
          />
          <Text fontFamily="mono" fontSize="11px" color="fg.muted">
            ESC
          </Text>
        </HStack>

        <VStack align="stretch" maxH="320px" overflowY="auto" p="6px" gap="2px">
          {filtered.length === 0 ? (
            <Box py="20px" textAlign="center">
              <Text fontSize="12.5px" color="fg.muted">
                No matching commands.
              </Text>
            </Box>
          ) : (
            filtered.map((item, idx) => (
              <Flex
                key={item.id}
                px="10px"
                h="32px"
                align="center"
                justify="space-between"
                borderRadius="sm"
                cursor="pointer"
                bg={idx === selectedIndex ? 'bg.surface.active' : 'transparent'}
                _hover={{ bg: 'bg.surface.hover' }}
                onMouseEnter={() => setSelectedIndex(idx)}
                onClick={() => {
                  item.onSelect();
                  onClose();
                }}
              >
                <HStack gap="8px">
                  <Text fontSize="11px" fontFamily="mono" color="fg.muted" w="74px">
                    {item.group}
                  </Text>
                  <Text fontSize="12.5px" fontWeight="500" color="fg.default">
                    {item.label}
                  </Text>
                </HStack>
                {item.hint ? (
                  <Text fontFamily="mono" fontSize="11px" color="fg.muted">
                    {item.hint}
                  </Text>
                ) : null}
              </Flex>
            ))
          )}
        </VStack>
      </Box>
    </Flex>
  );
}
