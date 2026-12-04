import { useColorScheme } from 'react-native';
import * as SQLite from 'expo-sqlite';
import { create } from 'zustand';

/** Flockora light palette — Warm Cream canvas, Deep Forest Green primary, Muted Sage secondary, Warm Copper restrained accent. */
export const LIGHT = {
  bg: '#F7F6F0',
  card: '#FFFFFF',
  sunken: '#EFECE3',
  text: '#222A27',
  muted: '#727A75',
  faint: '#9BA29D',
  line: '#E4E2D8',
  primary: '#183C32',
  primaryDark: '#102922',
  primarySoft: '#E6EFEA',
  sage: '#78917D',
  copper: '#C78B52',
  copperSoft: '#F6ECE1',
  mint: '#78917D',
  mintSoft: '#22493D',
  hero: '#183C32',
  heroLine: '#275346',
  heroMuted: '#A8B9AE',
  warn: '#C78B52',
  warnSoft: '#FAF0E4',
  danger: '#B83B32',
  dangerSoft: '#F9E6E4',
  white: '#FFFFFF',
};

/** Flockora dark palette — deep forest-charcoal surfaces with high-contrast cream/sage typography. */
export const DARK: typeof LIGHT = {
  bg: '#0E1412',
  card: '#17211D',
  sunken: '#1F2C27',
  text: '#EEF2EF',
  muted: '#9AA7A0',
  faint: '#6B7871',
  line: '#283832',
  primary: '#2A6B57',
  primaryDark: '#1E4F40',
  primarySoft: '#1E332B',
  sage: '#8FA894',
  copper: '#D49A62',
  copperSoft: '#31251A',
  mint: '#8FA894',
  mintSoft: '#223B32',
  hero: '#132B24',
  heroLine: '#254D41',
  heroMuted: '#9FB3A7',
  warn: '#D49A62',
  warnSoft: '#30251B',
  danger: '#E06C64',
  dangerSoft: '#341D1B',
  white: '#FFFFFF',
};

export const C = LIGHT;
export type Colors = typeof LIGHT;
export type ThemeMode = 'system' | 'light' | 'dark';

const prefsDb = SQLite.openDatabaseSync('farm-cache.db');
prefsDb.execSync(`CREATE TABLE IF NOT EXISTS prefs (k TEXT PRIMARY KEY, v TEXT NOT NULL)`);

function loadMode(): ThemeMode {
  try {
    const r = prefsDb.getFirstSync<{ v: string }>('SELECT v FROM prefs WHERE k = ?', 'theme');
    return r?.v === 'light' || r?.v === 'dark' ? r.v : 'system';
  } catch {
    return 'system';
  }
}

export const useThemeMode = create<{ mode: ThemeMode; setMode: (m: ThemeMode) => void }>((set) => ({
  mode: loadMode(),
  setMode(mode) {
    try {
      prefsDb.runSync('INSERT INTO prefs (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v', 'theme', mode);
    } catch {
      // ignore
    }
    set({ mode });
  },
}));

export function useIsDark(): boolean {
  const mode = useThemeMode((s) => s.mode);
  const sys = useColorScheme();
  return mode === 'dark' || (mode === 'system' && sys === 'dark');
}

export function useColors(): Colors {
  return useIsDark() ? DARK : LIGHT;
}

export const F = {
  regular: 'PlusJakartaSans_400Regular',
  medium: 'PlusJakartaSans_500Medium',
  semibold: 'PlusJakartaSans_600SemiBold',
  bold: 'PlusJakartaSans_700Bold',
  heavy: 'PlusJakartaSans_800ExtraBold',
};

export const R = { card: 14, tile: 12, control: 10, pill: 999 };

export const shadow = {
  shadowColor: 'transparent',
  shadowOpacity: 0,
  shadowRadius: 0,
  shadowOffset: { width: 0, height: 0 },
  elevation: 0,
};
