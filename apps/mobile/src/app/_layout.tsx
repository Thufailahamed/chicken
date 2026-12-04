import '../lib/polyfills';
import { useEffect, useRef, useState } from 'react';
import { Stack, router, useSegments } from 'expo-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { Animated, Platform, StyleSheet, View } from 'react-native';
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
  const isReady = fontsLoaded && ready;
  const [showSplash, setShowSplash] = useState(true);
  const splashOpacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (!isReady) return;
    Animated.timing(splashOpacity, { toValue: 0, duration: 260, useNativeDriver: true }).start(() => setShowSplash(false));
  }, [isReady, splashOpacity]);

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
            animation: Platform.OS === 'ios' ? 'default' : 'fade_from_bottom',
            animationDuration: 220,
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false, animation: 'fade' }} />
          <Stack.Screen name="welcome" options={{ headerShown: false, animation: 'fade' }} />
          <Stack.Screen name="login" options={{ headerShown: false, animation: 'fade' }} />
          <Stack.Screen name="forms/sale" options={{ animation: 'slide_from_bottom' }} />
        </Stack>
        {/* keep the navigator mounted so the initial deep link is not lost; fade out smoothly once fonts & auth are ready */}
        {showSplash ? (
          <Animated.View style={[StyleSheet.absoluteFill, { opacity: splashOpacity, backgroundColor: c.bg, justifyContent: 'center', alignItems: 'center', gap: 14 }]}>
            <FlockoraMark size={84} variant={dark ? 'dark' : 'light'} />
            <View style={{ alignItems: 'center', gap: 4 }}>
              <T v="title" color={c.text}>Flockora</T>
              <T v="caption" color={c.muted}>Your poultry farm. Under control.</T>
            </View>
            <Loading />
          </Animated.View>
        ) : null}
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
