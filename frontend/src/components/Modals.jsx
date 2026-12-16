import React, { memo, useEffect, useRef, useState } from 'react';
import { Bell, BellOff, Camera, LogOut, Palette, Send, Trash2, UserPlus, X } from 'lucide-react';
import { Y2K_THEMES } from '../data/themes';
import {
  RetroAvatar,
  RetroCircleButton,
  RetroPillButton,
} from './RetroUI';

export const NewChatModal = memo(function NewChatModal({
  open,
  contacts,
  onClose,
  onSelectContact,
  onAddContact,
}) {
  const [newPhone, setNewPhone] = useState('');
  const [newName, setNewName] = useState('');
  const [addError, setAddError] = useState('');
  const [isAdding, setIsAdding] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    setAddError('');
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const savedContacts = contacts.filter((c) => c.isSavedContact !== false);

  const handleSubmitAdd = async (e) => {
    e.preventDefault();
    const phone = newPhone.trim();
    const name = newName.trim();
    if (!phone || !name) {
      setAddError('Masukkan nomor telepon dan nama kontak.');
      return;
    }
    setAddError('');
    setIsAdding(true);
    try {
      const ok = await onAddContact(phone, name, { openAfterSave: true });
      if (ok) {
        setNewPhone('');
        setNewName('');
      }
    } catch (err) {
      setAddError(err.message || 'Gagal menambahkan kontak.');
    } finally {
      setIsAdding(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#111300]/35 backdrop-blur-[2px] flex items-center justify-center p-4 y2k-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="y2k-modal-card y2k-sticker-pop rounded-[26px] w-full max-w-md overflow-hidden max-h-[90dvh] flex flex-col">
        <div className="y2k-sidebar-header-bg px-5 py-3.5 border-b-[1.5px] border-[#111300] flex items-center justify-between shrink-0">
          <h3 className="text-sm font-extrabold text-[#111300]">Kontak &amp; Chat Baru</h3>
          <RetroCircleButton
            onClick={onClose}
            aria-label="Tutup daftar kontak"
            className="w-8 h-8"
          >
            <X className="w-4 h-4" strokeWidth={2.4} />
          </RetroCircleButton>
        </div>

        <div className="p-4 space-y-4 overflow-y-auto no-scrollbar bg-white">
          {/* Form Tambah Kontak Baru */}
          <form
            onSubmit={handleSubmitAdd}
            className="p-3.5 rounded-2xl border-[1.5px] border-[#111300] bg-[var(--y2k-paper-tint)] space-y-2.5"
          >
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--y2k-ink-soft)] flex items-center gap-1.5">
              <UserPlus className="w-3.5 h-3.5 text-[#111300]" />
              <span>Tambah Kontak Baru</span>
            </div>
            <div className="space-y-2">
              <input
                type="tel"
                value={newPhone}
                onChange={(e) => {
                  setNewPhone(e.target.value);
                  setAddError('');
                }}
                placeholder="Nomor telepon (mis. 081234567890)"
                className="w-full y2k-input px-3.5 py-2 rounded-xl text-xs font-semibold bg-white"
              />
              <input
                type="text"
                maxLength={100}
                value={newName}
                onChange={(e) => {
                  setNewName(e.target.value);
                  setAddError('');
                }}
                placeholder="Nama kontak (sesuai pilihan Anda)"
                className="w-full y2k-input px-3.5 py-2 rounded-xl text-xs font-semibold bg-white"
              />
            </div>
            {addError && (
              <p className="text-[11px] font-bold text-rose-700 px-0.5">{addError}</p>
            )}
            <RetroPillButton
              type="submit"
              disabled={isAdding}
              className="w-full py-2 text-xs"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>{isAdding ? 'Menyimpan...' : 'Simpan Kontak & Mulai Chat'}</span>
            </RetroPillButton>
          </form>

          {/* Daftar Kontak Tersimpan */}
          <div className="space-y-2">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--y2k-ink-soft)] px-1">
              Kontak Tersimpan ({savedContacts.length})
            </div>
            {savedContacts.length === 0 ? (
              <div className="text-center py-5 text-xs font-semibold text-[var(--y2k-ink-muted)]">
                Belum ada kontak tersimpan. Tambahkan nomor telepon terdaftar di atas untuk mulai chat.
              </div>
            ) : (
              savedContacts.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onSelectContact(c.id)}
                  className="w-full p-2.5 y2k-list-row flex items-center gap-3 text-left cursor-pointer"
                >
                  <RetroAvatar
                    initials={c.initials}
                    seed={c.contactId || c.name}
                    photoUrl={c.photoUrl}
                    alt={c.name}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#111300] truncate">
                      {c.name}
                    </div>
                    <div className="text-[11px] font-medium text-[var(--y2k-ink-muted)] truncate">
                      {c.phone || c.statusText}
                    </div>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
});

