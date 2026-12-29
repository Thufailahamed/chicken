import { createContext, useContext, useEffect, useRef, useState, type ComponentProps, type ComponentRef, type ReactNode } from 'react';
import {
  ActivityIndicator, Animated, Dimensions, FlatList, Keyboard, KeyboardAvoidingView, Modal, PanResponder, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, useWindowDimensions, View,
  type NativeScrollEvent, type NativeSyntheticEvent, type StyleProp, type TextInputProps, type TextProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather, MaterialCommunityIcons } from '@expo/vector-icons';
import Svg, { Path } from 'react-native-svg';
import { router } from 'expo-router';
import { useSync } from '../lib/outbox';
import { C, F, R, useColors } from './theme';

export { C, F, R } from './theme';
export type IconName = ComponentProps<typeof Feather>['name'];

// ============================================================================ typography
type Variant = 'display' | 'title' | 'h1' | 'h2' | 'body' | 'bodyStrong' | 'label' | 'eyebrow' | 'caption' | 'money';
const VARIANTS: Record<Variant, TextStyle> = {
  display: { fontFamily: F.medium, fontSize: 36, letterSpacing: -1.2, lineHeight: 42 },
  title: { fontFamily: F.medium, fontSize: 28, letterSpacing: -0.8, lineHeight: 34 },
  h1: { fontFamily: F.medium, fontSize: 22, letterSpacing: -0.5 },
  h2: { fontFamily: F.medium, fontSize: 18, letterSpacing: -0.3 },
  body: { fontFamily: F.regular, fontSize: 15, lineHeight: 22 },
  bodyStrong: { fontFamily: F.medium, fontSize: 16, letterSpacing: -0.2 },
  label: { fontFamily: F.medium, fontSize: 13, color: C.muted },
  eyebrow: { fontFamily: F.regular, fontSize: 13, color: C.muted },
  caption: { fontFamily: F.regular, fontSize: 13, color: C.muted },
  money: { fontFamily: F.medium, fontSize: 16, letterSpacing: -0.3, fontVariant: ['tabular-nums'] },
};

export function T({ v = 'body', color, style, ...p }: TextProps & { v?: Variant; color?: string }) {
  const c = useColors();
  const baseColor = v === 'label' || v === 'caption' || v === 'eyebrow' ? c.muted : c.text;
  return <Text {...p} style={[VARIANTS[v], { color: color ?? baseColor }, style]} />;
}

/** Solid counterparts for the outline icon names used across the app. Names not listed (chevrons, plus, check…) stay outline. */
const SOLID: Partial<Record<IconName, ComponentProps<typeof MaterialCommunityIcons>['name']>> = {
  'alert-circle': 'alert-circle', 'alert-triangle': 'alert', 'bar-chart-2': 'chart-bar', bell: 'bell', 'book-open': 'book-open-variant',
  box: 'barn', briefcase: 'briefcase', calendar: 'calendar-month', 'check-circle': 'check-circle', 'check-square': 'checkbox-marked',
  clipboard: 'clipboard-text', 'credit-card': 'credit-card', 'dollar-sign': 'cash', download: 'tray-arrow-down', droplet: 'barley',
  'edit-2': 'pencil', feather: 'feather', 'file-text': 'file-document', grid: 'view-grid', home: 'home-variant', inbox: 'inbox',
  layers: 'layers', 'log-out': 'logout-variant', moon: 'weather-night', package: 'package-variant-closed', paperclip: 'paperclip',
  'pie-chart': 'chart-pie', 'plus-square': 'plus-box', repeat: 'swap-horizontal-bold', scissors: 'content-cut', shield: 'shield-check',
  'shopping-bag': 'shopping', 'shopping-cart': 'cart', sliders: 'tune-variant', sun: 'white-balance-sunny', tag: 'tag', truck: 'truck',
  upload: 'tray-arrow-up', user: 'account', 'user-check': 'account-check', 'user-plus': 'account-plus', users: 'account-group',
};

