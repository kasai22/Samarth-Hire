import {
  createEncryptedStorage,
  safeName,
  type BlobStore,
  type Cipher,
  type KeyStore,
} from './encrypted-storage';
import { utf8Decode, utf8Encode } from './utf8';

/** Test cipher: XOR with the key byte + authenticated with the AAD, so tampering is detectable. */
function fakeCipher(): Cipher & { keysIssued: number } {
  let n = 0;
  const seal = (key: string, data: Uint8Array, aad: Uint8Array) =>
    JSON.stringify({ key, aad: utf8Decode(aad), data: Array.from(data, (b) => b ^ key.length) });
  return {
    get keysIssued() {
      return n;
    },
    async generateKey() {
      n += 1;
      return `k${n}`.padEnd(8 + (n % 5), 'x');
    },
    async encrypt(key, plaintext, aad) {
      return seal(key, plaintext, aad);
    },
    async decrypt(key, sealed, aad) {
      const s = JSON.parse(sealed) as { key: string; aad: string; data: number[] };
      if (s.key !== key || s.aad !== utf8Decode(aad)) throw new Error('auth tag mismatch');
      return Uint8Array.from(s.data, (b) => b ^ key.length);
    },
  };
}

function memory(): KeyStore & BlobStore & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    get: async (k) => map.get(k) ?? null,
    set: async (k, v) => void map.set(k, v),
    remove: async (k) => void map.delete(k),
    getItem: async (k) => map.get(k) ?? null,
    setItem: async (k, v) => void map.set(k, v),
    removeItem: async (k) => void map.delete(k),
  };
}

const SESSION = JSON.stringify({
  access_token: 'eyJ.secret',
  user: { phone: '919999900001', name: 'తెలుగు ✓' },
});

describe('encrypted session storage', () => {
  it('round-trips a session (including non-ASCII text)', async () => {
    const keys = memory();
    const blobs = memory();
    const storage = createEncryptedStorage(keys, blobs, fakeCipher());
    await storage.setItem('sb-ref-auth-token', SESSION);
    await expect(storage.getItem('sb-ref-auth-token')).resolves.toBe(SESSION);
  });

  it('never stores the plaintext session outside the key store', async () => {
    const keys = memory();
    const blobs = memory();
    await createEncryptedStorage(keys, blobs, fakeCipher()).setItem('sb-ref-auth-token', SESSION);
    const stored = [...blobs.map.values()].join('');
    expect(stored).not.toContain('eyJ.secret');
    expect(stored).not.toContain('919999900001');
    expect([...keys.map.values()].join('')).not.toContain('eyJ');
  });

  it('uses a fresh key on every write', async () => {
    const cipher = fakeCipher();
    const keys = memory();
    const storage = createEncryptedStorage(keys, memory(), cipher);
    await storage.setItem('a', '1');
    const first = keys.map.get(safeName('a'));
    await storage.setItem('a', '2');
    expect(keys.map.get(safeName('a'))).not.toBe(first);
    expect(cipher.keysIssued).toBe(2);
  });

  it('discards the item and signs out when the key is lost (reinstall/restore)', async () => {
    const keys = memory();
    const blobs = memory();
    const storage = createEncryptedStorage(keys, blobs, fakeCipher());
    await storage.setItem('s', SESSION);
    keys.map.clear();
    await expect(storage.getItem('s')).resolves.toBeNull();
    expect(blobs.map.size).toBe(0);
  });

  it('rejects a ciphertext moved to another item name, and reports it', async () => {
    const keys = memory();
    const blobs = memory();
    const events: string[] = [];
    const storage = createEncryptedStorage(keys, blobs, fakeCipher(), (e, k) =>
      events.push(`${e}:${k}`),
    );
    await storage.setItem('a', 'secret-a');
    await storage.setItem('b', 'secret-b');
    blobs.map.set(safeName('b'), blobs.map.get(safeName('a'))!);
    keys.map.set(safeName('b'), keys.map.get(safeName('a'))!);
    await expect(storage.getItem('b')).resolves.toBeNull();
    expect(events).toEqual(['decrypt_failed:b']);
  });

  it('removeItem deletes both the key and the ciphertext', async () => {
    const keys = memory();
    const blobs = memory();
    const storage = createEncryptedStorage(keys, blobs, fakeCipher());
    await storage.setItem('s', SESSION);
    await storage.removeItem('s');
    expect(keys.map.size + blobs.map.size).toBe(0);
  });

  it('maps storage keys to SecureStore-safe names', () => {
    expect(safeName('sb-abc-auth-token')).toBe('samarth.enc.sb-abc-auth-token');
    expect(safeName('a b/c:d')).toMatch(/^[A-Za-z0-9._-]+$/);
  });
});

describe('utf8', () => {
  it('matches the platform encoder for English, Telugu and emoji', () => {
    for (const s of ['Samarth', 'సమర్థ్ ఉద్యోగాలు', 'ok 👍 ₹1,999']) {
      expect(Array.from(utf8Encode(s))).toEqual(Array.from(new TextEncoder().encode(s)));
      expect(utf8Decode(utf8Encode(s))).toBe(s);
    }
  });
});
