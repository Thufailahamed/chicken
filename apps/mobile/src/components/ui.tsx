import { createContext, useContext, useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import {
  ActivityIndicator, Animated, FlatList, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
  type StyleProp, type TextInputProps, type TextProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useSync } from '../lib/outbox';
import { C, F, R, shadow, useColors } from './theme';

export { C, F, R } from './theme';
export type IconName = ComponentProps<typeof Feather>['name'];

// ============================================================================ typography
type Variant = 'display' | 'title' | 'h1' | 'h2' | 'body' | 'bodyStrong' | 'label' | 'caption' | 'money';
const VARIANTS: Record<Variant, TextStyle> = {
  display: { fontFamily: F.heavy, fontSize: 38, letterSpacing: -0.6, lineHeight: 46 },
  title: { fontFamily: F.heavy, fontSize: 30, letterSpacing: -0.8, lineHeight: 36 },
  h1: { fontFamily: F.bold, fontSize: 20, letterSpacing: -0.4 },
  h2: { fontFamily: F.bold, fontSize: 16, letterSpacing: -0.2 },
  body: { fontFamily: F.medium, fontSize: 15 },
  bodyStrong: { fontFamily: F.semibold, fontSize: 15 },
  label: { fontFamily: F.semibold, fontSize: 13, color: C.muted },
  caption: { fontFamily: F.medium, fontSize: 12, color: C.muted },
  money: { fontFamily: F.bold, fontSize: 15, fontVariant: ['tabular-nums'] },
};

export function T({ v = 'body', color, style, ...p }: TextProps & { v?: Variant; color?: string }) {
  const c = useColors();
  const baseColor = v === 'label' || v === 'caption' ? c.muted : c.text;
  return <Text {...p} style={[VARIANTS[v], { color: color ?? baseColor }, style]} />;
}

export const Icon = ({ name, size = 20, color }: { name: IconName; size?: number; color?: string }) => {
  const c = useColors();
  return <Feather name={name} size={size} color={color ?? c.text} />;
};

// ============================================================================ layout
/**
 * Page container. Pass `title` on tab screens (no native header) to get the large left-aligned title
 * with optional icon buttons on the right; stack screens use the native header and omit it.
 */
export function Screen({ children, scroll = true, title, subtitle, right }: { children: ReactNode; scroll?: boolean; title?: string; subtitle?: string; right?: ReactNode }) {
  const insets = useSafeAreaInsets();
  const c = useColors();
  const opacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true }).start();
  }, [opacity]);
  const header = title ? (
    <View style={[s.pageHeader, { paddingTop: insets.top + 10, backgroundColor: c.bg }]}>
      <View style={{ flex: 1 }}>
        {subtitle ? <T v="caption">{subtitle}</T> : null}
        <T v="title">{title}</T>
      </View>
      <View style={{ flexDirection: 'row', gap: 10 }}>{right}</View>
    </View>
  ) : null;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }} edges={['left', 'right']}>
      {header}
      <SyncBanner />
      <Animated.View style={{ flex: 1, opacity }}>
        {scroll ? (
          <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {children}
          </ScrollView>
        ) : (
          children
        )}
      </Animated.View>
    </SafeAreaView>
  );
}

function SyncBanner() {
  const { online, pending, failed, syncing } = useSync();
  const c = useColors();
  if (online && !pending && !failed) return null;
  const tone = failed ? c.danger : online ? c.primary : c.warn;
  const text = !online ? `Offline · ${pending} saved on this phone` : failed ? `${failed} entries need attention` : `${syncing ? 'Syncing' : 'Waiting to sync'} · ${pending}`;
  return (
    <Pressable onPress={() => router.push('/sync')} style={[s.banner, { backgroundColor: tone }]}>
      <Icon name={!online ? 'wifi-off' : failed ? 'alert-circle' : 'refresh-cw'} size={14} color="#fff" />
      <T v="caption" color="#fff" style={{ fontFamily: F.semibold }}>{text}</T>
    </Pressable>
  );
}

const InCard = createContext(false);

