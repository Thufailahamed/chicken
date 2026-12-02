import { getRandomValues } from 'expo-crypto';

/** Hermes has no Web Crypto; @farm/shared uuidv7() needs crypto.getRandomValues. Must load before anything else. */
const g = globalThis as { crypto?: { getRandomValues?: unknown } };
if (!g.crypto) g.crypto = {};
if (typeof g.crypto.getRandomValues !== 'function') g.crypto.getRandomValues = getRandomValues;
