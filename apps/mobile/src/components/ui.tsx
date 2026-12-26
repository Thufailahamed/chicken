import { createContext, useContext, useEffect, useRef, useState, type ComponentProps, type ComponentRef, type ReactNode } from 'react';
import {
  ActivityIndicator, Animated, Dimensions, FlatList, Keyboard, KeyboardAvoidingView, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View,
  type NativeScrollEvent, type NativeSyntheticEvent, type StyleProp, type TextInputProps, type TextProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useSync } from '../lib/outbox';
import { C, F, R, shadow, useColors } from './theme';

export { C, F, R } from './theme';
export type IconName = ComponentProps<typeof Feather>['name'];

// ============================================================================ typography
type Variant = 'display' | 'title' | 'h1' | 'h2' | 'body' | 'bodyStrong' | 'label' | 'eyebrow' | 'caption' | 'money';
const VARIANTS: Record<Variant, TextStyle> = {
  display: { fontFamily: F.heavy, fontSize: 36, letterSpacing: -0.9, lineHeight: 42 },
  title: { fontFamily: F.heavy, fontSize: 28, letterSpacing: -0.7, lineHeight: 34 },
  h1: { fontFamily: F.bold, fontSize: 19, letterSpacing: -0.4 },
  h2: { fontFamily: F.bold, fontSize: 16, letterSpacing: -0.2 },
  body: { fontFamily: F.medium, fontSize: 15, lineHeight: 22 },
  bodyStrong: { fontFamily: F.semibold, fontSize: 15 },
  label: { fontFamily: F.semibold, fontSize: 12, letterSpacing: 0.2, color: C.muted },
  eyebrow: { fontFamily: F.bold, fontSize: 10.5, letterSpacing: 0.6, textTransform: 'uppercase', color: C.muted },
  caption: { fontFamily: F.medium, fontSize: 12, color: C.muted },
  money: { fontFamily: F.bold, fontSize: 15, fontVariant: ['tabular-nums'] },
};

export function T({ v = 'body', color, style, ...p }: TextProps & { v?: Variant; color?: string }) {
  const c = useColors();
  const baseColor = v === 'label' || v === 'caption' || v === 'eyebrow' ? c.muted : c.text;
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
type ViewRef = ComponentRef<typeof View>;
type ScrollRef = ComponentRef<typeof ScrollView>;
const ScrollFocusContext = createContext<((node: ViewRef | null) => void) | null>(null);

/** Returns extra bottom padding equal to the on-screen keyboard height so lower form fields stay visible. */
export function useKeyboardPadding() {
  const [kb, setKb] = useState(0);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (e) => setKb(e.endCoordinates.height));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKb(0));
    return () => { show.remove(); hide.remove(); };
  }, []);
  return kb;
}

