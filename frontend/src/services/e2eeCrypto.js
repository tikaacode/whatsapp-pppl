/**
 * WhatsApp (PPPL) - Client-Side E2EE Service (Web Crypto API: ECDH P-256 + AES-256-GCM)
 * Mengaktifkan tabel tbl_kunci_publik (identity_key, signed_prekey, one_time_prekey)
 * dan mengenkripsi pesan langsung di browser klien sebelum dikirim ke server PHP.
 *
 * Format envelope: "E2EE1.<senderPubB64>.<recipientPubB64>.<ivB64>.<cipherB64>"
 */

import {
  fetchKeyVaultApi,
  fetchPublicKeyBundleApi,
  registerPublicKeysApi,
  saveKeyVaultApi,
} from './api';

const E2EE_PREFIX = 'E2EE1.';
const IDB_NAME = 'whatsnew_e2ee_db';
const IDB_STORE = 'keys';
const peerKeyCache = new Map();
const myKeyCache = new Map();
const inFlightKeyPromises = new Map();

function hasWebCrypto() {
  return (
    typeof window !== 'undefined' &&
    Boolean(window.crypto) &&
    Boolean(window.crypto.subtle)
  );
}

function bytesToBase64(bytes) {
  let bin = '';
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i += 1) {
    bin += String.fromCharCode(arr[i]);
  }
  return btoa(bin);
}

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function storageKey(userId) {
  return `whatsnew_e2ee_keys_u${userId}`;
}

async function generateEcdhKeyPairData() {
  const pair = await window.crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey']
  );
  const rawPub = await window.crypto.subtle.exportKey('raw', pair.publicKey);
  const privJwk = await window.crypto.subtle.exportKey('jwk', pair.privateKey);
  return {
    publicKeyB64: bytesToBase64(new Uint8Array(rawPub)),
    privateJwk: privJwk,
    privateKey: pair.privateKey,
  };
}

async function importPrivateJwk(jwk) {
  return window.crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    ['deriveKey']
  );
}

async function importRawPublicKey(pubB64) {
  const raw = base64ToBytes(pubB64);
  return window.crypto.subtle.importKey(
    'raw',
    raw,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    []
  );
}