export const SettingsModal = memo(function SettingsModal({
  open,
  onClose,
  initials,
  displayUserName,
  hasProfilePhoto,
  profilePhotoPreview,
  onProfilePhotoPick,
  onRemoveProfilePhoto,
  phoneDisplay,
  settingsProfileName,
  setSettingsProfileName,
  settingsProfileAbout = '',
  setSettingsProfileAbout,
  isSavingProfile,
  onSaveProfile,
  activeThemeId,
  onSelectTheme,
  pushStatus = { supported: false, permission: 'unsupported', subscribed: false },
  isTogglingPush = false,
  onTogglePush,
  onTestPush,
  onLogout,
}) {
  const settingsFileRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const handleKey = (e) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-[#111300]/35 backdrop-blur-[2px] flex items-center justify-center p-4 y2k-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="y2k-modal-card y2k-sticker-pop rounded-[26px] w-full max-w-md overflow-hidden max-h-[92dvh] flex flex-col">
        <div className="y2k-sidebar-header-bg px-5 py-3.5 border-b-[1.5px] border-[#111300] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <RetroAvatar
              initials={initials}
              seed={displayUserName}
              photoUrl={hasProfilePhoto ? profilePhotoPreview : ''}
              alt={displayUserName}
              size="md"
            />
            <div className="min-w-0">
              <h3 className="text-sm font-extrabold text-[#111300] truncate">
                Profil &amp; Pengaturan
              </h3>
              <p className="text-[11px] font-semibold text-[#111300]/80 truncate">
                {phoneDisplay || 'WhatsApp Account'}
              </p>
            </div>
          </div>

          <RetroCircleButton
            onClick={onClose}
            aria-label="Tutup pengaturan"
            className="w-8 h-8"
          >
            <X className="w-4 h-4" strokeWidth={2.4} />
          </RetroCircleButton>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto no-scrollbar bg-white">
          {/* Edit Foto & Nama Profil */}
          <form onSubmit={onSaveProfile} className="space-y-3">
            <div className="flex items-center gap-3">
              <input
                ref={settingsFileRef}
                type="file"
                accept="image/*"
                onChange={onProfilePhotoPick}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => settingsFileRef.current?.click()}
                className="relative shrink-0 cursor-pointer group"
                title="Ubah foto profil"
              >
                <RetroAvatar
                  initials={initials}
                  seed={displayUserName}
                  photoUrl={hasProfilePhoto ? profilePhotoPreview : ''}
                  alt={displayUserName}
                  size="lg"
                />
                <span
                  className="absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full border-[1.5px] border-[#111300] flex items-center justify-center transition-transform group-hover:scale-110"
                  style={{ backgroundColor: 'var(--y2k-badge-bg)' }}
                >
                  <Camera className="w-3 h-3 text-[#111300]" strokeWidth={2.5} />
                </span>
              </button>
              <div className="flex-1 min-w-0 space-y-1">
                <div className="text-xs font-extrabold text-[#111300]">Foto Profil</div>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => settingsFileRef.current?.click()}
                    className="text-[11px] font-extrabold text-[#111300] underline underline-offset-2 cursor-pointer"
                  >
                    {hasProfilePhoto ? 'Ganti foto' : '+ Unggah foto'}
                  </button>
                  {hasProfilePhoto && (
                    <button
                      type="button"
                      onClick={onRemoveProfilePhoto}
                      className="text-[11px] font-bold text-rose-700 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Hapus</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="settings-profile-name"
                className="block text-[11px] font-extrabold uppercase tracking-wider text-[var(--y2k-ink-soft)]"
              >
                Nama Profil
              </label>
              <input
                id="settings-profile-name"
                name="settings_profile_name"
                type="text"
                maxLength={50}
                value={settingsProfileName}
                onChange={(e) => setSettingsProfileName(e.target.value)}
                placeholder="Nama tampilan Anda"
                className="w-full y2k-input px-3.5 py-2 rounded-2xl text-xs font-semibold"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="settings-profile-about"
                className="block text-[11px] font-extrabold uppercase tracking-wider text-[var(--y2k-ink-soft)]"
              >
                Info / Bio
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="settings-profile-about"
                  name="settings_profile_about"
                  type="text"
                  maxLength={255}
                  value={settingsProfileAbout}
                  onChange={(e) => setSettingsProfileAbout && setSettingsProfileAbout(e.target.value)}
                  placeholder="Hey there! I am using WhatsApp."
                  className="flex-1 y2k-input px-3.5 py-2 rounded-2xl text-xs font-semibold"
                />
                <RetroPillButton
                  type="submit"
                  disabled={isSavingProfile}
                  className="px-4 py-2 text-xs"
                >
                  {isSavingProfile ? '...' : 'Simpan'}
                </RetroPillButton>
              </div>
            </div>
          </form>

          {/* Notifikasi Push Latar Belakang (PWA Service Worker + VAPID) */}
          <div className="pt-3 border-t-[1.5px] border-dashed border-[#111300]/25 space-y-2">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--y2k-ink-soft)] flex items-center gap-1.5">
              {pushStatus.subscribed ? (
                <Bell className="w-3.5 h-3.5 text-[#111300]" />
              ) : (
                <BellOff className="w-3.5 h-3.5 text-[#111300]" />
              )}
              <span>Notifikasi Push (Latar Belakang)</span>
            </div>
            <p className="text-[11px] font-medium text-[var(--y2k-ink-muted)] leading-snug">
              {pushStatus.supported
                ? pushStatus.subscribed
                  ? 'Aktif — pesan masuk tetap mengirim notifikasi meski seluruh tab browser ditutup.'
                  : 'Aktifkan agar pesan masuk tetap muncul sebagai notifikasi meski tab browser ditutup.'
                : 'Memerlukan browser modern dengan HTTPS atau localhost.'}
            </p>
            {pushStatus.supported && (
              <div className="flex items-center gap-2 flex-wrap">
                <RetroPillButton
                  variant={pushStatus.subscribed ? 'silver' : 'accent'}
                  disabled={isTogglingPush}
                  onClick={onTogglePush}
                  className="px-3.5 py-1.5 text-xs"
                >
                  {pushStatus.subscribed ? <BellOff className="w-3.5 h-3.5" /> : <Bell className="w-3.5 h-3.5" />}
                  <span>
                    {isTogglingPush
                      ? 'Memproses...'
                      : pushStatus.subscribed
                      ? 'Nonaktifkan Push'
                      : 'Aktifkan Notifikasi Push'}
                  </span>
                </RetroPillButton>
                {pushStatus.subscribed && onTestPush && (
                  <RetroPillButton
                    variant="silver"
                    disabled={isTogglingPush}
                    onClick={onTestPush}
                    className="px-3 py-1.5 text-xs"
                  >
                    <Send className="w-3 h-3" />
                    <span>Tes Notifikasi</span>
                  </RetroPillButton>
                )}
              </div>
            )}
          </div>

          {/* Tema Warna Y2K */}
          <div className="pt-3 border-t-[1.5px] border-dashed border-[#111300]/25 space-y-2.5">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--y2k-ink-soft)] flex items-center gap-1.5">
              <Palette className="w-3.5 h-3.5 text-[#111300]" />
              <span>Tema Warna Y2K</span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {Y2K_THEMES.map((theme) => {
                const selected = activeThemeId === theme.id;
                return (
                  <button
                    key={theme.id}
                    type="button"
                    onClick={() => onSelectTheme(theme)}
                    className={`p-2.5 rounded-2xl flex flex-col items-center gap-1.5 cursor-pointer transition-all ${
                      selected ? 'y2k-list-row-active' : 'y2k-list-row'
                    }`}
                  >
                    <span
                      className={`w-8 h-8 rounded-full border-[1.5px] border-[#111300] block ${
                        selected ? 'y2k-swatch-pop' : ''
                      }`}
                      style={{ background: theme.swatch }}
                    />
                    <span className="text-[11px] font-extrabold text-[#111300] leading-tight">
                      {theme.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Logout */}
          <RetroPillButton
            variant="danger"
            onClick={onLogout}
            className="w-full py-2.5"
          >
            <LogOut className="w-4 h-4" />
            <span>Keluar dari WhatsApp</span>
          </RetroPillButton>
        </div>
      </div>
    </div>
  );
});
