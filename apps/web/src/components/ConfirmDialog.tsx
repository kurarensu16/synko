import { Box, Button, Flex, HStack, Text } from '@chakra-ui/react';
import { Warning, X } from '@phosphor-icons/react';
import { useEffect } from 'react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'primary';
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'danger',
  busy = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;

  return (
    <Flex
      position="fixed"
      inset="0"
      zIndex="110"
      bg="rgba(0, 0, 0, 0.60)"
      align="center"
      justify="center"
      p="20px"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <Box
        w="100%"
        maxW="420px"
        bg="bg.surface"
        border="1px solid"
        borderColor={tone === 'danger' ? 'danger.border' : 'border.default'}
        borderRadius="lg"
        boxShadow="popover"
        overflow="hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <Flex
          px="16px"
          h="44px"
          align="center"
          justify="space-between"
          borderBottom="1px solid"
          borderColor="border.subtle"
        >
          <HStack gap="7px">
            {tone === 'danger' ? (
              <Warning size={15} color="var(--chakra-colors-danger-fg)" />
            ) : null}
            <Text fontSize="13.5px" fontWeight="600" color="fg.default">
              {title}
            </Text>
          </HStack>
          <Button
            size="xs"
            variant="ghost"
            h="24px"
            px="4px"
            color="fg.muted"
            disabled={busy}
            onClick={onCancel}
          >
            <X size={14} />
          </Button>
        </Flex>

        <Box px="16px" py="14px">
          <Text fontSize="13px" color="fg.secondary" lineHeight="20px">
            {description}
          </Text>
        </Box>

        <Flex
          px="16px"
          h="48px"
          align="center"
          justify="flex-end"
          gap="8px"
          borderTop="1px solid"
          borderColor="border.subtle"
        >
          <Button size="xs" h="28px" variant="ghost" disabled={busy} onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button
            size="xs"
            h="28px"
            px="12px"
            bg={tone === 'danger' ? 'priority.urgent' : 'accent.solid'}
            color="#FFFFFF"
            _hover={{ bg: tone === 'danger' ? 'danger.fg' : 'accent.hover' }}
            disabled={busy}
            onClick={onConfirm}
          >
            {busy ? 'Working…' : confirmLabel}
          </Button>
        </Flex>
      </Box>
    </Flex>
  );
}
