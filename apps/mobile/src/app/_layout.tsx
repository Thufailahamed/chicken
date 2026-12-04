import '../lib/polyfills';
import { useEffect } from 'react';
import { Stack, router, useSegments } from 'expo-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { StyleSheet, View } from 'react-native';
import { useAuth, setOnSignOut } from '../lib/auth';
import { clearQueryCache, queryClient } from '../lib/queries';
import { setOnApplied, startSyncLoop } from '../lib/outbox';
import { syncExpoPushToken, unregisterStoredPushToken } from '../lib/push';
import { useFonts, PlusJakartaSans_400Regular, PlusJakartaSans_500Medium, PlusJakartaSans_600SemiBold, PlusJakartaSans_700Bold, PlusJakartaSans_800ExtraBold } from '@expo-google-fonts/plus-jakarta-sans';
import { FlockoraMark } from '../components/FlockoraLogo';
import { useColors, useIsDark } from '../components/theme';
import { F, Loading, T } from '../components/ui';
import { hasSeenWelcome } from './welcome';

export default function RootLayout() {
  const { ready, session, load } = useAuth();
  const segments = useSegments();
  const c = useColors();
  const dark = useIsDark();
  const [fontsLoaded] = useFonts({ PlusJakartaSans_400Regular, PlusJakartaSans_500Medium, PlusJakartaSans_600SemiBold, PlusJakartaSans_700Bold, PlusJakartaSans_800ExtraBold });

  useEffect(() => {
    void load();
    setOnApplied(() => void queryClient.invalidateQueries());
    setOnSignOut(() => {
      clearQueryCache();
      void unregisterStoredPushToken();
    });
    return startSyncLoop();
  }, [load]);

  useEffect(() => {
    if (!ready) return;
    const inAuth = segments[0] === 'login' || segments[0] === 'forgot-password' || segments[0] === 'welcome';
    if (!session && !inAuth) router.replace(hasSeenWelcome() ? '/login' : '/welcome');
    if (session && inAuth) router.replace('/');
    if (session) void syncExpoPushToken();
  }, [ready, session, segments]);

  // Keep the root navigator mounted on the first render so expo-router's ROUTE_NAMES_CHANGED action is always handled.
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <StatusBar style={dark ? 'light' : 'dark'} />
        <Stack
          screenOptions={{
            headerBackTitle: 'Back',
            headerTransparent: false,
            headerStyle: { backgroundColor: c.bg },
            headerShadowVisible: false,
            headerTintColor: c.text,
            headerTitleStyle: { fontFamily: F.bold, fontSize: 17 },
            contentStyle: { backgroundColor: c.bg },
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="welcome" options={{ headerShown: false }} />
          <Stack.Screen name="login" options={{ headerShown: false }} />
        </Stack>
        {/* keep the navigator mounted so the initial deep link is not lost; cover it until fonts & auth are ready */}
        {!fontsLoaded || !ready ? (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: c.bg, justifyContent: 'center', alignItems: 'center', gap: 14 }]}>
            <FlockoraMark size={84} variant={dark ? 'dark' : 'light'} />
            <View style={{ alignItems: 'center', gap: 4 }}>
              <T v="title" color={c.text}>Flockora</T>
              <T v="caption" color={c.muted}>Your poultry farm. Under control.</T>
            </View>
            <Loading />
          </View>
        ) : null}
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
