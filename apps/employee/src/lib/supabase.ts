// The app's single Supabase client: publishable key only, session encrypted at rest.
// Phone OTP sign-in (S1) will call only supabase.auth.signInWithOtp / verifyOtp; there is no
// bypass in app code (supabase/README.md "Phone (OTP) authentication").
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { Storage as KvStore } from 'expo-sqlite/kv-store';
import { AppState } from 'react-native';

import { createEncryptedStorage, type Cipher, type KeyStore } from './encrypted-storage';
import { publicConfig } from './env';

const secureKeys: KeyStore = {
  get: (name) => SecureStore.getItemAsync(name),
  set: (name, value) => SecureStore.setItemAsync(name, value),
  remove: (name) => SecureStore.deleteItemAsync(name),
};

const aesGcm: Cipher = {
  async generateKey() {
    return (await AESEncryptionKey.generate()).encoded('base64');
  },
  async encrypt(key, plaintext, aad) {
    const k = await AESEncryptionKey.import(key, 'base64');
    const sealed = await aesEncryptAsync(plaintext, k, { additionalData: aad });
    return sealed.combined('base64');
  },
  async decrypt(key, sealed, aad) {
    const k = await AESEncryptionKey.import(key, 'base64');
    return aesDecryptAsync(AESSealedData.fromCombined(sealed), k, { additionalData: aad });
  },
};

export const sessionStorage = createEncryptedStorage(
  secureKeys,
  {
    getItem: (name) => KvStore.getItemAsync(name),
    setItem: (name, value) => KvStore.setItemAsync(name, value),
    removeItem: async (name) => {
      await KvStore.removeItemAsync(name);
    },
  },
  aesGcm,
);

/** Null when this build has no (valid) Supabase configuration: screens show a notice instead. */
export const supabase: SupabaseClient | null = publicConfig.configured
  ? createClient(publicConfig.supabaseUrl, publicConfig.supabaseKey, {
      auth: {
        storage: sessionStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    })
  : null;

// Refresh tokens only while the app is in the foreground (Supabase React Native guidance).
if (supabase) {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}
