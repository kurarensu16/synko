import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';

export type ColorMode = 'dark' | 'light';
export type ThemePreference = 'dark' | 'light' | 'system';

interface ColorModeContextValue {
  /** Resolved active appearance ('dark' | 'light') applied to the document. */
  colorMode: ColorMode;
  /** User-selected preference ('dark' | 'light' | 'system'). */
  themePreference: ThemePreference;
  setThemePreference: (pref: ThemePreference) => void;
  setColorMode: (mode: ColorMode) => void;
  toggleColorMode: () => void;
}

const STORAGE_KEY = 'synko.theme';

const ColorModeContext = createContext<ColorModeContextValue>({
  colorMode: 'dark',
  themePreference: 'dark',
  setThemePreference: () => {},
  setColorMode: () => {},
  toggleColorMode: () => {},
});

function readInitialPreference(): ThemePreference {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
  } catch {
    // Ignore storage errors
  }
  return 'dark';
}

function getSystemMode(): ColorMode {
  if (typeof window === 'undefined' || !window.matchMedia) return 'dark';
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

export function ColorModeProvider({ children }: { children: ReactNode }) {
  const [themePreference, setThemePreferenceState] =
    useState<ThemePreference>(readInitialPreference);
  const [systemMode, setSystemMode] = useState<ColorMode>(getSystemMode);

  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = (e: MediaQueryListEvent) => setSystemMode(e.matches ? 'light' : 'dark');
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const colorMode: ColorMode = themePreference === 'system' ? systemMode : themePreference;

  useEffect(() => {
    const root = document.documentElement;
    root.classList.remove('dark', 'light');
    root.classList.add(colorMode);
    root.setAttribute('data-theme', colorMode);
    root.style.colorScheme = colorMode;
    try {
      window.localStorage.setItem(STORAGE_KEY, themePreference);
    } catch {
      // Ignore storage errors
    }
  }, [colorMode, themePreference]);

  const setThemePreference = (pref: ThemePreference) => setThemePreferenceState(pref);
  const setColorMode = (mode: ColorMode) => setThemePreferenceState(mode);
  const toggleColorMode = () =>
    setThemePreferenceState(colorMode === 'dark' ? 'light' : 'dark');

  return (
    <ColorModeContext.Provider
      value={{
        colorMode,
        themePreference,
        setThemePreference,
        setColorMode,
        toggleColorMode,
      }}
    >
      {children}
    </ColorModeContext.Provider>
  );
}

export function useColorMode() {
  return useContext(ColorModeContext);
}
