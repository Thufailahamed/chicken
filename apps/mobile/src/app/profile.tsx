import { useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import { Alert } from 'react-native';
import { Button, Card, ErrorText, Field, Loading, Row, Screen } from '../components/ui';
import { apiFetch, apiPost } from '../lib/api';
import { useApi } from '../lib/queries';

export default function Profile() {
  const q = useApi<{ user: { id: string; email: string; full_name: string; phone: string | null }; organizations: { org_id: string; org_name: string; role_name: string }[] }>('/v1/me');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (q.data?.user) {
      setFullName(q.data.user.full_name ?? '');
      setPhone(q.data.user.phone ?? '');
    }
  }, [q.data]);

  const saveProfile = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await apiFetch('/v1/me', { method: 'PATCH', body: JSON.stringify({ fullName: fullName.trim(), phone: phone.trim() || null }) });
      const j = await r.json();
      if (!j.ok) throw new Error(j.error?.message ?? 'Update failed');
      await q.refetch();
      Alert.alert('Saved', 'Profile updated.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const updatePassword = async () => {
    if (!currentPassword) {
      setError('Enter your current password');
      return;
    }
    if (newPassword.length < 10) {
      setError('New password must be at least 10 characters');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await apiPost('/v1/auth/change-password', { currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      Alert.alert('Password changed', 'Your password has been updated.');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: 'User profile' }} />
      {q.isLoading ? (
        <Loading />
      ) : (
        <>
          <Card title="Account">
            <Row left="Email" right={q.data?.user?.email ?? ''} />
            {(q.data?.organizations ?? []).map((o) => (
              <Row key={o.org_id} left={o.org_name} right={o.role_name} />
            ))}
          </Card>
          <Card title="Details">
            <Field label="Full name" value={fullName} onChangeText={setFullName} />
            <Field label="Phone (for SMS reminders)" keyboardType="phone-pad" value={phone} onChangeText={setPhone} placeholder="+9477..." />
            <Button title="Save profile" busy={busy} onPress={() => void saveProfile()} />
          </Card>
          <Card title="Change password">
            <Field label="Current password" secureTextEntry value={currentPassword} onChangeText={setCurrentPassword} />
            <Field label="New password (min 10 chars)" secureTextEntry value={newPassword} onChangeText={setNewPassword} />
            {error ? <ErrorText>{error}</ErrorText> : null}
            <Button kind="secondary" title="Update password" busy={busy} onPress={() => void updatePassword()} />
          </Card>
        </>
      )}
    </Screen>
  );
}
