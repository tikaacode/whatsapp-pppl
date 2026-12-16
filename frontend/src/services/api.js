/**
 * API client wrapper for PHP backend endpoints under `api/`.
 */
export async function apiRequest(url, options = {}) {
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const headers = Object.assign(
    { Accept: 'application/json' },
    isFormData ? {} : options.headers || {}
  );

  const response = await fetch(url, {
    ...options,
    credentials: 'same-origin',
    headers,
  });

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok || !payload || payload.success === false) {
    const message =
      payload && payload.message
        ? payload.message
        : `HTTP error! status: ${response.status}`;
    const error = new Error(message);
    error.status = response.status;
    error.payload = payload;
    throw error;
  }

  return payload;
}

export function checkSession() {
  return apiRequest('api/auth.php?action=me');
}

export function sendOtp(phone) {
  return apiRequest('api/auth.php?action=send_otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone }),
  });
}

export function verifyOtp(phone, otp, namaProfil) {
  const body = { phone, otp };
  if (namaProfil) {
    body.nama_profil = namaProfil;
  }
  return apiRequest('api/auth.php?action=verify_otp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

export function updateProfile(
  namaProfil,
  { avatarFile = null, removeAvatar = false, about = undefined } = {}
) {
  if (avatarFile) {
    const formData = new FormData();
    formData.append('nama_profil', namaProfil);
    formData.append('avatar_file', avatarFile);
    if (about !== undefined) {
      formData.append('about', about);
    }
    return apiRequest('api/auth.php?action=update_profile', {
      method: 'POST',
      body: formData,
    });
  }

  const payload = {
    nama_profil: namaProfil,
    remove_avatar: removeAvatar,
  };
  if (about !== undefined) {
    payload.about = about;
  }

  return apiRequest('api/auth.php?action=update_profile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export function logoutUser() {
  return apiRequest('api/auth.php?action=logout', {
    method: 'POST',
  });
}

export function registerPublicKeysApi({ identity_key, signed_prekey, one_time_prekey }) {
  return apiRequest('api/keys.php?action=register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identity_key, signed_prekey, one_time_prekey }),
  });
}

export function fetchPublicKeyBundleApi(userId) {
  return apiRequest(`api/keys.php?action=bundle&user_id=${encodeURIComponent(userId)}`);
}

export function fetchKeyVaultApi() {
  return apiRequest('api/keys.php?action=vault');
}

export function saveKeyVaultApi(vault) {
  return apiRequest('api/keys.php?action=save_vault', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ vault }),
  });
}

export function fetchVapidPublicKeyApi() {
  return apiRequest('api/notifications.php?action=vapid_public_key');
}

export function subscribePushApi(subscription) {
  return apiRequest('api/notifications.php?action=subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription }),
  });
}

export function unsubscribePushApi(endpoint = '') {
  return apiRequest('api/notifications.php?action=unsubscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint }),
  });
}

export function sendTestPushApi() {
  return apiRequest('api/notifications.php?action=test', {
    method: 'POST',
  });
}

export function fetchContacts() {
  return apiRequest('api/contacts.php?action=list');
}

export function addContactApi(phone, namaKontak) {
  return apiRequest('api/contacts.php?action=add', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone, nama_kontak: namaKontak }),
  });
}

export function startConversation(contactId) {
  return apiRequest('api/contacts.php?action=start_conversation', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ contact_id: contactId }),
  });
}

export function fetchMessages(conversationId, sinceId = 0) {
  let url = `api/messages.php?conversation_id=${encodeURIComponent(conversationId)}`;
  if (sinceId > 0) {
    url += `&since_id=${encodeURIComponent(sinceId)}`;
  }
  return apiRequest(url);
}

export function sendMessageApi(conversationId, messageText) {
  return apiRequest('api/messages.php?action=send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      conversation_id: conversationId,
      message_text: messageText,
    }),
  });
}

export function fetchStatusFeed() {
  return apiRequest('api/status.php?action=feed');
}

export function createStatusApi({
  jenis_status,
  isi_status,
  warna_latar,
  privasi,
  audiens_ids = [],
  mediaFile = null,
}) {
  if (jenis_status === 'media' && mediaFile) {
    const formData = new FormData();
    formData.append('jenis_status', 'media');
    formData.append('isi_status', isi_status || '');
    formData.append('privasi', privasi || 'semua_kontak');
    formData.append('audiens_ids', audiens_ids.join(','));
    formData.append('media_file', mediaFile);

    return apiRequest('api/status.php?action=create', {
      method: 'POST',
      body: formData,
    });
  }

  return apiRequest('api/status.php?action=create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      jenis_status: jenis_status || 'teks',
      isi_status: isi_status || '',
      warna_latar: warna_latar || '#075e54',
      privasi: privasi || 'semua_kontak',
      audiens_ids,
    }),
  });
}

export function markStatusViewed(statusId) {
  return apiRequest('api/status.php?action=view', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status_id: statusId }),
  });
}

export function deleteStatusApi(statusId) {
  return apiRequest('api/status.php?action=delete', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status_id: statusId }),
  });
}

export function fetchStatusContacts() {
  return apiRequest('api/status.php?action=contacts');
}
