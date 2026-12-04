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
    const inAuth = segments[0] === 'login' || segments[0] === 'forgot-password';
    if (!session && !inAuth) router.replace('/login');
    if (session && inAuth) router.replace('/');
    if (session) void syncExpoPushToken();
  }, [ready, session, segments]);

  // fonts are bundled and load in milliseconds; rendering before they load would lay text out with the fallback font
  if (!fontsLoaded) return null;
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
          <Stack.Screen name="login" options={{ headerShown: false }} />
        </Stack>
        {/* keep the navigator mounted so the initial deep link is not lost; cover it until ready */}
        {!ready ? (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: c.bg, justifyContent: 'center', alignItems: 'center', gap: 12 }]}>
            <FlockoraMark size={80} variant={dark ? 'dark' : 'light'} />
            <T v="h1" color={c.text}>Flockora</T>
            <T v="caption" color={c.muted}>Your poultry farm. Under control.</T>
            <Loading />
          </View>
        ) : null}
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}
