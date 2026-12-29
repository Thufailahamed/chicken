import { Tabs, router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import type { BottomTabBarProps } from 'expo-router/build/layouts/Tabs';
import { F, Icon, T, type IconName } from '../../components/ui';
import { useColors } from '../../components/theme';
import { useT, type I18nKey } from '../../lib/i18n';

const TABS: Record<string, { labelKey: I18nKey; icon: IconName }> = {
  index: { labelKey: 'tab.today', icon: 'home' },
  farm: { labelKey: 'tab.farm', icon: 'box' },
  sell: { labelKey: 'tab.sell', icon: 'shopping-cart' },
  accounts: { labelKey: 'tab.money', icon: 'credit-card' },
  more: { labelKey: 'tab.more', icon: 'grid' },
};

/** Radius of the page's bottom corners where it meets the charcoal bar. */
const CORNER = 34;

/** Charcoal bar the page appears to sit on: the two corner pieces round off the page above it. "Sell" is the raised green action. */
function TabBar({ state, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const t = useT();
  const c = useColors();
  return (
    <View style={[s.bar, { backgroundColor: c.hero, paddingBottom: Math.max(insets.bottom, 14) }]}>
      <View pointerEvents="none" style={s.corners}>
        <Svg width={CORNER} height={CORNER + 1}>
          <Path d={`M0 0V${CORNER + 1}H${CORNER}V${CORNER}A${CORNER} ${CORNER} 0 0 1 0 0Z`} fill={c.hero} />
        </Svg>
        <Svg width={CORNER} height={CORNER + 1}>
          <Path d={`M${CORNER} 0V${CORNER + 1}H0V${CORNER}A${CORNER} ${CORNER} 0 0 0 ${CORNER} 0Z`} fill={c.hero} />
        </Svg>
      </View>
      {state.routes
        .filter((r) => TABS[r.name])
        .map((route) => {
          const def = TABS[route.name]!;
          const label = t(def.labelKey);
          const focused = state.routes[state.index]?.key === route.key;
          if (route.name === 'sell')
            return (
              <View key={route.key} style={s.item}>
                <Pressable onPress={() => router.push('/forms/sale')} style={({ pressed }) => [s.sell, { backgroundColor: c.accent }, pressed && { transform: [{ scale: 0.94 }] }]} accessibilityRole="button" accessibilityLabel="New sale">
                  <Icon name={def.icon} size={26} color={c.onAccent} />
                </Pressable>
              </View>
            );
          return (
            <Pressable key={route.key} onPress={() => navigateToTab(route.key)} style={s.item} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: focused }}>
              <Icon name={def.icon} size={24} color={focused ? c.accent : c.white} />
              <T v="caption" color={focused ? c.accent : c.heroMuted} numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: F.medium, fontSize: 11 }}>{label}</T>
            </Pressable>
          );
        })}
    </View>
  );
}

export default function TabsLayout() {
  const c = useColors();
  return (
    <Tabs tabBar={(p) => <TabBar {...p} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: c.bg } }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="farm" />
      <Tabs.Screen name="sell" />
      <Tabs.Screen name="accounts" />
      <Tabs.Screen name="more" />
    </Tabs>
  );
}

const s = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', paddingTop: 12, paddingHorizontal: 8 },
  corners: { position: 'absolute', left: 0, right: 0, top: -CORNER, flexDirection: 'row', justifyContent: 'space-between' },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 52, minWidth: 0 },
  sell: { width: 58, height: 58, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
});
