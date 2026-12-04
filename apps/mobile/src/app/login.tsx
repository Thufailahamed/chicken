import { useState } from 'react';
import { router } from 'expo-router';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FlockoraLockup } from '../components/FlockoraLogo';
import { useColors, useIsDark } from '../components/theme';
import { Button, Card, ErrorText, F, Field, Icon, T } from '../components/ui';
import { useAuth } from '../lib/auth';
import { useT } from '../lib/i18n';

export default function Login() {
  const signIn = useAuth((s) => s.signIn);
  const t = useT();
  const c = useColors();
  const dark = useIsDark();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await signIn(email.trim(), password);
    } catch (e) {
      setError(e instanceof TypeError ? 'No connection. The first sign-in needs internet.' : (e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={s.scroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={s.brandHeader}>
            <FlockoraLockup size={68} variant={dark ? 'dark' : 'light'} />
          </View>

          <Card style={{ padding: 20, gap: 14 }}>
            <View style={{ gap: 2 }}>
              <T v="h1" color={c.text}>Sign in to your farm</T>
              <T v="caption" color={c.muted}>Access flocks, inventory, POS sales & ledger</T>
            </View>

            <Field
              label={t('login.email')}
              autoCapitalize="none"
              keyboardType="email-address"
              autoComplete="email"
              value={email}
              onChangeText={setEmail}
              placeholder="owner@farm.lk"
            />
            <Field
              label={t('login.password')}
              secureTextEntry
              autoComplete="password"
              value={password}
              onChangeText={setPassword}
              placeholder="••••••••"
            />

            <View style={{ alignItems: 'flex-end' }}>
              <Pressable hitSlop={8} onPress={() => router.push('/forgot-password')}>
                <T v="bodyStrong" color={c.primary} style={{ fontSize: 13 }}>Forgot password?</T>
              </Pressable>
            </View>

            {error ? <ErrorText>{error}</ErrorText> : null}
            <Button title={t('login.signIn')} busy={busy} onPress={() => void submit()} />
          </Card>

          <View style={s.footer}>
            <View style={[s.offlineNote, { backgroundColor: c.sunken }]}>
              <Icon name="shield" size={14} color={c.sage} />
              <T v="caption" color={c.muted}>Encrypted session · Offline-ready after sign-in</T>
            </View>
            <Pressable hitSlop={8} onPress={() => router.push('/welcome')}>
              <T v="caption" color={c.primary} style={{ fontFamily: F.semibold }}>About Flockora</T>
            </Pressable>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  scroll: { flexGrow: 1, padding: 20, justifyContent: 'center', gap: 22 },
  brandHeader: { paddingHorizontal: 4 },
  footer: { alignItems: 'center', gap: 12, marginTop: 4 },
  offlineNote: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999 },
});