async function deriveSharedAesKey(privateKey, peerPublicKeyB64) {
  const peerPub = await importRawPublicKey(peerPublicKeyB64);
  return window.crypto.subtle.deriveKey(
    { name: 'ECDH', public: peerPub },
    privateKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

async function hydrateIdentityFromPayload(payload) {
  if (!payload || !payload.publicKeyB64 || !payload.privateJwk) {
    return null;
  }
  try {
    const privateKey = await importPrivateJwk(payload.privateJwk);
    return {
      publicKeyB64: payload.publicKeyB64,
      privateJwk: payload.privateJwk,
      privateKey,
      signedPrekeyB64: payload.signedPrekeyB64 || payload.publicKeyB64,
      oneTimePrekeyB64: payload.oneTimePrekeyB64 || payload.publicKeyB64,
    };
  } catch {
    return null;
  }
}

function mirrorVaultToIndexedDb(userId, identity) {
  if (typeof window === 'undefined' || !window.indexedDB || !identity?.privateJwk || !identity?.publicKeyB64) {
    return;
  }
  try {
    const req = window.indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      try {
        const db = req.result;
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put({
          id: `u${userId}`,
          userId: Number(userId),
          publicKeyB64: identity.publicKeyB64,
          privateJwk: identity.privateJwk,
        });
        tx.oncomplete = () => db.close();
        tx.onerror = () => db.close();
      } catch {
        // Ignore IDB transaction error
      }
    };
  } catch {
    // Ignore IDB open error
  }
}

function saveLocalVault(userId, identity) {
  try {
    window.localStorage.setItem(
      storageKey(userId),
      JSON.stringify({
        publicKeyB64: identity.publicKeyB64,
        privateJwk: identity.privateJwk,
        signedPrekeyB64: identity.signedPrekeyB64,
        oneTimePrekeyB64: identity.oneTimePrekeyB64,
      })
    );
  } catch {
    // Ignore storage error
  }
  mirrorVaultToIndexedDb(userId, identity);
}

/**
 * Pastikan user aktif memiliki pasangan kunci ECDH P-256 yang tersinkron lewat
 * Encrypted Key Vault (lintas perangkat) + cache localStorage (offline),
 * dan kunci publiknya terdaftar di tbl_kunci_publik.
 */
export async function ensureUserE2eeKeys(userId) {
  if (!userId || !hasWebCrypto()) return null;

  if (myKeyCache.has(userId)) {
    return myKeyCache.get(userId);
  }

  if (inFlightKeyPromises.has(userId)) {
    return inFlightKeyPromises.get(userId);
  }

  const task = (async () => {
    let localStored = null;
    try {
      const raw = window.localStorage.getItem(storageKey(userId));
      if (raw) {
        localStored = JSON.parse(raw);
      }
    } catch {
      localStored = null;
    }

    const isOnline = typeof navigator === 'undefined' || navigator.onLine;
    let identity = null;
    let serverVaultChecked = false;
    let serverHasVault = false;

    // 1. Utamakan Encrypted Key Vault dari server agar HP, Laptop, dan browser baru
    //    memakai pasangan kunci ECDH yang sama persis.
    if (isOnline) {
      try {
        const vaultRes = await fetchKeyVaultApi();
        serverVaultChecked = true;
        const remoteVault = vaultRes?.data?.vault || null;
        if (remoteVault) {
          identity = await hydrateIdentityFromPayload(remoteVault);
          if (identity) {
            serverHasVault = true;
            saveLocalVault(userId, identity);
          }
        }
      } catch {
        // Fallback ke localStorage bila jaringan/endpoint sedang bermasalah
      }
    }

    // 2. Jika belum ada vault di server (atau offline), pakai kunci localStorage bila ada
    if (!identity && localStored) {
      identity = await hydrateIdentityFromPayload(localStored);
    }

    // 3. Jika benar-benar akun baru (belum ada di server maupun localStorage), generate baru
    if (!identity) {
      const generated = await generateEcdhKeyPairData();
      const signedPrekey = await generateEcdhKeyPairData();
      const oneTimePrekey = await generateEcdhKeyPairData();
      identity = {
        publicKeyB64: generated.publicKeyB64,
        privateJwk: generated.privateJwk,
        privateKey: generated.privateKey,
        signedPrekeyB64: signedPrekey.publicKeyB64,
        oneTimePrekeyB64: oneTimePrekey.publicKeyB64,
      };
      saveLocalVault(userId, identity);
    }

    // 4. Unggah ke Encrypted Key Vault server bila belum tersimpan di server
    if (isOnline && serverVaultChecked && !serverHasVault) {
      try {
        const saveRes = await saveKeyVaultApi({
          publicKeyB64: identity.publicKeyB64,
          privateJwk: identity.privateJwk,
          signedPrekeyB64: identity.signedPrekeyB64,
          oneTimePrekeyB64: identity.oneTimePrekeyB64,
        });
        const authoritativeVault = saveRes?.data?.vault || null;
        if (
          authoritativeVault &&
          authoritativeVault.publicKeyB64 &&
          authoritativeVault.publicKeyB64 !== identity.publicKeyB64
        ) {
          const synced = await hydrateIdentityFromPayload(authoritativeVault);
          if (synced) {
            identity = synced;
          }
        }
        saveLocalVault(userId, identity);
      } catch {
        // Tetap lanjut dengan kunci lokal
      }
    }

    const record = {
      publicKeyB64: identity.publicKeyB64,
      privateKey: identity.privateKey,
    };
    myKeyCache.set(userId, record);
    mirrorVaultToIndexedDb(userId, identity);

    // 5. Sinkronkan kunci publik ke tbl_kunci_publik di server (idempoten, non-blocking)
    try {
      await registerPublicKeysApi({
        identity_key: identity.publicKeyB64,
        signed_prekey: identity.signedPrekeyB64,
        one_time_prekey: identity.oneTimePrekeyB64,
      });
    } catch {
      // Tetap lanjut bila offline/sementara gagal
    }

    return record;
  })();

  inFlightKeyPromises.set(userId, task);
  try {
    return await task;
  } finally {
    inFlightKeyPromises.delete(userId);
  }
}

export async function getPeerIdentityKey(peerUserId, forceRefresh = false) {
  if (!peerUserId || !hasWebCrypto()) return null;
  if (!forceRefresh && peerKeyCache.has(peerUserId)) {
    return peerKeyCache.get(peerUserId);
  }

  try {
    const res = await fetchPublicKeyBundleApi(peerUserId);
    const idKey = res?.data?.identity_key || null;
    if (idKey) {
      peerKeyCache.set(peerUserId, idKey);
    }
    return idKey;
  } catch {
    return null;
  }
}

/**
 * Enkripsi pesan di sisi browser menggunakan ECDH P-256 + AES-256-GCM bila kedua pihak punya kunci publik.
 * Jika Web Crypto tidak tersedia (HTTP non-localhost) atau lawan bicara belum punya kunci publik,
 * kembalikan plaintext (tetap dilindungi HTTPS + enkripsi AES-256-GCM di server).
 */
export async function encryptMessageForPeer(myUserId, peerUserId, plaintext) {
  if (!plaintext || !hasWebCrypto() || !myUserId || !peerUserId) {
    return plaintext;
  }

  try {
    const myKeys = await ensureUserE2eeKeys(myUserId);
    if (!myKeys) return plaintext;

    const peerPubB64 = await getPeerIdentityKey(peerUserId, true);
    if (!peerPubB64) return plaintext;

    const aesKey = await deriveSharedAesKey(myKeys.privateKey, peerPubB64);
    const iv = window.crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(plaintext);
    const cipherBuf = await window.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      aesKey,
      encoded
    );

    return `${E2EE_PREFIX}${myKeys.publicKeyB64}.${peerPubB64}.${bytesToBase64(iv)}.${bytesToBase64(
      new Uint8Array(cipherBuf)
    )}`;
  } catch {
    return plaintext;
  }
}

