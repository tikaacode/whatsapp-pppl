/* WhatsApp (PPPL) - Service Worker untuk Web Push Notification latar belakang (meski semua tab ditutup) */

const ICON_SVG =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 128 128'%3E%3Crect x='6' y='6' width='116' height='116' rx='36' fill='%23FEFE00' stroke='%23111300' stroke-width='8'/%3E%3Cpath d='M32 40h64a16 16 0 0 1 16 16v24a16 16 0 0 1-16 16H52l-20 12V40z' fill='%239CE74E' stroke='%23111300' stroke-width='7' stroke-linejoin='round'/%3E%3C/svg%3E";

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
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      // Jangan spam notifikasi jika tab WhatsApp sedang aktif & fokus di depan mata user
      const hasFocusedClient = clientList.some(
        (c) => c.visibilityState === 'visible' && c.focused
      );
      if (hasFocusedClient && data.tag !== 'whatsnew-test') {
        return undefined;
      }

      return self.registration.showNotification(data.title || 'WhatsApp', {
        body: data.body || 'Pesan baru masuk',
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
