import React, { useCallback, useDeferredValue, useEffect, useRef, useState } from 'react';
import { MessageSquare, X } from 'lucide-react';
import {
  COUNTRY_OPTIONS,
  STATUS_BACKGROUNDS,
  formatLastSeen,
  getInitials,
  getStatusGradientByHex,
  mapBackendStatusToTick,
} from './data/mockData';
import { DEFAULT_Y2K_THEME_ID, Y2K_THEMES, getY2KTheme } from './data/themes';
import {
  addContactApi,
  checkSession,
  createStatusApi,
  deleteStatusApi,
  fetchContacts,
  fetchMessages,
  fetchStatusContacts,
  fetchStatusFeed,
  logoutUser,
  markStatusViewed,
  sendMessageApi,
  sendOtp,
  startConversation,
  updateProfile,
  verifyOtp,
} from './services/api';
import {
  enqueueOfflineMessage,
  loadCachedContacts,
  loadCachedMessages,
  loadOfflineQueue,
  removeOfflineMessage,
  saveCachedContacts,
  saveCachedMessages,
} from './services/localStore';
import {
  decryptMessageIfNeeded,
  encryptMessageForPeer,
  ensureUserE2eeKeys,
} from './services/e2eeCrypto';
import {
  disablePushNotifications,
  enablePushNotifications,
  getPushStatus,
  registerWhatsNewServiceWorker,
  triggerTestPush,
} from './services/pushNotifications';
import { AmbientY2KCharms, RetroPillButton, RetroWordmark } from './components/RetroUI';
import { AuthFlow } from './components/AuthFlow';
import { Sidebar } from './components/Sidebar';
import { ChatRoom } from './components/ChatRoom';
import {
  StatusComposer,
  StatusGallery,
  StatusPrivacyPane,
  StoryViewerOverlay,
} from './components/StatusPane';
import { NewChatModal, SettingsModal } from './components/Modals';

const THEME_STORAGE_KEY = 'whatsnew_y2k_theme';

function loadSavedThemeId() {
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved && Y2K_THEMES.some((t) => t.id === saved)) {
      return saved;
    }
  } catch {
    // Ignore storage restriction
  }
  return DEFAULT_Y2K_THEME_ID;
}

function normalizeBackendContact(c, existingMessages = []) {
  const isSavedContact = c.is_saved_contact !== undefined ? Boolean(c.is_saved_contact) : true;
  const phone = c.phone || '';
  const name = isSavedContact ? (c.name || phone || 'Kontak') : (phone || c.name || 'Nomor Tidak Dikenal');
  const last = c.last_message || null;
  return {
    id: String(c.contact_id),
    contactId: Number(c.contact_id),
    isSavedContact,
    profileName: c.profile_name || '',
    conversationId:
      c.conversation_id !== null && c.conversation_id !== undefined
        ? Number(c.conversation_id)
        : null,
    name,
    phone,
    about: c.about || '',
    photoUrl: c.avatar || c.foto_profil || '',
    initials: isSavedContact ? getInitials(name) : '#',
    statusText: formatLastSeen(c.last_seen),
    time: last ? last.time : '',
    lastMessageText: last ? last.text : '',
    lastMessageIsMine: Boolean(last?.is_mine),
    lastMessageTick: last ? mapBackendStatusToTick(last.status) : 'sent',
    unread: Number(c.unread_count || 0),
    messages: existingMessages,
  };
}

function mapBackendMessage(m) {
  return {
    id: Number(m.id),
    from: m.is_mine ? 'me' : 'them',
    text: m.text || '',
    time: m.time || '',
    tick: mapBackendStatusToTick(m.status),
  };
}

function compareStatusChronological(a, b) {
  const timeA = a.createdAt ? Date.parse(String(a.createdAt).replace(' ', 'T')) : NaN;
  const timeB = b.createdAt ? Date.parse(String(b.createdAt).replace(' ', 'T')) : NaN;
  if (!Number.isNaN(timeA) && !Number.isNaN(timeB) && timeA !== timeB) {
    return timeA - timeB;
  }
  return (a.id_status || 0) - (b.id_status || 0);
}

function normalizeBackendStatusItem(item, seenOverride) {
  const name = item.nama_pengguna || 'Kontak';
  const hex = item.warna_latar || '#075e54';
  const gradient = getStatusGradientByHex(hex);
  return {
    id: `status-${item.id_status}`,
    id_status: Number(item.id_status),
    userId: Number(item.id_pengguna || 0),
    name,
    photoUrl: item.foto_profil || '',
    initials: getInitials(name),
    time: item.time_ago || 'Baru saja',
    createdAt: item.created_at || '',
    seen: typeof seenOverride === 'boolean' ? seenOverride : Boolean(item.sudah_dilihat),
    jenis_status: item.jenis_status || 'teks',
    path_media: item.path_media || null,
    warna_latar: hex,
    gradient: gradient || 'from-emerald-700 via-teal-800 to-emerald-950',
    hasKnownGradient: Boolean(gradient),
    content: item.isi_status || '',
    viewersCount: Number(item.viewers_count || 0),
    viewers: Array.isArray(item.viewers) ? item.viewers : [],
  };
}

function groupStoriesByUser(flatItems) {
  const map = new Map();
  for (const item of flatItems) {
    const key = item.userId || item.name;
    if (!map.has(key)) {
      map.set(key, []);
    }
    map.get(key).push(item);
  }

  const groups = [];
  for (const [key, list] of map.entries()) {
    const sorted = [...list].sort(compareStatusChronological);
    const latestItem = sorted[sorted.length - 1];
    const firstUnseenIdx = sorted.findIndex((s) => !s.seen);
    groups.push({
      userId: latestItem.userId || key,
      name: latestItem.name,
      initials: latestItem.initials,
      photoUrl: latestItem.photoUrl || '',
      time: latestItem.time,
      items: sorted,
      latestItem,
      count: sorted.length,
      hasUnseen: firstUnseenIdx !== -1,
      firstUnseenIndex: firstUnseenIdx !== -1 ? firstUnseenIdx : 0,
    });
  }

  groups.sort((a, b) => compareStatusChronological(b.latestItem, a.latestItem));
  return groups;
}

