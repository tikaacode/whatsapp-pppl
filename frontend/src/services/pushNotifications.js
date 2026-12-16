/**
 * WhatsApp (PPPL) - Web Push Notifications (Service Worker + VAPID)
 * Memungkinkan notifikasi pesan masuk tampil di OS/browser meski seluruh tab ditutup total.
 */

import {
  fetchVapidPublicKeyApi,
  sendTestPushApi,
  subscribePushApi,
  unsubscribePushApi,
} from './api';

export function isPushSupported() {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export async function registerWhatsNewServiceWorker() {
  if (!isPushSupported()) return null;
  try {
    const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });
    return reg;
  } catch {
    return null;
  }
}

export async function getPushStatus() {
  if (!isPushSupported()) {
    return { supported: false, permission: 'unsupported', subscribed: false };
  }
  const permission = Notification.permission;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    return {
      supported: true,
      permission,
      subscribed: Boolean(sub && permission === 'granted'),
    };
  } catch {
    return { supported: true, permission, subscribed: false };
  }
}

export async function enablePushNotifications() {
  if (!isPushSupported()) {
    throw new Error('Browser ini belum mendukung Web Push Notification (butuh HTTPS / localhost).');
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }
  if (permission !== 'granted') {
    throw new Error('Izin notifikasi ditolak di browser. Aktifkan izin notifikasi di pengaturan situs.');
  }

  const reg = (await registerWhatsNewServiceWorker()) || (await navigator.serviceWorker.ready);
  if (!reg) {
    throw new Error('Gagal mendaftarkan Service Worker untuk notifikasi latar belakang.');
  }

  const keyRes = await fetchVapidPublicKeyApi();
  const publicKey = keyRes?.public_key;
  if (!publicKey) {
    throw new Error('Server belum menyediakan VAPID public key.');
  }

  let subscription = await reg.pushManager.getSubscription();
  if (!subscription) {
    subscription = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey),
    });
  }

  await subscribePushApi(subscription.toJSON());
  return true;
}

export async function disablePushNotifications() {
  if (!isPushSupported()) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.getSubscription();
    const endpoint = sub ? sub.endpoint : '';
    if (sub) {
      await sub.unsubscribe();
    }
    await unsubscribePushApi(endpoint);
  } catch {
    // Non-blocking
  }
}

export async function triggerTestPush() {
  return sendTestPushApi();
}
