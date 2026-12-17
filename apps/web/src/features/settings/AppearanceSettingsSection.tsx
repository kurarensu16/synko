import { Box, Flex, HStack, SimpleGrid, Text, VStack } from '@chakra-ui/react';
import { Check, Desktop, Moon, Sun } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { useColorMode, type ThemePreference } from '../../theme/ColorModeContext';

const DISPLAY_STORAGE_KEY = 'synko.boardDisplay';

interface BoardDisplayPrefs {
  hideEmptyColumns: boolean;
  showBacklog: boolean;
  showPriority: boolean;
  showLabels: boolean;
  showSubtasks: boolean;
  showDueDate: boolean;
  showLinkedPrs: boolean;
}

const DEFAULT_DISPLAY_PREFS: BoardDisplayPrefs = {
  hideEmptyColumns: false,
  showBacklog: true,
  showPriority: true,
  showLabels: true,
  showSubtasks: true,
  showDueDate: true,
  showLinkedPrs: true,
};

function loadDisplayPrefs(): BoardDisplayPrefs {
  try {
    const raw = window.localStorage.getItem(DISPLAY_STORAGE_KEY);
    if (!raw) return DEFAULT_DISPLAY_PREFS;
    return { ...DEFAULT_DISPLAY_PREFS, ...(JSON.parse(raw) as Partial<BoardDisplayPrefs>) };
  } catch {
    return DEFAULT_DISPLAY_PREFS;
  }
}

