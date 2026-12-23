import { Tabs, router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { BottomTabBarProps } from 'expo-router/build/layouts/Tabs';
import { F, Icon, T, type IconName } from '../../components/ui';
import { useColors } from '../../components/theme';
import { useT, type I18nKey } from '../../lib/i18n';

const TABS: Record<string, { labelKey: I18nKey; icon: IconName }> = {
  index: { labelKey: 'tab.today', icon: 'home' },
  farm: { labelKey: 'tab.farm', icon: 'box' },
  sell: { labelKey: 'tab.sell', icon: 'shopping-bag' },
  accounts: { labelKey: 'tab.money', icon: 'bar-chart-2' },
  more: { labelKey: 'tab.more', icon: 'grid' },
};

/** Floating tab bar with the primary "Sell" action as a dark pill in the centre. */
function TabBar({ state, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const t = useT();
  const c = useColors();
  return (
    <View style={[s.bar, { backgroundColor: c.card, borderTopColor: c.line, paddingBottom: Math.max(insets.bottom, 12) }]}>
      {state.routes
        .filter((r) => TABS[r.name])
        .map((route) => {
          const def = TABS[route.name]!;
          const label = t(def.labelKey);
          const focused = state.routes[state.index]?.key === route.key;
          if (route.name === 'sell')
            return (
              <Pressable key={route.key} onPress={() => router.push('/forms/sale')} style={({ pressed }) => [s.sell, { backgroundColor: c.hero }, pressed && { transform: [{ scale: 0.96 }] }]} accessibilityRole="button" accessibilityLabel="New sale">
                <Icon name={def.icon} size={17} color={c.copper} />
                <T v="bodyStrong" color={c.white} numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: F.bold, fontSize: 13 }}>{label}</T>
              </Pressable>
            );
          return (
            <Pressable key={route.key} onPress={() => navigateToTab(route.key)} style={s.item} accessibilityRole="tab" accessibilityState={{ selected: focused }}>
              <Icon name={def.icon} size={20} color={focused ? c.primary : c.faint} />
              <T v="caption" color={focused ? c.primary : c.faint} numberOfLines={1} adjustsFontSizeToFit style={{ fontFamily: focused ? F.bold : F.medium, fontSize: 10.5, textAlign: 'center' }}>{label}</T>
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
  bar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 10, paddingHorizontal: 6,
    borderTopWidth: 1,
  },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 3, paddingVertical: 4, paddingHorizontal: 2, minWidth: 0 },
  sell: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 11, paddingVertical: 10, borderRadius: 12, marginHorizontal: 2 },
});