export const Icon = ({ name, size = 20, color }: { name: IconName; size?: number; color?: string }) => {
  const c = useColors();
  const solid = SOLID[name];
  return solid ? <MaterialCommunityIcons name={solid} size={size + 2} color={color ?? c.text} /> : <Feather name={name} size={size} color={color ?? c.text} />;
};

// ============================================================================ layout
/**
 * Page container. Pass `title` on tab screens (no native header) to get a centred title
 * between optional square icon buttons; stack screens use the native header and omit it.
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

export function Screen({ children, scroll = true, title, left, right }: { children: ReactNode; scroll?: boolean; title?: string; left?: ReactNode; right?: ReactNode }) {
  const c = useColors();
  const opacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(opacity, { toValue: 1, duration: 180, useNativeDriver: true }).start();
  }, [opacity]);
  const header = title ? <PageHeader title={title} left={left} right={right} /> : null;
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

/** Centred page title between two square icon buttons. */
export function PageHeader({ title, left, right }: { title: string; left?: ReactNode; right?: ReactNode }) {
  const insets = useSafeAreaInsets();
  const c = useColors();
  return (
    <View style={[s.pageHeader, { paddingTop: insets.top + 8, backgroundColor: c.bg }]}>
      <View style={s.headerSide}>{left}</View>
      <T v="bodyStrong" numberOfLines={1} style={{ flex: 1, textAlign: 'center', fontSize: 17 }}>{title}</T>
      <View style={[s.headerSide, { alignItems: 'flex-end' }]}>{right}</View>
    </View>
  );
}

function SyncBanner() {
  const { online, pending, failed, syncing } = useSync();
  const c = useColors();
  if (online && !pending && !failed) return null;
  const [tone, fg] = failed ? [c.dangerSoft, c.danger] : online ? [c.accentSoft, c.primary] : [c.warnSoft, c.warn];
  const text = !online ? `Offline · ${pending} saved on this phone` : failed ? `${failed} entries need attention` : `${syncing ? 'Syncing' : 'Waiting to sync'} · ${pending}`;
  return (
    <Pressable onPress={() => router.push('/sync')} style={[s.banner, { backgroundColor: tone }]}>
      <Icon name={!online ? 'wifi-off' : failed ? 'alert-circle' : 'refresh-cw'} size={14} color={fg} />
      <T v="caption" color={fg} style={{ fontFamily: F.semibold }}>{text}</T>
    </Pressable>
  );
}

const InCard = createContext(false);

export function Card({ children, title, count, action, onAction, style, padded = true }: { children?: ReactNode; title?: string; count?: number; action?: string; onAction?: () => void; style?: StyleProp<ViewStyle>; padded?: boolean }) {
  const c = useColors();
  return (
    <View style={[s.card, { backgroundColor: c.card }, !padded && { paddingHorizontal: 0, paddingVertical: 6 }, style]}>
      {title ? <SectionHeader title={title} count={count} action={action} onAction={onAction} inset={!padded} /> : null}
      <InCard.Provider value={padded}>{children}</InCard.Provider>
    </View>
  );
}

export const SectionHeader = ({ title, count, action, onAction, inset }: { title: string; count?: number; action?: string; onAction?: () => void; inset?: boolean }) => {
  const c = useColors();
  return (
    <View style={[s.sectionHeader, inset && { paddingHorizontal: 16, paddingTop: 10 }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 }}>
        <T v="h2" style={{ flexShrink: 1 }}>{title}</T>
        {count ? <View style={[s.chipCount, { backgroundColor: c.accent }]}><T v="caption" color={c.onAccent} style={{ fontFamily: F.semibold, fontSize: 12 }}>{count}</T></View> : null}
      </View>
      {action ? (
        <Pressable hitSlop={12} onPress={onAction} accessibilityRole="button">
          <T v="caption" style={{ fontSize: 14 }}>{action}</T>
        </Pressable>
      ) : null}
    </View>
  );
};

