/**
 * WhatsApp (PPPL) - Local Cache & Offline Message Queue (SDD Bagian 2 & ACT-002)
 * Menyimpan cache riwayat percakapan & antrean pesan offline per pengguna di localStorage.
 */

const MAX_CACHED_MESSAGES = 100;

function contactsKey(userId) {
  return `whatsnew_cache_u${userId}_contacts`;
}

function messagesKey(userId, contactId) {
  return `whatsnew_cache_u${userId}_msgs_${contactId}`;
}

function queueKey(userId) {
  return `whatsnew_offline_queue_u${userId}`;
}

export function loadCachedContacts(userId) {
  if (!userId) return [];
  try {
    const raw = window.localStorage.getItem(contactsKey(userId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCachedContacts(userId, contacts) {
  if (!userId || !Array.isArray(contacts)) return;
  try {
    const compact = contacts.map((c) => ({
      ...c,
      messages: Array.isArray(c.messages) ? c.messages.slice(-MAX_CACHED_MESSAGES) : [],
    }));
    window.localStorage.setItem(contactsKey(userId), JSON.stringify(compact));
  } catch {
    // Ignore storage quota error
  }
}

export function loadCachedMessages(userId, contactId) {
  if (!userId || !contactId) return [];
  try {
    const raw = window.localStorage.getItem(messagesKey(userId, contactId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCachedMessages(userId, contactId, messages) {
  if (!userId || !contactId || !Array.isArray(messages)) return;
  try {
    window.localStorage.setItem(
      messagesKey(userId, contactId),
      JSON.stringify(messages.slice(-MAX_CACHED_MESSAGES))
    );
  } catch {
    // Ignore storage quota error
  }
}

export function loadOfflineQueue(userId) {
  if (!userId) return [];
  try {
    const raw = window.localStorage.getItem(queueKey(userId));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveOfflineQueue(userId, queue) {
  if (!userId || !Array.isArray(queue)) return;
  try {
    window.localStorage.setItem(queueKey(userId), JSON.stringify(queue));
  } catch {
    // Ignore storage quota error
  }
}

export function enqueueOfflineMessage(userId, item) {
  const current = loadOfflineQueue(userId);
  const next = [...current, item];
  saveOfflineQueue(userId, next);
  return next;
}

export function removeOfflineMessage(userId, clientId) {
  const current = loadOfflineQueue(userId);
  const next = current.filter((item) => item.clientId !== clientId);
  saveOfflineQueue(userId, next);
  return next;
}
