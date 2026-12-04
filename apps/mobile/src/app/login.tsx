import { useState } from 'react';
import { router } from 'expo-router';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FlockoraMark } from '../components/FlockoraLogo';
import { useColors, useIsDark } from '../components/theme';
import { Button, ErrorText, F, Field, Icon, T } from '../components/ui';
import { useAuth } from '../lib/auth';
import { useT } from '../lib/i18n';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function Login() {
  const signIn = useAuth((s) => s.signIn);
  const t = useT();
  const c = useColors();
  const dark = useIsDark();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const emailValid = EMAIL_RE.test(email.trim());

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
          <View style={s.topRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <FlockoraMark size={40} variant={dark ? 'dark' : 'light'} />
              <View>
                <T v="eyebrow" color={c.primary}>{t('login.title')}</T>
                <T v="caption" color={c.muted}>Your poultry farm. Under control.</T>
              </View>
            </View>
          </View>

          <View style={{ gap: 8, marginTop: 8 }}>
            <T v="display" color={c.text} style={{ fontSize: 34, lineHeight: 38, letterSpacing: -1 }}>
              {'Sign in to\nyour farm.'}
            </T>
            <T v="body" color={c.muted}>
              Manage flocks, cages, POS sales and double-entry accounts in LKR.
            </T>
          </View>

          <View style={{ gap: 14 }}>
            <Field
              label={t('login.email')}
              autoCapitalize="none"
              keyboardType="email-address"
              autoComplete="email"
              value={email}
              onChangeText={setEmail}
              valid={emailValid}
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

            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Pressable hitSlop={8} onPress={() => router.push('/welcome')}>
                <T v="caption" color={c.muted} style={{ fontFamily: F.semibold }}>About Flockora</T>
              </Pressable>
              <Pressable hitSlop={8} onPress={() => router.push('/forgot-password')}>
                <T v="bodyStrong" color={c.primary} style={{ fontSize: 13 }}>Forgot password?</T>
              </Pressable>
            </View>

            {error ? <ErrorText>{error}</ErrorText> : null}
            <Button title={t('login.signIn')} busy={busy} disabled={!emailValid || !password} onPress={() => void submit()} />
          </View>

          <View style={[s.footer, { borderTopColor: c.line }]}>
            <Icon name="shield" size={14} color={c.sage} />
            <T v="caption" color={c.muted}>Encrypted session · Offline-ready after first sign-in</T>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  scroll: { flexGrow: 1, paddingHorizontal: 24, paddingVertical: 20, justifyContent: 'center', gap: 24 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingTop: 18, borderTopWidth: StyleSheet.hairlineWidth, marginTop: 8 },
});
