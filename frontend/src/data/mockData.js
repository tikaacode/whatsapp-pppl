export const COUNTRY_OPTIONS = [
  { code: '+62', label: 'Indonesia', flag: '🇮🇩' },
  { code: '+60', label: 'Malaysia', flag: '🇲🇾' },
  { code: '+65', label: 'Singapura', flag: '🇸🇬' },
];

export const STATUS_BACKGROUNDS = [
  { name: 'Emerald Forest', hex: '#075e54', class: 'from-emerald-700 via-teal-800 to-emerald-950' },
  { name: 'Teal Meadow', hex: '#128c7e', class: 'from-teal-600 via-emerald-700 to-cyan-900' },
  { name: 'Violet Dusk', hex: '#3d0c5a', class: 'from-purple-800 via-fuchsia-800 to-indigo-950' },
  { name: 'Ocean Aurora', hex: '#1b3a4b', class: 'from-sky-800 via-blue-900 to-slate-950' },
  { name: 'Crimson Velvet', hex: '#5c1d24', class: 'from-rose-800 via-red-900 to-slate-950' },
];

export function getInitials(name) {
  const parts = String(name || '?').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'WA';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function getStatusGradientByHex(hex) {
  if (!hex) return null;
  const normalized = String(hex).trim().toLowerCase();
  const match = STATUS_BACKGROUNDS.find((bg) => bg.hex.toLowerCase() === normalized);
  return match ? match.class : null;
}

export function mapBackendStatusToTick(status) {
  if (status === 'dibaca') return 'read';
  if (status === 'diterima') return 'delivered';
  return 'sent';
}

export function formatLastSeen(timestamp) {
  if (!timestamp) return 'Offline';
  const date = new Date(String(timestamp).replace(' ', 'T'));
  if (Number.isNaN(date.getTime())) return 'Offline';

  const now = Date.now();
  const diffMs = now - date.getTime();
  // Dianggap Online bila aktivitas terakhir dalam 75 detik terakhir (toleransi clock skew 60 detik)
  if (diffMs <= 75000 && diffMs >= -60000) {
    return 'Online';
  }

  const hhmm = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);

  if (date.toDateString() === today.toDateString()) {
    return `Terakhir dilihat hari ini pukul ${hhmm}`;
  }
  if (date.toDateString() === yesterday.toDateString()) {
    return `Terakhir dilihat kemarin pukul ${hhmm}`;
  }
  return `Terakhir dilihat ${date.toLocaleDateString('id-ID')} pukul ${hhmm}`;
}
