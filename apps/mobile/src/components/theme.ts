import { useColorScheme } from 'react-native';
import * as SQLite from 'expo-sqlite';
import { create } from 'zustand';

/**
 * Flockora light palette: warm cream canvas, white cards, charcoal bars and buttons, fresh green accent.
 * `accent` is a fill colour (always pair with `onAccent`); use `primary` for green text and icons, which needs more contrast.
 */
export const LIGHT = {
  bg: '#F4F1EA',
  card: '#FFFFFF',
  sunken: '#E7E5D9',
  field: '#F4F1EA',
  text: '#262626',
  muted: '#6E6E67',
  faint: '#A5A59C',
  line: '#EBE8DF',
  primary: '#2A7F4D',
  primarySoft: '#E3F2E6',
  sage: '#8A9A8C',
  accent: '#72C98F',
  accentSoft: '#DFF2E4',
  onAccent: '#17301F',
  cta: '#262626',
  onCta: '#FFFFFF',
  hero: '#262626',
  heroLine: '#3A3A3A',
  heroMuted: '#A9A9A2',
  warn: '#8A670C',
  warnSoft: '#F7EFD6',
  danger: '#C2413A',
  dangerSoft: '#FBE7E5',
  white: '#FFFFFF',
};

/** Flockora dark palette: neutral charcoal surfaces; the green accent also carries the main buttons. */
export const DARK: typeof LIGHT = {
  bg: '#141513',
  card: '#1F211E',
  sunken: '#2D302B',
  field: '#2A2D28',
  text: '#F3F1EA',
  muted: '#A6A69D',
  faint: '#73736B',
  line: '#2C2F2A',
  primary: '#7BD39A',
  primarySoft: '#22382A',
  sage: '#94A696',
  accent: '#72C98F',
  accentSoft: '#22382A',
  onAccent: '#17301F',
  cta: '#72C98F',
  onCta: '#17301F',
  hero: '#2D302B',
  heroLine: '#3A3D37',
  heroMuted: '#A9A9A2',
  warn: '#DDB95A',
  warnSoft: '#332C18',
  danger: '#EC7C74',
  dangerSoft: '#3A211F',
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
  regular: 'DMSans_400Regular',
  medium: 'DMSans_500Medium',
  semibold: 'DMSans_600SemiBold',
  bold: 'DMSans_700Bold',
};

export const R = { card: 26, tile: 20, control: 18, pill: 999 };