export function Card({ children, title, action, onAction, style, padded = true }: { children?: ReactNode; title?: string; action?: string; onAction?: () => void; style?: StyleProp<ViewStyle>; padded?: boolean }) {
  const c = useColors();
  return (
    <View style={[s.card, { backgroundColor: c.card, borderWidth: 1, borderColor: c.line }, !padded && { paddingHorizontal: 0, paddingVertical: 6 }, style]}>
      {title ? <SectionHeader title={title} action={action} onAction={onAction} inset={!padded} /> : null}
      <InCard.Provider value={padded}>{children}</InCard.Provider>
    </View>
  );
}

export const SectionHeader = ({ title, action, onAction, inset }: { title: string; action?: string; onAction?: () => void; inset?: boolean }) => {
  const c = useColors();
  return (
    <View style={[s.sectionHeader, inset && { paddingHorizontal: 16, paddingTop: 10 }]}>
      <T v="h1" style={{ fontSize: 18 }}>{title}</T>
      {action ? (
        <Pressable hitSlop={8} onPress={onAction}>
          <T v="bodyStrong" color={c.primary} style={{ fontSize: 14 }}>{action}</T>
        </Pressable>
      ) : null}
    </View>
  );
};

/** Dark hero panel (the "Today's sales" card). */
export const HeroCard = ({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) => {
  const c = useColors();
  return <View style={[s.hero, { backgroundColor: c.hero }, style]}>{children}</View>;
};

export const Stat = ({ label, value, tone, sub }: { label: string; value: string; tone?: 'danger' | 'good'; sub?: string }) => {
  const c = useColors();
  return (
    <View style={[s.stat, { backgroundColor: c.sunken }]}>
      <T v="caption">{label}</T>
      <T v="h1" style={{ fontVariant: ['tabular-nums'], marginTop: 4 }} color={tone === 'danger' ? c.danger : tone === 'good' ? c.primary : c.text}>
        {value}
      </T>
      {sub ? <T v="caption" style={{ marginTop: 2 }}>{sub}</T> : null}
    </View>
  );
};

export const StatGrid = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>{children}</View>;

export function Row({
  left, right, sub, onPress, onLongPress, icon, iconTone = 'neutral', trailing, dot,
}: {
  left: string; right?: string; sub?: string; onPress?: () => void; onLongPress?: () => void;
  icon?: IconName; iconTone?: 'neutral' | 'green' | 'warn' | 'danger'; trailing?: ReactNode; dot?: 'warn' | 'danger' | 'good';
}) {
  const c = useColors();
  const tones = { neutral: [c.sunken, c.text], green: [c.primarySoft, c.primary], warn: [c.warnSoft, c.warn], danger: [c.dangerSoft, c.danger] } as const;
  const inCard = useContext(InCard);
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={!onPress && !onLongPress}
      style={({ pressed }) => [
        s.row,
        { backgroundColor: c.card },
        inCard && [s.rowInCard, { borderBottomColor: c.line }],
        pressed && { backgroundColor: c.sunken },
      ]}
    >
      {icon ? (
        <View style={[s.rowIcon, { backgroundColor: tones[iconTone][0] }]}>
          <Icon name={icon} size={18} color={tones[iconTone][1]} />
        </View>
      ) : null}
      <View style={{ flex: 1, gap: 2 }}>
        <T v="bodyStrong" numberOfLines={2}>{left}</T>
        {sub ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {dot ? <View style={[s.dot, { backgroundColor: dot === 'warn' ? c.warn : dot === 'danger' ? c.danger : c.mint }]} /> : null}
            <T v="caption" style={{ flexShrink: 1 }}>{sub}</T>
          </View>
        ) : null}
      </View>
      {right ? <T v="money" style={{ marginLeft: 8 }}>{right}</T> : null}
      {trailing}
      {onPress && !right && !trailing ? <Icon name="chevron-right" size={18} color={c.faint} /> : null}
    </Pressable>
  );
}