export const Stat = ({ label, value, tone, sub }: { label: string; value: string; tone?: 'danger' | 'good'; sub?: string }) => {
  const c = useColors();
  return (
    <View style={[s.stat, { backgroundColor: c.field }]}>
      <T v="caption">{label}</T>
      <T v="h1" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ fontVariant: ['tabular-nums'], marginTop: 4, fontSize: 20 }} color={tone === 'danger' ? c.danger : tone === 'good' ? c.primary : c.text}>
        {value}
      </T>
      {sub ? <T v="caption" style={{ marginTop: 2, fontSize: 12 }}>{sub}</T> : null}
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
            {dot ? <View style={[s.dot, { backgroundColor: dot === 'warn' ? c.warn : dot === 'danger' ? c.danger : c.accent }]} /> : null}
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

type BtnKind = 'primary' | 'secondary' | 'danger' | 'ghost';
export function Button({ title, onPress, kind = 'primary', busy, disabled, icon, small }: { title: string; onPress: () => void; kind?: BtnKind; busy?: boolean; disabled?: boolean; icon?: IconName; small?: boolean }) {
  const c = useColors();
  const look: Record<BtnKind, [string, string]> = {
    primary: [c.cta, c.onCta],
    danger: [c.danger, c.white],
    secondary: [c.sunken, c.text],
    ghost: ['transparent', c.primary],
  };
  const [bg, fg] = look[kind];
  return (
    <Pressable
      accessibilityRole="button"
      disabled={busy || disabled}
      onPress={onPress}
      style={({ pressed }) => [
        s.btn,
        small && { paddingVertical: 10, paddingHorizontal: 14 },
        { backgroundColor: bg, opacity: disabled ? 0.45 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={fg} />
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {icon ? <Icon name={icon} size={small ? 16 : 18} color={fg} /> : null}
          <T v="bodyStrong" color={fg} style={{ fontSize: small ? 14 : 16 }}>{title}</T>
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
      style={({ pressed }) => [s.iconBtn, { backgroundColor: c.card }, pressed && { backgroundColor: c.sunken }]}
    >
      <View accessible={false} importantForAccessibility="no-hide-descendants">
        <Icon name={name} size={19} color={c.text} />
      </View>
      {badge ? <View style={[s.iconBadge, { backgroundColor: c.accent, borderColor: c.card }]} /> : null}
    </Pressable>
  );
};

/** Rounded icon tile with caption (Scan / Receive / Count style quick actions). */
export const ActionTile = ({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) => {
  const c = useColors();
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [s.tile, pressed && { transform: [{ scale: 0.96 }] }]}>
      <View style={[s.tileIcon, { backgroundColor: c.card }]}>
        <Icon name={icon} size={26} color={c.primary} />
      </View>
      <T v="caption" color={c.text} numberOfLines={2} style={{ textAlign: 'center', lineHeight: 16 }}>{label}</T>
    </Pressable>
  );
};

export const Pill = ({ label, onPress, tone = 'neutral' }: { label: string; onPress?: () => void; tone?: 'neutral' | 'green' | 'warn' | 'danger' }) => {
  const c = useColors();
  const tones = { neutral: [c.sunken, c.text], green: [c.primarySoft, c.primary], warn: [c.warnSoft, c.warn], danger: [c.dangerSoft, c.danger] } as const;
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={[s.pill, { backgroundColor: tones[tone][0] }]}>
      <T v="caption" color={tones[tone][1]} style={{ fontFamily: F.semibold }}>{label}</T>
    </Pressable>
  );
};

export function Field({ label, error, secureTextEntry, valid, ...p }: TextInputProps & { label: string; error?: string; valid?: boolean }) {
  const [focus, setFocus] = useState(false);
  const [hidden, setHidden] = useState(!!secureTextEntry);
  const c = useColors();
  const wrapRef = useRef<ViewRef>(null);
  const scrollToFocus = useContext(ScrollFocusContext);
  const inCard = useContext(InCard);
  return (
    <View ref={wrapRef} collapsable={false} style={{ gap: 6 }}>
      <T v="eyebrow" color={c.muted}>{label}</T>
      <View
        style={[
          s.input,
          { backgroundColor: inCard ? c.field : c.card, borderColor: 'transparent', flexDirection: 'row', alignItems: 'center', paddingVertical: 0 },
          focus && { borderColor: c.accent },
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
          style={[{ flex: 1, paddingVertical: 14, fontSize: 15, fontFamily: F.regular, color: c.text }, p.style]}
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
  const inCard = useContext(InCard);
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
      <Pressable onPress={() => setOpen(true)} style={[s.input, s.selectBox, { backgroundColor: inCard ? c.field : c.card, borderColor: 'transparent' }, error && { borderColor: c.danger }]}>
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
            <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(20, 21, 19, 0.45)', opacity: fade }]}>
              <Pressable style={{ flex: 1 }} onPress={close} />
            </Animated.View>
            <Animated.View
              style={{
                backgroundColor: c.card,
                borderTopLeftRadius: 32,
                borderTopRightRadius: 32,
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
                  <View style={[s.input, s.selectBox, { backgroundColor: c.field, borderColor: 'transparent', paddingVertical: 12 }]}>
                    <Icon name="search" size={16} color={c.muted} />
                    <TextInput placeholder="Search…" placeholderTextColor={c.faint} value={q} onChangeText={setQ} style={{ flex: 1, fontFamily: F.regular, fontSize: 15, color: c.text, paddingVertical: 0 }} />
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
  const inCard = useContext(InCard);
  const chips = options.map((o) => {
    const on = value === o.value;
    return (
      <Pressable key={o.value} onPress={() => onChange(o.value)} style={[s.chip, { backgroundColor: on ? c.cta : inCard ? c.field : c.card }, !scroll && { flexGrow: 1 }]}>
        <T v="bodyStrong" color={on ? c.onCta : c.text} style={{ fontSize: 14, textAlign: 'center' }}>{o.label}</T>
        {o.count !== undefined ? (
          <View style={[s.chipCount, { backgroundColor: on ? c.accent : c.accentSoft }]}>
            <T v="caption" color={on ? c.onAccent : c.primary} style={{ fontFamily: F.semibold, fontSize: 12 }}>{o.count}</T>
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
  const inCard = useContext(InCard);
  return (
    <Pressable onPress={() => onChange(!value)} style={[s.row, { backgroundColor: c.card }, inCard && { paddingHorizontal: 0 }]} accessibilityRole="switch" accessibilityState={{ checked: value }}>
      <View style={{ flex: 1 }}>
        <T v="bodyStrong">{label}</T>
        {sub ? <T v="caption">{sub}</T> : null}
      </View>
      <View style={[s.switch, { backgroundColor: value ? c.accent : c.sunken, alignItems: value ? 'flex-end' : 'flex-start' }]}>
        <View style={s.knob} />
      </View>
    </Pressable>
  );
}

/** Small bar chart. The last bar is the current period and takes the full accent. */
export function BarChart({ values, height = 56 }: { values: number[]; height?: number }) {
  const c = useColors();
  const max = Math.max(1, ...values);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6, height }}>
      {values.map((v, i) => (
        <View
          key={i}
          style={{ flex: 1, height: Math.max(10, Math.round((v / max) * height)), borderRadius: 7, backgroundColor: v <= 0 ? c.sunken : c.accent, opacity: v <= 0 || i === values.length - 1 ? 1 : 0.55 }}
        />
      ))}
    </View>
  );
}

const GAUGE_SEGMENTS = 10;
/** Half-circle gauge built from rounded segments, with content centred under the arc. `ratio` is 0–1. */
export function SegmentGauge({ ratio, width, children, label }: { ratio: number; width: number; children: ReactNode; label: string }) {
  const c = useColors();
  const corner = width * 0.026;
  const gap = width * 0.013;
  const cx = width / 2;
  const outer = width / 2 - corner;
  const inner = (width / 2) * 0.64 + corner;
  const start = Math.PI * 1.03;
  const step = (Math.PI * 1.06) / GAUGE_SEGMENTS;
  const lit = ratio > 0 ? Math.max(1, Math.min(GAUGE_SEGMENTS, Math.round(ratio * GAUGE_SEGMENTS))) : 0;
  const at = (radius: number, angle: number) => `${(cx + radius * Math.cos(angle)).toFixed(2)} ${(cx - radius * Math.sin(angle)).toFixed(2)}`;
  const height = cx + width * 0.05;
  return (
    <View style={{ width, height, alignSelf: 'center' }} accessibilityRole="progressbar" accessibilityLabel={label}>
      <Svg width={width} height={height} style={StyleSheet.absoluteFill}>
        {Array.from({ length: GAUGE_SEGMENTS }, (_, i) => {
          const from = start - i * step;
          const to = from - step;
          const inset = corner + gap / 2;
          const [oi, ii] = [inset / outer, inset / inner];
          const color = i < lit ? c.accent : c.sunken;
          return (
            <Path
              key={i}
              d={`M${at(outer, from - oi)} A${outer} ${outer} 0 0 1 ${at(outer, to + oi)} L${at(inner, to + ii)} L${at(inner, from - ii)} Z`}
              fill={color}
              stroke={color}
              strokeWidth={corner * 2}
              strokeLinejoin="round"
            />
          );
        })}
      </Svg>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'flex-end', paddingHorizontal: width * 0.2 }}>{children}</View>
    </View>
  );
}

/** Five upright capsules showing how full something is. `ratio` is 0–1. */
export function CapsuleMeter({ ratio, tone = 'good' }: { ratio: number; tone?: 'good' | 'danger' }) {
  const c = useColors();
  const lit = ratio > 0 ? Math.max(1, Math.min(5, Math.floor(ratio * 5))) : 0;
  return (
    <View style={{ flexDirection: 'row', gap: 4 }}>
      {[0, 1, 2, 3, 4].map((i) => (
        <View key={i} style={{ width: 9, height: 22, borderRadius: 5, backgroundColor: i < lit ? (tone === 'danger' ? c.danger : c.accent) : c.sunken }} />
      ))}
    </View>
  );
}

/** Headline card: round icon and title on the left, big figure on the right, then a row of small figures. */
export function SummaryCard({ icon, title, sub, value, note, noteTone = 'good', metrics, onPress, children }: {
  icon: IconName; title: string; sub?: string; value: string; note?: string; noteTone?: 'good' | 'danger' | 'muted';
  metrics: { label: string; value: string }[]; onPress?: () => void; children?: ReactNode;
}) {
  const c = useColors();
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined} style={({ pressed }) => [s.card, { backgroundColor: c.card, gap: 16 }, pressed && { transform: [{ scale: 0.985 }] }]}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={[s.summaryIcon, { backgroundColor: c.accentSoft }]}><Icon name={icon} size={22} color={c.primary} /></View>
        <View style={{ flexShrink: 0, gap: 1 }}>
          <T v="bodyStrong">{title}</T>
          {sub ? <T v="caption">{sub}</T> : null}
        </View>
        <View style={{ flex: 1, alignItems: 'flex-end', gap: 1 }}>
          <T v="h1" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6} style={{ fontSize: 24, fontVariant: ['tabular-nums'] }}>{value}</T>
          {note ? <T v="caption" numberOfLines={1} color={noteTone === 'good' ? c.primary : noteTone === 'danger' ? c.danger : c.muted} style={{ fontFamily: F.medium }}>{note}</T> : null}
        </View>
      </View>
      {children}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 18 }}>
        {metrics.map((m) => (
          <View key={m.label} style={{ flexShrink: 1, gap: 2 }}>
            <T v="caption" numberOfLines={1}>{m.label}</T>
            <T v="bodyStrong" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ fontSize: 15, fontVariant: ['tabular-nums'] }}>{m.value}</T>
          </View>
        ))}
        {onPress ? <View style={{ flex: 1, alignItems: 'flex-end' }}><Icon name="chevron-right" size={20} /></View> : null}
      </View>
    </Pressable>
  );
}

