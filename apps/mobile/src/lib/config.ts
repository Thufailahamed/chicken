import Constants from 'expo-constants';

/** API base URL: EXPO_PUBLIC_API_URL wins over app.json extra.apiUrl. */
export const API_URL: string =
  process.env.EXPO_PUBLIC_API_URL ?? (Constants.expoConfig?.extra?.apiUrl as string | undefined) ?? 'http://localhost:8799';

/** Business "today" in Sri Lanka (UTC+05:30). */
export const today = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
