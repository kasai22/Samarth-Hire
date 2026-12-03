// Encrypted session storage for Supabase Auth (ARCHITECTURE §3.1 "Session storage: encrypted").
//
// Each item gets its own random AES-256-GCM key, kept in the Android Keystore-backed
// expo-secure-store. The ciphertext lives in expo-sqlite's key-value store, because sessions can
// exceed what SecureStore is meant to hold. The item name is bound in as additional authenticated
// data, so a ciphertext copied to another item does not decrypt. If the key is gone (reinstall,
// device restore) or the data was tampered with, the item is discarded and the user signs in again.
import { utf8Decode, utf8Encode } from './utf8';

/** Small key store for the per-item encryption keys (production: expo-secure-store). */
export interface KeyStore {
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
  remove(name: string): Promise<void>;
}

/** Larger store for the ciphertext (production: expo-sqlite/kv-store). */
export interface BlobStore {
  getItem(name: string): Promise<string | null>;
  setItem(name: string, value: string): Promise<void>;
  removeItem(name: string): Promise<void>;
}

/** AES-256-GCM primitives (production: expo-crypto). Keys and sealed data are base64. */
export interface Cipher {
  generateKey(): Promise<string>;
  encrypt(key: string, plaintext: Uint8Array, aad: Uint8Array): Promise<string>;
  decrypt(key: string, sealed: string, aad: Uint8Array): Promise<Uint8Array>;
}

/** The async storage shape supabase-js accepts for `auth.storage`. */
export interface SupportedStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

const PREFIX = 'samarth.enc.';
/** SecureStore keys allow only alphanumerics, ".", "-" and "_". */
export const safeName = (key: string) => PREFIX + key.replace(/[^A-Za-z0-9._-]/g, '_');

export function createEncryptedStorage(
  keys: KeyStore,
  blobs: BlobStore,
  cipher: Cipher,
  onError: (event: 'decrypt_failed', key: string) => void = () => {},
): SupportedStorage {
  const discard = async (name: string) => {
    await Promise.all([keys.remove(name), blobs.removeItem(name)]);
  };

  return {
    async getItem(key) {
      const name = safeName(key);
      const [k, sealed] = await Promise.all([keys.get(name), blobs.getItem(name)]);
      if (!k || !sealed) {
        if (k || sealed) await discard(name); // half-written item: unusable
        return null;
      }
      try {
        return utf8Decode(await cipher.decrypt(k, sealed, utf8Encode(name)));
      } catch {
        onError('decrypt_failed', key);
        await discard(name);
        return null;
      }
    },
    async setItem(key, value) {
      const name = safeName(key);
      const k = await cipher.generateKey(); // fresh key per write: no nonce reuse across rewrites
      const sealed = await cipher.encrypt(k, utf8Encode(value), utf8Encode(name));
      await keys.set(name, k);
      await blobs.setItem(name, sealed);
    },
    async removeItem(key) {
      await discard(safeName(key));
    },
  };
}