export default function App() {
  const otpRefs = useRef([]);
  const toastTimerRef = useRef(null);
  const smsTimerRef = useRef(null);
  const profileFileRef = useRef(null);
  const statusMediaFileRef = useRef(null);
  const openTokenRef = useRef(0);
  const lastMessageIdRef = useRef(0);
  const activeChatIdRef = useRef(null);
  const rightPaneModeRef = useRef('CHAT');
  const authUserIdRef = useRef(null);
  const isFlushingQueueRef = useRef(false);

  // Y2K Light Color Theme State
  const [activeThemeId, setActiveThemeId] = useState(loadSavedThemeId);
  const activeTheme = getY2KTheme(activeThemeId);

  // Session & Auth State
  const [isCheckingSession, setIsCheckingSession] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [authStep, setAuthStep] = useState('PHONE'); // 'PHONE' | 'OTP' | 'PROFILE'
  const [authUser, setAuthUser] = useState(null);

  // Login Form State
  const [countryIndex, setCountryIndex] = useState(0);
  const [showCountryPicker, setShowCountryPicker] = useState(false);
  const [phoneNumber, setPhoneNumber] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [pendingPhone, setPendingPhone] = useState('');

  const [otpDigits, setOtpDigits] = useState(['', '', '', '', '', '']);
  const [otpCountdown, setOtpCountdown] = useState(45);
  const [otpBlockedSeconds, setOtpBlockedSeconds] = useState(0);
  const [isSubmittingAuth, setIsSubmittingAuth] = useState(false);
  const [smsBanner, setSmsBanner] = useState({ visible: false, code: '', phone: '' });

  // Onboarding & Settings Profile State
  const [profileName, setProfileName] = useState('');
  const [settingsProfileName, setSettingsProfileName] = useState('');
  const [settingsProfileAbout, setSettingsProfileAbout] = useState('');
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [hasProfilePhoto, setHasProfilePhoto] = useState(false);
  const [profilePhotoPreview, setProfilePhotoPreview] = useState('');
  const [profilePhotoFile, setProfilePhotoFile] = useState(null);
  const [removeProfilePhoto, setRemoveProfilePhoto] = useState(false);

  // Offline Queue & Web Push State
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingQueue, setPendingQueue] = useState([]);
  const [pushStatus, setPushStatus] = useState({
    supported: false,
    permission: 'default',
    subscribed: false,
  });
  const [isTogglingPush, setIsTogglingPush] = useState(false);

  // Workspace Layout & Navigation State
  const [activeTab, setActiveTab] = useState('CHAT'); // 'CHAT' | 'STATUS'
  const [rightPaneMode, setRightPaneMode] = useState('CHAT'); // 'CHAT' | 'STATUS_GALLERY' | 'STATUS_CREATE' | 'STATUS_PRIVACY'
  const [privacyReturnMode, setPrivacyReturnMode] = useState('STATUS_CREATE');
  const [mobileRightView, setMobileRightView] = useState(null); // null | 'CHAT' | 'STATUS_CREATE' | 'STATUS_PRIVACY' | 'STORY'
  const [showNewChatModal, setShowNewChatModal] = useState(false);
  const [showSettingsModal, setShowSettingsModal] = useState(false);

  // Chats & Messages State
  const [searchQuery, setSearchQuery] = useState('');
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [contacts, setContacts] = useState([]);
  const [activeChatId, setActiveChatId] = useState(null);
  const [isLoadingContacts, setIsLoadingContacts] = useState(false);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [isSendingMessage, setIsSendingMessage] = useState(false);

  // Status 24 Jam State
  const [stories, setStories] = useState([]);
  const [myStatuses, setMyStatuses] = useState([]);
  const [viewingStoryDeck, setViewingStoryDeck] = useState(null);
  const [showViewersDrawer, setShowViewersDrawer] = useState(false);

  const [statusMode, setStatusMode] = useState('teks');
  const [statusBgIndex, setStatusBgIndex] = useState(0);
  const [statusText, setStatusText] = useState('');
  const [statusCaption, setStatusCaption] = useState('');
  const [statusMediaFile, setStatusMediaFile] = useState(null);
  const [statusMediaPreview, setStatusMediaPreview] = useState('');
  const [isPostingStatus, setIsPostingStatus] = useState(false);

  const [statusPrivacy, setStatusPrivacy] = useState('semua_kontak');
  const [statusContacts, setStatusContacts] = useState([]);
  const [selectedAudienceIds, setSelectedAudienceIds] = useState([]);

  const [toast, setToast] = useState({ visible: false, message: '' });

  useEffect(() => {
    activeChatIdRef.current = activeChatId;
  }, [activeChatId]);

  useEffect(() => {
    rightPaneModeRef.current = rightPaneMode;
  }, [rightPaneMode]);

  useEffect(() => {
    authUserIdRef.current = authUser?.id_pengguna ? Number(authUser.id_pengguna) : null;
  }, [authUser]);

  // Pantau status koneksi internet (online / offline) untuk antrean pesan ACT-002
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Daftarkan Service Worker PWA untuk Web Push Notification latar belakang
  useEffect(() => {
    registerWhatsNewServiceWorker().then(() => {
      getPushStatus().then(setPushStatus);
    });
  }, []);

  // Countdown pemblokiran sementara setelah 5x salah OTP (OTPBlocked_Event)
  useEffect(() => {
    if (otpBlockedSeconds <= 0) return undefined;
    const id = setInterval(() => {
      setOtpBlockedSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, [otpBlockedSeconds]);

  // Sinkronkan jumlah & daftar penonton secara live saat StoryViewerOverlay milik sendiri terbuka
  useEffect(() => {
    setViewingStoryDeck((prev) => {
      if (!prev || !prev.isMine) return prev;
      if (myStatuses.length === 0) return null;
      const currentId = prev.items[prev.index]?.id_status;
      const matchedIdx = currentId
        ? myStatuses.findIndex((s) => s.id_status === currentId)
        : -1;
      return {
        ...prev,
        items: myStatuses,
        index: matchedIdx !== -1 ? matchedIdx : Math.min(prev.index, myStatuses.length - 1),
      };
    });
  }, [myStatuses]);

  useEffect(() => {
    document.documentElement.classList.remove('dark');
  }, []);

  const showToast = useCallback((message) => {
    setToast({ visible: true, message });
    clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToast((prev) => ({ ...prev, visible: false }));
    }, 2800);
  }, []);

  const showSmsNotification = useCallback((code, phone) => {
    setSmsBanner({ visible: true, code, phone });
    clearTimeout(smsTimerRef.current);
    smsTimerRef.current = setTimeout(() => {
      setSmsBanner((prev) => ({ ...prev, visible: false }));
    }, 15000);
  }, []);

  const handleSelectTheme = useCallback(
    (theme) => {
      setActiveThemeId(theme.id);
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, theme.id);
      } catch {
        // Ignore storage error
      }
      showToast(`Tema diubah ke ${theme.label}`);
    },
    [showToast]
  );

  const handleSwitchTab = useCallback((tab) => {
    setActiveTab(tab);
    setViewingStoryDeck(null);
    if (tab === 'STATUS') {
      setRightPaneMode('STATUS_GALLERY');
    } else {
      setRightPaneMode('CHAT');
    }
  }, []);

  const selectedCountry = COUNTRY_OPTIONS[countryIndex] || COUNTRY_OPTIONS[0];
  const activeContact = contacts.find((c) => c.id === activeChatId) || null;
  const totalUnread = contacts.reduce((sum, c) => sum + (c.unread || 0), 0);
  const hasUnseenStatus = stories.some((g) => g.hasUnseen);
  const myStatusPosted = myStatuses.length > 0;
  const latestMyStatus = myStatuses.length > 0 ? myStatuses[myStatuses.length - 1] : null;
  const displayUserName = (authUser && authUser.nama_profil) || profileName || 'Pengguna';
  const initials = getInitials(displayUserName);

  const privacyLabels = {
    semua_kontak: 'Kontak saya',
    kecuali_beberapa: 'Kontak kecuali...',
    hanya_terpilih: 'Kontak terpilih',
  };

  useEffect(() => {
    if (authStep !== 'OTP' || isAuthenticated || otpCountdown <= 0) return undefined;
    const id = setInterval(() => {
      setOtpCountdown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(id);
  }, [authStep, isAuthenticated, otpCountdown]);

  const loadBackendStatusFeed = useCallback(async () => {
    try {
      const feedRes = await fetchStatusFeed();
      const d = feedRes.data || {};
      const myList = Array.isArray(d.my_status)
        ? d.my_status
            .map((item) => normalizeBackendStatusItem(item, true))
            .sort(compareStatusChronological)
        : [];
      const recentList = Array.isArray(d.recent_updates)
        ? d.recent_updates.map((item) => normalizeBackendStatusItem(item, false))
        : [];
      const viewedList = Array.isArray(d.viewed_updates)
        ? d.viewed_updates.map((item) => normalizeBackendStatusItem(item, true))
        : [];

      setMyStatuses(myList);
      setStories(groupStoriesByUser([...recentList, ...viewedList]));
    } catch {
      // Ignore transient refresh failure
    }
  }, []);

  const loadMessagesForContact = useCallback(
    async (contact, markUnreadZero = true) => {
      if (!contact) return;
      const uid = authUserIdRef.current;
      const token = ++openTokenRef.current;

      // Hydrate dari cache lokal agar pesan langsung tampil (dan terbaca saat offline)
      if (uid && (!contact.messages || contact.messages.length === 0)) {
        const cached = loadCachedMessages(uid, contact.id);
        if (cached.length > 0) {
          setContacts((prev) =>
            prev.map((c) => (c.id === contact.id && c.messages.length === 0 ? { ...c, messages: cached } : c))
          );
        }
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return;
      }

      setIsLoadingMessages(true);
      try {
        let convId = contact.conversationId;
        if (!convId) {
          const startRes = await startConversation(contact.contactId);
          convId =
            Number(startRes.data?.conversation_id || startRes.data?.id_percakapan || 0) || null;
        }
        if (!convId || token !== openTokenRef.current) return;

        const msgRes = await fetchMessages(convId);
        if (token !== openTokenRef.current) return;

        const rawMapped = (Array.isArray(msgRes.data) ? msgRes.data : []).map(mapBackendMessage);
        const mapped = await Promise.all(
          rawMapped.map(async (m) => ({
            ...m,
            text: await decryptMessageIfNeeded(uid, m.text),
          }))
        );
        if (token !== openTokenRef.current) return;

        lastMessageIdRef.current = mapped.length ? Math.max(...mapped.map((m) => m.id)) : 0;

        // Gabungkan pesan offline pending yang masih menunggu terkirim untuk kontak ini
        const queuedForContact = uid
          ? loadOfflineQueue(uid)
              .filter((q) => q.contactKey === contact.id)
              .map((q) => ({
                id: q.tempId,
                clientId: q.clientId,
                from: 'me',
                text: q.text,
                time: q.time,
                tick: 'pending',
              }))
          : [];
        const mergedMessages = [...mapped, ...queuedForContact];
        const lastMsg = mergedMessages.length ? mergedMessages[mergedMessages.length - 1] : null;

        if (uid) {
          saveCachedMessages(uid, contact.id, mergedMessages);
        }

        setContacts((prev) =>
          prev.map((c) =>
            c.id === contact.id
              ? {
                  ...c,
                  conversationId: convId,
                  unread: markUnreadZero ? 0 : c.unread,
                  time: lastMsg ? lastMsg.time : c.time,
                  lastMessageText: lastMsg ? lastMsg.text : c.lastMessageText,
                  lastMessageIsMine: lastMsg ? lastMsg.from === 'me' : c.lastMessageIsMine,
                  lastMessageTick: lastMsg ? lastMsg.tick : c.lastMessageTick,
                  messages: mergedMessages,
                }
              : c
          )
        );
      } catch (err) {
        if (typeof navigator === 'undefined' || navigator.onLine) {
          showToast(err.message || 'Gagal memuat riwayat percakapan');
        }
      } finally {
        if (token === openTokenRef.current) {
          setIsLoadingMessages(false);
        }
      }
    },
    [showToast]
  );

  const loadWorkspaceData = useCallback(
    async ({ autoSelectFirst = false } = {}) => {
      const uid = authUserIdRef.current;

      // Hydrate dari cache lokal agar daftar chat langsung tampil bahkan saat offline
      if (uid) {
        const cached = loadCachedContacts(uid);
        if (cached.length > 0) {
          setContacts((prev) => (prev.length === 0 ? cached : prev));
        }
        setPendingQueue(loadOfflineQueue(uid));
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setIsLoadingContacts(false);
        return;
      }

      setIsLoadingContacts(true);
      let loadedContacts = [];
      try {
        const contactsRes = await fetchContacts();
        const rows = Array.isArray(contactsRes.data) ? contactsRes.data : [];
        const normalized = rows.map((row) => normalizeBackendContact(row, []));
        loadedContacts = await Promise.all(
          normalized.map(async (c) => ({
            ...c,
            lastMessageText: c.lastMessageText
              ? await decryptMessageIfNeeded(uid, c.lastMessageText)
              : '',
          }))
        );
        setContacts((prev) => {
          const msgMap = new Map(prev.map((p) => [p.id, p.messages || []]));
          const openChatId = rightPaneModeRef.current === 'CHAT' ? activeChatIdRef.current : null;
          const merged = loadedContacts.map((item) => {
            const existingMsgs = msgMap.get(item.id) || (uid ? loadCachedMessages(uid, item.id) : []);
            return {
              ...item,
              unread: openChatId && item.id === openChatId ? 0 : item.unread,
              messages: existingMsgs,
            };
          });
          if (uid) {
            saveCachedContacts(uid, merged);
          }
          return merged;
        });
      } catch {
        // Keep current/cached contacts
      } finally {
        setIsLoadingContacts(false);
      }

      const isDesktopViewport = typeof window !== 'undefined' && window.innerWidth >= 768;
      if (autoSelectFirst && isDesktopViewport && loadedContacts.length > 0) {
        const params = new URLSearchParams(window.location.search);
        const deepLinkChat = params.get('chat');
        const target =
          (deepLinkChat && loadedContacts.find((c) => c.id === deepLinkChat)) ||
          loadedContacts.find((c) => c.id === activeChatIdRef.current) ||
          loadedContacts[0];
        setActiveChatId(target.id);
        loadMessagesForContact(target, true);
      } else if (
        activeChatIdRef.current &&
        loadedContacts.length > 0 &&
        !loadedContacts.some((c) => c.id === activeChatIdRef.current)
      ) {
        setActiveChatId(null);
      }

      await loadBackendStatusFeed();

      try {
        const statusContactsRes = await fetchStatusContacts();
        if (Array.isArray(statusContactsRes.data)) {
          setStatusContacts(statusContactsRes.data);
        }
      } catch {
        // Optional
      }
    },
    [loadBackendStatusFeed, loadMessagesForContact]
  );

  // Initial session check on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const me = await checkSession();
        if (!cancelled && me.authenticated && me.data) {
          setAuthUser(me.data);
          const savedPhoto = me.data.foto_profil || '';
          setHasProfilePhoto(Boolean(savedPhoto));
          setProfilePhotoPreview(savedPhoto);

          if (me.data.needs_profile_setup) {
            setProfileName('');
            setSettingsProfileName('');
            setSettingsProfileAbout(me.data.about || '');
            setAuthStep('PROFILE');
            setIsAuthenticated(false);
          } else {
            authUserIdRef.current = Number(me.data.id_pengguna);
            setProfileName(me.data.nama_profil || '');
            setSettingsProfileName(me.data.nama_profil || '');
            setSettingsProfileAbout(me.data.about || '');
            setIsAuthenticated(true);
            await ensureUserE2eeKeys(Number(me.data.id_pengguna));
            getPushStatus().then(setPushStatus);
            await loadWorkspaceData({ autoSelectFirst: true });
          }
        }
      } catch {
        // Unauthenticated stays on login flow
      } finally {
        if (!cancelled) {
          setIsCheckingSession(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [loadWorkspaceData]);

  // Background refresh for contacts & statuses while authenticated
  useEffect(() => {
    if (!isAuthenticated) return undefined;
    const id = setInterval(() => {
      if (!document.hidden) {
        loadWorkspaceData();
      }
    }, 10000);
    return () => clearInterval(id);
  }, [isAuthenticated, loadWorkspaceData]);

  // Refresh status feed whenever switching to Status tab
  useEffect(() => {
    if (isAuthenticated && activeTab === 'STATUS') {
      loadBackendStatusFeed();
    }
  }, [isAuthenticated, activeTab, loadBackendStatusFeed]);

  // Real-time message polling for active conversation
  useEffect(() => {
    if (!isAuthenticated || rightPaneMode !== 'CHAT' || !activeContact?.conversationId) {
      return undefined;
    }
    const convId = activeContact.conversationId;
    const targetContactId = activeContact.id;

    const id = setInterval(async () => {
      if (document.hidden || !convId) return;
      try {
        const res = await fetchMessages(convId, lastMessageIdRef.current);
        const rawList = Array.isArray(res.data) ? res.data : [];
        const readSet = new Set(Array.isArray(res.read_ids) ? res.read_ids.map(Number) : []);
        const deliveredSet = new Set(
          Array.isArray(res.delivered_ids) ? res.delivered_ids.map(Number) : []
        );

        const uid = authUserIdRef.current;
        const incoming = await Promise.all(
          rawList.map(mapBackendMessage).map(async (m) => ({
            ...m,
            text: await decryptMessageIfNeeded(uid, m.text),
          }))
        );
        if (incoming.length > 0) {
          lastMessageIdRef.current = Math.max(
            lastMessageIdRef.current,
            ...incoming.map((m) => m.id)
          );
        }

        if (incoming.length === 0 && readSet.size === 0 && deliveredSet.size === 0) {
          return;
        }

        setContacts((prev) =>
          prev.map((c) => {
            if (c.id !== targetContactId) return c;

            let receiptsChanged = false;
            const updatedExisting = c.messages.map((m) => {
              if (m.from !== 'me') return m;
              const nextTick = readSet.has(m.id)
                ? 'read'
                : deliveredSet.has(m.id) && m.tick === 'sent'
                ? 'delivered'
                : m.tick;
              if (nextTick !== m.tick) {
                receiptsChanged = true;
                return { ...m, tick: nextTick };
              }
              return m;
            });

            const seenIds = new Set(updatedExisting.map((m) => m.id));
            const fresh = incoming.filter((m) => !seenIds.has(m.id));
            if (fresh.length === 0 && !receiptsChanged) return c;

            const merged = [...updatedExisting, ...fresh];
            if (uid) {
              saveCachedMessages(uid, c.id, merged);
            }
            const lastItem = merged[merged.length - 1];
            return {
              ...c,
              time: lastItem?.time || c.time,
              lastMessageText: lastItem ? lastItem.text : c.lastMessageText,
              lastMessageIsMine: lastItem ? lastItem.from === 'me' : c.lastMessageIsMine,
              lastMessageTick: lastItem ? lastItem.tick : c.lastMessageTick,
              messages: merged,
            };
          })
        );
      } catch {
        // Ignore transient poll error
      }
    }, 3000);

    return () => clearInterval(id);
  }, [isAuthenticated, rightPaneMode, activeContact?.conversationId, activeContact?.id]);

  // Auth handlers
  const requestOtpCode = async (isResend = false) => {
    if (otpBlockedSeconds > 0) {
      return;
    }
    if (isResend && otpCountdown > 0) {
      return;
    }
    const digitsOnly = phoneNumber.replace(/\D/g, '');
    if (digitsOnly.length < 8) {
      setPhoneError('Nomor telepon tidak valid. Masukkan minimal 8 digit.');
      return;
    }

    const formattedFullPhone = `${selectedCountry.code} ${phoneNumber.trim()}`;
    const rawApiPhone = `${selectedCountry.code}${digitsOnly}`;
    setPendingPhone(formattedFullPhone);
    setPhoneError('');
    setIsSubmittingAuth(true);

    try {
      const res = await sendOtp(rawApiPhone);
      const data = res.data || {};
      const otpCode = data.otp_debug ? String(data.otp_debug).slice(0, 6) : '';
      setOtpDigits(['', '', '', '', '', '']);
      setOtpBlockedSeconds(0);
      if (otpCode) {
        showSmsNotification(otpCode, formattedFullPhone);
      } else {
        showToast(isResend ? 'Kode OTP baru dikirim' : 'Kode verifikasi dikirim via SMS');
      }
      setOtpCountdown(45);
      setAuthStep('OTP');
    } catch (err) {
      const msg = err.message || 'Gagal mengirim kode verifikasi.';
      if (err.status === 429 && err.payload?.blocked) {
        setOtpBlockedSeconds(Number(err.payload.retry_after || 300));
        setAuthStep('OTP');
        showToast(msg);
      } else if (err.status === 400) {
        setPhoneError(msg);
      } else {
        showToast(msg);
      }
    } finally {
      setIsSubmittingAuth(false);
    }
  };

  const handleOtpInput = (idx, val) => {
    const clean = val.replace(/\D/g, '').slice(-1);
    setOtpDigits((prev) => {
      const next = [...prev];
      next[idx] = clean;
      return next;
    });
    if (clean && otpRefs.current[idx + 1]) {
      otpRefs.current[idx + 1].focus();
    }
  };

  const handleOtpKeyDown = (e, idx) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleVerifyOtp();
      return;
    }
    if (e.key === 'Backspace' && !otpDigits[idx] && idx > 0) {
      setOtpDigits((prev) => {
        const next = [...prev];
        next[idx - 1] = '';
        return next;
      });
      otpRefs.current[idx - 1]?.focus();
    }
  };

  const handleOtpPaste = (e, startIdx) => {
    const pasted = (e.clipboardData || window.clipboardData).getData('text').replace(/\D/g, '');
    if (!pasted) return;
    e.preventDefault();
    setOtpDigits((prev) => {
      const next = [...prev];
      for (let i = 0; i < pasted.length && startIdx + i < 6; i += 1) {
        next[startIdx + i] = pasted[i];
      }
      return next;
    });
    const focusIdx = Math.min(5, startIdx + pasted.length);
    otpRefs.current[focusIdx]?.focus();
  };

  const handleVerifyOtp = async () => {
    const code = otpDigits.join('');
    if (code.length < 6) {
      showToast('Lengkapi 6 digit kode OTP');
      return;
    }

    const digitsOnly = phoneNumber.replace(/\D/g, '');
    const rawApiPhone = `${selectedCountry.code}${digitsOnly}`;
    setIsSubmittingAuth(true);

    try {
      const res = await verifyOtp(rawApiPhone, code);
      const userData = res.data || {};
      setSmsBanner({ visible: false, code: '', phone: '' });
      setAuthUser(userData);

      if (userData.is_new_user || userData.needs_profile_setup) {
        authUserIdRef.current = Number(userData.id_pengguna);
        setProfileName('');
        setSettingsProfileAbout(userData.about || '');
        setHasProfilePhoto(false);
        setProfilePhotoPreview('');
        setProfilePhotoFile(null);
        setRemoveProfilePhoto(false);
        setAuthStep('PROFILE');
      } else {
        authUserIdRef.current = Number(userData.id_pengguna);
        setProfileName(userData.nama_profil || '');
        setSettingsProfileName(userData.nama_profil || '');
        setSettingsProfileAbout(userData.about || '');
        const savedPhoto = userData.foto_profil || '';
        setHasProfilePhoto(Boolean(savedPhoto));
        setProfilePhotoPreview(savedPhoto);
        setProfilePhotoFile(null);
        setRemoveProfilePhoto(false);
        setIsAuthenticated(true);
        setActiveTab('CHAT');
        setRightPaneMode('CHAT');
        setMobileRightView(null);
        await ensureUserE2eeKeys(Number(userData.id_pengguna));
        getPushStatus().then(setPushStatus);
        await loadWorkspaceData({ autoSelectFirst: true });
        showToast(`Selamat datang di WhatsApp, ${userData.nama_profil || 'Pengguna'}`);
      }
    } catch (err) {
      if (err.status === 429 && err.payload?.blocked) {
        setOtpBlockedSeconds(Number(err.payload.retry_after || 300));
        setOtpDigits(['', '', '', '', '', '']);
        setSmsBanner({ visible: false, code: '', phone: '' });
      }
      showToast(err.message || 'Kode OTP tidak valid.');
    } finally {
      setIsSubmittingAuth(false);
    }
  };

  const handleProfilePhotoPick = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    setProfilePhotoFile(file);
    setRemoveProfilePhoto(false);
    const reader = new FileReader();
    reader.onload = (ev) => {
      setProfilePhotoPreview(String(ev.target?.result || ''));
      setHasProfilePhoto(true);
      showToast('Foto profil dipilih');
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveProfilePhoto = () => {
    setProfilePhotoFile(null);
    setProfilePhotoPreview('');
    setHasProfilePhoto(false);
    setRemoveProfilePhoto(true);
    if (profileFileRef.current) {
      profileFileRef.current.value = '';
    }
  };

  const handleSaveInitialProfile = async () => {
    const trimmed = profileName.trim();
    if (!trimmed) {
      showToast('Nama profil wajib diisi');
      return;
    }

    setIsSubmittingAuth(true);
    try {
      const res = await updateProfile(trimmed, {
        avatarFile: profilePhotoFile,
        removeAvatar: removeProfilePhoto,
      });
      if (res.data) {
        authUserIdRef.current = Number(res.data.id_pengguna);
        setAuthUser(res.data);
        setProfileName(res.data.nama_profil || trimmed);
        setSettingsProfileName(res.data.nama_profil || trimmed);
        setSettingsProfileAbout(res.data.about || '');
        const savedPhoto = res.data.foto_profil || '';
        setHasProfilePhoto(Boolean(savedPhoto));
        setProfilePhotoPreview(savedPhoto);
        await ensureUserE2eeKeys(Number(res.data.id_pengguna));
      }
      setProfilePhotoFile(null);
      setRemoveProfilePhoto(false);
      setIsAuthenticated(true);
      setActiveTab('CHAT');
      setRightPaneMode('CHAT');
      setMobileRightView(null);
      getPushStatus().then(setPushStatus);
      await loadWorkspaceData({ autoSelectFirst: true });
      showToast('Profil berhasil disimpan');
    } catch (err) {
      showToast(err.message || 'Gagal menyimpan profil');
    } finally {
      setIsSubmittingAuth(false);
    }
  };

  const handleUpdateSettingsProfile = async (e) => {
    e.preventDefault();
    const trimmed = settingsProfileName.trim();
    if (!trimmed) {
      showToast('Nama profil wajib diisi');
      return;
    }

    setIsSavingProfile(true);
    try {
      const res = await updateProfile(trimmed, {
        avatarFile: profilePhotoFile,
        removeAvatar: removeProfilePhoto,
        about: settingsProfileAbout.trim(),
      });
      if (res.data) {
        setAuthUser(res.data);
        setProfileName(res.data.nama_profil || trimmed);
        setSettingsProfileName(res.data.nama_profil || trimmed);
        setSettingsProfileAbout(res.data.about || '');
        const savedPhoto = res.data.foto_profil || '';
        setHasProfilePhoto(Boolean(savedPhoto));
        setProfilePhotoPreview(savedPhoto);
      }
      setProfilePhotoFile(null);
      setRemoveProfilePhoto(false);
      await loadBackendStatusFeed();
      showToast('Profil berhasil diperbarui');
    } catch (err) {
      showToast(err.message || 'Gagal memperbarui profil');
    } finally {
      setIsSavingProfile(false);
    }
  };

  const handleTogglePush = async () => {
    setIsTogglingPush(true);
    try {
      if (pushStatus.subscribed) {
        await disablePushNotifications();
        showToast('Notifikasi push latar belakang dinonaktifkan');
      } else {
        await enablePushNotifications();
        showToast('Notifikasi push latar belakang aktif!');
      }
    } catch (err) {
      showToast(err.message || 'Gagal mengubah pengaturan notifikasi push');
    } finally {
      const nextStatus = await getPushStatus();
      setPushStatus(nextStatus);
      setIsTogglingPush(false);
    }
  };

  const handleTestPush = async () => {
    setIsTogglingPush(true);
    try {
      const res = await triggerTestPush();
      showToast(res.message || 'Tes notifikasi dikirim');
    } catch (err) {
      showToast(err.message || 'Gagal mengirim tes notifikasi');
    } finally {
      setIsTogglingPush(false);
    }
  };

  const handleLogout = async () => {
    setShowSettingsModal(false);
    try {
      await disablePushNotifications();
    } catch {
      // Non-blocking
    }
    try {
      await logoutUser();
    } catch {
      // Clear local session regardless
    }
    authUserIdRef.current = null;
    setIsAuthenticated(false);
    setAuthUser(null);
    setHasProfilePhoto(false);
    setProfilePhotoPreview('');
    setProfilePhotoFile(null);
    setRemoveProfilePhoto(false);
    setPushStatus((prev) => ({ ...prev, subscribed: false }));
    setPendingQueue([]);
    setAuthStep('PHONE');
    setOtpDigits(['', '', '', '', '', '']);
    setSmsBanner({ visible: false, code: '', phone: '' });
    setContacts([]);
    setActiveChatId(null);
    setStories([]);
    setMyStatuses([]);
    setViewingStoryDeck(null);
    setActiveTab('CHAT');
    setRightPaneMode('CHAT');
    setMobileRightView(null);
    showToast('Anda telah keluar dari WhatsApp');
  };

  // Chat handlers
  const openChat = useCallback(
    async (contactId) => {
      const target = contacts.find((c) => c.id === contactId);
      if (!target) return;
      setActiveChatId(contactId);
      setContacts((prev) => prev.map((c) => (c.id === contactId ? { ...c, unread: 0 } : c)));
      setShowNewChatModal(false);
      setViewingStoryDeck(null);
      setActiveTab('CHAT');
      setRightPaneMode('CHAT');
      setMobileRightView('CHAT');
      await loadMessagesForContact(target, true);
    },
    [contacts, loadMessagesForContact]
  );

  const handleCloseChat = useCallback(() => {
    setActiveChatId(null);
    setMobileRightView(null);
  }, []);

  const handleAddContact = useCallback(
    async (phone, namaKontak, { openAfterSave = true } = {}) => {
      try {
        const res = await addContactApi(phone, namaKontak);
        const saved = res.data;
        showToast(res.message || 'Kontak berhasil disimpan');
        await loadWorkspaceData();

        if (saved && saved.contact_id) {
          const contactKey = String(saved.contact_id);
          if (openAfterSave) {
            setShowNewChatModal(false);
            setViewingStoryDeck(null);
            setActiveTab('CHAT');
            setRightPaneMode('CHAT');
            setMobileRightView('CHAT');
            setActiveChatId(contactKey);
            const normalized = normalizeBackendContact(saved, []);
            await loadMessagesForContact(normalized, true);
          }
        }
        return true;
      } catch (err) {
        showToast(err.message || 'Gagal menambahkan kontak');
        throw err;
      }
    },
    [loadWorkspaceData, loadMessagesForContact, showToast]
  );

  // Flush antrean pesan offline saat koneksi internet kembali online (ACT-002)
  const flushOfflineQueue = useCallback(async () => {
    const uid = authUserIdRef.current;
    if (!uid || isFlushingQueueRef.current || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      return;
    }
    const queue = loadOfflineQueue(uid);
    if (queue.length === 0) return;

    isFlushingQueueRef.current = true;
    let sentCount = 0;
    try {
      for (const item of queue) {
        let convId = item.conversationId;
        if (!convId) {
          const startRes = await startConversation(item.contactId);
          convId = Number(startRes.data?.conversation_id || startRes.data?.id_percakapan || 0);
        }
        if (!convId) continue;

        const wireText = await encryptMessageForPeer(uid, item.contactId, item.text);
        const sendRes = await sendMessageApi(convId, wireText);
        const saved = {
          ...mapBackendMessage(sendRes.data),
          text: item.text,
        };
        if (activeChatIdRef.current === item.contactKey) {
          lastMessageIdRef.current = Math.max(lastMessageIdRef.current, saved.id);
        }

        const nextQ = removeOfflineMessage(uid, item.clientId);
        setPendingQueue(nextQ);
        sentCount += 1;

        setContacts((prev) =>
          prev.map((c) => {
            if (c.id !== item.contactKey) return c;
            const replaced = c.messages.map((m) =>
              m.clientId === item.clientId ? saved : m
            );
            const hasSaved = replaced.some((m) => m.id === saved.id);
            const finalMsgs = hasSaved ? replaced : [...replaced, saved];
            saveCachedMessages(uid, c.id, finalMsgs);
            return {
              ...c,
              conversationId: convId,
              time: saved.time || c.time,
              lastMessageText: saved.text,
              lastMessageIsMine: true,
              lastMessageTick: saved.tick,
              messages: finalMsgs,
            };
          })
        );
      }
      if (sentCount > 0) {
        showToast(`${sentCount} pesan dari antrean offline berhasil terkirim`);
      }
    } catch {
      // Akan dicoba ulang otomatis saat koneksi stabil
    } finally {
      isFlushingQueueRef.current = false;
    }
  }, [showToast]);

  useEffect(() => {
    if (isAuthenticated && isOnline && pendingQueue.length > 0) {
      flushOfflineQueue();
    }
  }, [isAuthenticated, isOnline, pendingQueue.length, flushOfflineQueue]);

  // Buka chat otomatis saat pengguna mengklik notifikasi push latar belakang
  useEffect(() => {
    if (!isAuthenticated || !('serviceWorker' in navigator)) return undefined;
    const onSwMessage = (event) => {
      if (event.data?.type === 'WHATSNEW_OPEN_CHAT' && event.data.senderId) {
        openChat(String(event.data.senderId));
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMessage);
    return () => navigator.serviceWorker.removeEventListener('message', onSwMessage);
  }, [isAuthenticated, openChat]);

  const handleSendMessage = useCallback(
    async (rawText) => {
      if (!activeContact || isSendingMessage) return false;
      const text = String(rawText || '').trim();
      if (!text) return false;

      const uid = authUserIdRef.current;
      const targetId = activeContact.id;
      const now = new Date();
      const nowHHMM = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;

      const queueLocally = () => {
        if (!uid) return false;
        const clientId = `q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
        const tempId = -Date.now();
        const pendingMsg = {
          id: tempId,
          clientId,
          from: 'me',
          text,
          time: nowHHMM,
          tick: 'pending',
        };
        const nextQ = enqueueOfflineMessage(uid, {
          clientId,
          tempId,
          contactId: activeContact.contactId,
          contactKey: targetId,
          conversationId: activeContact.conversationId,
          text,
          time: nowHHMM,
        });
        setPendingQueue(nextQ);
        setContacts((prev) =>
          prev.map((c) => {
            if (c.id !== targetId) return c;
            const merged = [...c.messages, pendingMsg];
            saveCachedMessages(uid, c.id, merged);
            return {
              ...c,
              time: nowHHMM,
              lastMessageText: text,
              lastMessageIsMine: true,
              lastMessageTick: 'pending',
              messages: merged,
            };
          })
        );
        showToast('Sedang offline — pesan masuk antrean lokal & otomatis terkirim saat online');
        return true;
      };

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        return queueLocally();
      }

      setIsSendingMessage(true);
      try {
        let convId = activeContact.conversationId;
        if (!convId) {
          const startRes = await startConversation(activeContact.contactId);
          convId = Number(startRes.data?.conversation_id || startRes.data?.id_percakapan || 0);
        }
        const wireText = await encryptMessageForPeer(uid, activeContact.contactId, text);
        const sendRes = await sendMessageApi(convId, wireText);
        const saved = {
          ...mapBackendMessage(sendRes.data),
          text,
        };
        lastMessageIdRef.current = Math.max(lastMessageIdRef.current, saved.id);

        setContacts((prev) =>
          prev.map((c) => {
            if (c.id !== targetId) return c;
            const exists = c.messages.some((m) => m.id === saved.id);
            const merged = exists ? c.messages : [...c.messages, saved];
            if (uid) {
              saveCachedMessages(uid, c.id, merged);
            }
            return {
              ...c,
              conversationId: convId,
              time: saved.time || c.time,
              lastMessageText: saved.text,
              lastMessageIsMine: true,
              lastMessageTick: saved.tick,
              messages: merged,
            };
          })
        );
        return true;
      } catch (err) {
        // Jika gagal karena jaringan terputus (tanpa status HTTP), masukkan ke antrean offline
        if (!err.status) {
          return queueLocally();
        }
        showToast(err.message || 'Gagal mengirim pesan');
        return false;
      } finally {
        setIsSendingMessage(false);
      }
    },
    [activeContact, isSendingMessage, showToast]
  );

  // Status 24h handlers
  const markStoryItemSeen = useCallback(async (ownerUserId, statusId) => {
    if (!statusId) return;
    setStories((prev) =>
      prev.map((group) => {
        if (group.userId !== ownerUserId) return group;
        const nextItems = group.items.map((item) =>
          item.id_status === statusId ? { ...item, seen: true } : item
        );
        const firstUnseenIdx = nextItems.findIndex((s) => !s.seen);
        return {
          ...group,
          items: nextItems,
          latestItem: nextItems[nextItems.length - 1],
          hasUnseen: firstUnseenIdx !== -1,
          firstUnseenIndex: firstUnseenIdx !== -1 ? firstUnseenIdx : 0,
        };
      })
    );

    try {
      await markStatusViewed(statusId);
    } catch {
      // Non-blocking
    }
  }, []);

  const openStory = useCallback(
    async (ownerUserId) => {
      const group = stories.find((g) => g.userId === ownerUserId);
      if (!group || !group.items.length) return;

      const startIndex = group.firstUnseenIndex || 0;
      const startItem = group.items[startIndex] || group.items[0];
      const deckItems = group.items.map((item, idx) =>
        idx === startIndex ? { ...item, seen: true } : item
      );

      setShowViewersDrawer(false);
      setViewingStoryDeck({
        items: deckItems,
        index: startIndex,
        isMine: false,
        ownerUserId: group.userId,
      });
      setMobileRightView('STORY');

      if (startItem && startItem.id_status) {
        await markStoryItemSeen(group.userId, startItem.id_status);
      }
    },
    [stories, markStoryItemSeen]
  );

  const navigateStoryDeck = useCallback(
    (delta) => {
      setViewingStoryDeck((d) => {
        if (!d || d.items.length <= 1) return d;
        const nextIndex = (d.index + delta + d.items.length) % d.items.length;
        const nextItem = d.items[nextIndex];
        if (!d.isMine && nextItem && nextItem.id_status && !nextItem.seen) {
          markStoryItemSeen(d.ownerUserId, nextItem.id_status);
        }
        const nextItems =
          !d.isMine && nextItem && !nextItem.seen
            ? d.items.map((it, idx) => (idx === nextIndex ? { ...it, seen: true } : it))
            : d.items;
        return {
          ...d,
          items: nextItems,
          index: nextIndex,
        };
      });
    },
    [markStoryItemSeen]
  );

  const openMyStory = useCallback(() => {
    if (!myStatuses.length) return;
    setShowViewersDrawer(false);
    setViewingStoryDeck({
      items: myStatuses,
      index: 0,
      isMine: true,
    });
    setMobileRightView('STORY');
  }, [myStatuses]);

  const closeStoryViewer = useCallback(() => {
    setShowViewersDrawer(false);
    setViewingStoryDeck(null);
    if (mobileRightView === 'STORY') {
      setMobileRightView(null);
    }
  }, [mobileRightView]);

  const openStatusComposer = useCallback((mode = 'teks') => {
    setStatusMode(mode);
    setViewingStoryDeck(null);
    setRightPaneMode('STATUS_CREATE');
    setMobileRightView('STATUS_CREATE');
  }, []);

  const openStatusPrivacy = useCallback((returnTo) => {
    setPrivacyReturnMode(returnTo);
    setRightPaneMode('STATUS_PRIVACY');
    setMobileRightView('STATUS_PRIVACY');
  }, []);

  const handleDeleteCurrentMyStatus = async () => {
    if (!viewingStoryDeck || !viewingStoryDeck.isMine) return;
    const currentItem = viewingStoryDeck.items[viewingStoryDeck.index];
    if (!currentItem || !currentItem.id_status) return;

    try {
      await deleteStatusApi(currentItem.id_status);
      showToast('Status dihapus');
    } catch (err) {
      showToast(err.message || 'Gagal menghapus status');
      return;
    }

    const remaining = myStatuses.filter((s) => s.id !== currentItem.id);
    setMyStatuses(remaining);
    setShowViewersDrawer(false);
    if (remaining.length === 0) {
      closeStoryViewer();
    } else {
      setViewingStoryDeck({
        items: remaining,
        index: Math.min(viewingStoryDeck.index, remaining.length - 1),
        isMine: true,
      });
    }
  };

  const handleStatusMediaPick = (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) {
      setStatusMediaFile(null);
      setStatusMediaPreview('');
      return;
    }
    setStatusMediaFile(file);
    const reader = new FileReader();
    reader.onload = (ev) => {
      setStatusMediaPreview(String(ev.target?.result || ''));
    };
    reader.readAsDataURL(file);
  };

  const handlePostStatus = async () => {
    const activeBg = STATUS_BACKGROUNDS[statusBgIndex] || STATUS_BACKGROUNDS[0];
    const isMedia = statusMode !== 'teks';
    const contentText = isMedia ? statusCaption.trim() : statusText.trim();

    if (!isMedia && !contentText) {
      showToast('Isi teks status tidak boleh kosong');
      return;
    }
    if (isMedia && !statusMediaFile && !contentText) {
      showToast('Pilih gambar atau tuliskan keterangan status');
      return;
    }
    if (statusPrivacy === 'hanya_terpilih' && selectedAudienceIds.length === 0) {
      showToast('Pilih minimal 1 kontak untuk privasi "Hanya bagikan dengan..."');
      openStatusPrivacy('STATUS_CREATE');
      return;
    }

    setIsPostingStatus(true);
    try {
      await createStatusApi({
        jenis_status: isMedia ? 'media' : 'teks',
        isi_status: contentText,
        warna_latar: activeBg.hex,
        privasi: statusPrivacy,
        audiens_ids: selectedAudienceIds,
        mediaFile: isMedia ? statusMediaFile : null,
      });
      await loadBackendStatusFeed();
      setStatusText('');
      setStatusCaption('');
      setStatusMediaFile(null);
      setStatusMediaPreview('');
      if (statusMediaFileRef.current) {
        statusMediaFileRef.current.value = '';
      }
      setActiveTab('STATUS');
      setRightPaneMode('STATUS_GALLERY');
      setMobileRightView(null);
      showToast('Status dibagikan dan aktif selama 24 jam');
    } catch (err) {
      showToast(err.message || 'Gagal membagikan status');
    } finally {
      setIsPostingStatus(false);
    }
  };

  const toggleAudienceContact = (contactUserId) => {
    const idNum = Number(contactUserId);
    setSelectedAudienceIds((prev) =>
      prev.includes(idNum) ? prev.filter((item) => item !== idNum) : [...prev, idNum]
    );
  };

  const openSettings = useCallback(() => {
    setSettingsProfileName(displayUserName);
    setSettingsProfileAbout(authUser?.about || '');
    const savedPhoto = authUser?.foto_profil || '';
    setHasProfilePhoto(Boolean(savedPhoto));
    setProfilePhotoPreview(savedPhoto);
    setProfilePhotoFile(null);
    setRemoveProfilePhoto(false);
    getPushStatus().then(setPushStatus);
    setShowSettingsModal(true);
  }, [displayUserName, authUser?.foto_profil, authUser?.about]);

  const filteredContacts = contacts.filter((c) => {
    const q = deferredSearchQuery.toLowerCase().trim();
    if (!q) return true;
    const lastFromMessages =
      Array.isArray(c.messages) && c.messages.length > 0
        ? c.messages[c.messages.length - 1].text || ''
        : '';
    const lastText = c.lastMessageText || lastFromMessages;
    return c.name.toLowerCase().includes(q) || lastText.toLowerCase().includes(q);
  });

  const audienceOptionsList =
    statusContacts.length > 0
      ? statusContacts.map((sc) => ({
          id: Number(sc.id_pengguna_kontak),
          name: sc.nama_kontak || sc.nama_profil,
          phone: sc.no_telepon || '',
        }))
      : contacts.map((c) => ({
          id: c.contactId,
          name: c.name,
          phone: c.phone,
        }));

  const recentStories = stories.filter((g) => g.hasUnseen);
  const viewedStories = stories.filter((g) => !g.hasUnseen);
  const currentViewedStory = viewingStoryDeck
    ? viewingStoryDeck.items[viewingStoryDeck.index] || null
    : null;
  const otpTimerLabel = `00:${String(otpCountdown).padStart(2, '0')}`;
  const otpBlockedLabel = `${String(Math.floor(otpBlockedSeconds / 60)).padStart(2, '0')}:${String(
    otpBlockedSeconds % 60
  ).padStart(2, '0')}`;

  return (
    <div
      id="wa-app-stage"
      data-y2k-theme={activeTheme.id}
      className="y2k-stage-bg relative h-[100dvh] max-h-[100dvh] w-full overflow-hidden select-none text-[#111300]"
    >
      {isAuthenticated && <AmbientY2KCharms variant="stage" />}
      {/* Incoming SMS Notification Banner */}
      {smsBanner.visible && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 w-[92%] max-w-md y2k-modal-card y2k-sticker-pop rounded-2xl p-3.5 flex items-start gap-3">
          <div
            className="w-9 h-9 rounded-full border-[1.5px] border-[#111300] flex items-center justify-center shrink-0"
            style={{ backgroundColor: 'var(--y2k-badge-bg)' }}
          >
            <MessageSquare className="w-4 h-4 text-[#111300]" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#111300]">
                Pesan SMS · Baru Saja
              </span>
              <button
                type="button"
                aria-label="Tutup notifikasi SMS"
                onClick={() => setSmsBanner((prev) => ({ ...prev, visible: false }))}
                className="text-[#4c5146] hover:text-[#111300] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-xs text-[#4c5146] mt-0.5 leading-snug">
              WhatsApp: Kode verifikasi Anda adalah{' '}
              <strong className="tracking-wider font-extrabold text-[#111300]">
                {smsBanner.code}
              </strong>
              . Jangan bagikan kode ini kepada siapa pun.
            </p>
            <RetroPillButton
              onClick={() => {
                setOtpDigits(String(smsBanner.code).slice(0, 6).split(''));
                setSmsBanner((prev) => ({ ...prev, visible: false }));
              }}
              className="mt-2 px-3 py-1 text-[11px]"
            >
              Isi Otomatis
            </RetroPillButton>
          </div>
        </div>
      )}

      {/* Non-Intrusive Y2K Toast */}
      <div
        className={`pointer-events-none fixed left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-white border-[1.5px] border-[#111300] shadow-[0_3px_0_#111300] text-xs font-extrabold text-[#111300] transition-all duration-300 flex items-center gap-2 whitespace-nowrap ${
          smsBanner.visible ? 'top-28' : 'top-4'
        } ${toast.visible ? 'opacity-100 translate-y-0' : 'opacity-0 -translate-y-3'}`}
      >
        <span
          className="w-2.5 h-2.5 rounded-full border-[1.5px] border-[#111300]"
          style={{ backgroundColor: 'var(--y2k-gloss-4)' }}
        />
        <span>{toast.message}</span>
      </div>

      {isCheckingSession ? (
        <div className="relative z-10 h-full w-full flex items-center justify-center p-4">
          <div className="y2k-modal-card rounded-[26px] px-8 py-6 flex flex-col items-center gap-3">
            <RetroWordmark text="WhatsApp" orbit />
            <span className="text-xs font-extrabold text-[#4c5146]">
              Memuat WhatsApp...
            </span>
          </div>
        </div>
      ) : !isAuthenticated ? (
        <AuthFlow
          activeTheme={activeTheme}
          onSelectTheme={handleSelectTheme}
          authStep={authStep}
          setAuthStep={setAuthStep}
          countryIndex={countryIndex}
          setCountryIndex={setCountryIndex}
          showCountryPicker={showCountryPicker}
          setShowCountryPicker={setShowCountryPicker}
          selectedCountry={selectedCountry}
          phoneNumber={phoneNumber}
          setPhoneNumber={setPhoneNumber}
          phoneError={phoneError}
          setPhoneError={setPhoneError}
          pendingPhone={pendingPhone}
          otpDigits={otpDigits}
          otpRefs={otpRefs}
          otpTimerLabel={otpTimerLabel}
          otpBlockedSeconds={otpBlockedSeconds}
          otpBlockedLabel={otpBlockedLabel}
          isSubmittingAuth={isSubmittingAuth}
          onRequestOtp={requestOtpCode}
          onOtpInput={handleOtpInput}
          onOtpKeyDown={handleOtpKeyDown}
          onOtpPaste={handleOtpPaste}
          onVerifyOtp={handleVerifyOtp}
          profileFileRef={profileFileRef}
          hasProfilePhoto={hasProfilePhoto}
          profilePhotoPreview={profilePhotoPreview}
          onProfilePhotoPick={handleProfilePhotoPick}
          onRemoveProfilePhoto={handleRemoveProfilePhoto}
          profileName={profileName}
          setProfileName={setProfileName}
          onSaveInitialProfile={handleSaveInitialProfile}
        />
      ) : (
        /* Authenticated Responsive Split-Pane WhatsApp Workspace */
        <div className="relative z-10 w-full h-full max-w-[1440px] mx-auto p-0 md:p-3.5 lg:p-5 flex flex-col md:flex-row gap-0 md:gap-4 overflow-hidden">
          <Sidebar
            mobileRightView={mobileRightView}
            displayUserName={displayUserName}
            initials={initials}
            hasProfilePhoto={hasProfilePhoto}
            profilePhotoPreview={profilePhotoPreview}
            activeTab={activeTab}
            setActiveTab={handleSwitchTab}
            rightPaneMode={rightPaneMode}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
            isLoadingContacts={isLoadingContacts}
            contacts={contacts}
            filteredContacts={filteredContacts}
            activeChatId={activeChatId}
            totalUnread={totalUnread}
            hasUnseenStatus={hasUnseenStatus}
            myStatusPosted={myStatusPosted}
            myStatuses={myStatuses}
            latestMyStatus={latestMyStatus}
            recentStories={recentStories}
            viewedStories={viewedStories}
            stories={stories}
            onOpenChat={openChat}
            onOpenNewChat={() => setShowNewChatModal(true)}
            onOpenSettings={openSettings}
            onOpenMyStory={openMyStory}
            onOpenStory={openStory}
            onOpenStatusComposer={openStatusComposer}
          />

          {/* Right Workspace Pane */}
          <main
            className={`flex-1 h-full min-w-0 flex-col bg-white md:border-[1.5px] md:border-[#111300] md:shadow-[0_3px_0_#111300] md:rounded-[24px] overflow-hidden relative ${
              mobileRightView ? 'flex y2k-mobile-slide-in' : 'hidden md:flex'
            }`}
          >
            {rightPaneMode === 'CHAT' && (
              <ChatRoom
                activeContact={activeContact}
                activeTheme={activeTheme}
                onSelectTheme={handleSelectTheme}
                isOnline={isOnline}
                pendingQueueCount={pendingQueue.length}
                isLoadingMessages={isLoadingMessages}
                isSendingMessage={isSendingMessage}
                onSendMessage={handleSendMessage}
                onMobileBack={() => setMobileRightView(null)}
                onCloseChat={handleCloseChat}
                onOpenNewChat={() => setShowNewChatModal(true)}
                onSaveContact={handleAddContact}
              />
            )}

            {rightPaneMode === 'STATUS_GALLERY' && (
              <StatusGallery
                myStatuses={myStatuses}
                stories={stories}
                statusPrivacyLabel={privacyLabels[statusPrivacy]}
                onOpenMyStory={openMyStory}
                onOpenStory={openStory}
                onOpenComposer={openStatusComposer}
                onOpenPrivacy={() => openStatusPrivacy('STATUS_GALLERY')}
              />
            )}

            {rightPaneMode === 'STATUS_CREATE' && (
              <StatusComposer
                statusMode={statusMode}
                setStatusMode={setStatusMode}
                statusBgIndex={statusBgIndex}
                setStatusBgIndex={setStatusBgIndex}
                statusText={statusText}
                setStatusText={setStatusText}
                statusCaption={statusCaption}
                setStatusCaption={setStatusCaption}
                statusMediaFileRef={statusMediaFileRef}
                statusMediaPreview={statusMediaPreview}
                onMediaPick={handleStatusMediaPick}
                statusPrivacyLabel={privacyLabels[statusPrivacy]}
                isPostingStatus={isPostingStatus}
                onPostStatus={handlePostStatus}
                onOpenPrivacy={() => openStatusPrivacy('STATUS_CREATE')}
                onClose={() => {
                  setRightPaneMode(activeTab === 'STATUS' ? 'STATUS_GALLERY' : 'CHAT');
                  setMobileRightView(null);
                }}
              />
            )}

            {rightPaneMode === 'STATUS_PRIVACY' && (
              <StatusPrivacyPane
                statusPrivacy={statusPrivacy}
                setStatusPrivacy={setStatusPrivacy}
                audienceOptionsList={audienceOptionsList}
                selectedAudienceIds={selectedAudienceIds}
                onToggleAudienceContact={toggleAudienceContact}
                onBack={() => {
                  setRightPaneMode(privacyReturnMode);
                  setMobileRightView(privacyReturnMode === 'STATUS_CREATE' ? 'STATUS_CREATE' : null);
                }}
                onSave={() => {
                  if (statusPrivacy === 'hanya_terpilih' && selectedAudienceIds.length === 0) {
                    showToast('Pilih minimal 1 kontak untuk privasi "Hanya bagikan dengan..."');
                    return;
                  }
                  if (statusPrivacy === 'kecuali_beberapa' && selectedAudienceIds.length === 0) {
                    showToast('Pilih minimal 1 kontak yang dikecualikan atau pilih "Kontak saya"');
                    return;
                  }
                  showToast('Pengaturan privasi disimpan');
                  setRightPaneMode(privacyReturnMode);
                  setMobileRightView(privacyReturnMode === 'STATUS_CREATE' ? 'STATUS_CREATE' : null);
                }}
              />
            )}

            <StoryViewerOverlay
              viewingStoryDeck={viewingStoryDeck}
              currentViewedStory={currentViewedStory}
              showViewersDrawer={showViewersDrawer}
              setShowViewersDrawer={setShowViewersDrawer}
              onPrev={() => navigateStoryDeck(-1)}
              onNext={() => navigateStoryDeck(1)}
              onDelete={handleDeleteCurrentMyStatus}
              onClose={closeStoryViewer}
            />
          </main>
        </div>
      )}

      <NewChatModal
        open={showNewChatModal}
        contacts={contacts}
        onClose={() => setShowNewChatModal(false)}
        onSelectContact={openChat}
        onAddContact={handleAddContact}
      />

      <SettingsModal
        open={showSettingsModal}
        onClose={() => setShowSettingsModal(false)}
        initials={initials}
        displayUserName={displayUserName}
        hasProfilePhoto={hasProfilePhoto}
        profilePhotoPreview={profilePhotoPreview}
        onProfilePhotoPick={handleProfilePhotoPick}
        onRemoveProfilePhoto={handleRemoveProfilePhoto}
        phoneDisplay={authUser?.no_telepon || pendingPhone}
        settingsProfileName={settingsProfileName}
        setSettingsProfileName={setSettingsProfileName}
        settingsProfileAbout={settingsProfileAbout}
        setSettingsProfileAbout={setSettingsProfileAbout}
        isSavingProfile={isSavingProfile}
        onSaveProfile={handleUpdateSettingsProfile}
        activeThemeId={activeTheme.id}
        onSelectTheme={handleSelectTheme}
        pushStatus={pushStatus}
        isTogglingPush={isTogglingPush}
        onTogglePush={handleTogglePush}
        onTestPush={handleTestPush}
        onLogout={handleLogout}
      />
    </div>
  );
}