/** ScrollView that automatically scrolls any focused Field cleanly above the on-screen keyboard. */
export function KeyboardScrollView({ children, contentContainerStyle }: { children: ReactNode; contentContainerStyle?: StyleProp<ViewStyle> }) {
  const scrollRef = useRef<ScrollRef>(null);
  const scrollY = useRef(0);
  const kbRef = useRef(0);
  const focusedRef = useRef<ViewRef | null>(null);
  const [kbPad, setKbPad] = useState(0);
  const { width } = useWindowDimensions();
  const isTablet = width >= 768;

  const ensureVisible = (node: ViewRef | null) => {
    if (!node || kbRef.current <= 0) return;
    node.measureInWindow((_x: number, y: number, _w: number, h: number) => {
      const visibleBottom = Dimensions.get('window').height - kbRef.current - 28;
      if (y + h > visibleBottom) {
        const delta = y + h - visibleBottom;
        scrollRef.current?.scrollTo({ y: Math.max(0, scrollY.current + delta), animated: true });
      }
    });
  };

  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (e) => {
      kbRef.current = e.endCoordinates.height;
      setKbPad(e.endCoordinates.height);
      setTimeout(() => ensureVisible(focusedRef.current), 60);
    });
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => {
      kbRef.current = 0;
      setKbPad(0);
    });
    return () => { show.remove(); hide.remove(); };
  }, []);

  const onFieldFocus = (node: ViewRef | null) => {
    focusedRef.current = node;
    if (kbRef.current > 0) setTimeout(() => ensureVisible(node), 60);
  };

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    scrollY.current = e.nativeEvent.contentOffset.y;
  };

  return (
    <ScrollFocusContext.Provider value={onFieldFocus}>
      <ScrollView
        ref={scrollRef}
        onScroll={onScroll}
        scrollEventThrottle={16}
        contentContainerStyle={[contentContainerStyle, isTablet && { width: '100%', maxWidth: 680, alignSelf: 'center' }, kbPad > 0 && { paddingBottom: kbPad + 48 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {children}
      </ScrollView>
    </ScrollFocusContext.Provider>
  );
}

export function Screen({ children, scroll = true, title, subtitle, right }: { children: ReactNode; scroll?: boolean; title?: string; subtitle?: string; right?: ReactNode }) {
  const insets = useSafeAreaInsets();
  const c = useColors();
  const opacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true }).start();
  }, [opacity]);
  const header = title ? (
    <View style={[s.pageHeader, { paddingTop: insets.top + 12, backgroundColor: c.bg }]}>
      <View style={{ flex: 1, gap: 2 }}>
        {subtitle ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 2 }}>
            <View style={{ width: 16, height: 1.5, backgroundColor: c.copper }} />
            <T v="eyebrow" color={c.copper}>{subtitle}</T>
          </View>
        ) : null}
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
          <KeyboardScrollView contentContainerStyle={s.scroll}>
            {children}
          </KeyboardScrollView>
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
      <T v="eyebrow" color={c.muted}>{title}</T>
      {action ? (
        <Pressable hitSlop={8} onPress={onAction}>
          <T v="bodyStrong" color={c.primary} style={{ fontSize: 13 }}>{action}</T>
        </Pressable>
      ) : null}
    </View>
  );
};

