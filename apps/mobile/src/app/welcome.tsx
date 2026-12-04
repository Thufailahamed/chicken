import { useEffect, useRef, useState } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import * as SQLite from 'expo-sqlite';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FlockoraMark } from '../components/FlockoraLogo';
import { useColors, useIsDark } from '../components/theme';
import { Button, F, Icon, T, type IconName } from '../components/ui';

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

const SLIDES: { icon: IconName; eyebrow: string; title: string; body: string; highlights: string[] }[] = [
  {
    icon: 'feather',
    eyebrow: 'FLOCK & CAGES',
    title: 'Every batch and cage tracked',
    body: 'Follow chicks from purchase to housing, cage transfers, feed, mortality, and processing yield.',
    highlights: ['Multi-cage batch allocation', 'FIFO & weighted-average costing', 'Daily pricing & yield rules'],
  },
  {
    icon: 'book-open',
    eyebrow: 'DOUBLE-ENTRY LEDGER',
    title: 'Farm & home finances separated',
    body: 'Record POS sales, vendor bills, cheques, barter, and household expenses in LKR with zero guesswork.',
    highlights: ['Buyer & vendor statements (PDF)', 'Cheque clearing & bounce tracking', '21 financial & farm reports'],
  },
  {
    icon: 'wifi-off',
    eyebrow: 'OFFLINE-FIRST',
    title: 'Works anywhere on the farm',
    body: 'Log daily operations without internet. Flockora saves locally and syncs safely when signal returns.',
    highlights: ['Local SQLite outbox & read cache', 'Idempotent sync — no duplicates', 'English & සිංහල support'],
  },
];

export default function Welcome() {
  const [step, setStep] = useState(0);
  const c = useColors();
  const dark = useIsDark();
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

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
      <View style={s.topBar}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <FlockoraMark size={34} variant={dark ? 'dark' : 'light'} />
          <T v="h2" color={c.text}>Flockora</T>
        </View>
        <Pressable hitSlop={10} onPress={finish}>
          <T v="bodyStrong" color={c.muted} style={{ fontSize: 14 }}>Skip</T>
        </Pressable>
      </View>

      <Animated.View
        style={[
          s.center,
          {
            opacity: anim,
            transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }],
          },
        ]}
      >
        <View style={[s.heroIcon, { backgroundColor: c.hero }]}>
          <Icon name={slide.icon} size={34} color={c.copper} />
        </View>
        <T v="caption" color={c.copper} style={{ fontFamily: F.bold, letterSpacing: 1.2 }}>
          {slide.eyebrow}
        </T>
        <T v="title" color={c.text} style={{ textAlign: 'center', fontSize: 28, lineHeight: 34 }}>
          {slide.title}
        </T>
        <T v="body" color={c.muted} style={{ textAlign: 'center', lineHeight: 22, maxWidth: 340 }}>
          {slide.body}
        </T>

        <View style={[s.listCard, { backgroundColor: c.card, borderColor: c.line }]}>
          {slide.highlights.map((h) => (
            <View key={h} style={s.highlightRow}>
              <Icon name="check-circle" size={16} color={c.primary} />
              <T v="bodyStrong" color={c.text} style={{ fontSize: 14, flex: 1 }}>{h}</T>
            </View>
          ))}
        </View>
      </Animated.View>

      <View style={s.footer}>
        <View style={s.dots}>
          {SLIDES.map((_, i) => (
            <View
              key={i}
              style={[
                s.dot,
                { backgroundColor: i === step ? c.primary : c.line, width: i === step ? 24 : 8 },
              ]}
            />
          ))}
        </View>
        <View style={{ flexDirection: 'row', gap: 10 }}>
          {step > 0 ? (
            <View style={{ flex: 1 }}>
              <Button kind="secondary" title="Back" onPress={() => setStep((n) => n - 1)} />
            </View>
          ) : null}
          <View style={{ flex: 2 }}>
            <Button
              title={isLast ? 'Get started' : 'Continue'}
              onPress={() => (isLast ? finish() : setStep((n) => n + 1))}
            />
          </View>
        </View>
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 24, paddingTop: 12 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, gap: 12 },
  heroIcon: { width: 84, height: 84, borderRadius: 26, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  listCard: { width: '100%', borderRadius: 18, borderWidth: 1, padding: 16, gap: 12, marginTop: 12 },
  highlightRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  footer: { paddingHorizontal: 24, paddingBottom: 24, gap: 18 },
  dots: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8 },
  dot: { height: 8, borderRadius: 4 },
});
