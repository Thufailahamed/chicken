import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { apiFetch, apiPost } from './api';

const TOKEN_KEY = 'farm_push_token';

export async function registerPushToken(token: string) {
  const platform = Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : 'web';
  await apiPost('/v1/push-tokens', { token, platform });
  if (Platform.OS !== 'web') await SecureStore.setItemAsync(TOKEN_KEY, token).catch(() => undefined);
}

export async function unregisterStoredPushToken() {
  if (Platform.OS === 'web') return;
  const token = await SecureStore.getItemAsync(TOKEN_KEY).catch(() => null);
  if (!token) return;
  await apiFetch('/v1/push-tokens', { method: 'DELETE', body: JSON.stringify({ token }) }).catch(() => undefined);
  await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => undefined);
}

/**
 * Attempts to register an Expo push token if `expo-notifications` is linked in the build.
 * Safe no-op in environments without push permissions or native notifications module.
 */
export async function syncExpoPushToken() {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const Notifications = require('expo-notifications');
    if (!Notifications?.getPermissionsAsync) return;
    const { status: existing } = await Notifications.getPermissionsAsync();
    let finalStatus = existing;
    if (existing !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }
    if (finalStatus !== 'granted') return;
    const tokenRes = await Notifications.getExpoPushTokenAsync();
    if (tokenRes?.data) await registerPushToken(tokenRes.data);
  } catch {
    // expo-notifications not installed or running in simulator without push support
  }
}
