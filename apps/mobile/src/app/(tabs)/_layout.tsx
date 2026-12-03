import { Tabs, router } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { BottomTabBarProps } from 'expo-router/build/layouts/Tabs';
import { C, F, Icon, T, type IconName } from '../../components/ui';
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
  return (
    <View style={[s.bar, { paddingBottom: Math.max(insets.bottom, 12) }]}>
      {state.routes
        .filter((r) => TABS[r.name])
        .map((route) => {
          const def = TABS[route.name]!;
          const label = t(def.labelKey);
          const focused = state.routes[state.index]?.key === route.key;
          if (route.name === 'sell')
            return (
              <Pressable key={route.key} onPress={() => router.push('/forms/sale')} style={({ pressed }) => [s.sell, pressed && { transform: [{ scale: 0.96 }] }]} accessibilityRole="button" accessibilityLabel="New sale">
                <Icon name={def.icon} size={18} color={C.mint} />
                <T v="bodyStrong" color={C.white} style={{ fontFamily: F.bold }}>{label}</T>
              </Pressable>
            );
          return (
            <Pressable key={route.key} onPress={() => navigateToTab(route.key)} style={s.item} accessibilityRole="tab" accessibilityState={{ selected: focused }}>
              <Icon name={def.icon} size={22} color={focused ? C.text : C.faint} />
              <T v="caption" color={focused ? C.text : C.faint} style={{ fontFamily: focused ? F.bold : F.medium, fontSize: 11 }}>{label}</T>
            </Pressable>
          );
        })}
    </View>
  );
}

export default function TabsLayout() {
  return (
    <Tabs tabBar={(p) => <TabBar {...p} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: C.bg } }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="farm" />
      <Tabs.Screen name="sell" />
      <Tabs.Screen name="accounts" />
      <Tabs.Screen name="more" />
      <Tabs.Screen name="parties" options={{ href: null }} />
      <Tabs.Screen name="inventory" options={{ href: null }} />
      <Tabs.Screen name="reports" options={{ href: null }} />
    </Tabs>
  );
}

const s = StyleSheet.create({
  bar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', backgroundColor: C.card, paddingTop: 10, paddingHorizontal: 8,
    borderTopLeftRadius: 24, borderTopRightRadius: 24, shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 16, shadowOffset: { width: 0, height: -4 }, elevation: 8,
  },
  item: { alignItems: 'center', gap: 4, minWidth: 56, paddingVertical: 4 },
  sell: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.hero, paddingHorizontal: 20, paddingVertical: 13, borderRadius: 18 },
});
