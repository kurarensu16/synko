import { Box, Button, Flex, HStack, Text, VStack } from '@chakra-ui/react';
import { CheckCircle, Info, Warning, X } from '@phosphor-icons/react';
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

type ToastTone = 'success' | 'error' | 'info';

interface ToastItem {
  id: string;
  tone: ToastTone;
  title: string;
  description?: string;
}

interface ToastContextValue {
  success: (title: string, description?: string) => void;
  error: (title: string, description?: string) => void;
  info: (title: string, description?: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const TONE_STYLE: Record<
  ToastTone,
  { bg: string; border: string; fg: string; icon: typeof CheckCircle }
> = {
  success: {
    bg: 'bg.surface',
    border: 'success.border',
    fg: 'success.fg',
    icon: CheckCircle,
  },
  error: {
    bg: 'bg.surface',
    border: 'danger.border',
    fg: 'danger.fg',
    icon: Warning,
  },
  info: {
    bg: 'bg.surface',
    border: 'accent.border',
    fg: 'accent.solid',
    icon: Info,
  },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: string) => {
    setToasts((cur) => cur.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (tone: ToastTone, title: string, description?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((cur) => [...cur.slice(-3), { id, tone, title, description }]);
      const durationMs = tone === 'error' ? 5200 : 2800;
      window.setTimeout(() => {
        setToasts((cur) => cur.filter((t) => t.id !== id));
      }, durationMs);
    },
    [],
  );

  const value = useMemo<ToastContextValue>(
    () => ({
      success: (title, desc) => push('success', title, desc),
      error: (title, desc) => push('error', title, desc),
      info: (title, desc) => push('info', title, desc),
    }),
    [push],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toasts.length > 0 ? (
        <VStack
          position="fixed"
          bottom="18px"
          right="18px"
          zIndex="120"
          align="stretch"
          gap="8px"
          w="340px"
          maxW="calc(100vw - 32px)"
          pointerEvents="none"
        >
          {toasts.map((t) => {
            const style = TONE_STYLE[t.tone];
            const Icon = style.icon;
            return (
              <Flex
                key={t.id}
                pointerEvents="auto"
                px="12px"
                py="10px"
                bg={style.bg}
                border="1px solid"
                borderColor={style.border}
                borderRadius="md"
                boxShadow="popover"
                align="flex-start"
                justify="space-between"
                gap="10px"
              >
                <HStack align="flex-start" gap="8px" minW="0">
                  <Box color={style.fg} pt="1px" flexShrink={0}>
                    <Icon size={15} />
                  </Box>
                  <Box minW="0">
                    <Text fontSize="12.5px" fontWeight="600" color="fg.default" lineHeight="18px">
                      {t.title}
                    </Text>
                    {t.description ? (
                      <Text fontSize="11.5px" color="fg.secondary" mt="2px" lineHeight="16px">
                        {t.description}
                      </Text>
                    ) : null}
                  </Box>
                </HStack>
                <Button
                  size="xs"
                  variant="ghost"
                  h="20px"
                  minW="20px"
                  px="0"
                  color="fg.muted"
                  onClick={() => dismiss(t.id)}
                  title="Dismiss"
                >
                  <X size={12} />
                </Button>
              </Flex>
            );
          })}
        </VStack>
      ) : null}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    return {
      success: () => {},
      error: () => {},
      info: () => {},
    };
  }
  return ctx;
}
