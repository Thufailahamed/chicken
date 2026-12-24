import { useState } from 'react';
import { Stack, useLocalSearchParams } from 'expo-router';
import { Alert, Linking, Platform } from 'react-native';
import { Button, Card, ErrorText, Field, Loading, Muted, Row, Screen } from '../../components/ui';
import { apiPost } from '../../lib/api';
import { lkr } from '../../lib/format';
import { useApi } from '../../lib/queries';

export default function SmsForm() {
  const { partyId, name, phone, balanceCents } = useLocalSearchParams<{ partyId?: string; name?: string; phone?: string; balanceCents?: string }>();
  const bal = Number(balanceCents ?? 0);
  const defaultMsg = `Dear ${name ?? 'Customer'}, your current balance with our farm is ${lkr(bal)}. Thank you.`;
  const [recipient, setRecipient] = useState(phone ?? '');
  const [message, setMessage] = useState(defaultMsg);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const logs = useApi<any[]>(partyId ? `/v1/sms/logs?partyId=${partyId}` : '/v1/sms/logs');

  const openNativeComposer = async () => {
    if (!recipient.trim()) {
      setError('Enter a recipient phone number');
      return;
    }
    if (!message.trim()) {
      setError('Enter a message');
      return;
    }
    setError(null);
    const sep = Platform.OS === 'ios' ? '&' : '?';
    const url = `sms:${encodeURIComponent(recipient.trim())}${sep}body=${encodeURIComponent(message)}`;
    const supported = await Linking.canOpenURL(url).catch(() => false);
    if (!supported) {
      setError('Native SMS composer is not available on this device.');
      return;
    }
    await Linking.openURL(url);
    await apiPost('/v1/sms/send', {
      partyId: partyId || undefined,
      recipient: recipient.trim(),
      message,
      channel: 'native_composer',
      relatedType: partyId ? 'party' : undefined,
      relatedId: partyId || undefined,
    }).catch(() => undefined);
    await logs.refetch();
  };

  const sendViaGateway = async () => {
    if (!recipient.trim()) {
      setError('Enter a recipient phone number');
      return;
    }
    if (!message.trim()) {
      setError('Enter a message');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await apiPost<{ status: string; providerConfigured: boolean; error?: string }>('/v1/sms/send', {
        partyId: partyId || undefined,
        recipient: recipient.trim(),
        message,
        channel: 'webhook',
        relatedType: partyId ? 'party' : undefined,
        relatedId: partyId || undefined,
      });
      if (!res.providerConfigured) {
        Alert.alert('SMS provider not configured', 'Opening your phone’s SMS app instead.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Open SMS app', onPress: () => void openNativeComposer() },
        ]);
      } else if (res.status === 'sent') {
        Alert.alert('Sent', 'SMS dispatched via gateway.');
        await logs.refetch();
      } else {
        setError(res.error ?? 'SMS delivery failed');
        await logs.refetch();
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Stack.Screen options={{ title: 'Send balance SMS' }} />
      <Card title="Message preview">
        <Field label="Recipient phone" keyboardType="phone-pad" value={recipient} onChangeText={setRecipient} placeholder="+9477..." />
        <Field label="Message" multiline numberOfLines={4} value={message} onChangeText={setMessage} />
        {error ? <ErrorText>{error}</ErrorText> : null}
        <Button title="Send SMS" busy={busy} onPress={() => void sendViaGateway()} />
        <Button kind="secondary" title="Open phone SMS app" onPress={() => void openNativeComposer()} />
      </Card>
      <Card title="SMS history">
        {logs.isLoading ? <Loading /> : (logs.data ?? []).length === 0 ? (
          <Muted>No SMS records yet.</Muted>
        ) : (
          (logs.data ?? []).map((l) => (
            <Row key={l.id} left={l.recipient} sub={`${l.message.slice(0, 60)}${l.message.length > 60 ? '…' : ''} · ${l.created_at.slice(0, 10)}`} right={`${l.channel === 'native_composer' ? 'app' : l.status}`} />
          ))
        )}
      </Card>
    </Screen>
  );
}
