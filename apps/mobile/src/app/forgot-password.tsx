import { useState } from 'react';
import { Stack, router } from 'expo-router';
import { Alert } from 'react-native';
import { Button, Card, ErrorText, Field, Muted, Screen } from '../components/ui';
import { API_URL } from '../lib/config';

export default function ForgotPassword() {
  const [step, setStep] = useState<'request' | 'reset'>('request');
  const [email, setEmail] = useState('');
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const requestCode = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`${API_URL}/v1/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      });
      const j = await r.json();
      if (!j.ok) throw new Error(j.error?.message ?? 'Request failed');
      setInfo(
        j.result?.delivery === 'sms'
          ? 'A reset code was sent to your registered phone via SMS.'
          : 'If your account exists, ask your admin or check your configured SMS gateway for the reset code.',
      );
      setStep('reset');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const submitReset = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`${API_URL}/v1/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: token.trim(), newPassword }),
      });
      const j = await r.json();
      if (!j.ok) throw new Error(j.error?.message ?? 'Reset failed');
      Alert.alert('Password updated', 'Please sign in with your new password.', [{ text: 'OK', onPress: () => router.replace('/login') }]);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Password recovery' }} />
      {step === 'request' ? (
        <Card title="Request reset code">
          <Muted>Enter your account email. If an SMS gateway is configured and your phone is on file, a 15-minute reset code is sent.</Muted>
          <Field label="Email" autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail} placeholder="you@farm.lk" />
          {error ? <ErrorText>{error}</ErrorText> : null}
          <Button title="Send reset code" busy={busy} onPress={() => void requestCode()} />
          <Button kind="secondary" title="I already have a reset code" onPress={() => setStep('reset')} />
        </Card>
      ) : (
        <Card title="Set new password">
          {info ? <Muted>{info}</Muted> : null}
          <Field label="Reset code" autoCapitalize="none" value={token} onChangeText={setToken} placeholder="Paste reset code" />
          <Field label="New password (min 10 chars)" secureTextEntry value={newPassword} onChangeText={setNewPassword} />
          {error ? <ErrorText>{error}</ErrorText> : null}
          <Button title="Reset password" busy={busy} onPress={() => void submitReset()} />
          <Button kind="secondary" title="Back" onPress={() => setStep('request')} />
        </Card>
      )}
    </Screen>
  );
}
