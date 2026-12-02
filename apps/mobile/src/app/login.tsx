import { useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, C, ErrorText, Field, Icon, T } from '../components/ui';
import { useAuth } from '../lib/auth';

export default function Login() {
  const signIn = useAuth((s) => s.signIn);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1, padding: 24, justifyContent: 'center', gap: 14 }}>
        <View style={s.logo}>
          <Icon name="feather" size={34} color={C.white} />
        </View>
        <T v="title" style={{ fontSize: 36, lineHeight: 42 }}>Farm Manager</T>
        <T v="body" color={C.muted} style={{ marginBottom: 18 }}>Farm, flock and money — in one place.</T>
        <Field label="Email" autoCapitalize="none" keyboardType="email-address" autoComplete="email" value={email} onChangeText={setEmail} placeholder="you@farm.lk" />
        <Field label="Password" secureTextEntry autoComplete="password" value={password} onChangeText={setPassword} placeholder="••••••••" />
        {error ? <ErrorText>{error}</ErrorText> : null}
        <Button
          title="Sign in"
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
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  logo: { width: 72, height: 72, borderRadius: 22, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
});