type BtnKind = 'primary' | 'secondary' | 'danger' | 'mint' | 'dark' | 'ghost';
export function Button({ title, onPress, kind = 'primary', busy, disabled, icon, small }: { title: string; onPress: () => void; kind?: BtnKind; busy?: boolean; disabled?: boolean; icon?: IconName; small?: boolean }) {
  const c = useColors();
  const look: Record<BtnKind, [string, string, string?]> = {
    primary: [c.primary, c.white],
    mint: [c.mint, c.hero],
    dark: [c.heroLine, c.white],
    danger: [c.danger, c.white],
    secondary: [c.card, c.text, c.line],
    ghost: ['transparent', c.primary],
  };
  const [bg, fg, border] = look[kind];
  return (
    <Pressable
      accessibilityRole="button"
      disabled={busy || disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.btn,
        small && { paddingVertical: 10, paddingHorizontal: 14 },
        { backgroundColor: bg, opacity: disabled ? 0.45 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] },
        border ? { borderWidth: 1, borderColor: border } : null,
      ]}
    >
      {busy ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {icon ? <Icon name={icon} size={small ? 16 : 18} color={fg} /> : null}
          <T v="bodyStrong" color={fg} style={{ fontFamily: F.bold, fontSize: small ? 14 : 16 }}>{title}</T>
        </View>
      )}
    </Pressable>
  );
}

/** Square icon button used in page headers. */
export const IconButton = ({ name, onPress, badge }: { name: IconName; onPress: () => void; badge?: boolean }) => {
  const c = useColors();
  return (
    <Pressable onPress={onPress} hitSlop={6} style={({ pressed }) => [s.iconBtn, { backgroundColor: c.card, borderWidth: 1, borderColor: c.line }, pressed && { backgroundColor: c.sunken }]}>
      <Icon name={name} size={19} color={c.text} />
      {badge ? <View style={[s.iconBadge, { backgroundColor: c.copper, borderColor: c.card }]} /> : null}
    </Pressable>
  );
};

/** Rounded icon tile with caption (Scan / Receive / Count style quick actions). */
export const ActionTile = ({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) => {
  const c = useColors();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.tile, pressed && { transform: [{ scale: 0.96 }] }]}>
      <View style={[s.tileIcon, { backgroundColor: c.card, borderWidth: 1, borderColor: c.line }]}>
        <Icon name={icon} size={22} color={c.primary} />
      </View>
      <T v="caption" color={c.text} style={{ fontFamily: F.semibold, textAlign: 'center' }} numberOfLines={2}>{label}</T>
    </Pressable>
  );
};

export const Pill = ({ label, onPress, tone = 'neutral' }: { label: string; onPress?: () => void; tone?: 'neutral' | 'green' | 'warn' | 'danger' | 'mint' }) => {
  const c = useColors();
  const tones = { neutral: [c.sunken, c.text], green: [c.primarySoft, c.primary], warn: [c.warnSoft, c.warn], danger: [c.dangerSoft, c.danger], mint: [c.mintSoft, c.mint] } as const;
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={[s.pill, { backgroundColor: tones[tone][0] }]}>
      <T v="caption" color={tones[tone][1]} style={{ fontFamily: F.bold }}>{label}</T>
    </Pressable>
  );
};

export function Field({ label, error, secureTextEntry, ...p }: TextInputProps & { label: string; error?: string }) {
  const [focus, setFocus] = useState(false);
  const [hidden, setHidden] = useState(!!secureTextEntry);
  const c = useColors();
  return (
    <View style={{ gap: 6 }}>
      <T v="label">{label}</T>
      <View
        style={[
          s.input,
          { backgroundColor: c.sunken, flexDirection: 'row', alignItems: 'center', paddingVertical: 0 },
          focus && { borderColor: c.primary, backgroundColor: c.card },
          error && { borderColor: c.danger },
        ]}
      >
        <TextInput
          placeholderTextColor={c.faint}
          {...p}
          secureTextEntry={secureTextEntry ? hidden : false}
          onFocus={(e) => (setFocus(true), p.onFocus?.(e))}
          onBlur={(e) => (setFocus(false), p.onBlur?.(e))}
          style={[{ flex: 1, paddingVertical: 14, fontSize: 16, fontFamily: F.medium, color: c.text }, p.style]}
        />
        {secureTextEntry ? (
          <Pressable hitSlop={8} onPress={() => setHidden((v) => !v)} accessibilityLabel={hidden ? 'Show password' : 'Hide password'}>
            <Icon name={hidden ? 'eye' : 'eye-off'} size={18} color={c.muted} />
          </Pressable>
        ) : null}
      </View>
      {error ? <ErrorText>{error}</ErrorText> : null}
    </View>
  );
}

