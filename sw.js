/* WhatsApp (PPPL) - Service Worker untuk Web Push Notification latar belakang (meski semua tab ditutup) */

const ICON_SVG =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 128 128'%3E%3Crect x='6' y='6' width='116' height='116' rx='36' fill='%23FEFE00' stroke='%23111300' stroke-width='8'/%3E%3Cpath d='M32 40h64a16 16 0 0 1 16 16v24a16 16 0 0 1-16 16H52l-20 12V40z' fill='%239CE74E' stroke='%23111300' stroke-width='7' stroke-linejoin='round'/%3E%3C/svg%3E";

const E2EE_PREFIX = 'E2EE1.';
const IDB_NAME = 'whatsnew_e2ee_db';
const IDB_STORE = 'keys';

function base64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function readKeysFromIndexedDb(recipientId) {
  return new Promise((resolve) => {
    if (!self.indexedDB) {
      resolve([]);
      return;
    }
    try {
      const req = self.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'id' });
        }
      };
      req.onerror = () => resolve([]);
      req.onsuccess = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.close();
          resolve([]);
          return;
        }
        try {
          const tx = db.transaction(IDB_STORE, 'readonly');
          const store = tx.objectStore(IDB_STORE);
          const getReq = recipientId ? store.get(`u${recipientId}`) : store.getAll();
          getReq.onsuccess = () => {
            const val = getReq.result;
            db.close();
            if (Array.isArray(val)) {
              resolve(val);
            } else if (val) {
              resolve([val]);
            } else {
              resolve([]);
            }
          };
          getReq.onerror = () => {
            db.close();
            resolve([]);
          };
        } catch {
          db.close();
          resolve([]);
        }
      };
    } catch {
      resolve([]);
    }
  });
}

async function decryptPushCiphertext(recipientId, ciphertext) {
  if (
    typeof ciphertext !== 'string' ||
    !ciphertext.startsWith(E2EE_PREFIX) ||
    !self.crypto ||
    !self.crypto.subtle
  ) {
    return null;
  }

  try {
    const parts = ciphertext.slice(E2EE_PREFIX.length).split('.');
    if (parts.length !== 4) return null;
    const [senderPubB64, recipientPubB64, ivB64, cipherB64] = parts;

    let records = await readKeysFromIndexedDb(recipientId);
    if (records.length === 0 && recipientId) {
      records = await readKeysFromIndexedDb(null);
    }

    const matched = records.find(
      (r) =>
        r &&
        r.privateJwk &&
        (r.publicKeyB64 === recipientPubB64 || r.publicKeyB64 === senderPubB64)
    );
    if (!matched) return null;

    const otherPubB64 =
      matched.publicKeyB64 === senderPubB64 ? recipientPubB64 : senderPubB64;

    const privateKey = await self.crypto.subtle.importKey(
      'jwk',
      matched.privateJwk,
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      ['deriveKey']
    );
    const peerPub = await self.crypto.subtle.importKey(
      'raw',
      base64ToBytes(otherPubB64),
      { name: 'ECDH', namedCurve: 'P-256' },
      false,
      []
    );
    const aesKey = await self.crypto.subtle.deriveKey(
      { name: 'ECDH', public: peerPub },
      privateKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
    const plainBuf = await self.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: base64ToBytes(ivB64) },
      aesKey,
      base64ToBytes(cipherB64)
    );
    const plainText = new TextDecoder().decode(plainBuf).trim();
    if (!plainText) return null;
    return plainText.length > 140 ? `${plainText.slice(0, 139)}…` : plainText;
  } catch {
    return null;
  }
}

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let data = {
    title: 'WhatsApp',
    body: 'Anda menerima pesan baru.',
    tag: 'whatsnew-message',
    url: './',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        data = { ...data, ...parsed };
      }
    } catch {
      const text = event.data.text();
      if (text) data.body = text;
    }
  }

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (clientList) => {
      // Jangan spam notifikasi jika tab WhatsApp sedang aktif & fokus di depan mata user
      const hasFocusedClient = clientList.some(
        (c) => c.visibilityState === 'visible' && c.focused
      );
      if (hasFocusedClient && data.tag !== 'whatsnew-test') {
        return undefined;
      }

      let notificationBody = data.body || 'Pesan baru masuk';
      if (data.ciphertext) {
        const decrypted = await decryptPushCiphertext(data.recipientId, data.ciphertext);
        if (decrypted) {
          notificationBody = decrypted;
        }
      }

      return self.registration.showNotification(data.title || 'WhatsApp', {
        body: notificationBody,
        icon: ICON_SVG,
        badge: ICON_SVG,
        tag: data.tag || 'whatsnew-message',
        renotify: true,
        data: {
          url: data.url || './',
          senderId: data.senderId || null,
          conversationId: data.conversationId || null,
        },
      });
    })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const payload = event.notification.data || {};
  const targetUrl = new URL(payload.url || './', self.registration.scope).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.startsWith(self.registration.scope) && 'focus' in client) {
          if (payload.senderId) {
            client.postMessage({
              type: 'WHATSNEW_OPEN_CHAT',
              senderId: String(payload.senderId),
            });
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
