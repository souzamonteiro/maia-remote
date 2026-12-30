const DB_NAME = 'maia-remote-identity';
const STORE_NAME = 'keys';
const KEY_ID = 'ed25519-v1';
const NAME_STORAGE_KEY = 'maiaRemoteWebDisplayName';

function bytesToBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function spkiToPem(spkiBuffer) {
  const b64 = bytesToBase64(new Uint8Array(spkiBuffer));
  const lines = b64.match(/.{1,64}/g) || [];
  return `-----BEGIN PUBLIC KEY-----\n${lines.join('\n')}\n-----END PUBLIC KEY-----\n`;
}

export async function computeFingerprint(publicKeyPem) {
  if (!publicKeyPem || !globalThis.crypto?.subtle) return null;
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(publicKeyPem));
  return Array.from(new Uint8Array(digest))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 16);
}

function defaultWebDisplayName() {
  const ua = globalThis.navigator?.userAgent || '';
  let browser = 'Web';
  if (/Edg\//.test(ua)) browser = 'Edge';
  else if (/Firefox\//.test(ua)) browser = 'Firefox';
  else if (/Chrome\//.test(ua)) browser = 'Chrome';
  else if (/Safari\//.test(ua)) browser = 'Safari';

  let os = 'Browser';
  if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad/i.test(ua)) os = 'iOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  return `${browser} (${os})`;
}

export function getSavedWebDisplayName(overrideName) {
  if (overrideName && overrideName.trim()) return overrideName.trim();
  try {
    const saved = globalThis.localStorage?.getItem(NAME_STORAGE_KEY);
    if (saved && saved.trim()) return saved.trim();
  } catch {
    // Ignore storage errors
  }
  return defaultWebDisplayName();
}

export function saveWebDisplayName(name) {
  const clean = String(name || '').trim() || defaultWebDisplayName();
  try {
    globalThis.localStorage?.setItem(NAME_STORAGE_KEY, clean);
  } catch {
    // Ignore storage errors
  }
  return clean;
}

function openIdentityDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open identity database'));
  });
}

async function readStoredRecord() {
  const db = await openIdentityDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(KEY_ID);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

async function writeStoredRecord(record) {
  const db = await openIdentityDb();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record, KEY_ID);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

async function deleteStoredRecord() {
  const db = await openIdentityDb();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(KEY_ID);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

async function generateEd25519Record() {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) return null;
  const keyPair = await subtle.generateKey({ name: 'Ed25519' }, false, ['sign', 'verify']);
  const spki = await subtle.exportKey('spki', keyPair.publicKey);
  const publicKeyPem = spkiToPem(spki);
  const fingerprint = await computeFingerprint(publicKeyPem);
  return {
    privateKey: keyPair.privateKey,
    publicKey: keyPair.publicKey,
    publicKeyPem,
    fingerprint,
    createdAt: new Date().toISOString(),
  };
}

let cachedRecord = null;

export async function loadOrCreateWebIdentity(overrideName) {
  const displayName = getSavedWebDisplayName(overrideName);
  const platform = globalThis.navigator?.platform || 'web';

  try {
    if (!cachedRecord) {
      try {
        const stored = await readStoredRecord();
        if (stored?.privateKey && stored?.publicKeyPem) {
          cachedRecord = {
            ...stored,
            fingerprint: stored.fingerprint || await computeFingerprint(stored.publicKeyPem),
          };
        }
      } catch {
        // IndexedDB might be blocked in private mode; generate an in-memory keypair
      }
    }

    if (!cachedRecord) {
      cachedRecord = await generateEd25519Record();
      if (cachedRecord) {
        try {
          await writeStoredRecord(cachedRecord);
        } catch {
          // Non-persistent fallback if IndexedDB storage is denied
        }
      }
    }
  } catch {
    // Web Crypto Ed25519 unavailable (e.g. insecure HTTP origin or legacy browser)
    cachedRecord = null;
  }

  return {
    displayName,
    platform,
    publicKey: cachedRecord?.publicKeyPem || null,
    fingerprint: cachedRecord?.fingerprint || null,
  };
}

export async function signWebChallenge(nonce) {
  if (!cachedRecord?.privateKey || !globalThis.crypto?.subtle) return null;
  const data = new TextEncoder().encode(String(nonce));
  const sig = await globalThis.crypto.subtle.sign('Ed25519', cachedRecord.privateKey, data);
  return bytesToBase64(new Uint8Array(sig));
}

export async function resetWebIdentity(overrideName) {
  cachedRecord = null;
  try {
    await deleteStoredRecord();
  } catch {
    // Ignore storage errors
  }
  return loadOrCreateWebIdentity(overrideName);
}
