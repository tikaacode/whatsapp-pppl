/**
 * WhatsApp (PPPL) - Client-Side E2EE Service (Web Crypto API: ECDH P-256 + AES-256-GCM)
 * Mengaktifkan tabel tbl_kunci_publik (identity_key, signed_prekey, one_time_prekey)
 * dan mengenkripsi pesan langsung di browser klien sebelum dikirim ke server PHP.
 *
 * Format envelope: "E2EE1.<senderPubB64>.<recipientPubB64>.<ivB64>.<cipherB64>"
 */

import { fetchPublicKeyBundleApi, registerPublicKeysApi } from './api';

const E2EE_PREFIX = 'E2EE1.';
const peerKeyCache = new Map();
const myKeyCache = new Map();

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

/**
 * Pastikan user aktif memiliki pasangan kunci ECDH P-256 lokal dan kunci publiknya
 * terdaftar di tbl_kunci_publik (identity_key, signed_prekey, one_time_prekey).
 */
export async function ensureUserE2eeKeys(userId) {
  if (!userId || !hasWebCrypto()) return null;

  if (myKeyCache.has(userId)) {
    return myKeyCache.get(userId);
  }

  let stored = null;
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    if (raw) {
      stored = JSON.parse(raw);
    }
  } catch {
    stored = null;
  }

  let identity;
  let signedPrekeyB64;
  let oneTimePrekeyB64;

  if (stored && stored.publicKeyB64 && stored.privateJwk) {
    try {
      const privateKey = await importPrivateJwk(stored.privateJwk);
      identity = {
        publicKeyB64: stored.publicKeyB64,
        privateJwk: stored.privateJwk,
        privateKey,
      };
      signedPrekeyB64 = stored.signedPrekeyB64 || stored.publicKeyB64;
      oneTimePrekeyB64 = stored.oneTimePrekeyB64 || stored.publicKeyB64;
    } catch {
      stored = null;
    }
  }

  if (!identity) {
    identity = await generateEcdhKeyPairData();
    const signedPrekey = await generateEcdhKeyPairData();
    const oneTimePrekey = await generateEcdhKeyPairData();
    signedPrekeyB64 = signedPrekey.publicKeyB64;
    oneTimePrekeyB64 = oneTimePrekey.publicKeyB64;

    try {
      window.localStorage.setItem(
        storageKey(userId),
        JSON.stringify({
          publicKeyB64: identity.publicKeyB64,
          privateJwk: identity.privateJwk,
          signedPrekeyB64,
          oneTimePrekeyB64,
        })
      );
    } catch {
      // Ignore storage error
    }
  }

  const record = {
    publicKeyB64: identity.publicKeyB64,
    privateKey: identity.privateKey,
  };
  myKeyCache.set(userId, record);

  // Sinkronkan kunci publik ke tbl_kunci_publik di server (idempoten, non-blocking)
  try {
    await registerPublicKeysApi({
      identity_key: identity.publicKeyB64,
      signed_prekey: signedPrekeyB64,
      one_time_prekey: oneTimePrekeyB64,
    });
  } catch {
    // Tetap lanjut bila offline/sementara gagal
  }

  return record;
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
    return 'ðŸ”’ [Pesan terenkripsi E2EE â€” buka lewat HTTPS untuk mendekripsi]';
  }

  try {
    const parts = text.slice(E2EE_PREFIX.length).split('.');
    if (parts.length !== 4) {
      return 'ðŸ”’ [Format pesan E2EE tidak valid]';
    }
    const [senderPubB64, recipientPubB64, ivB64, cipherB64] = parts;
    const myKeys = await ensureUserE2eeKeys(myUserId);
    if (!myKeys) {
      return 'ðŸ”’ [Kunci enkripsi perangkat belum tersedia]';
    }

    let otherPubB64 = null;
    if (myKeys.publicKeyB64 === senderPubB64) {
      otherPubB64 = recipientPubB64;
    } else if (myKeys.publicKeyB64 === recipientPubB64) {
      otherPubB64 = senderPubB64;
    } else {
      return 'ðŸ”’ [Pesan terenkripsi dari perangkat/sesi sebelumnya]';
    }

    const aesKey = await deriveSharedAesKey(myKeys.privateKey, otherPubB64);
    const plainBuf = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64ToBytes(ivB64) },
      aesKey,
      base64ToBytes(cipherB64)
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    return 'ðŸ”’ [Pesan terenkripsi dari perangkat/sesi sebelumnya]';
  }
}