/** Architectural dark hero panel (the "Today's sales" card). */
export const HeroCard = ({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) => {
  const c = useColors();
  return <View style={[s.hero, { backgroundColor: c.hero, borderWidth: 1, borderColor: c.heroLine }, style]}>{children}</View>;
};

export const Stat = ({ label, value, tone, sub }: { label: string; value: string; tone?: 'danger' | 'good'; sub?: string }) => {
  const c = useColors();
  const dotColor = tone === 'danger' ? c.danger : tone === 'good' ? c.primary : c.sage;
  return (
    <View style={[s.stat, { backgroundColor: c.bg, borderWidth: 1, borderColor: c.line }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: dotColor }} />
        <T v="eyebrow" style={{ flex: 1 }}>{label}</T>
      </View>
      <T v="h1" style={{ fontVariant: ['tabular-nums'], marginTop: 6, fontSize: 18 }} color={tone === 'danger' ? c.danger : tone === 'good' ? c.primary : c.text}>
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
export const IconButton = ({ name, onPress, badge, label }: { name: IconName; onPress: () => void; badge?: boolean; label?: string }) => {
  const c = useColors();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label ?? name.replace(/-/g, ' ')}
      style={({ pressed }) => [s.iconBtn, { backgroundColor: c.card, borderWidth: 1, borderColor: c.line }, pressed && { backgroundColor: c.sunken }]}
    >
      <View accessible={false} importantForAccessibility="no-hide-descendants">
        <Icon name={name} size={19} color={c.text} />
      </View>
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
      <T v="caption" color={c.text} style={{ fontFamily: F.semibold, textAlign: 'center', fontSize: 11.5, lineHeight: 15 }}>{label}</T>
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

export function Field({ label, error, secureTextEntry, valid, ...p }: TextInputProps & { label: string; error?: string; valid?: boolean }) {
  const [focus, setFocus] = useState(false);
  const [hidden, setHidden] = useState(!!secureTextEntry);
  const c = useColors();
  const wrapRef = useRef<ViewRef>(null);
  const scrollToFocus = useContext(ScrollFocusContext);
  return (
    <View ref={wrapRef} collapsable={false} style={{ gap: 6 }}>
      <T v="eyebrow" color={c.muted}>{label}</T>
      <View
        style={[
          s.input,
          { backgroundColor: c.sunken, borderColor: c.line, flexDirection: 'row', alignItems: 'center', paddingVertical: 0 },
          focus && { borderColor: c.primary, backgroundColor: c.card },
          error && { borderColor: c.danger },
        ]}
      >
        <TextInput
          placeholderTextColor={c.faint}
          {...p}
          secureTextEntry={secureTextEntry ? hidden : false}
          onFocus={(e) => {
            setFocus(true);
            scrollToFocus?.(wrapRef.current);
            p.onFocus?.(e);
          }}
          onBlur={(e) => (setFocus(false), p.onBlur?.(e))}
          style={[{ flex: 1, paddingVertical: 14, fontSize: 15, fontFamily: F.medium, color: c.text }, p.style]}
        />
        {secureTextEntry ? (
          <Pressable hitSlop={8} onPress={() => setHidden((v) => !v)} accessibilityLabel={hidden ? 'Show password' : 'Hide password'}>
            <Icon name={hidden ? 'eye' : 'eye-off'} size={18} color={c.muted} />
          </Pressable>
        ) : valid ? (
          <Icon name="check-circle" size={18} color={c.primary} />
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

/** Searchable draggable bottom-sheet picker — compact, scrollable, and never takes over the whole screen. */
export function Select({ label, value, options, onChange, placeholder = 'Select…', error }: { label: string; value?: string | null; options: Option[]; onChange: (v: string) => void; placeholder?: string; error?: string }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const c = useColors();
  const insets = useSafeAreaInsets();
  const cur = options.find((o) => o.value === value);
  const kbPad = useKeyboardPadding();
  const { width } = useWindowDimensions();
  const isTablet = width >= 768;
  const norm = (v: string) => v.toLowerCase().replace(/[_·-]+/g, ' ');
  const tokens = norm(q).trim().split(/\s+/).filter(Boolean);
  const filtered = tokens.length === 0
    ? options
    : options.filter((o) => {
        const hay = `${o.label} ${o.sub ?? ''}`.toLowerCase();
        const hayNorm = norm(hay);
        return tokens.every((tok) => hay.includes(tok) || hayNorm.includes(tok));
      });
  const dragY = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(0)).current;

  const close = () => {
    Animated.parallel([
      Animated.timing(fade, { toValue: 0, duration: 160, useNativeDriver: true }),
      Animated.timing(dragY, { toValue: 360, duration: 180, useNativeDriver: true }),
    ]).start(() => {
      setOpen(false);
      setQ('');
      dragY.setValue(0);
    });
  };

  useEffect(() => {
    if (!open) return;
    dragY.setValue(240);
    fade.setValue(0);
    Animated.parallel([
      Animated.timing(fade, { toValue: 1, duration: 200, useNativeDriver: true }),
      Animated.spring(dragY, { toValue: 0, damping: 24, stiffness: 260, useNativeDriver: true }),
    ]).start();
  }, [open, dragY, fade]);

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderMove: (_, g) => {
        if (g.dy > 0) dragY.setValue(g.dy);
      },
      onPanResponderRelease: (_, g) => {
        if (g.dy > 90 || g.vy > 0.8) {
          close();
        } else {
          Animated.spring(dragY, { toValue: 0, damping: 22, stiffness: 260, useNativeDriver: true }).start();
        }
      },
    }),
  ).current;

  return (
    <View style={{ gap: 6 }}>
      <T v="eyebrow" color={c.muted}>{label}</T>
      <Pressable onPress={() => setOpen(true)} style={[s.input, s.selectBox, { backgroundColor: c.sunken, borderColor: c.line }, error && { borderColor: c.danger }]}>
        <View style={{ flex: 1 }}>
          <T v="body" color={cur ? c.text : c.faint}>{cur ? cur.label : placeholder}</T>
          {cur?.sub ? <T v="caption">{cur.sub}</T> : null}
        </View>
        <Icon name="chevron-down" size={18} color={c.muted} />
      </Pressable>
      {error ? <ErrorText>{error}</ErrorText> : null}
      <Modal visible={open} transparent animationType="none" statusBarTranslucent onRequestClose={close}>
        <InCard.Provider value={false}>
          <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, justifyContent: 'flex-end', paddingBottom: Platform.OS === 'android' ? kbPad : 0 }}>
            <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(14, 20, 18, 0.45)', opacity: fade }]}>
              <Pressable style={{ flex: 1 }} onPress={close} />
            </Animated.View>
            <Animated.View
              style={{
                backgroundColor: c.card,
                borderTopLeftRadius: 18,
                borderTopRightRadius: 18,
                borderTopWidth: 1,
                borderColor: c.line,
                maxHeight: kbPad > 0 ? '92%' : '72%',
                paddingBottom: Math.max(insets.bottom, 14),
                ...(isTablet ? { width: '100%', maxWidth: 600, alignSelf: 'center' as const } : null),
                transform: [{ translateY: dragY }],
              }}
            >
              <View {...pan.panHandlers} style={{ paddingHorizontal: 18, paddingTop: 10, paddingBottom: 12, gap: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.line }}>
                <View style={[s.grabber, { backgroundColor: c.line }]} />
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <T v="h2" style={{ flex: 1 }}>{label}</T>
                  <IconButton name="x" onPress={close} />
                </View>
                {options.length > 3 ? (
                  <View style={[s.input, s.selectBox, { backgroundColor: c.sunken, borderColor: c.line, paddingVertical: 10 }]}>
                    <Icon name="search" size={16} color={c.muted} />
                    <TextInput placeholder="Search…" placeholderTextColor={c.faint} value={q} onChangeText={setQ} style={{ flex: 1, fontFamily: F.medium, fontSize: 15, color: c.text, paddingVertical: 0 }} />
                    {q ? (
                      <Pressable hitSlop={8} onPress={() => setQ('')} accessibilityLabel="Clear search">
                        <Icon name="x" size={16} color={c.muted} />
                      </Pressable>
                    ) : null}
                  </View>
                ) : null}
              </View>
              <FlatList
                data={filtered}
                keyExtractor={(o) => o.value}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator
                bounces
                style={{ flexGrow: 0 }}
                renderItem={({ item }) => (
                  <Row
                    left={item.label}
                    sub={item.sub}
                    trailing={item.value === value ? <Icon name="check-circle" size={19} color={c.primary} /> : undefined}
                    onPress={() => {
                      onChange(item.value);
                      close();
                    }}
                  />
                )}
                ListEmptyComponent={<T v="caption" style={{ padding: 20, textAlign: 'center' }}>{q.trim() ? `No matches for "${q.trim()}".` : 'Nothing to choose from yet.'}</T>}
              />
            </Animated.View>
          </KeyboardAvoidingView>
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

/** Architectural dark KPI band with hairline vertical dividers (adapted from editorial StatBand). */
export function StatBand({ items }: { items: { label: string; value: string | number; accent?: boolean }[] }) {
  const c = useColors();
  return (
    <View style={{ flexDirection: 'row', backgroundColor: c.hero, borderRadius: R.card, borderWidth: 1, borderColor: c.heroLine, paddingVertical: 14, paddingHorizontal: 4 }}>
      {items.map((it, i) => (
        <View
          key={it.label}
          style={[
            { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, gap: 4 },
            i > 0 && { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: c.heroLine },
          ]}
        >
          <T v="h1" color={it.accent ? c.copper : c.white} adjustsFontSizeToFit minimumFontScale={0.75} numberOfLines={1} style={{ fontVariant: ['tabular-nums'], fontSize: 16, textAlign: 'center' }}>
            {String(it.value)}
          </T>
          <T v="eyebrow" color={c.heroMuted} style={{ fontSize: 9.5, letterSpacing: 0.4, textAlign: 'center' }}>
            {it.label}
          </T>
        </View>
      ))}
    </View>
  );
}

/** Compact inline search bar with clear button. */
export function SearchField({ value, onChangeText, placeholder = 'Search…' }: { value: string; onChangeText: (v: string) => void; placeholder?: string }) {
  const c = useColors();
  return (
    <View style={[s.input, s.selectBox, { backgroundColor: c.card, borderColor: c.line, paddingVertical: 10 }]}>
      <Icon name="search" size={16} color={c.muted} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={c.faint}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        style={{ flex: 1, fontFamily: F.medium, fontSize: 15, color: c.text, paddingVertical: 0 }}
      />
      {value ? (
        <Pressable hitSlop={8} onPress={() => onChangeText('')}>
          <Icon name="x" size={16} color={c.muted} />
        </Pressable>
      ) : null}
    </View>
  );
}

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
  scroll: { padding: 16, gap: 14, paddingBottom: 112 },
  pageHeader: { flexDirection: 'row', alignItems: 'flex-end', paddingHorizontal: 20, paddingBottom: 8, backgroundColor: C.bg },
  banner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 7, marginHorizontal: 16, borderRadius: R.pill, marginBottom: 4 },
  card: { backgroundColor: C.card, borderRadius: R.card, padding: 16, gap: 10 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 },
  hero: { backgroundColor: C.hero, borderRadius: 16, padding: 18, gap: 14 },
  stat: { backgroundColor: C.sunken, borderRadius: R.tile, padding: 12, minWidth: '46%', flexGrow: 1, flexBasis: '46%' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 16, backgroundColor: C.card },
  rowInCard: { paddingHorizontal: 0, borderRadius: 0, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  rowIcon: { width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 7, height: 7, borderRadius: 3.5 },
  btn: { borderRadius: R.control, paddingVertical: 14, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  iconBtn: { width: 42, height: 42, borderRadius: 10, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  iconBadge: { position: 'absolute', top: 9, right: 10, width: 7, height: 7, borderRadius: 3.5, backgroundColor: C.mint, borderWidth: 1.5, borderColor: C.card },
  tile: { width: '23%', alignItems: 'center', gap: 7 },
  tileIcon: { width: 54, height: 54, borderRadius: 12, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  pill: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: R.pill },
  input: { backgroundColor: C.sunken, borderWidth: 1, borderColor: C.line, borderRadius: R.control, paddingHorizontal: 14, paddingVertical: 14, fontSize: 15, fontFamily: F.medium, color: C.text },
  selectBox: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: C.line },
  chip: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 9, borderRadius: R.control, backgroundColor: C.card, borderWidth: 1, borderColor: C.line },
  chipOn: { backgroundColor: C.hero, borderColor: C.hero },
  chipCount: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: C.primarySoft },
  switch: { width: 46, height: 26, borderRadius: 13, backgroundColor: C.line, padding: 3, justifyContent: 'center' },
  knob: { width: 20, height: 20, borderRadius: 10, backgroundColor: '#fff' },
  ticket: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.hero, borderRadius: 14, padding: 10, paddingLeft: 16 },
  ticketBtn: { backgroundColor: C.mint, borderRadius: 10, paddingVertical: 13, paddingHorizontal: 18, minWidth: 92, alignItems: 'center' },
  stepper: { flexDirection: 'row', alignItems: 'center', backgroundColor: C.sunken, borderRadius: R.control, padding: 4 },
  stepBtn: { width: 30, height: 30, borderRadius: 8, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  error: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.dangerSoft, borderRadius: 10, padding: 10 },
});
