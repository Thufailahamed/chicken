import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import * as SQLite from 'expo-sqlite';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FarmScene, type Callout } from '../components/FarmScene';
import { useColors } from '../components/theme';
import { Button, Icon, T } from '../components/ui';

const prefsDb = SQLite.openDatabaseSync('farm-cache.db');
prefsDb.execSync(`CREATE TABLE IF NOT EXISTS prefs (k TEXT PRIMARY KEY, v TEXT NOT NULL)`);

export function hasSeenWelcome(): boolean {
  try {
    return prefsDb.getFirstSync<{ v: string }>('SELECT v FROM prefs WHERE k = ?', 'welcomed')?.v === '1';
  } catch {
    return false;
  }
}

function markWelcomed() {
  try {
    prefsDb.runSync('INSERT INTO prefs (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v', 'welcomed', '1');
  } catch {
    // ignore
  }
}

const SLIDES: { title: string; body: string; callouts: Callout[] }[] = [
  {
    title: 'Every Batch,\nEvery Cage',
    body: 'Follow chicks from purchase to housing, feed, mortality and processing yield.',
    callouts: [
      { text: 'Batches', x: 62, y: 44, end: 284 },
      { text: 'Feed', x: 190, y: 108, end: 304 },
      { text: 'Mortality', x: 328, y: 62, end: 262 },
    ],
  },
  {
    title: 'Farm And Home\nMoney, Separated',
    body: 'Sales, vendor bills, cheques, barter and household costs, all in LKR.',
    callouts: [
      { text: 'Sales', x: 62, y: 44, end: 284 },
      { text: 'Cheques', x: 190, y: 108, end: 304 },
      { text: 'Expenses', x: 328, y: 62, end: 262 },
    ],
  },
  {
    title: 'Works Anywhere\nOn The Farm',
    body: 'Record without internet. Entries are saved on your phone and sync when signal returns.',
    callouts: [
      { text: 'Offline', x: 62, y: 44, end: 284 },
      { text: 'Auto sync', x: 190, y: 108, end: 304 },
      { text: 'සිංහල', x: 328, y: 62, end: 262 },
    ],
  },
];

export default function Welcome() {
  const [step, setStep] = useState(0);
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const slide = SLIDES[step]!;
  const isLast = step === SLIDES.length - 1;
  const anim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    anim.setValue(0);
    Animated.timing(anim, { toValue: 1, duration: 220, useNativeDriver: true }).start();
  }, [step, anim]);

  const finish = () => {
    markWelcomed();
    router.replace('/login');
  };

  const sceneHeight = Math.min(width * 1.18, height * 0.56);

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
      <Animated.View style={{ opacity: anim }}>
        <FarmScene width={width} height={sceneHeight} callouts={slide.callouts} />
      </Animated.View>
      <View style={[s.topBar, { top: insets.top + 6 }]}>
        <Pressable hitSlop={14} onPress={finish} accessibilityRole="button">
          <T v="bodyStrong" color={c.muted}>Skip</T>
        </Pressable>
      </View>

      <Animated.View style={[s.copy, { opacity: anim, transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] }]}>
        <T v="display" adjustsFontSizeToFit numberOfLines={2} style={{ textAlign: 'center' }}>{slide.title}</T>
        <T v="body" color={c.muted} style={{ textAlign: 'center', fontSize: 16, maxWidth: 330 }}>{slide.body}</T>
      </Animated.View>

      <View style={[s.footer, { paddingBottom: Math.max(insets.bottom, 16) }]}>
        <View style={s.dots}>
          {SLIDES.map((x, i) => (
            <View key={x.title} style={[s.dot, { backgroundColor: i === step ? c.text : c.sunken }]} />
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {step > 0 ? <BackButton onPress={() => setStep((n) => n - 1)} /> : null}
          <View style={{ flex: 1 }}>
            <Button title={isLast ? 'Get started' : 'Continue'} onPress={() => (isLast ? finish() : setStep((n) => n + 1))} />
          </View>
        </View>
      </View>
    </View>
  );
}

function BackButton({ onPress }: { onPress: () => void }) {
  const c = useColors();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel="Back" style={({ pressed }) => [s.back, { backgroundColor: c.sunken }, pressed && { opacity: 0.7 }]}>
      <Icon name="chevron-left" size={22} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  topBar: { position: 'absolute', right: 24 },
  copy: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, gap: 12 },
  footer: { paddingHorizontal: 16, gap: 22 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 7 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  back: { width: 58, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
});
