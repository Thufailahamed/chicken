import { useState } from 'react';
import { Alert, Linking, Platform } from 'react-native';
import { Button, Card, ErrorText, Loading, Muted, Row } from './ui';
import { apiDelete, apiUpload } from '../lib/api';
import { API_URL } from '../lib/config';
import { useApi } from '../lib/queries';

interface AttachmentRow {
  id: string;
  content_type: string;
  size_bytes: number;
  created_at: string;
}

export function Attachments({ entityType, entityId }: { entityType: string; entityId: string }) {
  const q = useApi<AttachmentRow[]>(
    entityId ? `/v1/attachments?entityType=${encodeURIComponent(entityType)}&entityId=${encodeURIComponent(entityId)}` : null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const pickAndUpload = async () => {
    setError(null);
    try {
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = 'image/jpeg,image/png,image/webp,application/pdf';
        input.onchange = async () => {
          const file = input.files?.[0];
          if (!file) return;
          setBusy(true);
          try {
            const form = new FormData();
            form.append('file', file);
            form.append('entityType', entityType);
            form.append('entityId', entityId);
            await apiUpload('/v1/attachments', form);
            await q.refetch();
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setBusy(false);
          }
        };
        input.click();
        return;
      }

      // On native, use expo-image-picker if linked in the build.
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const Picker = require('expo-image-picker');
      const res = await Picker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      setBusy(true);
      const form = new FormData();
      form.append('file', { uri: asset.uri, name: asset.fileName ?? 'receipt.jpg', type: asset.mimeType ?? 'image/jpeg' } as unknown as Blob);
      form.append('entityType', entityType);
      form.append('entityId', entityId);
      await apiUpload('/v1/attachments', form);
      await q.refetch();
    } catch (e) {
      setError((e as Error).message || 'Attachment upload requires a connection.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title="Attachments">
      {q.isLoading ? <Loading /> : (q.data ?? []).length === 0 ? (
        <Muted>No receipts or documents attached.</Muted>
      ) : (
        (q.data ?? []).map((a) => (
          <Row
            key={a.id}
            icon="paperclip"
            iconTone="green"
            left={a.content_type}
            sub={`${Math.max(1, Math.round(a.size_bytes / 1024))} KB · ${a.created_at.slice(0, 10)}`}
            onPress={() => void Linking.openURL(`${API_URL}/v1/attachments/${a.id}`)}
            onLongPress={() =>
              Alert.alert('Delete attachment?', 'This removes the file permanently.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Delete', style: 'destructive', onPress: () => void apiDelete(`/v1/attachments/${a.id}`).then(() => q.refetch()) },
              ])
            }
          />
        ))
      )}
      {error ? <ErrorText>{error}</ErrorText> : null}
      <Button kind="secondary" title="Attach receipt / image" busy={busy} onPress={() => void pickAndUpload()} />
    </Card>
  );
}
