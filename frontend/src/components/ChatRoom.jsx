import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ChevronLeft,
  Info,
  Lock,
  MessageSquarePlus,
  MoreVertical,
  Palette,
  Phone,
  User,
  UserPlus,
  WifiOff,
  X,
} from 'lucide-react';
import { Y2K_THEMES } from '../data/themes';
import {
  RetroAvatar,
  RetroCircleButton,
  RetroOrbButton,
  RetroPillButton,
  RetroWordmark,
  TickIcon,
  Y2KEmptyChatSticker,
} from './RetroUI';

/**
 * Group consecutive incoming messages from the other party so avatars & sender
 * labels match ui-references/new-ui-1.jpg cleanly.
 */
function groupMessages(messages) {
  const groups = [];
  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i];
    const prev = groups[groups.length - 1];
    if (msg.from === 'them' && prev && prev.from === 'them') {
      prev.items.push(msg);
    } else if (msg.from === 'them') {
      groups.push({ from: 'them', key: `in-${msg.id}`, items: [msg] });
    } else {
      groups.push({ from: 'me', key: `out-${msg.id}`, items: [msg] });
    }
  }
  return groups;
}

const ChatComposer = memo(function ChatComposer({
  sendFill,
  isSending,
  onSendMessage,
}) {
  const [text, setText] = useState('');
  const [isSwooshing, setIsSwooshing] = useState(false);
  const swooshTimerRef = useRef(null);

  useEffect(() => {
    return () => clearTimeout(swooshTimerRef.current);
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || isSending) return;
    setIsSwooshing(true);
    clearTimeout(swooshTimerRef.current);
    swooshTimerRef.current = setTimeout(() => setIsSwooshing(false), 390);
    setText('');
    const ok = await onSendMessage(trimmed);
    if (!ok) {
      setText(trimmed);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="px-3.5 md:px-5 pt-3 y2k-safe-bottom-composer shrink-0 border-t-[1.5px] border-[#111300] relative z-10 transition-colors duration-200"
      style={{ backgroundColor: 'var(--y2k-composer-bg)' }}
    >
      <div className="w-full rounded-full bg-white border-[1.5px] border-[#111300] pl-4 pr-2 py-1.5 flex items-center gap-2 focus-within:ring-2 focus-within:ring-[#111300]/15">
        <input
          id="chat-input-field"
          name="message"
          type="text"
          autoComplete="off"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Ketik pesan terenkripsi..."
          className="w-full bg-transparent text-[14px] font-medium text-[#111300] placeholder-[#8b9085] focus:outline-none py-1"
        />

        <button
          type="submit"
          disabled={isSending || !text.trim()}
          aria-label="Kirim pesan"
          className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-transform hover:scale-105 active:scale-95 disabled:opacity-45 disabled:cursor-not-allowed overflow-hidden"
        >
          <svg
            width="23"
            height="23"
            viewBox="0 0 24 24"
            fill={sendFill}
            stroke="#111300"
            strokeWidth="1.8"
            strokeLinejoin="round"
            strokeLinecap="round"
            className={isSwooshing ? 'y2k-plane-swoosh' : ''}
          >
            <path d="M22 2L11 13" />
            <path d="M22 2L15 22L11 13L2 9L22 2Z" />
          </svg>
        </button>
      </div>
    </form>
  );
});

export const ChatRoom = memo(function ChatRoom({
  activeContact,
  activeTheme,
  onSelectTheme,
  isOnline = true,
  pendingQueueCount = 0,
  isLoadingMessages,
  isSendingMessage,
  onSendMessage,
  onMobileBack,
  onCloseChat,
  onOpenNewChat,
  onSaveContact,
}) {
  const scrollRef = useRef(null);
  const menuRef = useRef(null);
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [showChatMenu, setShowChatMenu] = useState(false);
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [showSaveContactForm, setShowSaveContactForm] = useState(false);
  const [saveContactName, setSaveContactName] = useState('');
  const [isSavingContact, setIsSavingContact] = useState(false);

  useEffect(() => {
    if (!isLoadingMessages) {
      setShowSkeleton(false);
      return undefined;
    }
    const timer = setTimeout(() => setShowSkeleton(true), 180);
    return () => clearTimeout(timer);
  }, [isLoadingMessages]);

  const messageGroups = useMemo(
    () => groupMessages(activeContact?.messages || []),
    [activeContact?.messages]
  );

  const scrollToBottom = useCallback((smooth = false) => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: smooth ? 'smooth' : 'auto',
    });
  }, []);

  useEffect(() => {
    scrollToBottom(false);
    setShowScrollDown(false);
    setShowChatMenu(false);
    setShowSaveContactForm(false);
    setSaveContactName('');
  }, [activeContact?.id, activeContact?.messages?.length, scrollToBottom]);

  const handleSaveUnknownContact = async (e) => {
    e.preventDefault();
    const trimmed = saveContactName.trim();
    if (!trimmed || !activeContact?.phone || !onSaveContact) return;
    setIsSavingContact(true);
    try {
      const ok = await onSaveContact(activeContact.phone, trimmed, { openAfterSave: false });
      if (ok) {
        setShowSaveContactForm(false);
        setSaveContactName('');
      }
    } finally {
      setIsSavingContact(false);
    }
  };

  useEffect(() => {
    if (!showChatMenu) return undefined;
    const handleOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setShowChatMenu(false);
      }
    };
    const handleKey = (e) => {
      if (e.key === 'Escape') setShowChatMenu(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [showChatMenu]);

  const handleScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollDown(distanceFromBottom > 120);
  }, []);

  if (!activeContact) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 y2k-chat-canvas relative overflow-hidden">
        <div className="y2k-chat-header-bg absolute inset-x-0 top-0 h-28 pointer-events-none" />
        <div className="relative z-10 y2k-modal-card rounded-[28px] p-8 max-w-sm w-full text-center flex flex-col items-center gap-4">
          <RetroWordmark text="WhatsApp" orbit />
          <p className="text-xs font-semibold leading-relaxed text-[var(--y2k-ink-soft)]">
            Pilih salah satu percakapan di sebelah kiri atau mulai obrolan baru untuk mengirim pesan terenkripsi end-to-end.
          </p>
          <RetroPillButton
            onClick={onOpenNewChat}
            className="w-full py-3 mt-1 y2k-glint-auto"
          >
            <MessageSquarePlus className="w-4 h-4" />
            <span>Mulai Obrolan Baru</span>
          </RetroPillButton>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-white relative">
      {/* Top Smooth Gradient Header (new-ui-1.jpg, no scanlines) */}
      <header className="y2k-chat-header-bg px-3.5 md:px-5 pt-3.5 pb-5 shrink-0 flex items-center justify-between gap-3 relative z-20">
        <div className="flex items-center gap-2.5 md:gap-3 min-w-0">
          <RetroCircleButton
            onClick={onMobileBack}
            aria-label="Kembali ke daftar chat"
            className="md:hidden"
          >
            <ChevronLeft className="w-5 h-5" strokeWidth={2.2} />
          </RetroCircleButton>

          <RetroAvatar
            initials={activeContact.initials}
            seed={activeContact.contactId || activeContact.name}
            photoUrl={activeContact.photoUrl}
            alt={activeContact.name}
            size="md"
          />

          <div className="min-w-0">
            <h2 className="text-[16px] md:text-[17px] font-extrabold tracking-tight text-[#111300] truncate leading-tight">
              {activeContact.name}
            </h2>
            <p
              className="text-[11px] font-bold truncate mt-0.5 flex items-center gap-1.5"
              style={{
                color:
                  activeContact.statusText === 'Online'
                    ? 'var(--y2k-chat-hdr-sub)'
                    : 'var(--y2k-ink-soft)',
              }}
            >
              {activeContact.statusText === 'Online' && (
                <span className="y2k-online-dot" aria-hidden="true" />
              )}
              <span className="truncate">{activeContact.statusText}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 relative" ref={menuRef}>
          {/* Quick Y2K Theme Switcher Pill on Desktop */}
          <div
            className="hidden lg:flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-white border-[1.5px] border-[#111300]"
            title="Ganti Tema Warna Y2K"
          >
            {Y2K_THEMES.map((t) => {
              const selected = t.id === activeTheme.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => onSelectTheme(t)}
                  title={`Tema ${t.label}`}
                  aria-label={`Tema ${t.label}`}
                  className={`w-4 h-4 rounded-full border-[1.5px] border-[#111300] cursor-pointer transition-transform ${
                    selected ? 'scale-115 ring-2 ring-[#111300]/25 y2k-swatch-pop' : 'opacity-75 hover:opacity-100'
                  }`}
                  style={{ background: t.swatch }}
                />
              );
            })}
          </div>

          <RetroCircleButton
            onClick={() => setShowChatMenu((prev) => !prev)}
            aria-label="Info kontak dan opsi chat"
            aria-expanded={showChatMenu}
            title="Info Kontak & Opsi Chat"
          >
            <MoreVertical className="w-4 h-4" strokeWidth={2.2} />
          </RetroCircleButton>

          {/* Chat-Specific Dropdown Menu (distinct from Sidebar Settings!) */}
          {showChatMenu && (
            <div className="absolute right-0 top-12 w-64 y2k-modal-card y2k-dropdown-pop rounded-[22px] p-3.5 z-30 bg-white space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b-[1.5px] border-dashed border-[#111300]/20">
                <div className="flex items-center gap-2.5 min-w-0">
                  <RetroAvatar
                    initials={activeContact.initials}
                    seed={activeContact.contactId || activeContact.name}
                    photoUrl={activeContact.photoUrl}
                    alt={activeContact.name}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-[#111300] truncate">
                      {activeContact.name}
                    </div>
                    <div className="text-[10.5px] font-semibold text-[var(--y2k-ink-muted)] truncate">
                      {activeContact.statusText}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowChatMenu(false)}
                  aria-label="Tutup menu chat"
                  className="text-[var(--y2k-ink-soft)] hover:text-[#111300] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="space-y-1.5 text-xs">
                <div className="flex items-center gap-2 text-[var(--y2k-ink-soft)] font-semibold">
                  <User className="w-3.5 h-3.5 text-[#111300] shrink-0" />
                  <span className="truncate">Info Kontak</span>
                </div>
                <div className="flex items-center gap-2 text-[#111300] font-bold pl-5">
                  <Phone className="w-3 h-3 text-[var(--y2k-ink-soft)] shrink-0" />
                  <span className="truncate">{activeContact.phone || 'Nomor tidak tersedia'}</span>
                </div>
                {!activeContact.isSavedContact && activeContact.profileName && (
                  <div className="text-[11px] font-semibold text-[var(--y2k-ink-muted)] pl-5 truncate">
                    ~{activeContact.profileName}
                  </div>
                )}
                {activeContact.about && (
                  <div className="flex items-start gap-2 text-[11px] font-medium text-[var(--y2k-ink-soft)] pl-5 leading-snug">
                    <Info className="w-3 h-3 text-[var(--y2k-ink-muted)] shrink-0 mt-0.5" />
                    <span className="break-words">{activeContact.about}</span>
                  </div>
                )}
              </div>

              <div className="pt-2.5 border-t-[1.5px] border-dashed border-[#111300]/20 space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[var(--y2k-ink-soft)]">
                  <Palette className="w-3 h-3 text-[#111300]" />
                  <span>Tema Warna</span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {Y2K_THEMES.map((t) => {
                    const selected = t.id === activeTheme.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => onSelectTheme(t)}
                        className={`p-1.5 rounded-xl flex flex-col items-center gap-1 cursor-pointer ${
                          selected ? 'y2k-list-row-active' : 'y2k-list-row'
                        }`}
                      >
                        <span
                          className="w-5 h-5 rounded-full border-[1.5px] border-[#111300] block"
                          style={{ background: t.swatch }}
                        />
                        <span className="text-[9.5px] font-extrabold text-[#111300] leading-none">
                          {t.label.split(' ')[0]}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  setShowChatMenu(false);
                  if (onCloseChat) onCloseChat();
                }}
                className="w-full py-2 rounded-xl border-[1.5px] border-[#111300] bg-[var(--y2k-paper-tint)] hover:bg-[var(--y2k-row-hover)] text-xs font-extrabold text-[#111300] cursor-pointer"
              >
                Tutup Obrolan
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Scrollable Messages Area (Y2K Dot-Grid Canvas + Comfortable Reading Measure) */}
      <div
        ref={scrollRef}
        id="chat-messages-scroll"
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto no-scrollbar px-3.5 md:px-6 pt-1 pb-6 y2k-chat-canvas flex flex-col"
      >
        <div className="max-w-[860px] mx-auto w-full flex-1 flex flex-col gap-3">
        <div className="flex justify-center my-1">
          <div className="px-3.5 py-1.5 rounded-full border-[1.5px] border-dashed border-[#111300] bg-white/90 max-w-[92%] md:max-w-[78%] text-center flex items-center justify-center gap-1.5 shadow-[0_1.5px_0_rgba(17,19,0,0.12)]">
            <Lock className="w-3 h-3 text-[#111300] shrink-0" strokeWidth={2.3} />
            <span className="text-[11px] font-semibold leading-snug text-[var(--y2k-ink-soft)]">
              Pesan dienkripsi secara <strong className="text-[#111300]">end-to-end</strong>. Hanya Anda dan{' '}
              {activeContact.name} yang dapat membacanya.
            </span>
          </div>
        </div>

        {!activeContact.isSavedContact && onSaveContact && (
          <div className="flex justify-center">
            <div className="y2k-panel rounded-2xl px-3.5 py-2.5 bg-white max-w-md w-full space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] font-bold text-[var(--y2k-ink-soft)]">
                  Pengirim ini belum tersimpan di kontak Anda.
                </span>
                {!showSaveContactForm && (
                  <RetroPillButton
                    onClick={() => {
                      setSaveContactName(activeContact.profileName || '');
                      setShowSaveContactForm(true);
                    }}
                    className="px-3 py-1 text-[11px]"
                  >
                    <UserPlus className="w-3 h-3" />
                    <span>Simpan Kontak</span>
                  </RetroPillButton>
                )}
              </div>
              {showSaveContactForm && (
                <form onSubmit={handleSaveUnknownContact} className="flex items-center gap-1.5">
                  <input
                    type="text"
                    maxLength={100}
                    autoFocus
                    value={saveContactName}
                    onChange={(e) => setSaveContactName(e.target.value)}
                    placeholder="Nama kontak pilihan Anda..."
                    className="flex-1 y2k-input px-3 py-1.5 rounded-xl text-xs font-semibold"
                  />
                  <RetroPillButton
                    type="submit"
                    disabled={isSavingContact || !saveContactName.trim()}
                    className="px-3 py-1.5 text-[11px]"
                  >
                    {isSavingContact ? '...' : 'Simpan'}
                  </RetroPillButton>
                  <button
                    type="button"
                    onClick={() => setShowSaveContactForm(false)}
                    aria-label="Batal"
                    className="p-1 text-[var(--y2k-ink-muted)] hover:text-[#111300] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </form>
              )}
            </div>
          </div>
        )}

        {(!isOnline || pendingQueueCount > 0) && (
          <div className="flex justify-center">
            <div className="px-3.5 py-1.5 rounded-full border-[1.5px] border-[#111300] bg-amber-100 text-[#111300] text-[11px] font-bold flex items-center gap-1.5 shadow-[0_2px_0_#111300]">
              <WifiOff className="w-3.5 h-3.5 shrink-0" />
              <span>
                {!isOnline
                  ? 'Mode offline — pesan baru masuk antrean lokal & otomatis terkirim saat online.'
                  : `Mengirim ${pendingQueueCount} pesan dari antrean offline...`}
              </span>
            </div>
          </div>
        )}

        {isLoadingMessages && activeContact.messages.length === 0 ? (
          showSkeleton ? (
            <div
              className="my-auto py-8 space-y-3.5 max-w-md w-full mx-auto y2k-modal-backdrop"
              aria-label="Memuat pesan terenkripsi"
            >
              <div className="flex items-end gap-2">
                <div className="w-8 h-8 rounded-full border-[1.5px] border-[#111300]/20 y2k-skeleton shrink-0" />
                <div className="h-11 w-52 rounded-[0_20px_20px_20px] border-[1.5px] border-[#111300]/20 y2k-skeleton" />
              </div>
              <div className="flex justify-end">
                <div className="h-11 w-44 rounded-[20px_0_20px_20px] border-[1.5px] border-[#111300]/20 y2k-skeleton" />
              </div>
              <div className="flex items-end gap-2">
                <div className="w-8 h-8 rounded-full border-[1.5px] border-[#111300]/20 y2k-skeleton shrink-0" />
                <div className="h-14 w-60 rounded-[0_20px_20px_20px] border-[1.5px] border-[#111300]/20 y2k-skeleton" />
              </div>
            </div>
          ) : null
        ) : activeContact.messages.length === 0 ? (
          <div className="my-auto flex flex-col items-center justify-center text-center py-10 gap-2.5">
            <Y2KEmptyChatSticker className="y2k-wordmark-float" />
            <p className="text-xs font-extrabold text-[#111300]">
              Belum ada pesan dengan {activeContact.name}
            </p>
            <p className="text-[11.5px] font-semibold text-[var(--y2k-ink-muted)] max-w-xs">
              Ketik pesan pertama Anda di bawah untuk memulai percakapan terenkripsi.
            </p>
          </div>
        ) : (
          <div id="chat-messages-list" className="flex flex-col gap-3">
            {messageGroups.map((group) => {
              if (group.from === 'them') {
                return (
                  <div key={group.key} className="flex items-start gap-2.5">
                    <div className="pt-5 shrink-0">
                      <RetroAvatar
                        initials={activeContact.initials}
                        seed={activeContact.contactId || activeContact.name}
                        photoUrl={activeContact.photoUrl}
                        alt={activeContact.name}
                        size="sm"
                      />
                    </div>

                    <div className="flex flex-col gap-2 min-w-0 max-w-[78%] md:max-w-[68%]">
                      <span className="text-[12px] font-extrabold text-[#111300] leading-none">
                        {activeContact.name}
                      </span>

                      {group.items.map((msg, idx) => {
                        const nextMsg = group.items[idx + 1];
                        const showTime = !nextMsg || nextMsg.time !== msg.time;
                        return (
                          <div key={msg.id} className="flex items-end gap-1.5">
                            <div className="y2k-bubble-in y2k-bubble-in-anim px-4 py-2.5 text-[14px] leading-[1.45] font-semibold break-words">
                              {msg.text}
                            </div>
                            {showTime && msg.time && (
                              <span className="text-[11px] font-bold text-[var(--y2k-ink-muted)] tabular-nums shrink-0 pb-0.5">
                                {msg.time}
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              }

              const msg = group.items[0];
              return (
                <div key={group.key} className="flex justify-end items-end gap-1.5">
                  <div className="flex items-center gap-1 shrink-0 pb-0.5">
                    <TickIcon tick={msg.tick} />
                    {msg.time && (
                      <span className="text-[11px] font-bold text-[var(--y2k-ink-muted)] tabular-nums">
                        {msg.time}
                      </span>
                    )}
                  </div>

                  <div className="y2k-bubble-out y2k-bubble-out-anim max-w-[76%] md:max-w-[66%] px-4 py-2.5 text-[14px] leading-[1.45] font-semibold break-words">
                    {msg.text}
                  </div>
                </div>
              );
            })}
          </div>
        )}
        </div>
      </div>

      {/* Floating Scroll-to-Bottom Glossy Orb (new-ui-1.jpg) */}
      {showScrollDown && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[78px] z-20 flex justify-center">
          <RetroOrbButton
            onClick={() => scrollToBottom(true)}
            aria-label="Gulir ke pesan terbaru"
            title="Ke pesan terbaru"
            className="pointer-events-auto w-10 h-10 y2k-fab-pop"
          >
            <ArrowDown className="w-5 h-5 y2k-bob-down" strokeWidth={2.2} />
          </RetroOrbButton>
        </div>
      )}

      {/* Solid Neon Composer Bar (new-ui-1.jpg) */}
      <ChatComposer
        sendFill={activeTheme.sendFill}
        isSending={isSendingMessage}
        onSendMessage={onSendMessage}
      />
    </div>
  );
});