export interface Option {
  value: string;
  label: string;
  sub?: string;
}

/** Searchable bottom-sheet picker — fewer keystrokes than typing names. */
export function Select({ label, value, options, onChange, placeholder = 'Select…', error }: { label: string; value?: string | null; options: Option[]; onChange: (v: string) => void; placeholder?: string; error?: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const c = useColors();
  const cur = options.find((o) => o.value === value);
  const filtered = options.filter((o) => o.label.toLowerCase().includes(q.toLowerCase()));
  return (
    <View style={{ gap: 6 }}>
      <T v="label">{label}</T>
      <Pressable onPress={() => setOpen(true)} style={[s.input, s.selectBox, { backgroundColor: c.sunken }, error && { borderColor: c.danger }]}>
        <View style={{ flex: 1 }}>
          <T v="body" color={cur ? c.text : c.faint}>{cur ? cur.label : placeholder}</T>
          {cur?.sub ? <T v="caption">{cur.sub}</T> : null}
        </View>
        <Icon name="chevron-down" size={18} color={c.muted} />
      </Pressable>
      {error ? <ErrorText>{error}</ErrorText> : null}
      <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setOpen(false)}>
        <InCard.Provider value={false}>
        <View style={{ flex: 1, backgroundColor: c.bg }}>
          <View style={{ padding: 20, gap: 12 }}>
            <View style={[s.grabber, { backgroundColor: c.line }]} />
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <T v="h1" style={{ flex: 1 }}>{label}</T>
              <IconButton name="x" onPress={() => setOpen(false)} />
            </View>
            {options.length > 6 ? (
              <View style={[s.input, s.selectBox, { backgroundColor: c.sunken }]}>
                <Icon name="search" size={18} color={c.muted} />
                <TextInput placeholder="Search" placeholderTextColor={c.faint} value={q} onChangeText={setQ} style={{ flex: 1, fontFamily: F.medium, fontSize: 16, color: c.text }} />
              </View>
            ) : null}
          </View>
          <FlatList
            data={filtered}
            keyExtractor={(o) => o.value}
            contentContainerStyle={{ marginHorizontal: 16, backgroundColor: c.card, borderRadius: R.card, overflow: 'hidden' }}
            renderItem={({ item }) => (
              <Row
                left={item.label}
                sub={item.sub}
                trailing={item.value === value ? <Icon name="check-circle" size={20} color={c.primary} /> : <View />}
                onPress={() => (onChange(item.value), setOpen(false), setQ(''))}
              />
            )}
            ListEmptyComponent={<T v="caption" style={{ padding: 20 }}>Nothing to choose from yet.</T>}
          />
        </View>
        </InCard.Provider>
      </Modal>
    </View>
  );
}

/** Pill filter chips (All 5 · Bakery 2 style). `count` adds a small badge. */
export function Segmented<V extends string>({ value, options, onChange, scroll }: { value: V; options: { value: V; label: string; count?: number }[]; onChange: (v: V) => void; scroll?: boolean }) {
  const c = useColors();
  const chips = options.map((o) => {
    const on = value === o.value;
    return (
      <Pressable key={o.value} onPress={() => onChange(o.value)} style={[s.chip, { backgroundColor: on ? c.hero : c.card, borderColor: on ? c.hero : c.line }, !scroll && { flexGrow: 1 }]}>
        <T v="bodyStrong" color={on ? c.white : c.text} style={{ fontSize: 14, textAlign: 'center' }}>{o.label}</T>
        {o.count !== undefined ? (
          <View style={[s.chipCount, { backgroundColor: on ? c.mint : c.primarySoft }]}>
            <T v="caption" color={on ? c.hero : c.primary} style={{ fontFamily: F.bold, fontSize: 11 }}>{o.count}</T>
          </View>
        ) : null}
      </Pressable>
    );
  });
  return scroll ? (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingRight: 16 }}>
      {chips}
    </ScrollView>
  ) : (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{chips}</View>
  );
}

