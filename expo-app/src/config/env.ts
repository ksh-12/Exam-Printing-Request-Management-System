
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

const API_PORT = process.env.EXPO_PUBLIC_API_PORT ?? '8002';

// Default Laravel API URL for installed applications.
const FIXED_API_URL =
  'https://alive-deepskyblue-whale-37.hostingersite.com/api/v1';

// Automatically add /api/v1 only when missing.
function withApiPrefix(input: string): string {
  const url = input.trim().replace(/\/+$/, '');

  if (/\/api\/v1$/i.test(url)) {
    return url;
  }

  return `${url}/api/v1`;
}

// Resolve the correct Laravel API URL.
function resolveApiUrl(): string {
  const explicit = process.env.EXPO_PUBLIC_API_URL;

  // Production URL from environment configuration.
  if (explicit && explicit.trim()) {
    return withApiPrefix(explicit);
  }

  // Web development or deployed website.
  if (
    Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    window.location?.hostname
  ) {
    const hostname = window.location.hostname;

    // HTTPS deployment uses the same domain.
    if (window.location.protocol === 'https:') {
      return withApiPrefix(window.location.origin);
    }

    // Local Laravel development.
    return `http://${hostname}:${API_PORT}/api/v1`;
  }

  // Expo Go or native development.
  const hostUri = Constants.expoConfig?.hostUri;
  const devHost = hostUri?.split(':')[0];

  if (
    devHost &&
    devHost !== 'localhost' &&
    devHost !== '127.0.0.1'
  ) {
    return `http://${devHost}:${API_PORT}/api/v1`;
  }

  // Installed application fallback.
  return FIXED_API_URL;
}

export const API_URL = resolveApiUrl();

// Runtime API configuration.
const STORAGE_KEY = 'eprms.apiUrl';

let current = API_URL;
let loaded: Promise<void> | null = null;

// Disable manual server switching.
export const canOverrideApiUrl = false;

// Normalize an API URL.
export function normalizeApiUrl(input: string): string {
  let value = input.trim().replace(/\/+$/, '');

  if (!/^https?:\/\//i.test(value)) {
    value = `http://${value}`;
  }

  // Add the development port only for local IP addresses.
  const localHostPattern =
    /^http:\/\/(?:localhost|127\.0\.0\.1|\d{1,3}(?:\.\d{1,3}){3})$/i;

  if (localHostPattern.test(value)) {
    value = `${value}:${API_PORT}`;
  }

  return withApiPrefix(value);
}

// Return current API URL.
export function getApiUrl(): string {
  return current;
}

// Load a saved server URL, if switching is enabled.
export function loadSavedApiUrl(): Promise<void> {
  if (!canOverrideApiUrl) {
    return Promise.resolve();
  }

  loaded ??= AsyncStorage.getItem(STORAGE_KEY)
    .then((saved) => {
      if (saved) {
        current = normalizeApiUrl(saved);
      }
    })
    .catch(() => undefined);

  return loaded;
}

// Update or reset the API URL.
export async function setApiUrl(
  url: string | null
): Promise<string> {
  current = url ? normalizeApiUrl(url) : API_URL;

  if (url) {
    await AsyncStorage.setItem(STORAGE_KEY, current);
  } else {
    await AsyncStorage.removeItem(STORAGE_KEY);
  }

  return current;
}