export const Avatar = ({ name, size = 44 }: { name: string; size?: number }) => {
  const c = useColors();
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
      <T v="h2" color={c.primary}>{name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</T>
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
      <Pressable onPress={onAction} disabled={busy} style={({ pressed }) => [s.ticketBtn, { backgroundColor: c.accent }, pressed && { opacity: 0.8 }]}>
        {busy ? <ActivityIndicator color={c.onAccent} /> : <T v="bodyStrong" color={c.onAccent}>{action}</T>}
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
    <View style={[s.stepper, { backgroundColor: c.field }]}>
      {btn('minus', value - 1, value <= min)}
      <TextInput
        keyboardType="number-pad"
        value={String(value)}
        onChangeText={(t) => {
          const n = Number(t.replace(/\D/g, '') || 0);
          onChange(max !== undefined ? Math.min(n, max) : n);
        }}
        style={{ minWidth: 34, textAlign: 'center', fontFamily: F.medium, fontSize: 16, color: c.text }}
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

/** White card with up to four headline figures side by side. */
export function StatBand({ items }: { items: { label: string; value: string | number; accent?: boolean }[] }) {
  const c = useColors();
  return (
    <View style={[s.card, { backgroundColor: c.card, flexDirection: 'row', gap: 12 }]}>
      {items.map((it) => (
        <View key={it.label} style={{ flex: 1, gap: 4 }}>
          <T v="caption" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{it.label}</T>
          <T v="h1" color={it.accent ? c.primary : c.text} adjustsFontSizeToFit minimumFontScale={0.6} numberOfLines={1} style={{ fontVariant: ['tabular-nums'] }}>
            {String(it.value)}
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
    <View style={[s.input, s.selectBox, { backgroundColor: c.card, borderColor: 'transparent', paddingVertical: 14 }]}>
      <Icon name="search" size={16} color={c.muted} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={c.faint}
        autoCorrect={false}
        autoCapitalize="none"
        returnKeyType="search"
        style={{ flex: 1, fontFamily: F.regular, fontSize: 15, color: c.text, paddingVertical: 0 }}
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
      <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: c.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={24} color={c.primary} />
      </View>
      <T v="bodyStrong" color={c.text} style={{ textAlign: 'center' }}>{title}</T>
      {body ? <T v="caption" color={c.muted} style={{ textAlign: 'center', maxWidth: 260 }}>{body}</T> : null}
      {actionLabel && onAction ? <Button small kind="secondary" title={actionLabel} onPress={onAction} /> : null}
    </View>
  );
}

const s = StyleSheet.create({
  scroll: { padding: 16, gap: 12, paddingBottom: 112 },
  pageHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 8 },
  headerSide: { minWidth: 50, minHeight: 50 },
  banner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 9, marginHorizontal: 16, borderRadius: R.pill, marginBottom: 4 },
  card: { borderRadius: R.card, padding: 18, gap: 12 },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 2 },
  stat: { borderRadius: R.tile, padding: 14, minWidth: '46%', flexGrow: 1, flexBasis: '46%' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 18 },
  rowInCard: { paddingHorizontal: 0, borderRadius: 0, borderBottomWidth: StyleSheet.hairlineWidth },
  rowIcon: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  summaryIcon: { width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 7, height: 7, borderRadius: 3.5 },
  btn: { borderRadius: R.control, paddingVertical: 17, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  iconBtn: { width: 50, height: 50, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  iconBadge: { position: 'absolute', top: 12, right: 13, width: 10, height: 10, borderRadius: 5, borderWidth: 2 },
  tile: { width: '23%', alignItems: 'center', gap: 8 },
  tileIcon: { width: '100%', height: 72, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  pill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: R.pill },
  input: { borderWidth: 1.5, borderRadius: R.control, paddingHorizontal: 16, paddingVertical: 14 },
  selectBox: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2 },
  chip: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 12, borderRadius: 16 },
  chipCount: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  switch: { width: 50, height: 30, borderRadius: 15, padding: 3, justifyContent: 'center' },
  knob: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#fff' },
  ticket: { flexDirection: 'row', alignItems: 'center', borderRadius: 26, padding: 10, paddingLeft: 18 },
  ticketBtn: { borderRadius: 18, paddingVertical: 14, paddingHorizontal: 18, minWidth: 92, alignItems: 'center' },
  stepper: { flexDirection: 'row', alignItems: 'center', borderRadius: 14, padding: 4 },
  stepBtn: { width: 32, height: 32, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  error: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: 16, padding: 12 },
});