/** On/off row used for permission lists and flags. */
export function Toggle({ label, value, onChange, sub }: { label: string; value: boolean; onChange: (v: boolean) => void; sub?: string }) {
  const c = useColors();
  return (
    <Pressable onPress={() => onChange(!value)} style={[s.row, { backgroundColor: c.card }]} accessibilityRole="switch" accessibilityState={{ checked: value }}>
      <View style={{ flex: 1 }}>
        <T v="bodyStrong">{label}</T>
        {sub ? <T v="caption">{sub}</T> : null}
      </View>
      <View style={[s.switch, { backgroundColor: value ? c.primary : c.line, alignItems: value ? 'flex-end' : 'flex-start' }]}>
        <View style={s.knob} />
      </View>
    </Pressable>
  );
}

/** Tiny bar chart for the hero card. Last bar is "today" (mint dot). */
export function BarChart({ values, height = 92 }: { values: number[]; height?: number }) {
  const c = useColors();
  const max = Math.max(1, ...values);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 7, height }}>
      {values.map((v, i) => {
        const isToday = i === values.length - 1;
        const h = Math.max(8, Math.round((v / max) * height));
        return (
          <View key={i} style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', height }}>
            {isToday ? <View style={[s.dot, { backgroundColor: c.copper, marginBottom: 4, width: 7, height: 7 }]} /> : null}
            <View style={{ width: '100%', height: h, borderRadius: 6, backgroundColor: v > 0 ? (isToday ? c.copper : c.mint) : c.heroLine, opacity: isToday ? 1 : 0.85 }} />
          </View>
        );
      })}
    </View>
  );
}

export const Avatar = ({ name, size = 44 }: { name: string; size?: number }) => {
  const c = useColors();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.primary, alignItems: 'center', justifyContent: 'center' }}>
      <T v="h2" color={c.white}>{name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</T>
    </View>
  );
};

/** Sticky dark summary bar at the bottom of entry screens (the "Ticket · Charge" bar). */
export const TicketBar = ({ title, sub, amount, action, onAction, busy }: { title: string; sub?: string; amount: string; action: string; onAction: () => void; busy?: boolean }) => {
  const c = useColors();
  return (
    <View style={[s.ticket, { backgroundColor: c.hero }]}>
      <View style={{ flex: 1, minWidth: 0, marginRight: 10 }}>
        <T v="bodyStrong" color={c.white}>{title}</T>
        {sub ? <T v="caption" color={c.heroMuted} numberOfLines={1}>{sub}</T> : null}
      </View>
      <T v="h1" color={c.white} numberOfLines={1} style={{ fontVariant: ['tabular-nums'], marginRight: 12, fontSize: 18, flexShrink: 0 }}>{amount}</T>
      <Pressable onPress={onAction} disabled={busy} style={({ pressed }) => [s.ticketBtn, { backgroundColor: c.copper }, pressed && { opacity: 0.8 }]}>
        {busy ? <ActivityIndicator color={c.white} /> : <T v="bodyStrong" color={c.white} style={{ fontFamily: F.bold }}>{action}</T>}
      </Pressable>
    </View>
  );
};

/** − n + quantity control. */
export function Stepper({ value, onChange, min = 0, max }: { value: number; onChange: (n: number) => void; min?: number; max?: number }) {
  const c = useColors();
  const btn = (icon: IconName, next: number, disabled: boolean) => (
    <Pressable disabled={disabled} onPress={() => onChange(next)} hitSlop={6} style={[s.stepBtn, { backgroundColor: c.card }, disabled && { opacity: 0.35 }]}>
      <Icon name={icon} size={16} color={c.text} />
    </Pressable>
  );
  return (
    <View style={[s.stepper, { backgroundColor: c.sunken }]}>
      {btn('minus', value - 1, value <= min)}
      <TextInput
        keyboardType="number-pad"
        value={String(value)}
        onChangeText={(t) => {
          const n = Number(t.replace(/\D/g, '') || 0);
          onChange(max !== undefined ? Math.min(n, max) : n);
        }}
        style={{ minWidth: 34, textAlign: 'center', fontFamily: F.bold, fontSize: 16, color: c.text }}
      />
      {btn('plus', value + 1, max !== undefined && value >= max)}
    </View>
  );
}

