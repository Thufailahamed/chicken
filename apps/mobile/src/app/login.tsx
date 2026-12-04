import { useState } from 'react';
import { router } from 'expo-router';
import { KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FlockoraMark } from '../components/FlockoraLogo';
import { useColors, useIsDark } from '../components/theme';
import { Button, ErrorText, Field, T } from '../components/ui';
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
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, padding: 24, justifyContent: 'center', gap: 14 }}>
        <View style={s.logo}>
          <FlockoraMark size={72} variant={dark ? 'dark' : 'light'} />
        </View>
        <T v="title" style={{ fontSize: 36, lineHeight: 42 }}>{t('login.title')}</T>
        <T v="body" color={c.muted} style={{ marginBottom: 18 }}>{t('login.subtitle')}</T>
        <Field label={t('login.email')} autoCapitalize="none" keyboardType="email-address" autoComplete="email" value={email} onChangeText={setEmail} placeholder="you@farm.lk" />
        <Field label={t('login.password')} secureTextEntry autoComplete="password" value={password} onChangeText={setPassword} placeholder="••••••••" />
        {error ? <ErrorText>{error}</ErrorText> : null}
        <Button
          title={t('login.signIn')}
          busy={busy}
          onPress={async () => {
            setBusy(true);
            setError(null);
            try {
              await signIn(email.trim(), password);
            } catch (e) {
              setError(e instanceof TypeError ? 'No connection. The first sign-in needs internet.' : (e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        />
        <Button kind="secondary" title="Forgot password?" onPress={() => router.push('/forgot-password')} />
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  logo: { marginBottom: 6 },
});
