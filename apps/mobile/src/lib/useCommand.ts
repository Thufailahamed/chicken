import { useState } from 'react';
import { Alert } from 'react-native';
import { router } from 'expo-router';
import type { CommandName, CommandPayload } from '@farm/shared';
import { awaitOutcome, discardFailed, enqueue } from './outbox';
import { queryClient } from './queries';

/**
 * Submits a command through the offline outbox and reports the server verdict when it arrives
 * within a few seconds; otherwise tells the user it is saved and will sync.
 */
export function useCommand<N extends CommandName>(name: N, opts: { successMessage?: (result: any) => string; stay?: boolean } = {}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function submit(payload: CommandPayload<N>) {
    setBusy(true);
    setError(null);
    try {
      const key = await enqueue(name, payload);
      const row = await awaitOutcome(key);
      if (row?.status === 'failed') {
        // the user sees the reason here and can correct the form, so it need not stay in the outbox
        await discardFailed(key);
        setError(row.error ?? 'Rejected by server');
        return false;
      }
      if (row?.status === 'done') {
        await queryClient.invalidateQueries();
        Alert.alert('Saved', opts.successMessage?.(JSON.parse(row.result ?? 'null')) ?? 'Recorded.');
      } else Alert.alert('Saved offline', 'This entry will be sent when the connection returns. Check Sync for its status.');
      if (!opts.stay) router.back();
      return true;
    } finally {
      setBusy(false);
    }
  }
  return { submit, busy, error };
}