export const Muted = ({ children }: { children: ReactNode }) => <T v="caption" style={{ fontSize: 13, lineHeight: 18 }}>{children}</T>;
export const H = ({ children }: { children: ReactNode }) => <T v="h1">{children}</T>;
export const ErrorText = ({ children }: { children: ReactNode }) => {
  const c = useColors();
  return (
    <View style={[s.error, { backgroundColor: c.dangerSoft }]}>
      <Icon name="alert-circle" size={16} color={c.danger} />
      <T v="caption" color={c.danger} style={{ flex: 1, fontSize: 13 }}>{children}</T>
    </View>
  );
};
export const Loading = () => {
  const c = useColors();
  return <ActivityIndicator style={{ margin: 32 }} color={c.primary} />;
};

export function EmptyState({
  icon = 'inbox',
  title,
  body,
  actionLabel,
  onAction,
}: {
  icon?: IconName;
  title: string;
  body?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const c = useColors();
  return (
    <View style={{ alignItems: 'center', paddingVertical: 20, paddingHorizontal: 12, gap: 8 }}>
      <View style={{ width: 48, height: 48, borderRadius: 16, backgroundColor: c.sunken, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={22} color={c.muted} />
      </View>
      <T v="bodyStrong" color={c.text} style={{ textAlign: 'center' }}>{title}</T>
      {body ? <T v="caption" color={c.muted} style={{ textAlign: 'center', maxWidth: 260 }}>{body}</T> : null}
      {actionLabel && onAction ? <Button small kind="secondary" title={actionLabel} onPress={onAction} /> : null}
    </View>
  );
}

const s = StyleSheet.create({
  scroll: { padding: 16, gap: 14, paddingBottom: 120 },
  pageHeader: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 20, paddingBottom: 8, backgroundColor: C.bg },
  banner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 7, marginHorizontal: 16, borderRadius: R.pill, marginBottom: 4 },
  card: { backgroundColor: C.card, borderRadius: R.card, padding: 16, gap: 10, ...shadow },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 },
  hero: { backgroundColor: C.hero, borderRadius: 26, padding: 18, gap: 14 },
  stat: { backgroundColor: C.sunken, borderRadius: R.tile, padding: 12, minWidth: '46%', flexGrow: 1, flexBasis: '46%' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 16, backgroundColor: C.card },
  rowInCard: { paddingHorizontal: 0, borderRadius: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  rowIcon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  btn: { borderRadius: R.control, paddingVertical: 15, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  iconBtn: { width: 44, height: 44, borderRadius: 14, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center', ...shadow },
  iconBadge: { position: 'absolute', top: 10, right: 11, width: 8, height: 8, borderRadius: 4, backgroundColor: C.mint, borderWidth: 1.5, borderColor: C.card },
  tile: { width: '23%', alignItems: 'center', gap: 8 },
  tileIcon: { width: 60, height: 60, borderRadius: 20, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center', ...shadow },
  pill: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: R.pill },
  input: { backgroundColor: C.sunken, borderWidth: 1.5, borderColor: 'transparent', borderRadius: R.control, paddingHorizontal: 14, paddingVertical: 14, fontSize: 16, fontFamily: F.medium, color: C.text },
  selectBox: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: C.line },
  chip: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 16, paddingVertical: 10, borderRadius: R.pill, backgroundColor: C.card, borderWidth: 1, borderColor: C.line },
  chipOn: { backgroundColor: C.hero, borderColor: C.hero },
  chipCount: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: C.primarySoft },
  switch: { width: 48, height: 28, borderRadius: 14, backgroundColor: C.line, padding: 3, justifyContent: 'center' },
  knob: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#fff' },
  ticket: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.hero, borderRadius: 22, padding: 10, paddingLeft: 18, ...shadow },
  ticketBtn: { backgroundColor: C.mint, borderRadius: 16, paddingVertical: 14, paddingHorizontal: 20, minWidth: 96, alignItems: 'center' },
  stepper: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.sunken, borderRadius: R.pill, padding: 4 },
  stepBtn: { width: 30, height: 30, borderRadius: 15, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  error: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.dangerSoft, borderRadius: 12, padding: 10 },
});