export function AppearanceSettingsSection() {
  const { themePreference, colorMode, setThemePreference } = useColorMode();
  const [displayPrefs, setDisplayPrefs] = useState<BoardDisplayPrefs>(loadDisplayPrefs);

  useEffect(() => {
    try {
      window.localStorage.setItem(DISPLAY_STORAGE_KEY, JSON.stringify(displayPrefs));
    } catch {
      // Ignore storage errors
    }
  }, [displayPrefs]);

  const togglePref = (key: keyof BoardDisplayPrefs) => {
    setDisplayPrefs((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const themes: Array<{
    id: ThemePreference;
    label: string;
    subtitle: string;
    icon: React.ReactNode;
  }> = [
    {
      id: 'dark',
      label: 'Dark',
      subtitle: 'Graphite canvas & subtle borders',
      icon: <Moon size={15} />,
    },
    {
      id: 'light',
      label: 'Light',
      subtitle: 'Layered paper & crisp white surfaces',
      icon: <Sun size={15} />,
    },
    {
      id: 'system',
      label: 'System',
      subtitle: `Matches OS (currently ${colorMode})`,
      icon: <Desktop size={15} />,
    },
  ];

  return (
    <VStack align="stretch" gap="24px">
      {/* Theme Selector */}
      <Box
        p="18px"
        bg="bg.surface"
        border="1px solid"
        borderColor="border.subtle"
        borderRadius="md"
      >
        <Text fontSize="14px" fontWeight="600" mb="4px">
          Interface Theme
        </Text>
        <Text fontSize="13px" color="fg.secondary" mb="16px">
          Choose how Synko looks on this device, or sync automatically with your operating
          system. You can also switch anytime via{' '}
          <Text as="span" fontFamily="mono" color="fg.default">
            ⌘K
          </Text>
          .
        </Text>

        <SimpleGrid columns={{ base: 1, sm: 3 }} gap="12px">
          {themes.map((t) => {
            const active = themePreference === t.id;
            return (
              <Box
                key={t.id}
                p="10px"
                borderRadius="md"
                bg={active ? 'accent.subtle' : 'bg.input'}
                border="1px solid"
                borderColor={active ? 'accent.solid' : 'border.default'}
                cursor="pointer"
                transition="border-color 120ms, background-color 120ms"
                _hover={{ borderColor: active ? 'accent.solid' : 'border.strong' }}
                onClick={() => setThemePreference(t.id)}
              >
                {/* Crisp Mini Workbench Preview */}
                <ThemeMiniPreview variant={t.id} />

                <Flex justify="space-between" align="center" mt="10px">
                  <HStack gap="6px" color={active ? 'accent.solid' : 'fg.default'}>
                    {t.icon}
                    <Text fontSize="13px" fontWeight="600">
                      {t.label}
                    </Text>
                  </HStack>
                  {active ? (
                    <Flex
                      w="18px"
                      h="18px"
                      borderRadius="full"
                      bg="accent.solid"
                      color="#FFFFFF"
                      align="center"
                      justify="center"
                    >
                      <Check size={11} weight="bold" />
                    </Flex>
                  ) : null}
                </Flex>
                <Text fontSize="11.5px" color="fg.secondary" mt="2px">
                  {t.subtitle}
                </Text>
              </Box>
            );
          })}
        </SimpleGrid>
      </Box>

      {/* Board Display Defaults */}
      <Box
        p="18px"
        bg="bg.surface"
        border="1px solid"
        borderColor="border.subtle"
        borderRadius="md"
      >
        <Text fontSize="14px" fontWeight="600" mb="4px">
          Board Display Defaults
        </Text>
        <Text fontSize="13px" color="fg.secondary" mb="14px">
          Customize default lane visibility and card metadata across your Kanban boards.
        </Text>

        <VStack
          align="stretch"
          bg="bg.input"
          border="1px solid"
          borderColor="border.subtle"
          borderRadius="md"
          gap="0"
        >
          {(
            [
              {
                key: 'showBacklog',
                label: 'Show Backlog lane',
                desc: 'Keep the Backlog column visible on project boards.',
              },
              {
                key: 'hideEmptyColumns',
                label: 'Hide empty columns',
                desc: 'Automatically collapse lanes that have zero tasks.',
              },
              {
                key: 'showPriority',
                label: 'Priority indicator',
                desc: 'Display the priority glyph chip on task cards.',
              },
              {
                key: 'showLabels',
                label: 'Labels & tags',
                desc: 'Show colored label pills directly on task cards.',
              },
              {
                key: 'showSubtasks',
                label: 'Subtask progress',
                desc: 'Show done/total subtask counters on parent cards.',
              },
              {
                key: 'showDueDate',
                label: 'Due date',
                desc: 'Display the target YYYY-MM-DD date badge on cards.',
              },
              {
                key: 'showLinkedPrs',
                label: 'Linked GitHub PR count',
                desc: 'Display linked pull request counters on task cards.',
              },
            ] as const
          ).map((row, idx, arr) => (
            <SettingsToggleRow
              key={row.key}
              label={row.label}
              description={row.desc}
              checked={displayPrefs[row.key]}
              onToggle={() => togglePref(row.key)}
              isLast={idx === arr.length - 1}
            />
          ))}
        </VStack>
      </Box>
    </VStack>
  );
}

function ThemeMiniPreview({ variant }: { variant: ThemePreference }) {
  if (variant === 'system') {
    return (
      <Flex h="72px" borderRadius="sm" overflow="hidden" border="1px solid" borderColor="border.subtle">
        <Box flex="1" bg="#0B0C0E" p="7px">
          <Box w="26px" h="5px" borderRadius="2px" bg="#3B82F6" mb="6px" />
          <Box h="16px" borderRadius="3px" bg="#14161A" border="1px solid #262930" mb="5px" />
          <Box h="16px" borderRadius="3px" bg="#14161A" border="1px solid #262930" />
        </Box>
        <Box flex="1" bg="#FAFAFA" p="7px" borderLeft="1px solid #262930">
          <Box w="26px" h="5px" borderRadius="2px" bg="#2563EB" mb="6px" />
          <Box h="16px" borderRadius="3px" bg="#FFFFFF" border="1px solid #E4E4E7" mb="5px" />
          <Box h="16px" borderRadius="3px" bg="#FFFFFF" border="1px solid #E4E4E7" />
        </Box>
      </Flex>
    );
  }

  const isDark = variant === 'dark';
  const canvas = isDark ? '#0B0C0E' : '#FAFAFA';
  const sidebar = isDark ? '#101215' : '#F4F4F5';
  const card = isDark ? '#14161A' : '#FFFFFF';
  const border = isDark ? '#262930' : '#E4E4E7';
  const line = isDark ? '#2E323B' : '#D4D4D8';
  const accent = isDark ? '#3B82F6' : '#2563EB';

  return (
    <Flex h="72px" borderRadius="sm" overflow="hidden" border={`1px solid ${border}`} bg={canvas}>
      <Box w="28%" bg={sidebar} borderRight={`1px solid ${border}`} p="6px">
        <Box w="8px" h="8px" borderRadius="2px" bg={accent} mb="8px" />
        <Box h="4px" borderRadius="2px" bg={line} mb="5px" w="85%" />
        <Box h="4px" borderRadius="2px" bg={line} mb="5px" w="65%" />
        <Box h="4px" borderRadius="2px" bg={line} w="75%" />
      </Box>
      <Flex flex="1" p="6px" gap="5px">
        {[0, 1].map((col) => (
          <Box key={col} flex="1">
            <Box h="4px" w="55%" borderRadius="2px" bg={line} mb="5px" />
            <Box h="18px" borderRadius="3px" bg={card} border={`1px solid ${border}`} p="4px" mb="4px">
              <Box h="3px" w="70%" bg={col === 0 ? accent : line} borderRadius="2px" />
            </Box>
            <Box h="18px" borderRadius="3px" bg={card} border={`1px solid ${border}`} p="4px">
              <Box h="3px" w="55%" bg={line} borderRadius="2px" />
            </Box>
          </Box>
        ))}
      </Flex>
    </Flex>
  );
}

export function SettingsToggleRow({
  label,
  description,
  checked,
  onToggle,
  disabled,
  isLast,
}: {
  label: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
  disabled?: boolean;
  isLast?: boolean;
}) {
  return (
    <Flex
      px="14px"
      py="11px"
      align="center"
      justify="space-between"
      gap="14px"
      borderBottom={isLast ? 'none' : '1px solid'}
      borderColor="border.subtle"
      opacity={disabled ? 0.6 : 1}
      cursor={disabled ? 'not-allowed' : 'pointer'}
      _hover={disabled ? undefined : { bg: 'bg.surface.hover' }}
      onClick={() => {
        if (!disabled) onToggle();
      }}
    >
      <Box>
        <Text fontSize="13px" fontWeight="500" color="fg.default">
          {label}
        </Text>
        <Text fontSize="12px" color="fg.muted">
          {description}
        </Text>
      </Box>
      <Flex
        w="34px"
        h="20px"
        p="2px"
        borderRadius="full"
        bg={checked ? 'accent.solid' : 'bg.surface.active'}
        border="1px solid"
        borderColor={checked ? 'accent.solid' : 'border.default'}
        justify={checked ? 'flex-end' : 'flex-start'}
        align="center"
        flexShrink={0}
        transition="background-color 120ms"
      >
        <Box w="14px" h="14px" borderRadius="full" bg="#FFFFFF" />
      </Flex>
    </Flex>
  );
}