/**
 * Dekripsi pesan berformat E2EE1 di sisi klien. Pesan non-E2EE1 dikembalikan apa adanya.
 */
export async function decryptMessageIfNeeded(myUserId, text) {
  if (typeof text !== 'string' || !text.startsWith(E2EE_PREFIX)) {
    return text || '';
  }

  if (!hasWebCrypto() || !myUserId) {
    return '🔒 [Pesan terenkripsi E2EE — buka lewat HTTPS untuk mendekripsi]';
  }

  try {
    const parts = text.slice(E2EE_PREFIX.length).split('.');
    if (parts.length !== 4) {
      return '🔒 [Format pesan E2EE tidak valid]';
    }
    const [senderPubB64, recipientPubB64, ivB64, cipherB64] = parts;
    const myKeys = await ensureUserE2eeKeys(myUserId);
    if (!myKeys) {
      return '🔒 [Kunci enkripsi perangkat belum tersedia]';
    }

    let otherPubB64 = null;
    if (myKeys.publicKeyB64 === senderPubB64) {
      otherPubB64 = recipientPubB64;
    } else if (myKeys.publicKeyB64 === recipientPubB64) {
      otherPubB64 = senderPubB64;
    } else {
      return '🔒 [Pesan terenkripsi dari perangkat/sesi sebelumnya]';
    }

    const aesKey = await deriveSharedAesKey(myKeys.privateKey, otherPubB64);
    const plainBuf = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64ToBytes(ivB64) },
      aesKey,
      base64ToBytes(cipherB64)
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    return '🔒 [Pesan terenkripsi dari perangkat/sesi sebelumnya]';
  }
}
