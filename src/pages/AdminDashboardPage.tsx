import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  Archive,
  BarChart3,
  Bell,
  Calendar,
  CalendarCheck,
  CheckCircle2,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  Edit3,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  Globe,
  History,
  Image as ImageIcon,
  Inbox,
  LayoutDashboard,
  LayoutTemplate,
  Lock,
  LogOut,
  Menu,
  MessageCircle,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  PenTool,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
  UserCheck,
  UserCog,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { CitragLogo } from '../components/CitragMedia';
import { MemberAvatar } from '../components/MemberAvatar';
import { MfaSecurityCard } from '../components/MfaSecurityCard';
import { TEMPLE_EASE } from '../components/MotionPrimitives';
import { useTheme } from '../contexts/ThemeContext';
import { useTranslation } from 'react-i18next';
import { AdminOverviewSection } from '../components/admin/AdminOverviewSection';
import { AdminAIAssistantSection } from '../components/admin/AdminAIAssistantSection';
import { AdminTasksPanel } from '../components/admin/AdminTasksPanel';
import { CommunityManagerSection } from '../components/admin/CommunityManagerSection';
import { CommunityNotificationsPanel } from '../components/admin/CommunityNotificationsPanel';
import { LoginNotificationsPanel } from '../components/admin/LoginNotificationsPanel';
import { MediaManagerSection } from '../components/admin/MediaManagerSection';
import { PatientRequestsAdminPanel } from '../components/admin/PatientRequestsAdminPanel';
import { PublicationImageUploader } from '../components/admin/PublicationImageUploader';
import { TranslationsManagerSection } from '../components/admin/TranslationsManagerSection';
import { UserDeletionModal } from '../components/admin/UserDeletionModal';
import { FinanceWorkspace } from '../components/finance/FinanceWorkspace';
import { MessagingWorkspace } from '../components/messaging/MessagingWorkspace';
import { MessagingSupervisionSection } from '../components/messaging/MessagingSupervisionSection';
import { OnlineUsersPanel } from '../components/presence/OnlineUsersPanel';
import { DirectionGovernancePanel } from '../components/rbac/DirectionGovernancePanel';
import { SpaceSwitcher } from '../components/rbac/SpaceSwitcher';
import { getRoleLabel, isDirectionRole, isProtectedDirectionRole } from '../config/permissions';
import { requestExceptionalDirectionChange } from '../services/rbacService';
import { useAuth } from '../contexts/AuthContext';
import { useSiteConfig } from '../contexts/SiteConfigContext';
import { useAdminRealtime, type RealtimeStatus } from '../hooks/useAdminRealtime';
import { useAutoSaveSetting } from '../hooks/useAutoSaveSetting';
import {
  fetchAdminAnalyticsBundle,
  type AdminAnalyticsBundle,
} from '../services/adminAnalyticsService';
import {
  deleteSiteContent,
  deleteTempleEvent,
  fetchAdminWorkspace,
  grantUserRole,
  inferSettingCategory,
  revokeUserRole,
  saveSiteContent,
  saveTempleEvent,
  toggleSiteContentHomeVisibility,
  toggleSiteFeature,
  updateMemberAccountStatus,
  type AdminWorkspaceData,
} from '../services/adminService';
import {
  MEDIA_CATEGORY_LABELS,
  fetchPublicMediaStorageUsage,
} from '../services/mediaStorageService';
import {
  buildSafeCsvContent,
  fetchSupervisionSnapshot,
  markNotificationRead,
  replySupportRequest,
  resolveSystemError,
  sendTargetedNotification,
  type SupervisionSnapshot,
} from '../services/platformService';
import { fetchUnreadCommunityNotificationsCount } from '../services/communityService';
import { fetchUnreadChatMessagesCount } from '../services/messagingService';
import {
  fetchSiteSettingsHistory,
  restoreSiteSettingVersion,
} from '../services/settingsService';
import type {
  AccountStatus,
  AdminMemberSummary,
  AppRole,
  ContentCategory,
  DirectionChangeActionType,
  EditorialValidationStatus,
  EventStatus,
  MediaCategory,
  SiteContentItem,
  SiteSetting,
  SiteSettingsHistoryEntry,
  SupportRequest,
  TempleEvent,
} from '../types/domain';
import { formatFileSize } from '../utils/fileValidation';
import { formatGabonDateTime, formatMemberNumber } from '../utils/formatters';
import {
  ADMIN_SECTION_STORAGE_KEY,
  resolveRestoredAdminSection,
} from '../utils/mediaDraftStorage';

const VALID_ADMIN_SECTIONS = [
  'overview',
  'members',
  'patients',
  'responsibles',
  'editors',
  'events',
  'media',
  'contents',
  'community',
  'patient_requests',
  'appointments',
  'messages',
  'support',
  'notifications',
  'tasks',
  'finance',
  'site_sections',
  'reports',
  'audit',
  'translations',
  'ai_assistant',
  'messaging_supervision',
  'notifications_security',
  'settings',
  'security',
] as const;

type AdminSection = (typeof VALID_ADMIN_SECTIONS)[number];


const CATEGORY_LABELS: Record<ContentCategory, string> = {
  news: 'Actualité',
  announcement: 'Annonce officielle',
  publication: 'Publication',
  service: 'Service autorisé',
  faq: 'Question fréquente (FAQ)',
  page_section: 'Section éditoriale',
};

const STATUS_LABELS: Record<EditorialValidationStatus | EventStatus, string> = {
  draft: 'Brouillon',
  pending_validation: 'En attente Papa Eli',
  validated: 'Validé',
  scheduled: 'Programmé',
  published: 'Publié',
  cancelled: 'Annulé',
};

const APPOINTMENT_STATUS_LABELS: Record<string, string> = {
  pending: 'En attente',
  confirmed: 'Confirmé',
  completed: 'Terminé',
  cancelled: 'Annulé',
};

const ASSIGNABLE_ROLES: { role: AppRole; label: string }[] = [
  { role: 'member', label: 'Membre' },
  { role: 'patient', label: 'Patient' },
  { role: 'editor', label: 'Éditeur' },
  { role: 'spiritual_responsible', label: 'Responsable spirituel' },
  { role: 'administrator', label: 'Administrateur' },
];

const SETTING_CATEGORIES: { id: string; label: string }[] = [
  { id: 'all', label: 'Toutes (16 cat.)' },
  { id: 'identity', label: '1. Identité' },
  { id: 'branding', label: '2. Logo' },
  { id: 'appearance', label: '3. Apparence' },
  { id: 'typography', label: '4. Couleurs & Typo' },
  { id: 'navigation', label: '5. Navigation' },
  { id: 'footer', label: '6. Footer' },
  { id: 'contact', label: '7. Coordonnées' },
  { id: 'geolocation', label: '8. Géolocalisation' },
  { id: 'social', label: '9. Réseaux sociaux' },
  { id: 'notifications', label: '10. Notifications' },
  { id: 'seo', label: '11. SEO' },
  { id: 'modules', label: '12. Modules' },
  { id: 'roles', label: '13. Rôles' },
  { id: 'security', label: '14. Sécurité' },
  { id: 'maintenance', label: '15. Maintenance' },
  { id: 'backups', label: '16. Sauvegardes' },
];

const REALTIME_STATUS_META: Record<
  RealtimeStatus,
  { label: string; dotClass: string; textClass: string }
> = {
  connected: {
    label: 'Synchronisation active',
    dotClass: 'bg-[#2D6A4F]',
    textClass: 'text-[#1B4332] dark:text-[#6EE7B7]',
  },
  connecting: {
    label: 'Connexion…',
    dotClass: 'bg-[#A68438] animate-pulse',
    textClass: 'text-[#A68438]',
  },
  error: {
    label: 'Mode secours (45 s)',
    dotClass: 'bg-[#8B261D]',
    textClass: 'text-[#8B261D] dark:text-[#FCA5A5]',
  },
  offline: {
    label: 'Hors ligne',
    dotClass: 'bg-[#78655A]',
    textClass: 'text-[#78655A] dark:text-[#A8A093]',
  },
};

const EMPTY_ANALYTICS: AdminAnalyticsBundle = {
  appointments: [],
  eventRegistrations: [],
  notifications: [],
  auditLogs: [],
  supportRequests: [],
  tasks: [],
  appointmentsAccessible: false,
  extendedReady: false,
};

const RBAC_MATRIX: {
  area: string;
  member: string;
  patient: string;
  editor: string;
  spiritual_responsible: string;
  administrator: string;
}[] = [
  {
    area: 'Contenus & médias publics',
    member: 'Lecture',
    patient: 'Lecture',
    editor: 'Création / édition',
    spiritual_responsible: 'Gestion complète',
    administrator: 'Gestion complète',
  },
  {
    area: 'Dossiers cliniques & documents patients',
    member: 'Aucun',
    patient: 'Son dossier seul',
    editor: 'Aucun',
    spiritual_responsible: 'Autorisation explicite / audit',
    administrator: 'Autorisation explicite / audit',
  },
  {
    area: 'Messagerie instantanée privée',
    member: 'Ses échanges',
    patient: 'Ses échanges',
    editor: 'Ses échanges',
    spiritual_responsible: 'Ses échanges seuls',
    administrator: 'Ses échanges seuls',
  },
  {
    area: 'Paramètres & feature flags',
    member: 'Aucun',
    patient: 'Aucun',
    editor: 'Aucun',
    spiritual_responsible: 'Écriture + historique',
    administrator: 'Écriture + historique',
  },
  {
    area: 'Rôles & statuts de compte',
    member: 'Aucun',
    patient: 'Aucun',
    editor: 'Aucun',
    spiritual_responsible: 'Gestion (double validation direction)',
    administrator: 'Gestion (double validation direction)',
  },
  {
    area: 'Journal d’audit immuable & sécurité',
    member: 'Ses logs',
    patient: 'Ses logs',
    editor: 'Ses logs',
    spiritual_responsible: 'Lecture complète',
    administrator: 'Lecture complète',
  },
];

function triggerCsvDownload(filename: string, csvContent: string) {
  const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

interface SidebarNavItem {
  id: AdminSection;
  label: string;
  icon: React.ReactNode;
  group: string;
  count?: number;
  adminOnly?: boolean;
}

export const AdminDashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { t } = useTranslation();
  const { user, profile, roles, refreshMemberData, signOut } = useAuth();
  const { refreshSiteConfig } = useSiteConfig();
  const { resolvedTheme, setThemeMode } = useTheme();

  const isResponsible = roles.includes('spiritual_responsible');
  const isDirection = isDirectionRole(roles);
  const isEditor = roles.includes('editor');

  const [activeSection, setActiveSection] = useState<AdminSection>(() => {
    const fromUrl = searchParams.get('section');
    let fromStorage: string | null = null;
    try {
      fromStorage = window.sessionStorage.getItem(ADMIN_SECTION_STORAGE_KEY);
    } catch {
      fromStorage = null;
    }
    return resolveRestoredAdminSection(
      fromUrl,
      fromStorage,
      VALID_ADMIN_SECTIONS
    ) as AdminSection;
  });

  const didMirrorInitialSectionRef = useRef(false);
  // Si la section a été restaurée depuis sessionStorage sans query param, refléter dans l'URL une seule fois
  useEffect(() => {
    if (didMirrorInitialSectionRef.current) return;
    didMirrorInitialSectionRef.current = true;
    const urlSection = searchParams.get('section');
    if (activeSection !== 'overview' && urlSection !== activeSection) {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.set('section', activeSection);
      setSearchParams(nextParams, { replace: true });
    }
  }, [activeSection, searchParams, setSearchParams]);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('mune-sidebar-collapsed-administrator') === '1';
    } catch {
      return false;
    }
  });
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem('mune-sidebar-collapsed-administrator', next ? '1' : '0');
      } catch {
        // Ignorer si le stockage local est restreint
      }
      return next;
    });
  };
  const [notifDropdownOpen, setNotifDropdownOpen] = useState(false);
  const [profileDropdownOpen, setProfileDropdownOpen] = useState(false);
  const [globalSearch, setGlobalSearch] = useState('');
  const [searchFocused, setSearchFocused] = useState(false);

  const notifRef = useRef<HTMLDivElement | null>(null);
  const profileRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLDivElement | null>(null);
  const realtimeWorkspaceTimerRef = useRef<number | null>(null);
  const realtimeAnalyticsTimerRef = useRef<number | null>(null);

  const [workspace, setWorkspace] = useState<AdminWorkspaceData>({
    contents: [],
    events: [],
    media: [],
    features: [],
    settings: [],
    members: [],
    cmsMigrationPending: false,
    extendedSettingsReady: false,
  });
  const [analytics, setAnalytics] = useState<AdminAnalyticsBundle>(EMPTY_ANALYTICS);
  const [supervision, setSupervision] = useState<SupervisionSnapshot | null>(null);
  const [mediaMigrationPending, setMediaMigrationPending] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadingSupervision, setLoadingSupervision] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Formulaire Contenu (partagé entre Publications et Contenus du site)
  const [editingContentId, setEditingContentId] = useState<string | null>(null);
  const [contentCategory, setContentCategory] = useState<ContentCategory>('news');
  const [contentTitle, setContentTitle] = useState('');
  const [contentSubtitle, setContentSubtitle] = useState('');
  const [contentBody, setContentBody] = useState('');
  const [contentImageUrl, setContentImageUrl] = useState('');
  const [contentImageStoragePath, setContentImageStoragePath] = useState<string | null>(null);
  const [contentSavedStoragePath, setContentSavedStoragePath] = useState<string | null>(null);
  const [contentExistingPublishedAt, setContentExistingPublishedAt] = useState<string | null>(null);
  const [contentShowOnHome, setContentShowOnHome] = useState(true);
  const [contentImageUploading, setContentImageUploading] = useState(false);
  const [contentStatus, setContentStatus] = useState<EditorialValidationStatus>('published');
  const [contentOrder, setContentOrder] = useState('0');
  const [savingContent, setSavingContent] = useState(false);
  const [contentFilter, setContentFilter] = useState<'all' | ContentCategory>('all');

  // Formulaire Événement
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [eventTitle, setEventTitle] = useState('');
  const [eventDescription, setEventDescription] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [eventLocation, setEventLocation] = useState(
    'MUNE NDAHU MAHANG (C.I.T.R.A.B.) — Ntoum, Estuaire'
  );
  const [eventCapacity, setEventCapacity] = useState('');
  const [eventRegOpen, setEventRegOpen] = useState(false);
  const [eventStatus, setEventStatus] = useState<EventStatus>('published');
  const [savingEvent, setSavingEvent] = useState(false);

  // Paramètres, Historique & Conflits
  const [settingDrafts, setSettingDrafts] = useState<Record<string, string>>({});
  const [activeSettingCategory, setActiveSettingCategory] = useState<string>('all');
  const [pendingConfirmKey, setPendingConfirmKey] = useState<string | null>(null);
  const [showSettingsHistory, setShowSettingsHistory] = useState(false);
  const [settingsHistory, setSettingsHistory] = useState<SiteSettingsHistoryEntry[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Membres & gestion utilisateurs
  const [memberSearch, setMemberSearch] = useState('');
  const [memberRoleFilter, setMemberRoleFilter] = useState<'all' | AppRole>('all');
  const [memberStatusFilter, setMemberStatusFilter] = useState<'all' | AccountStatus>('all');
  const [detailMember, setDetailMember] = useState<AdminMemberSummary | null>(null);
  const [deleteTargetMember, setDeleteTargetMember] = useState<AdminMemberSummary | null>(null);
  const [governanceSubTab, setGovernanceSubTab] = useState<
    'accounts' | 'direction_requests' | 'patient_access' | 'audit'
  >('accounts');
  const [exceptionalDirectionTarget, setExceptionalDirectionTarget] = useState<{
    userId: string;
    label: string;
    actionType: DirectionChangeActionType;
    targetRole: 'spiritual_responsible' | 'administrator' | null;
  } | null>(null);
  const [exceptionalDirectionJustification, setExceptionalDirectionJustification] = useState('');
  const [submittingExceptionalDirection, setSubmittingExceptionalDirection] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Badges dynamiques barre latérale
  const [unreadCommunityNotifCount, setUnreadCommunityNotifCount] = useState(0);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [pendingConversationId, setPendingConversationId] = useState<string | null>(null);

  // Notifications & Support
  const [notifRole, setNotifRole] = useState<Exclude<AppRole, 'visitor'>>('member');
  const [notifTitle, setNotifTitle] = useState('');
  const [notifBody, setNotifBody] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  // Fermeture des menus déroulants au clic extérieur
  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (notifRef.current && !notifRef.current.contains(target)) setNotifDropdownOpen(false);
      if (profileRef.current && !profileRef.current.contains(target)) setProfileDropdownOpen(false);
      if (searchRef.current && !searchRef.current.contains(target)) setSearchFocused(false);
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const loadWorkspace = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const data = await fetchAdminWorkspace();
      setWorkspace(data);
      setSettingDrafts((prev) => {
        const next: Record<string, string> = {};
        for (const s of data.settings) {
          // Préserver les brouillons en cours lors d'une actualisation silencieuse
          next[s.key] = silent && s.key in prev ? prev[s.key] : s.value;
        }
        return next;
      });
    } catch (err) {
      if (!silent) {
        setFeedback({
          type: 'err',
          text: err instanceof Error ? err.message : 'Erreur de chargement de l’administration.',
        });
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  const loadAnalytics = useCallback(async () => {
    try {
      const bundle = await fetchAdminAnalyticsBundle();
      setAnalytics(bundle);
    } catch {
      // Conserver le dernier état affiché en cas d'erreur transitoire
    }
  }, []);

  const loadSupervision = useCallback(async () => {
    setLoadingSupervision(true);
    try {
      const snap = await fetchSupervisionSnapshot();
      setSupervision(snap);
    } finally {
      setLoadingSupervision(false);
    }
  }, []);

  const checkMediaMigration = useCallback(async () => {
    try {
      const usage = await fetchPublicMediaStorageUsage();
      setMediaMigrationPending(!usage.available);
    } catch {
      setMediaMigrationPending(false);
    }
  }, []);

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const hist = await fetchSiteSettingsHistory(40);
      setSettingsHistory(hist);
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  const loadBadges = useCallback(async () => {
    const [communityUnread, chatUnread] = await Promise.all([
      fetchUnreadCommunityNotificationsCount(),
      user?.id ? fetchUnreadChatMessagesCount(user.id) : Promise.resolve(0),
    ]);
    setUnreadCommunityNotifCount(communityUnread);
    setUnreadChatCount(chatUnread);
  }, [user?.id]);

  useEffect(() => {
    void Promise.all([
      loadWorkspace(),
      loadAnalytics(),
      loadSupervision(),
      checkMediaMigration(),
      loadBadges(),
    ]);
  }, [loadWorkspace, loadAnalytics, loadSupervision, checkMediaMigration, loadBadges]);

  useEffect(() => {
    if (
      activeSection === 'reports' ||
      activeSection === 'audit' ||
      activeSection === 'support' ||
      activeSection === 'tasks'
    ) {
      void loadSupervision();
    }
  }, [activeSection, loadSupervision]);

  useEffect(() => {
    if (showSettingsHistory) {
      void loadHistory();
    }
  }, [showSettingsHistory, loadHistory]);

  // Debounce pour éviter les rafales d'appels lors d'événements Realtime groupés
  const scheduleWorkspaceRefresh = useCallback(() => {
    if (realtimeWorkspaceTimerRef.current !== null) {
      window.clearTimeout(realtimeWorkspaceTimerRef.current);
    }
    realtimeWorkspaceTimerRef.current = window.setTimeout(() => {
      void loadWorkspace(true);
    }, 350);
  }, [loadWorkspace]);

  const scheduleAnalyticsRefresh = useCallback(() => {
    if (realtimeAnalyticsTimerRef.current !== null) {
      window.clearTimeout(realtimeAnalyticsTimerRef.current);
    }
    realtimeAnalyticsTimerRef.current = window.setTimeout(() => {
      void loadAnalytics();
      void loadSupervision();
    }, 350);
  }, [loadAnalytics, loadSupervision]);

  useEffect(() => {
    return () => {
      if (realtimeWorkspaceTimerRef.current !== null) {
        window.clearTimeout(realtimeWorkspaceTimerRef.current);
      }
      if (realtimeAnalyticsTimerRef.current !== null) {
        window.clearTimeout(realtimeAnalyticsTimerRef.current);
      }
    };
  }, []);

  const { status: realtimeStatus, lastSyncAt } = useAdminRealtime({
    onSettingsChange: (payload) => {
      const row = payload.new as Partial<SiteSetting> | undefined;
      if (!row?.key) return;
      setWorkspace((prev) => ({
        ...prev,
        settings: prev.settings.map((s) =>
          s.key === row.key
            ? {
                ...s,
                ...row,
                category: row.category ?? s.category ?? inferSettingCategory(row.key),
              }
            : s
        ),
      }));
      void refreshSiteConfig();
    },
    onMediaChange: scheduleWorkspaceRefresh,
    onContentsChange: scheduleWorkspaceRefresh,
    onEventsChange: scheduleWorkspaceRefresh,
    onProfilesChange: scheduleWorkspaceRefresh,
    onSupportChange: scheduleAnalyticsRefresh,
    onNotificationsChange: () => {
      scheduleAnalyticsRefresh();
      void loadBadges();
    },
    onConversationNotificationsChange: () => {
      void loadBadges();
    },
    onTasksChange: () => {
      scheduleAnalyticsRefresh();
      void loadSupervision();
    },
    onAppointmentsChange: scheduleAnalyticsRefresh,
    onFallbackPoll: () => {
      void loadWorkspace(true);
      void loadAnalytics();
      void loadBadges();
    },
  });

  const handleSettingServerConfirmed = useCallback(
    (updated: SiteSetting) => {
      setWorkspace((prev) => ({
        ...prev,
        settings: prev.settings.map((s) =>
          s.key === updated.key
            ? {
                ...s,
                ...updated,
                category: updated.category ?? s.category ?? inferSettingCategory(updated.key),
              }
            : s
        ),
      }));
      void refreshSiteConfig();
      if (showSettingsHistory) {
        void loadHistory();
      }
    },
    [loadHistory, refreshSiteConfig, showSettingsHistory]
  );

  const { statuses: autoSaveStatuses, scheduleAutoSave, clearStatus } = useAutoSaveSetting({
    userId: user?.id,
    onServerConfirmed: handleSettingServerConfirmed,
    debounceMs: 850,
    maxRetries: 2,
  });

  const filteredSettings = useMemo(() => {
    if (activeSettingCategory === 'all') return workspace.settings;
    return workspace.settings.filter(
      (s) => (s.category ?? inferSettingCategory(s.key)) === activeSettingCategory
    );
  }, [activeSettingCategory, workspace.settings]);

  const unreadNotifications = useMemo(
    () => analytics.notifications.filter((n) => !n.read_at),
    [analytics.notifications]
  );

  const openTasksCount = useMemo(() => {
    const list = supervision?.tasks ?? analytics.tasks;
    return list.filter((t) => t.status !== 'done' && t.status !== 'cancelled').length;
  }, [analytics.tasks, supervision?.tasks]);

  const openSupportCount = useMemo(
    () =>
      analytics.supportRequests.filter((r) => r.status === 'open' || r.status === 'in_progress')
        .length,
    [analytics.supportRequests]
  );

  const patientMembers = useMemo(
    () => workspace.members.filter((m) => m.roles.includes('patient')),
    [workspace.members]
  );
  const responsibleMembers = useMemo(
    () => workspace.members.filter((m) => m.roles.includes('spiritual_responsible')),
    [workspace.members]
  );
  const editorMembers = useMemo(
    () => workspace.members.filter((m) => m.roles.includes('editor')),
    [workspace.members]
  );

  const publicationContents = useMemo(
    () =>
      workspace.contents.filter(
        (c) => c.category !== 'page_section' && c.category !== 'service'
      ),
    [workspace.contents]
  );

  const siteSectionContents = useMemo(
    () =>
      workspace.contents.filter(
        (c) => c.category === 'page_section' || c.category === 'service'
      ),
    [workspace.contents]
  );

  const appointmentStats = useMemo(() => {
    const byStatus: Record<string, number> = {};
    const byMode: Record<string, number> = {};
    for (const a of analytics.appointments) {
      byStatus[a.status] = (byStatus[a.status] ?? 0) + 1;
      byMode[a.consultation_mode] = (byMode[a.consultation_mode] ?? 0) + 1;
    }
    return { byStatus, byMode };
  }, [analytics.appointments]);

  // Recherche globale rapide
  const globalSearchResults = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();
    if (!q) return [];
    const hits: { key: string; label: string; meta: string; section: AdminSection }[] = [];

    for (const m of workspace.members) {
      if (
        (m.profile.full_name ?? '').toLowerCase().includes(q) ||
        (m.profile.email ?? '').toLowerCase().includes(q)
      ) {
        hits.push({
          key: `mem-${m.profile.id}`,
          label: m.profile.full_name || m.profile.email || 'Membre',
          meta: `Membre · ${m.roles.join(', ')}`,
          section: 'members',
        });
      }
      if (hits.length >= 10) return hits;
    }
    for (const c of workspace.contents) {
      if (c.title.toLowerCase().includes(q)) {
        hits.push({
          key: `cnt-${c.id}`,
          label: c.title,
          meta: CATEGORY_LABELS[c.category],
          section:
            c.category === 'page_section' || c.category === 'service'
              ? 'site_sections'
              : 'contents',
        });
      }
      if (hits.length >= 12) return hits;
    }
    for (const ev of workspace.events) {
      if (ev.title.toLowerCase().includes(q)) {
        hits.push({
          key: `ev-${ev.id}`,
          label: ev.title,
          meta: 'Événement',
          section: 'events',
        });
      }
      if (hits.length >= 14) return hits;
    }
    for (const med of workspace.media) {
      if (med.title.toLowerCase().includes(q)) {
        hits.push({
          key: `med-${med.id}`,
          label: med.title,
          meta: `Média · ${med.media_type}`,
          section: 'media',
        });
      }
      if (hits.length >= 16) return hits;
    }
    return hits.slice(0, 10);
  }, [globalSearch, workspace]);

  if (!user) return null;

  const navigateToSection = (section: string) => {
    const nextSection = resolveRestoredAdminSection(
      section,
      null,
      VALID_ADMIN_SECTIONS
    ) as AdminSection;
    setActiveSection(nextSection);
    try {
      window.sessionStorage.setItem(ADMIN_SECTION_STORAGE_KEY, nextSection);
    } catch {
      // ignore storage errors
    }
    const nextParams = new URLSearchParams(searchParams);
    if (nextSection === 'overview') {
      nextParams.delete('section');
    } else {
      nextParams.set('section', nextSection);
    }
    setSearchParams(nextParams, { replace: true });
    setConfirmDeleteId(null);
    setFeedback(null);
    setMobileMenuOpen(false);
    setSearchFocused(false);
    if (nextSection === 'site_sections') {
      setContentCategory('page_section');
    } else if (nextSection === 'contents' && (contentCategory === 'page_section' || contentCategory === 'service')) {
      setContentCategory('news');
    }
  };

  // --- Handlers Contenus ---
  const resetContentForm = (defaultCategory: ContentCategory = 'news') => {
    setEditingContentId(null);
    setContentCategory(defaultCategory);
    setContentTitle('');
    setContentSubtitle('');
    setContentBody('');
    setContentImageUrl('');
    setContentImageStoragePath(null);
    setContentSavedStoragePath(null);
    setContentExistingPublishedAt(null);
    setContentShowOnHome(defaultCategory !== 'page_section' && defaultCategory !== 'service');
    setContentStatus('published');
    setContentOrder('0');
  };

  const startEditContent = (item: SiteContentItem) => {
    setEditingContentId(item.id);
    setContentCategory(item.category);
    setContentTitle(item.title);
    setContentSubtitle(item.subtitle ?? '');
    setContentBody(item.body);
    setContentImageUrl(item.image_url ?? '');
    setContentImageStoragePath(item.image_storage_path ?? null);
    setContentSavedStoragePath(item.image_storage_path ?? null);
    setContentExistingPublishedAt(item.published_at ?? null);
    setContentShowOnHome(item.show_on_home !== false);
    setContentStatus(item.status);
    setContentOrder(String(item.display_order));
    setFeedback(null);
  };

  const handleSaveContent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (contentImageUploading) {
      setFeedback({
        type: 'err',
        text: 'Veuillez patienter jusqu’à la fin du téléversement de l’image.',
      });
      return;
    }
    setFeedback(null);
    setSavingContent(true);
    try {
      const wasEditing = Boolean(editingContentId);
      await saveSiteContent(
        user.id,
        {
          category: contentCategory,
          title: contentTitle,
          subtitle: contentSubtitle,
          body: contentBody,
          image_url: contentImageUrl || null,
          image_storage_path: contentImageStoragePath,
          show_on_home:
            contentCategory === 'page_section' || contentCategory === 'service'
              ? false
              : contentShowOnHome,
          status: contentStatus,
          display_order: Number(contentOrder) || 0,
        },
        editingContentId ?? undefined,
        {
          existingPublishedAt: contentExistingPublishedAt,
          previousStoragePath: contentSavedStoragePath,
        }
      );
      resetContentForm(activeSection === 'site_sections' ? 'page_section' : 'news');
      await loadWorkspace(true);
      setFeedback({
        type: 'ok',
        text: wasEditing
          ? 'Publication mise à jour avec succès.'
          : 'Nouvelle publication enregistrée avec succès.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible d’enregistrer ce contenu.',
      });
    } finally {
      setSavingContent(false);
    }
  };

  const handleToggleContentHome = async (item: SiteContentItem) => {
    setFeedback(null);
    setBusyKey(`home-${item.id}`);
    const nextValue = item.show_on_home === false;
    try {
      await toggleSiteContentHomeVisibility(user.id, item, nextValue);
      await loadWorkspace(true);
      setFeedback({
        type: 'ok',
        text: nextValue
          ? 'Publication affichée sur la page d’accueil.'
          : 'Publication masquée de la page d’accueil.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Mise à jour impossible.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteContent = async (item: SiteContentItem) => {
    setFeedback(null);
    setBusyKey(item.id);
    try {
      await deleteSiteContent(user.id, item.id, {
        storagePath: item.image_storage_path ?? null,
      });
      setConfirmDeleteId(null);
      if (editingContentId === item.id) {
        resetContentForm(activeSection === 'site_sections' ? 'page_section' : 'news');
      }
      await loadWorkspace(true);
      setFeedback({ type: 'ok', text: 'Contenu supprimé définitivement.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Suppression impossible.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  // --- Handlers Événements ---
  const resetEventForm = () => {
    setEditingEventId(null);
    setEventTitle('');
    setEventDescription('');
    setEventDate('');
    setEventLocation('MUNE NDAHU MAHANG (C.I.T.R.A.B.) — Ntoum, Estuaire');
    setEventCapacity('');
    setEventRegOpen(false);
    setEventStatus('published');
  };

  const startEditEvent = (ev: TempleEvent) => {
    setEditingEventId(ev.id);
    setEventTitle(ev.title);
    setEventDescription(ev.description);
    const localDt = new Date(ev.event_date);
    setEventDate(Number.isNaN(localDt.getTime()) ? '' : localDt.toISOString().slice(0, 16));
    setEventLocation(ev.location);
    setEventCapacity(ev.capacity ? String(ev.capacity) : '');
    setEventRegOpen(ev.registration_open);
    setEventStatus(ev.status);
    setFeedback(null);
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSavingEvent(true);
    try {
      await saveTempleEvent(
        user.id,
        {
          title: eventTitle,
          description: eventDescription,
          event_date: eventDate,
          location: eventLocation,
          capacity: eventCapacity ? Number(eventCapacity) : null,
          registration_open: eventRegOpen,
          status: eventStatus,
        },
        editingEventId ?? undefined
      );
      resetEventForm();
      await loadWorkspace(true);
      setFeedback({
        type: 'ok',
        text: editingEventId ? 'Événement modifié avec succès.' : 'Événement ajouté au calendrier.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erreur lors de l’enregistrement de l’événement.',
      });
    } finally {
      setSavingEvent(false);
    }
  };

  const handleDeleteEvent = async (id: string) => {
    setFeedback(null);
    setBusyKey(id);
    try {
      await deleteTempleEvent(user.id, id);
      setConfirmDeleteId(null);
      if (editingEventId === id) resetEventForm();
      await loadWorkspace(true);
      setFeedback({ type: 'ok', text: 'Événement supprimé.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Suppression impossible.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  // --- Handlers Feature Flags & Paramètres ---
  const handleToggleFeature = async (key: string, currentEnabled: boolean) => {
    setFeedback(null);
    setBusyKey(key);
    try {
      await toggleSiteFeature(user.id, key, !currentEnabled);
      await Promise.all([loadWorkspace(true), refreshSiteConfig()]);
      setFeedback({
        type: 'ok',
        text: `Fonctionnalité ${!currentEnabled ? 'activée' : 'désactivée'} sur le site.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Modification impossible (rôle administrator requis).',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSettingInputChange = (setting: SiteSetting, nextValue: string) => {
    setSettingDrafts((prev) => ({ ...prev, [setting.key]: nextValue }));
    const requiresConfirm = Boolean(setting.requires_confirmation || setting.is_sensitive);
    if (!requiresConfirm) {
      scheduleAutoSave(setting.key, nextValue, setting.version ?? 1, false);
    }
  };

  const handleSaveSettingClick = (setting: SiteSetting) => {
    const requiresConfirm = Boolean(setting.requires_confirmation || setting.is_sensitive);
    if (requiresConfirm && pendingConfirmKey !== setting.key) {
      setPendingConfirmKey(setting.key);
      return;
    }
    setPendingConfirmKey(null);
    const val = settingDrafts[setting.key] ?? setting.value;
    scheduleAutoSave(setting.key, val, setting.version ?? 1, true);
  };

  const handleRestoreSettingHistory = async (historyId: string) => {
    setFeedback(null);
    setBusyKey(`restore:${historyId}`);
    try {
      const restored = await restoreSiteSettingVersion(historyId);
      setSettingDrafts((prev) => ({ ...prev, [restored.key]: restored.value }));
      await Promise.all([loadWorkspace(true), refreshSiteConfig(), loadHistory()]);
      setFeedback({
        type: 'ok',
        text: `Paramètre ${restored.key} restauré à une version antérieure.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Restauration impossible (migration 202612180001 requise).',
      });
    } finally {
      setBusyKey(null);
    }
  };

  // --- Handlers Membres & Rôles ---
  const handleToggleRole = async (targetUserId: string, role: AppRole, hasRole: boolean) => {
    setFeedback(null);
    if (hasRole && isProtectedDirectionRole(role)) {
      if (targetUserId === user.id) {
        setFeedback({
          type: 'err',
          text: 'Par sécurité, vous ne pouvez pas retirer votre propre rôle de direction. Un autre compte de direction doit initier et faire valider la procédure exceptionnelle.',
        });
        return;
      }
      const target = workspace.members.find((entry) => entry.profile.id === targetUserId);
      setExceptionalDirectionTarget({
        userId: targetUserId,
        label: target?.profile.full_name || target?.profile.email || targetUserId.slice(0, 8),
        actionType: 'revoke_direction_role',
        targetRole: role as 'spiritual_responsible' | 'administrator',
      });
      setExceptionalDirectionJustification('');
      return;
    }

    setBusyKey(`${targetUserId}:${role}`);
    try {
      if (hasRole) {
        await revokeUserRole(user.id, targetUserId, role);
      } else {
        await grantUserRole(user.id, targetUserId, role);
      }
      await Promise.all([loadWorkspace(true), refreshMemberData()]);
      setFeedback({
        type: 'ok',
        text: hasRole ? `Rôle ${role} retiré.` : `Rôle ${role} attribué.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erreur de gestion des rôles.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleStatusChange = async (targetUserId: string, status: AccountStatus) => {
    setFeedback(null);
    const target = workspace.members.find((entry) => entry.profile.id === targetUserId);
    const hasProtectedDirection = Boolean(
      target?.roles.some((r) => isProtectedDirectionRole(r))
    );
    if (hasProtectedDirection && status !== 'active') {
      if (targetUserId === user.id) {
        setFeedback({
          type: 'err',
          text: 'Par sécurité, vous ne pouvez pas suspendre ou archiver votre propre compte de direction.',
        });
        return;
      }
      setExceptionalDirectionTarget({
        userId: targetUserId,
        label: target?.profile.full_name || target?.profile.email || targetUserId.slice(0, 8),
        actionType:
          status === 'archived' ? 'archive_direction_account' : 'suspend_direction_account',
        targetRole: null,
      });
      setExceptionalDirectionJustification('');
      return;
    }

    setBusyKey(`status:${targetUserId}`);
    try {
      await updateMemberAccountStatus(user.id, targetUserId, status);
      await loadWorkspace(true);
      setFeedback({ type: 'ok', text: 'Statut du compte mis à jour.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible de modifier le statut.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const submitExceptionalDirectionRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!exceptionalDirectionTarget) return;
    setFeedback(null);
    setSubmittingExceptionalDirection(true);
    try {
      await requestExceptionalDirectionChange({
        targetUserId: exceptionalDirectionTarget.userId,
        actionType: exceptionalDirectionTarget.actionType,
        targetRole: exceptionalDirectionTarget.targetRole,
        justification: exceptionalDirectionJustification,
      });
      setExceptionalDirectionTarget(null);
      setExceptionalDirectionJustification('');
      setGovernanceSubTab('direction_requests');
      setActiveSection('security');
      setFeedback({
        type: 'ok',
        text: 'Demande exceptionnelle enregistrée. Elle apparaît dans « 14. Sécurité → Comptes de direction » et exige la validation d’un autre compte de direction.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Impossible d’enregistrer la demande exceptionnelle.',
      });
    } finally {
      setSubmittingExceptionalDirection(false);
    }
  };

  // --- Handlers Erreurs, Support, Notifications ---

  const handleResolveError = async (errId: string) => {
    setBusyKey(`err:${errId}`);
    try {
      await resolveSystemError(errId);
      await loadSupervision();
    } finally {
      setBusyKey(null);
    }
  };

  const handleReplySupport = async (req: SupportRequest) => {
    const reply = (replyDrafts[req.id] ?? '').trim();
    if (!reply) {
      setFeedback({ type: 'err', text: 'Saisissez une réponse avant d’enregistrer.' });
      return;
    }
    setBusyKey(`sup:${req.id}`);
    try {
      await replySupportRequest({
        id: req.id,
        responderId: user.id,
        status: 'answered',
        response: reply,
      });
      await Promise.all([loadSupervision(), loadAnalytics()]);
      setFeedback({ type: 'ok', text: 'Réponse enregistrée.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible de répondre à la demande.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSendNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setBusyKey('send_notif');
    try {
      await sendTargetedNotification({
        createdBy: user.id,
        recipientRole: notifRole,
        title: notifTitle,
        body: notifBody,
        priority: 'normal',
      });
      setNotifTitle('');
      setNotifBody('');
      await loadAnalytics();
      setFeedback({ type: 'ok', text: `Notification envoyée au groupe ${notifRole}.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Envoi de notification impossible.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleMarkNotificationRead = async (id: string) => {
    await markNotificationRead(id);
    setAnalytics((prev) => ({
      ...prev,
      notifications: prev.notifications.map((n) =>
        n.id === id ? { ...n, read_at: new Date().toISOString() } : n
      ),
    }));
  };

  // --- Exports CSV sécurisés ---
  const handleExportMembersCsv = () => {
    const csv = buildSafeCsvContent(
      ['ID', 'Nom complet', 'Email', 'Statut', 'Rôles', 'Inscription'],
      workspace.members.map((m) => [
        m.profile.id,
        m.profile.full_name ?? '',
        m.profile.email ?? '',
        m.profile.account_status,
        m.roles.join(' | '),
        m.profile.created_at,
      ])
    );
    triggerCsvDownload(`citrag-membres-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  };

  const handleExportContentsCsv = () => {
    const csv = buildSafeCsvContent(
      ['ID', 'Rubrique', 'Titre', 'Statut', 'Ordre', 'Mis à jour le'],
      workspace.contents.map((c) => [
        c.id,
        CATEGORY_LABELS[c.category],
        c.title,
        STATUS_LABELS[c.status],
        c.display_order,
        c.updated_at,
      ])
    );
    triggerCsvDownload(`citrag-contenus-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  };

  const handleExportMediaCsv = () => {
    const csv = buildSafeCsvContent(
      ['ID', 'Titre', 'Type', 'Catégorie', 'Statut', 'Taille', 'URL publique', 'Créé le'],
      workspace.media.map((m) => [
        m.id,
        m.title,
        m.media_type,
        m.category ? MEDIA_CATEGORY_LABELS[m.category as MediaCategory] ?? m.category : 'Galerie',
        STATUS_LABELS[m.status],
        m.file_size_bytes ? formatFileSize(m.file_size_bytes) : '—',
        m.media_url,
        m.created_at,
      ])
    );
    triggerCsvDownload(`citrag-medias-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  };

  const handleExportSettingsCsv = () => {
    const csv = buildSafeCsvContent(
      ['Clé', 'Catégorie', 'Libellé', 'Valeur', 'Version', 'Sensible'],
      workspace.settings.map((s) => [
        s.key,
        s.category ?? inferSettingCategory(s.key),
        s.label,
        s.is_sensitive ? '[MASQUÉ PAR SÉCURITÉ]' : s.value,
        s.version ?? 1,
        s.is_sensitive ? 'oui' : 'non',
      ])
    );
    triggerCsvDownload(`citrag-parametres-${new Date().toISOString().slice(0, 10)}.csv`, csv);
  };

  const handleSignOut = async () => {
    await signOut();
    navigate('/');
  };

  // --- Navigation 18 sections ---
  const navItems: SidebarNavItem[] = [
    {
      id: 'overview',
      label: t('admin.sections.overview'),
      icon: <LayoutDashboard className="w-4 h-4 shrink-0" />,
      group: 'Pilotage',
    },
    {
      id: 'members',
      label: t('admin.sections.members'),
      icon: <Users className="w-4 h-4 shrink-0" />,
      group: 'Communauté & rôles',
      count: workspace.members.length,
    },
    {
      id: 'patients',
      label: t('admin.sections.patients'),
      icon: <UserCheck className="w-4 h-4 shrink-0" />,
      group: 'Communauté & rôles',
      count: patientMembers.length,
    },
    {
      id: 'responsibles',
      label: t('admin.sections.responsibles'),
      icon: <UserCog className="w-4 h-4 shrink-0" />,
      group: 'Communauté & rôles',
      count: responsibleMembers.length,
    },
    {
      id: 'editors',
      label: t('admin.sections.editors'),
      icon: <PenTool className="w-4 h-4 shrink-0" />,
      group: 'Communauté & rôles',
      count: editorMembers.length,
    },
    {
      id: 'community',
      label: t('admin.sections.community'),
      icon: <MessageCircle className="w-4 h-4 shrink-0" />,
      group: 'Communauté & rôles',
      count: workspace.members.length,
    },
    {
      id: 'events',
      label: t('admin.sections.events'),
      icon: <Calendar className="w-4 h-4 shrink-0" />,
      group: 'Éditorial & médias',
      count: workspace.events.length,
    },
    {
      id: 'media',
      label: t('admin.sections.media'),
      icon: <ImageIcon className="w-4 h-4 shrink-0" />,
      group: 'Éditorial & médias',
      count: workspace.media.length,
    },
    {
      id: 'contents',
      label: t('admin.sections.contents'),
      icon: <FileText className="w-4 h-4 shrink-0" />,
      group: 'Éditorial & médias',
      count: publicationContents.length,
    },
    {
      id: 'site_sections',
      label: t('admin.sections.siteSections'),
      icon: <LayoutTemplate className="w-4 h-4 shrink-0" />,
      group: 'Éditorial & médias',
      count: siteSectionContents.length,
    },
    {
      id: 'translations',
      label: t('admin.sections.translations'),
      icon: <Globe className="w-4 h-4 shrink-0" />,
      group: 'Éditorial & médias',
    },
    {
      id: 'ai_assistant',
      label: t('admin.sections.aiAssistant'),
      icon: <Sparkles className="w-4 h-4 shrink-0" />,
      group: 'Éditorial & médias',
    },
    {
      id: 'patient_requests',
      label: 'Demandes patients',
      icon: <Inbox className="w-4 h-4 shrink-0" />,
      group: 'Opérations',
    },
    {
      id: 'appointments',
      label: t('admin.sections.appointments'),
      icon: <CalendarCheck className="w-4 h-4 shrink-0" />,
      group: 'Opérations',
      count: analytics.appointmentsAccessible ? analytics.appointments.length : undefined,
    },
    {
      id: 'messages',
      label: 'Messages',
      icon: <MessageCircle className="w-4 h-4 shrink-0" />,
      group: 'Opérations',
      count: unreadChatCount || undefined,
    },
    {
      id: 'support',
      label: t('admin.sections.support'),
      icon: <Inbox className="w-4 h-4 shrink-0" />,
      group: 'Opérations',
      count: openSupportCount || undefined,
    },
    {
      id: 'notifications',
      label: t('admin.sections.notifications'),
      icon: <Bell className="w-4 h-4 shrink-0" />,
      group: 'Opérations',
      count: unreadNotifications.length + unreadCommunityNotifCount || undefined,
    },
    {
      id: 'tasks',
      label: t('admin.sections.tasks'),
      icon: <CheckSquare className="w-4 h-4 shrink-0" />,
      group: 'Opérations',
      count: openTasksCount || undefined,
    },
    {
      id: 'finance',
      label: 'Gestion financière & Cotisations',
      icon: <Wallet className="w-4 h-4 shrink-0" />,
      group: 'Opérations',
    },
    {
      id: 'reports',
      label: t('admin.sections.reports'),
      icon: <BarChart3 className="w-4 h-4 shrink-0" />,
      group: 'Gouvernance',
    },
    {
      id: 'audit',
      label: t('admin.sections.audit'),
      icon: <Activity className="w-4 h-4 shrink-0" />,
      group: 'Gouvernance',
    },
    {
      id: 'messaging_supervision',
      label: 'Supervision messagerie',
      icon: <ShieldAlert className="w-4 h-4 shrink-0" />,
      group: 'Gouvernance',
    },
    {
      id: 'notifications_security',
      label: t('admin.sections.notificationsSecurity'),
      icon: <ShieldCheck className="w-4 h-4 shrink-0" />,
      group: 'Gouvernance',
    },
    {
      id: 'settings',
      label: t('admin.sections.settings'),
      icon: <Settings className="w-4 h-4 shrink-0" />,
      group: 'Gouvernance',
      count: workspace.settings.length,
    },
    {
      id: 'security',
      label: t('admin.sections.security'),
      icon: <Lock className="w-4 h-4 shrink-0" />,
      group: 'Gouvernance',
    },
  ];

  const navGroups = ['Pilotage', 'Communauté & rôles', 'Éditorial & médias', 'Opérations', 'Gouvernance'];
  const currentNavItem = navItems.find((i) => i.id === activeSection) ?? navItems[0];
  const rtMeta = REALTIME_STATUS_META[realtimeStatus];

  // Rendu réutilisable du répertoire d'utilisateurs avec recherche, filtres, fiche & archivage/suppression
  const renderMemberDirectory = (
    title: string,
    subtitle: string,
    list: AdminWorkspaceData['members'],
    extraBanner?: React.ReactNode
  ) => {
    const q = memberSearch.trim().toLowerCase();
    const filtered = list.filter((m) => {
      if (memberRoleFilter !== 'all' && !m.roles.includes(memberRoleFilter)) return false;
      if (memberStatusFilter !== 'all' && m.profile.account_status !== memberStatusFilter) return false;
      if (!q) return true;
      const numLabel = formatMemberNumber(m.profile.member_number).toLowerCase();
      return (
        numLabel.includes(q) ||
        (m.profile.full_name ?? '').toLowerCase().includes(q) ||
        (m.profile.email ?? '').toLowerCase().includes(q) ||
        m.roles.some((r) => r.toLowerCase().includes(q))
      );
    });

    return (
      <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
              {title} ({filtered.length}/{list.length})
            </h2>
            <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2]">{subtitle}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <div className="relative w-full sm:w-60">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#78655A]" />
              <input
                type="search"
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                placeholder="Nom, e-mail, rôle, N°…"
                className="w-full pl-8 pr-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
              />
            </div>
            <select
              value={memberRoleFilter}
              onChange={(e) => setMemberRoleFilter(e.target.value as 'all' | AppRole)}
              className="px-2.5 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
            >
              <option value="all">Tous rôles</option>
              {ASSIGNABLE_ROLES.map(({ role, label }) => (
                <option key={role} value={role}>
                  {label}
                </option>
              ))}
            </select>
            <select
              value={memberStatusFilter}
              onChange={(e) => setMemberStatusFilter(e.target.value as 'all' | AccountStatus)}
              className="px-2.5 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
            >
              <option value="all">Tous statuts</option>
              <option value="active">Actif</option>
              <option value="suspended">Suspendu</option>
              <option value="pending_verification">En vérification</option>
              <option value="archived">Archivé</option>
            </select>
            <button
              type="button"
              onClick={handleExportMembersCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
          </div>
        </div>

        {extraBanner}

        {filtered.length === 0 ? (
          <p className="text-xs text-[#78655A] dark:text-[#A8A093] py-6 text-center">
            Aucun compte ne correspond à ce filtre.
          </p>
        ) : (
          <div className="divide-y divide-[#EFECE4] dark:divide-[#2C3F33]">
            {filtered.map((entry) => {
              const { profile: m, roles: mRoles } = entry;
              return (
                <div
                  key={m.id}
                  className="py-4 flex flex-col xl:flex-row xl:items-center justify-between gap-4"
                >
                  <div className="flex items-start sm:items-center gap-3 min-w-0">
                    <MemberAvatar
                      src={m.avatar_url}
                      name={m.full_name}
                      email={m.email}
                      size="md"
                    />
                    <div className="min-w-0 space-y-0.5 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#1B4332]/10 text-[#1B4332] dark:bg-[#A68438]/15 dark:text-[#E7CB82] border border-[#1B4332]/20 dark:border-[#A68438]/30">
                          {formatMemberNumber(m.member_number)}
                        </span>
                        <p className="font-semibold text-[#111411] dark:text-[#F8F6F0] truncate">
                          {m.full_name || 'Membre sans nom'}
                        </p>
                      </div>
                      <p className="text-[#5C4033] dark:text-[#D5CFC2] truncate">{m.email}</p>
                      <p className="text-[11px] text-[#78655A] dark:text-[#A8A095] tabular-nums">
                        Inscrit le {formatGabonDateTime(m.created_at)} · Statut :{' '}
                        <strong
                          className={
                            m.account_status === 'active'
                              ? 'text-[#1B4332] dark:text-[#6EE7B7]'
                              : m.account_status === 'archived'
                              ? 'text-[#78655A]'
                              : 'text-[#A68438]'
                          }
                        >
                          {m.account_status}
                        </strong>
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    {ASSIGNABLE_ROLES.map(({ role, label }) => {
                      const active = mRoles.includes(role);
                      const isSelfProtected =
                        m.id === user.id && isProtectedDirectionRole(role);
                      const locked = !isDirection || role === 'member' || isSelfProtected;
                      const roleTitle = isSelfProtected
                        ? 'Par sécurité, vous ne pouvez pas retirer votre propre rôle de direction.'
                        : active && isProtectedDirectionRole(role)
                        ? 'Retrait protégé : ouvre la procédure exceptionnelle auditée (double contrôle).'
                        : undefined;
                      return (
                        <button
                          key={role}
                          type="button"
                          disabled={locked || busyKey === `${m.id}:${role}`}
                          title={roleTitle}
                          onClick={() => void handleToggleRole(m.id, role, active)}
                          className={`px-2.5 py-1.5 rounded-md border font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                            active
                              ? 'bg-[#1B4332] text-[#F8F6F0] border-[#1B4332]'
                              : 'bg-[#F8F6F0] dark:bg-[#101410] text-[#5C4033] dark:text-[#D5CFC2] border-[#DFDAD0] dark:border-[#2C3F33] hover:bg-[#EFECE4] dark:hover:bg-[#1E251F]'
                          }`}
                        >
                          {label}
                        </button>
                      );
                    })}

                    <button
                      type="button"
                      onClick={() => setDetailMember(entry)}
                      title="Consulter la fiche détaillée"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] text-[#1B4332] dark:text-[#E8DFC8] hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      Profil
                    </button>

                    {isDirection && m.id !== user.id && (
                      <>
                        <button
                          type="button"
                          disabled={busyKey === `status:${m.id}`}
                          onClick={() =>
                            void handleStatusChange(
                              m.id,
                              m.account_status === 'active' ? 'suspended' : 'active'
                            )
                          }
                          className="px-2.5 py-1.5 rounded-md border border-[#A68438]/40 text-[#876926] dark:text-[#E7CB82] hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer"
                        >
                          {m.account_status === 'active' ? 'Suspendre' : 'Réactiver'}
                        </button>
                        {roles.includes('administrator') && (
                          <button
                            type="button"
                            onClick={() => setDeleteTargetMember(entry)}
                            title="Archiver ou supprimer ce compte"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#8B261D]/40 text-[#8B261D] dark:text-[#FCA5A5] hover:bg-[#8B261D]/10 cursor-pointer"
                          >
                            <Archive className="w-3.5 h-3.5" />
                            Archiver / Suppr.
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  // Rendu réutilisable du formulaire + liste CMS
  const renderContentsManager = (
    items: SiteContentItem[],
    allowedCategories: ContentCategory[],
    heading: string,
    emptyText: string
  ) => {
    const visibleItems =
      contentFilter === 'all' ? items : items.filter((i) => i.category === contentFilter);

    return (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSaveContent}
          className="lg:col-span-5 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 sm:p-6 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
              {editingContentId ? 'Modifier le contenu' : 'Ajouter un contenu'}
            </h2>
            {editingContentId && (
              <button
                type="button"
                onClick={() => resetContentForm(allowedCategories[0])}
                className="text-xs text-[#5C4033] dark:text-[#D5CFC2] underline cursor-pointer"
              >
                Nouveau
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                Rubrique
              </label>
              <select
                value={contentCategory}
                onChange={(e) => setContentCategory(e.target.value as ContentCategory)}
                className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
              >
                {allowedCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                Statut
              </label>
              <select
                value={contentStatus}
                onChange={(e) => setContentStatus(e.target.value as EditorialValidationStatus)}
                className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
              >
                <option value="published">Publié sur le site</option>
                <option value="pending_validation">En attente validation Papa Eli</option>
                <option value="draft">Brouillon interne</option>
              </select>
            </div>
          </div>

          <div className="text-xs">
            <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
              Titre
            </label>
            <input
              type="text"
              required
              maxLength={180}
              value={contentTitle}
              onChange={(e) => setContentTitle(e.target.value)}
              placeholder="Titre officiel…"
              className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
            />
          </div>

          <div className="text-xs">
            <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
              Sous-titre (optionnel)
            </label>
            <input
              type="text"
              maxLength={300}
              value={contentSubtitle}
              onChange={(e) => setContentSubtitle(e.target.value)}
              className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
            />
          </div>

          <div className="text-xs">
            <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
              Texte complet
            </label>
            <textarea
              rows={5}
              required
              maxLength={8000}
              value={contentBody}
              onChange={(e) => setContentBody(e.target.value)}
              className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
            />
          </div>

          <PublicationImageUploader
            value={{ imageUrl: contentImageUrl, storagePath: contentImageStoragePath }}
            onChange={(next) => {
              setContentImageUrl(next.imageUrl);
              setContentImageStoragePath(next.storagePath);
            }}
            savedStoragePath={contentSavedStoragePath}
            onUploadingChange={setContentImageUploading}
            disabled={savingContent || workspace.cmsMigrationPending}
            variant="admin"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs items-end">
            <div>
              <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                Ordre d’affichage
              </label>
              <input
                type="number"
                value={contentOrder}
                onChange={(e) => setContentOrder(e.target.value)}
                className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
              />
            </div>

            {contentCategory !== 'page_section' && contentCategory !== 'service' && (
              <label className="flex items-center gap-2.5 px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={contentShowOnHome}
                  onChange={(e) => setContentShowOnHome(e.target.checked)}
                  className="rounded border-[#DFDAD0] text-[#1B4332] focus:ring-[#1B4332]"
                />
                <span className="text-[#111411] dark:text-[#F8F6F0] font-medium">
                  Afficher sur la page d’accueil
                </span>
              </label>
            )}
          </div>

          <button
            type="submit"
            disabled={savingContent || contentImageUploading || workspace.cmsMigrationPending}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md hover:bg-[#143326] transition-colors cursor-pointer disabled:opacity-50"
          >
            {editingContentId ? <Save className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            {contentImageUploading
              ? 'Téléversement de l’image…'
              : savingContent
              ? 'Enregistrement…'
              : editingContentId
              ? 'Enregistrer les modifications'
              : 'Ajouter au site'}
          </button>
        </form>

        <div className="lg:col-span-7 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
              {heading} ({visibleItems.length})
            </h2>
            {allowedCategories.length > 1 && (
              <select
                value={contentFilter}
                onChange={(e) => setContentFilter(e.target.value as 'all' | ContentCategory)}
                className="px-2.5 py-1.5 text-xs border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
              >
                <option value="all">Toutes les rubriques</option>
                {allowedCategories.map((c) => (
                  <option key={c} value={c}>
                    {CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            )}
          </div>

          {visibleItems.length === 0 ? (
            <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2]">{emptyText}</p>
          ) : (
            <div className="divide-y divide-[#EFECE4] dark:divide-[#2C3F33]">
              {visibleItems.map((item) => {
                const isPublicationItem =
                  item.category !== 'page_section' && item.category !== 'service';
                const isShownOnHome = item.show_on_home !== false;
                return (
                  <div
                    key={item.id}
                    className="py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      {item.image_url && (
                        <div className="w-16 h-12 rounded-md overflow-hidden bg-[#111411] shrink-0 border border-[#DFDAD0] dark:border-[#2C3F33]">
                          <img
                            src={item.image_url}
                            alt={item.title}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        </div>
                      )}
                      <div className="space-y-1 min-w-0">
                        <p className="text-[11px] text-[#78655A] dark:text-[#A8A095] tabular-nums">
                          {CATEGORY_LABELS[item.category]} · {STATUS_LABELS[item.status]} · Ordre{' '}
                          {item.display_order}
                          {isPublicationItem && (
                            <> · {isShownOnHome ? 'Visible accueil' : 'Masqué accueil'}</>
                          )}
                        </p>
                        <p className="text-sm font-semibold text-[#111411] dark:text-[#F8F6F0]">
                          {item.title}
                        </p>
                        <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2] line-clamp-2">
                          {item.body}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {isPublicationItem && (
                        <button
                          type="button"
                          disabled={busyKey === `home-${item.id}`}
                          onClick={() => void handleToggleContentHome(item)}
                          className={`px-2.5 py-1.5 text-xs border rounded-md cursor-pointer transition-colors disabled:opacity-50 ${
                            isShownOnHome
                              ? 'border-[#1B4332]/40 text-[#1B4332] dark:text-[#A68438] dark:border-[#A68438]/40 hover:bg-[#1B4332]/5'
                              : 'border-[#DFDAD0] dark:border-[#2C3F33] text-[#78655A] dark:text-[#A8A095] hover:bg-[#EFECE4] dark:hover:bg-[#1E251F]'
                          }`}
                        >
                          {isShownOnHome ? 'Accueil : Oui' : 'Accueil : Non'}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => startEditContent(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Modifier
                      </button>
                      {confirmDeleteId === item.id ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            disabled={busyKey === item.id}
                            onClick={() => void handleDeleteContent(item)}
                            className="px-2.5 py-1.5 text-xs bg-[#8B261D] text-[#FFFFFF] rounded-md cursor-pointer"
                          >
                            Confirmer
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1.5 text-xs border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md cursor-pointer"
                          >
                            Non
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(item.id)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-[#8B261D]/30 text-[#8B261D] dark:text-[#FCA5A5] rounded-md hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Supprimer
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    );
  };

  // Contenu de la barre latérale (réutilisé pour bureau et tiroir mobile)
  const renderSidebarNav = (collapsed: boolean) => (
    <div className="flex flex-col h-full">
      <div
        className={`h-16 px-4 flex items-center border-b border-[#343C47] dark:border-[#252B33] shrink-0 ${
          collapsed ? 'justify-center' : 'justify-between gap-2'
        }`}
      >
        {!collapsed && (
          <Link to="/" className="flex items-center gap-2.5 min-w-0 group">
            <CitragLogo className="w-8 h-8 shrink-0" />
            <div className="min-w-0">
              <p className="text-[11px] font-serif font-semibold tracking-wide text-[#F1F3F5] truncate group-hover:text-[#FFFFFF]">
                MUNE NDAHU MAHANG
              </p>
              <p className="text-[10px] uppercase tracking-[0.16em] text-[#C8A656] truncate">
                Administration
              </p>
            </div>
          </Link>
        )}
        <button
          type="button"
          onClick={toggleSidebarCollapsed}
          title={collapsed ? 'Déplier le menu' : 'Réduire le menu'}
          aria-label={collapsed ? 'Déplier le menu' : 'Réduire le menu'}
          className="hidden lg:inline-flex w-8 h-8 items-center justify-center rounded-lg text-[#F1F3F5]/75 hover:text-[#FFFFFF] hover:bg-[#FFFFFF]/10 transition-colors cursor-pointer shrink-0"
        >
          {collapsed ? (
            <PanelLeftOpen className="w-4 h-4" />
          ) : (
            <PanelLeftClose className="w-4 h-4" />
          )}
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          aria-label="Fermer le menu"
          className="lg:hidden w-9 h-9 inline-flex items-center justify-center rounded-lg text-[#F1F3F5]/80 hover:bg-[#FFFFFF]/10 cursor-pointer shrink-0"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-2.5 py-4 space-y-4">
        {navGroups.map((group) => {
          const items = navItems.filter((item) => item.group === group);
          if (items.length === 0) return null;
          const groupHasActive = items.some((i) => i.id === activeSection);
          const isGroupOpen = collapsed || groupHasActive || !collapsedGroups[group];
          return (
            <div key={group} className="space-y-1">
              {!collapsed && (
                <button
                  type="button"
                  onClick={() =>
                    setCollapsedGroups((prev) => ({
                      ...prev,
                      [group]: !prev[group],
                    }))
                  }
                  className="w-full px-2.5 py-1 flex items-center justify-between text-[10px] font-semibold uppercase tracking-[0.14em] text-[#C8A656]/90 hover:text-[#E7CA7C] transition-colors cursor-pointer"
                >
                  <span className="truncate">{group}</span>
                  <ChevronDown
                    className={`w-3 h-3 shrink-0 transition-transform duration-150 ${
                      isGroupOpen ? '' : '-rotate-90'
                    }`}
                  />
                </button>
              )}
              {isGroupOpen && (
                <div className="space-y-0.5">
                  {items.map((item) => {
                    const active = activeSection === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        title={collapsed ? item.label : undefined}
                        onClick={() => navigateToSection(item.id)}
                        className={`w-full flex items-center gap-2.5 px-2.5 py-2.5 lg:py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                          collapsed ? 'justify-center' : 'justify-between'
                        } ${
                          active
                            ? 'bg-[#1B4332] text-[#F8F6F0] border border-[#A68438]/45'
                            : 'text-[#F1F3F5]/78 hover:text-[#FFFFFF] hover:bg-[#FFFFFF]/8 border border-transparent'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span className={active ? 'text-[#E7CA7C]' : 'text-[#F1F3F5]/62'}>
                            {item.icon}
                          </span>
                          {!collapsed && <span className="truncate">{item.label}</span>}
                        </span>
                        {!collapsed && typeof item.count === 'number' && (
                          <span
                            className={`text-[10px] font-semibold tabular-nums px-1.5 py-0.5 rounded ${
                              active
                                ? 'bg-[#0F241A] text-[#F8F6F0]'
                                : 'bg-[#FFFFFF]/10 text-[#F1F3F5]/80'
                            }`}
                          >
                            {item.count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      <div className="p-2.5 border-t border-[#343C47] dark:border-[#252B33] shrink-0 space-y-1">
        <button
          type="button"
          onClick={() => setThemeMode(resolvedTheme === 'dark' ? 'ivory' : 'dark')}
          title={resolvedTheme === 'dark' ? 'Passer au thème clair' : 'Passer au thème sombre'}
          className={`w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs text-[#F1F3F5]/80 hover:text-[#FFFFFF] hover:bg-[#FFFFFF]/8 transition-colors cursor-pointer ${
            collapsed ? 'justify-center' : ''
          }`}
        >
          {resolvedTheme === 'dark' ? (
            <Sun className="w-3.5 h-3.5 shrink-0 text-[#C8A656]" />
          ) : (
            <Moon className="w-3.5 h-3.5 shrink-0 text-[#C8A656]" />
          )}
          {!collapsed && (
            <span className="truncate">
              {resolvedTheme === 'dark' ? 'Thème clair' : 'Thème sombre'}
            </span>
          )}
        </button>
        <Link
          to="/"
          className={`flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs text-[#F1F3F5]/80 hover:text-[#FFFFFF] hover:bg-[#FFFFFF]/8 transition-colors ${
            collapsed ? 'justify-center' : ''
          }`}
        >
          <Globe className="w-3.5 h-3.5 shrink-0 text-[#C8A656]" />
          {!collapsed && <span className="truncate">Site public</span>}
        </Link>
        <Link
          to="/espace-membre"
          className={`flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs text-[#F1F3F5]/80 hover:text-[#FFFFFF] hover:bg-[#FFFFFF]/8 transition-colors ${
            collapsed ? 'justify-center' : ''
          }`}
        >
          <ExternalLink className="w-3.5 h-3.5 shrink-0 text-[#C8A656]" />
          {!collapsed && <span className="truncate">Espace membre</span>}
        </Link>
        {isResponsible && (
          <Link
            to="/espace-direction-spirituelle"
            className={`flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs text-[#F1F3F5]/80 hover:text-[#FFFFFF] hover:bg-[#FFFFFF]/8 transition-colors ${
              collapsed ? 'justify-center' : ''
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 shrink-0 text-[#C8A656]" />
            {!collapsed && <span className="truncate">Direction spirituelle</span>}
          </Link>
        )}
      </div>
    </div>
  );

  return (
    <div
      data-space="administrator"
      className="workspace-theme min-h-[100dvh] flex bg-[#F1F3F5] dark:bg-[#121519] text-[#1A1F25] dark:text-[#F1F3F5]"
    >
      {/* Barre latérale bureau */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 bg-[#252B33] dark:bg-[#15191E] border-r border-[#343C47] dark:border-[#252B33] transition-[width] duration-200 sticky top-0 h-[100dvh] ${
          sidebarCollapsed ? 'w-[72px]' : 'w-[264px]'
        }`}
      >
        {renderSidebarNav(sidebarCollapsed)}
      </aside>

      {/* Tiroir mobile */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#121519]/65 backdrop-blur-[2px]"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative z-10 w-[280px] max-w-[85vw] h-[100dvh] bg-[#252B33] dark:bg-[#15191E] border-r border-[#343C47] dark:border-[#252B33] flex flex-col">
            {renderSidebarNav(false)}
          </aside>
        </div>
      )}

      {/* Colonne principale */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Barre supérieure */}
        <header className="sticky top-0 z-30 h-16 bg-[#FFFFFF]/95 dark:bg-[#1A1F25]/95 backdrop-blur border-b border-[#D8DDE3] dark:border-[#2E3640] px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Ouvrir le menu d’administration"
              className="lg:hidden w-10 h-10 inline-flex items-center justify-center rounded-lg border border-[#D8DDE3] dark:border-[#2E3640] hover:bg-[#E7EBEF] dark:hover:bg-[#232931] cursor-pointer shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-[0.14em] text-[#5C6672] dark:text-[#9CA6B2] truncate">
                <span>Administration</span>
                <ChevronRight className="w-3 h-3 shrink-0" />
                <span className="text-[#8B6A24] dark:text-[#C8A656] truncate">{currentNavItem.group}</span>
              </div>
              <h1 className="text-sm sm:text-base font-serif font-semibold truncate text-[#1A1F25] dark:text-[#F1F3F5]">
                {currentNavItem.label}
              </h1>
            </div>
          </div>

          {/* Recherche globale */}
          <div ref={searchRef} className="relative hidden md:block flex-1 max-w-sm">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[#5C6672] dark:text-[#9CA6B2]" />
            <input
              type="search"
              value={globalSearch}
              onFocus={() => setSearchFocused(true)}
              onChange={(e) => setGlobalSearch(e.target.value)}
              placeholder="Rechercher membre, média, publication…"
              className="w-full pl-9 pr-3 py-2 text-xs border border-[#D8DDE3] dark:border-[#2E3640] rounded-lg bg-[#F1F3F5] dark:bg-[#121519] text-[#1A1F25] dark:text-[#F1F3F5] placeholder:text-[#5C6672] dark:placeholder:text-[#9CA6B2] focus:outline-none focus:border-[#1B4332] dark:focus:border-[#C8A656]"
            />
            {searchFocused && globalSearch.trim() && (
              <div className="absolute left-0 right-0 mt-1.5 bg-[#FFFFFF] dark:bg-[#1A1F25] border border-[#D8DDE3] dark:border-[#2E3640] rounded-lg shadow-lg overflow-hidden z-40">
                {globalSearchResults.length === 0 ? (
                  <p className="p-3 text-xs text-[#5C6672] dark:text-[#9CA6B2]">
                    Aucun résultat pour « {globalSearch} ».
                  </p>
                ) : (
                  <ul className="divide-y divide-[#E7EBEF] dark:divide-[#2E3640] max-h-72 overflow-y-auto">
                    {globalSearchResults.map((hit) => (
                      <li key={hit.key}>
                        <button
                          type="button"
                          onClick={() => {
                            navigateToSection(hit.section);
                            setGlobalSearch('');
                          }}
                          className="w-full px-3 py-2.5 text-left hover:bg-[#F1F3F5] dark:hover:bg-[#232931] cursor-pointer"
                        >
                          <p className="text-xs font-medium truncate">{hit.label}</p>
                          <p className="text-[10px] text-[#5C6672] dark:text-[#9CA6B2]">
                            {hit.meta}
                          </p>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div className="hidden md:block">
              <SpaceSwitcher variant="light" />
            </div>
            {/* Statut Realtime discret */}
            <div
              title={
                lastSyncAt
                  ? `Dernière synchronisation : ${formatGabonDateTime(lastSyncAt)}`
                  : rtMeta.label
              }
              className="hidden sm:flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#D8DDE3] dark:border-[#2E3640] bg-[#F1F3F5] dark:bg-[#121519] text-[10px] font-medium"
            >
              <span className={`w-2 h-2 rounded-full ${rtMeta.dotClass}`} />
              <span className={`hidden xl:inline ${rtMeta.textClass}`}>{rtMeta.label}</span>
              <Radio className="w-3 h-3 text-[#5C6672] dark:text-[#9CA6B2] xl:hidden" />
            </div>

            {/* Actualisation manuelle */}
            <button
              type="button"
              onClick={() => {
                void Promise.all([
                  loadWorkspace(),
                  loadAnalytics(),
                  loadSupervision(),
                  checkMediaMigration(),
                ]);
              }}
              disabled={loading}
              title="Actualiser les données"
              aria-label="Actualiser les données"
              className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-[#D8DDE3] dark:border-[#2E3640] hover:bg-[#E7EBEF] dark:hover:bg-[#232931] cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>

            {/* Centre de notifications */}
            <div ref={notifRef} className="relative">
              <button
                type="button"
                onClick={() => setNotifDropdownOpen((v) => !v)}
                aria-label="Notifications"
                className="relative w-9 h-9 inline-flex items-center justify-center rounded-lg border border-[#D8DDE3] dark:border-[#2E3640] hover:bg-[#E7EBEF] dark:hover:bg-[#232931] cursor-pointer"
              >
                <Bell className="w-3.5 h-3.5" />
                {unreadNotifications.length > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#A68438] text-[#1A1F25] text-[9px] font-bold flex items-center justify-center tabular-nums">
                    {unreadNotifications.length > 9 ? '9+' : unreadNotifications.length}
                  </span>
                )}
              </button>
              {notifDropdownOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[90vw] bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl shadow-xl z-40 overflow-hidden">
                  <div className="px-4 py-3 border-b border-[#EFECE4] dark:border-[#2C3F33] flex items-center justify-between">
                    <span className="text-xs font-semibold">
                      Notifications ({unreadNotifications.length} non lues)
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setNotifDropdownOpen(false);
                        navigateToSection('notifications');
                      }}
                      className="text-[11px] text-[#1B4332] dark:text-[#A68438] hover:underline cursor-pointer"
                    >
                      Tout gérer
                    </button>
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-[#EFECE4] dark:divide-[#2C3F33]">
                    {analytics.notifications.length === 0 ? (
                      <p className="p-4 text-xs text-[#78655A] dark:text-[#A8A093] text-center">
                        Aucune notification.
                      </p>
                    ) : (
                      analytics.notifications.slice(0, 6).map((n) => (
                        <div
                          key={n.id}
                          className={`p-3 text-xs space-y-1 ${
                            !n.read_at ? 'bg-[#F8F6F0]/70 dark:bg-[#1C231D]' : ''
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-semibold leading-snug">{n.title}</p>
                            {!n.read_at && (
                              <button
                                type="button"
                                onClick={() => void handleMarkNotificationRead(n.id)}
                                className="text-[10px] text-[#1B4332] dark:text-[#A68438] shrink-0 underline cursor-pointer"
                              >
                                Lu
                              </button>
                            )}
                          </div>
                          <p className="text-[11px] text-[#5C4033] dark:text-[#D5CFC2] line-clamp-2">
                            {n.body}
                          </p>
                          <p className="text-[10px] text-[#78655A] dark:text-[#A8A093] tabular-nums">
                            {formatGabonDateTime(n.created_at)}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Menu profil */}
            <div ref={profileRef} className="relative">
              <button
                type="button"
                onClick={() => setProfileDropdownOpen((v) => !v)}
                className="flex items-center gap-2 pl-1 pr-2 py-1 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer"
              >
                <MemberAvatar
                  src={profile?.avatar_url}
                  name={profile?.full_name}
                  email={profile?.email ?? user.email}
                  size="sm"
                />
                <ChevronDown className="w-3.5 h-3.5 hidden sm:block text-[#78655A]" />
              </button>
              {profileDropdownOpen && (
                <div className="absolute right-0 mt-2 w-60 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl shadow-xl z-40 overflow-hidden text-xs">
                  <div className="p-3.5 border-b border-[#EFECE4] dark:border-[#2C3F33] space-y-0.5">
                    <p className="font-semibold truncate">
                      {profile?.full_name || 'Administrateur'}
                    </p>
                    <p className="text-[11px] text-[#78655A] dark:text-[#A8A093] truncate">
                      {profile?.email ?? user.email}
                    </p>
                    <p className="text-[10px] text-[#A68438] uppercase tracking-wider pt-0.5">
                      {roles.join(' · ')}
                    </p>
                  </div>
                  <div className="p-1.5 space-y-0.5">
                    <Link
                      to="/espace-membre"
                      onClick={() => setProfileDropdownOpen(false)}
                      className="flex items-center gap-2 px-2.5 py-2 rounded-md hover:bg-[#F8F6F0] dark:hover:bg-[#1E251F]"
                    >
                      <ExternalLink className="w-3.5 h-3.5" /> Mon espace membre
                    </Link>
                    {isResponsible && (
                      <Link
                        to="/espace-direction-spirituelle"
                        onClick={() => setProfileDropdownOpen(false)}
                        className="flex items-center gap-2 px-2.5 py-2 rounded-md hover:bg-[#F8F6F0] dark:hover:bg-[#1E251F]"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" /> Direction spirituelle
                      </Link>
                    )}
                    {isEditor && (
                      <Link
                        to="/espace-editeur"
                        onClick={() => setProfileDropdownOpen(false)}
                        className="flex items-center gap-2 px-2.5 py-2 rounded-md hover:bg-[#F8F6F0] dark:hover:bg-[#1E251F]"
                      >
                        <PenTool className="w-3.5 h-3.5" /> Espace éditeur
                      </Link>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleSignOut()}
                      className="w-full flex items-center gap-2 px-2.5 py-2 rounded-md text-[#8B261D] dark:text-[#FCA5A5] hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" /> Déconnexion
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Contenu principal */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto space-y-5">
          {/* Alertes de migration SQL non bloquantes */}
          {workspace.cmsMigrationPending && (
            <div className="p-4 bg-[#EFECE4] dark:bg-[#1C231D] border border-[#A68438]/55 rounded-xl flex items-start gap-3 text-xs text-[#5C4033] dark:text-[#D5CFC2]">
              <AlertTriangle className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                  Migration SQL d’administration requise dans Supabase
                </p>
                <p className="leading-relaxed">
                  Exécutez les scripts SQL validés dans votre <strong>SQL Editor</strong> Supabase
                  puis cliquez sur le bouton d’actualisation.
                </p>
              </div>
            </div>
          )}

          {mediaMigrationPending && !workspace.cmsMigrationPending && (
            <div className="p-3.5 bg-[#EFECE4]/70 dark:bg-[#1C231D] border border-[#A68438]/40 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-[#5C4033] dark:text-[#D5CFC2]">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
                <p>
                  La migration optionnelle{' '}
                  <span className="font-mono font-semibold">202612200001</span> (stockage étendu,
                  politiques Storage UPDATE/DELETE, PDF/GIF et publication Realtime) n’est pas
                  encore exécutée dans Supabase. Les modules existants restent opérationnels.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigateToSection('media')}
                className="text-[#1B4332] dark:text-[#A68438] font-medium underline shrink-0 cursor-pointer"
              >
                Ouvrir la médiathèque
              </button>
            </div>
          )}

          {feedback && (
            <div
              className={`p-3.5 rounded-lg border text-xs flex items-start justify-between gap-2 ${
                feedback.type === 'ok'
                  ? 'bg-[#FFFFFF] dark:bg-[#161B16] border-[#1B4332]/40 text-[#1B4332] dark:text-[#6EE7B7]'
                  : 'bg-[#FFFFFF] dark:bg-[#161B16] border-[#8B261D]/40 text-[#8B261D] dark:text-[#FCA5A5]'
              }`}
            >
              <div className="flex items-start gap-2">
                {feedback.type === 'ok' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{feedback.text}</span>
              </div>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                aria-label="Fermer le message"
                className="opacity-60 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <motion.div
            key={activeSection}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, ease: TEMPLE_EASE }}
            className="space-y-6"
          >
            {/* 1. VUE GÉNÉRALE */}
            {activeSection === 'overview' && (
              <div className="space-y-6">
                <AdminOverviewSection
                  workspace={workspace}
                  analytics={analytics}
                  onNavigate={navigateToSection}
                />
                <OnlineUsersPanel
                  title="Utilisateurs en ligne"
                  onOpenConversation={(conversationId) => {
                    setPendingConversationId(conversationId);
                    navigateToSection('messages');
                  }}
                />
              </div>
            )}

            {/* 2. MEMBRES */}
            {activeSection === 'members' &&
              renderMemberDirectory(
                'Membres inscrits et gestion des autorisations',
                'Les administrateurs et responsables spirituels disposent des mêmes privilèges de gestion des rôles (patient, éditeur, responsable spirituel, administrateur), avec double validation pour les actions critiques.',
                workspace.members
              )}

            {/* 3. PATIENTS (AUCUNE DONNÉE CLINIQUE EXPOSÉE) */}
            {activeSection === 'patients' &&
              renderMemberDirectory(
                'Comptes patients enregistrés',
                'Gestion administrative des comptes et statuts uniquement.',
                patientMembers,
                <div className="p-3 rounded-lg bg-[#F8F6F0] dark:bg-[#101410] border border-[#A68438]/40 text-xs text-[#5C4033] dark:text-[#D5CFC2] flex items-start gap-2.5">
                  <ShieldAlert className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
                  <p>
                    <strong>Confidentialité médicale stricte :</strong> les dossiers cliniques,
                    documents patients et messages privés ne sont jamais accessibles automatiquement
                    (ni à l’administrateur ni au responsable spirituel). Seule une autorisation
                    explicite ou une procédure exceptionnelle auditée permet un accès ciblé.
                  </p>
                </div>
              )}

            {/* 4. RESPONSABLES */}
            {activeSection === 'responsibles' &&
              renderMemberDirectory(
                'Responsables spirituels',
                'Comptes disposant du rôle spiritual_responsible (autorité administrative égale à administrator, sans accès automatique aux dossiers patients).',
                responsibleMembers
              )}

            {/* 5. ÉDITEURS */}
            {activeSection === 'editors' &&
              renderMemberDirectory(
                'Éditeurs de contenu',
                'Comptes autorisés à préparer les publications, médias et événements du temple.',
                editorMembers
              )}

            {/* 6. ÉVÉNEMENTS */}
            {activeSection === 'events' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <form
                  onSubmit={handleSaveEvent}
                  className="lg:col-span-5 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 sm:p-6 space-y-4 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                      {editingEventId ? 'Modifier l’événement' : 'Ajouter un événement'}
                    </h2>
                    {editingEventId && (
                      <button
                        type="button"
                        onClick={resetEventForm}
                        className="underline cursor-pointer"
                      >
                        Nouveau
                      </button>
                    )}
                  </div>

                  <div>
                    <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                      Titre de l’événement
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={180}
                      value={eventTitle}
                      onChange={(e) => setEventTitle(e.target.value)}
                      className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                        Date &amp; heure
                      </label>
                      <input
                        type="datetime-local"
                        required
                        value={eventDate}
                        onChange={(e) => setEventDate(e.target.value)}
                        className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                        Statut
                      </label>
                      <select
                        value={eventStatus}
                        onChange={(e) => setEventStatus(e.target.value as EventStatus)}
                        className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                      >
                        <option value="published">Publié</option>
                        <option value="pending_validation">En attente Papa Eli</option>
                        <option value="draft">Brouillon</option>
                        <option value="cancelled">Annulé</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                        Lieu
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={200}
                        value={eventLocation}
                        onChange={(e) => setEventLocation(e.target.value)}
                        className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                      />
                    </div>
                    <div>
                      <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                        Capacité
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={eventCapacity}
                        onChange={(e) => setEventCapacity(e.target.value)}
                        placeholder="Optionnel"
                        className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                      Description
                    </label>
                    <textarea
                      rows={4}
                      required
                      maxLength={4000}
                      value={eventDescription}
                      onChange={(e) => setEventDescription(e.target.value)}
                      className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                    />
                  </div>

                  <label className="flex items-center gap-2 cursor-pointer text-[#5C4033] dark:text-[#D5CFC2]">
                    <input
                      type="checkbox"
                      checked={eventRegOpen}
                      onChange={(e) => setEventRegOpen(e.target.checked)}
                      className="accent-[#1B4332]"
                    />
                    <span>Inscriptions membres ouvertes</span>
                  </label>

                  <button
                    type="submit"
                    disabled={savingEvent || workspace.cmsMigrationPending}
                    className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md hover:bg-[#143326] cursor-pointer disabled:opacity-50"
                  >
                    {editingEventId ? (
                      <Save className="w-3.5 h-3.5" />
                    ) : (
                      <Plus className="w-3.5 h-3.5" />
                    )}
                    {savingEvent
                      ? 'Enregistrement…'
                      : editingEventId
                      ? 'Mettre à jour l’événement'
                      : 'Publier dans le calendrier'}
                  </button>
                </form>

                <div className="lg:col-span-7 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 sm:p-6 space-y-4">
                  <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                    Événements du temple ({workspace.events.length})
                  </h2>
                  {workspace.events.length === 0 ? (
                    <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2]">
                      Aucun événement enregistré. Ajoutez une rencontre ou journée d’accueil via le
                      formulaire.
                    </p>
                  ) : (
                    <div className="divide-y divide-[#EFECE4] dark:divide-[#2C3F33]">
                      {workspace.events.map((ev) => (
                        <div
                          key={ev.id}
                          className="py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                        >
                          <div className="space-y-1 min-w-0">
                            <p className="text-[11px] text-[#78655A] dark:text-[#A8A095] tabular-nums">
                              {formatGabonDateTime(ev.event_date)} · {STATUS_LABELS[ev.status]}
                              {ev.capacity ? ` · ${ev.capacity} places` : ''}
                            </p>
                            <p className="text-sm font-semibold text-[#111411] dark:text-[#F8F6F0]">
                              {ev.title}
                            </p>
                            <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2]">
                              {ev.location}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => startEditEvent(ev)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              Modifier
                            </button>
                            {confirmDeleteId === ev.id ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={busyKey === ev.id}
                                  onClick={() => void handleDeleteEvent(ev.id)}
                                  className="px-2.5 py-1.5 text-xs bg-[#8B261D] text-[#FFFFFF] rounded-md cursor-pointer"
                                >
                                  Confirmer
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2 py-1.5 text-xs border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md cursor-pointer"
                                >
                                  Non
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(ev.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-[#8B261D]/30 text-[#8B261D] dark:text-[#FCA5A5] rounded-md hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                                Supprimer
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 7. MÉDIATHÈQUE (TÉLÉVERSEMENT DIRECT SUPABASE STORAGE) */}
            {activeSection === 'media' && (
              <MediaManagerSection
                adminId={user.id}
                media={workspace.media}
                canDelete={isDirection}
                onRefresh={() => loadWorkspace(true)}
                onFeedback={setFeedback}
              />
            )}

            {/* 8. PUBLICATIONS & ACTUALITÉS */}
            {activeSection === 'contents' &&
              renderContentsManager(
                publicationContents,
                ['news', 'announcement', 'publication', 'faq'],
                'Publications & actualités',
                'Aucune publication enregistrée. Utilisez le formulaire pour ajouter des actualités, annonces, publications ou FAQ.'
              )}

            {activeSection === 'patient_requests' && <PatientRequestsAdminPanel />}

            {/* 9. RENDEZ-VOUS (MÉTADONNÉES AGRÉGÉES UNIQUEMENT) */}
            {activeSection === 'appointments' && (
              <div className="space-y-6">
                <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 sm:p-6 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <h2 className="text-xl font-serif font-semibold">
                        Suivi agrégé des rendez-vous
                      </h2>
                      <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2]">
                        Indicateurs de volume et de statut sans aucune note clinique ni contenu de
                        consultation.
                      </p>
                    </div>
                    {isResponsible && (
                      <Link
                        to="/espace-direction-spirituelle"
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md hover:bg-[#143326]"
                      >
                        Ouvrir la direction spirituelle
                        <ExternalLink className="w-3.5 h-3.5" />
                      </Link>
                    )}
                  </div>

                  {!analytics.appointmentsAccessible ? (
                    <div className="p-4 rounded-lg bg-[#F8F6F0] dark:bg-[#101410] border border-[#A68438]/40 text-xs text-[#5C4033] dark:text-[#D5CFC2] flex items-start gap-2.5">
                      <ShieldAlert className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
                      <p>
                        Les politiques RLS réservent la lecture de la table{' '}
                        <span className="font-mono">appointments</span> au patient concerné et aux
                        accompagnants explicitement autorisés. Ni l’administrateur ni le responsable
                        spirituel n’ont d’accès automatique aux motifs de consultation.
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                        {['pending', 'confirmed', 'completed', 'cancelled'].map((st) => (
                          <div
                            key={st}
                            className="p-4 rounded-lg bg-[#F8F6F0] dark:bg-[#101410] border border-[#DFDAD0] dark:border-[#2C3F33]"
                          >
                            <p className="text-[11px] text-[#78655A] dark:text-[#A8A093]">
                              {APPOINTMENT_STATUS_LABELS[st] ?? st}
                            </p>
                            <p className="text-2xl font-serif font-semibold tabular-nums mt-1">
                              {appointmentStats.byStatus[st] ?? 0}
                            </p>
                          </div>
                        ))}
                      </div>

                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left border-collapse">
                          <thead>
                            <tr className="border-b border-[#DFDAD0] dark:border-[#2C3F33] text-[#78655A] dark:text-[#A8A093]">
                              <th className="py-2.5 pr-4 font-medium">Date de création</th>
                              <th className="py-2.5 pr-4 font-medium">Mode</th>
                              <th className="py-2.5 pr-4 font-medium">Statut</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[#EFECE4] dark:divide-[#2C3F33]">
                            {analytics.appointments.slice(0, 25).map((a) => (
                              <tr key={a.id}>
                                <td className="py-2.5 pr-4 tabular-nums">
                                  {formatGabonDateTime(a.created_at)}
                                </td>
                                <td className="py-2.5 pr-4">{a.consultation_mode}</td>
                                <td className="py-2.5 pr-4">
                                  {APPOINTMENT_STATUS_LABELS[a.status] ?? a.status}
                                </td>
                              </tr>
                            ))}
                            {analytics.appointments.length === 0 && (
                              <tr>
                                <td colSpan={3} className="py-6 text-center text-[#78655A]">
                                  Aucun rendez-vous enregistré.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* 10. DEMANDES & ASSISTANCE */}
            {activeSection === 'support' && (
              <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 sm:p-6 space-y-4 text-xs">
                <div>
                  <h2 className="text-xl font-serif font-semibold">
                    Demandes de contact &amp; assistance ({supervision?.supportRequests.length ?? 0})
                  </h2>
                  <p className="text-[#5C4033] dark:text-[#D5CFC2] mt-0.5">
                    Traitement et réponses officielles enregistrés dans Supabase.
                  </p>
                </div>
                {(supervision?.supportRequests ?? []).length === 0 ? (
                  <p className="text-[#5C4033] dark:text-[#D5CFC2] py-4">
                    Aucune demande enregistrée.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {supervision?.supportRequests.map((req) => (
                      <div
                        key={req.id}
                        className="p-4 rounded-lg border border-[#EFECE4] dark:border-[#2C3F33] space-y-2.5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                            {req.subject} — {req.sender_name} ({req.sender_email})
                          </span>
                          <span className="text-[11px] font-mono text-[#78655A] dark:text-[#A8A095]">
                            {req.category} · {req.status} · {formatGabonDateTime(req.created_at)}
                          </span>
                        </div>
                        <p className="text-[#5C4033] dark:text-[#D5CFC2] leading-relaxed">
                          {req.message}
                        </p>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={replyDrafts[req.id] ?? req.admin_response ?? ''}
                            onChange={(e) =>
                              setReplyDrafts((prev) => ({ ...prev, [req.id]: e.target.value }))
                            }
                            placeholder="Réponse officielle…"
                            className="flex-1 px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                          />
                          <button
                            type="button"
                            disabled={busyKey === `sup:${req.id}`}
                            onClick={() => void handleReplySupport(req)}
                            className="px-4 py-2 bg-[#1B4332] text-[#F8F6F0] rounded-md cursor-pointer disabled:opacity-50"
                          >
                            Répondre
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 11. NOTIFICATIONS */}
            {activeSection === 'notifications' && (
              <div className="space-y-6">
                <LoginNotificationsPanel
                  adminId={user?.id ?? ''}
                  settings={workspace.settings}
                  isAdministrator={isDirection}
                  onRefreshSettings={async () => {
                    await Promise.all([loadWorkspace(true), refreshSiteConfig()]);
                  }}
                  onFeedback={setFeedback}
                />

                <CommunityNotificationsPanel
                  onUnreadCountChange={setUnreadCommunityNotifCount}
                />

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start text-xs">
                  <form
                    onSubmit={handleSendNotification}
                    className="lg:col-span-5 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 sm:p-6 space-y-3.5"
                  >
                  <h2 className="text-xl font-serif font-semibold flex items-center gap-2">
                    <Bell className="w-4 h-4 text-[#A68438]" />
                    Notification ciblée par rôle
                  </h2>
                  <div>
                    <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                      Destinataires autorisés
                    </label>
                    <select
                      value={notifRole}
                      onChange={(e) => setNotifRole(e.target.value as Exclude<AppRole, 'visitor'>)}
                      className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                    >
                      <option value="member">Tous les membres</option>
                      <option value="patient">Patients</option>
                      <option value="editor">Éditeurs</option>
                      <option value="spiritual_responsible">Responsables spirituels</option>
                      <option value="administrator">Administrateurs</option>
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                      Titre
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={160}
                      value={notifTitle}
                      onChange={(e) => setNotifTitle(e.target.value)}
                      className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                    />
                  </div>
                  <div>
                    <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                      Message
                    </label>
                    <textarea
                      rows={4}
                      required
                      maxLength={1200}
                      value={notifBody}
                      onChange={(e) => setNotifBody(e.target.value)}
                      className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busyKey === 'send_notif' || !supervision?.extendedTablesReady}
                    className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 px-4 bg-[#1B4332] text-[#F8F6F0] rounded-md cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" /> Envoyer la notification
                  </button>
                </form>

                <div className="lg:col-span-7 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 sm:p-6 space-y-4">
                  <h2 className="text-xl font-serif font-semibold">
                    Notifications récentes ({analytics.notifications.length})
                  </h2>
                  {analytics.notifications.length === 0 ? (
                    <p className="text-[#5C4033] dark:text-[#D5CFC2]">
                      Aucune notification enregistrée.
                    </p>
                  ) : (
                    <div className="divide-y divide-[#EFECE4] dark:divide-[#2C3F33]">
                      {analytics.notifications.map((n) => (
                        <div
                          key={n.id}
                          className="py-3.5 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                        >
                          <div className="space-y-1 min-w-0">
                            <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                              {n.title}{' '}
                              {!n.read_at && (
                                <span className="ml-1.5 text-[10px] font-medium text-[#A68438]">
                                  • Non lue
                                </span>
                              )}
                            </p>
                            <p className="text-[#5C4033] dark:text-[#D5CFC2]">{n.body}</p>
                            <p className="text-[11px] text-[#78655A] dark:text-[#A8A095] tabular-nums">
                              Cible : {n.recipient_role ?? 'utilisateur'} ·{' '}
                              {formatGabonDateTime(n.created_at)}
                            </p>
                          </div>
                          {!n.read_at && (
                            <button
                              type="button"
                              onClick={() => void handleMarkNotificationRead(n.id)}
                              className="px-3 py-1.5 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] shrink-0 cursor-pointer"
                            >
                              Marquer lue
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                </div>
              </div>
            )}

            {/* 12. TÂCHES ADMINISTRATIVES (CRUD + NUMÉROTATION PERMANENTE + ANNULÉE) */}
            {activeSection === 'tasks' && (
              <AdminTasksPanel
                currentUserId={user?.id ?? ''}
                tasks={supervision?.tasks ?? analytics.tasks}
                members={workspace.members}
                tableReady={Boolean(supervision?.adminTasksReady)}
                onRefresh={async () => {
                  await Promise.all([loadSupervision(), loadAnalytics()]);
                }}
                onFeedback={setFeedback}
              />
            )}

            {/* 13. CONTENUS DU SITE & FEATURE FLAGS */}
            {activeSection === 'site_sections' && (
              <div className="space-y-6">
                <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 sm:p-6 space-y-4">
                  <div className="space-y-1">
                    <h2 className="text-xl font-serif font-semibold">
                      Modules &amp; fonctionnalités ({workspace.features.length})
                    </h2>
                    <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2]">
                      Activation immédiate sur le site public (réservé au rôle{' '}
                      <span className="font-mono">administrator</span>).
                    </p>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {workspace.features.map((feat) => (
                      <div
                        key={feat.key}
                        className="p-4 rounded-lg border border-[#EFECE4] dark:border-[#2C3F33] flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                            {feat.label}
                          </p>
                          <p className="text-[#5C4033] dark:text-[#D5CFC2]">{feat.description}</p>
                        </div>
                        <button
                          type="button"
                          disabled={!isDirection || busyKey === feat.key}
                          onClick={() => void handleToggleFeature(feat.key, feat.is_enabled)}
                          className={`px-3.5 py-2 rounded-md font-medium shrink-0 cursor-pointer disabled:opacity-50 ${
                            feat.is_enabled
                              ? 'bg-[#1B4332] text-[#F8F6F0]'
                              : 'bg-[#EFECE4] dark:bg-[#1E251F] text-[#5C4033] dark:text-[#D5CFC2] border border-[#DFDAD0] dark:border-[#2C3F33]'
                          }`}
                        >
                          {busyKey === feat.key
                            ? '…'
                            : feat.is_enabled
                            ? 'Activé'
                            : 'Désactivé'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                {renderContentsManager(
                  siteSectionContents,
                  ['page_section', 'service'],
                  'Sections éditoriales & services autorisés',
                  'Aucune section personnalisée enregistrée pour le moment.'
                )}
              </div>
            )}

            {/* 14. RAPPORTS & STATISTIQUES */}
            {activeSection === 'reports' && (
              <div className="space-y-6">
                <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 sm:p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-xl font-serif font-semibold">
                        État de la base &amp; métriques agrégées
                      </h2>
                      <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2]">
                        Mesures réelles PostgreSQL/Supabase (aucune donnée patient exposée).
                      </p>
                    </div>
                    <div className="flex items-center gap-2 text-xs">
                      <span
                        className={`px-3 py-1 rounded-md border tabular-nums ${
                          supervision?.connected
                            ? 'border-[#1B4332]/40 text-[#1B4332] dark:text-[#6EE7B7]'
                            : 'border-[#8B261D]/40 text-[#8B261D] dark:text-[#FCA5A5]'
                        }`}
                      >
                        {supervision?.connected
                          ? `Base connectée (${supervision.latencyMs ?? 0} ms)`
                          : 'Vérification…'}
                      </span>
                      <button
                        type="button"
                        onClick={() => void loadSupervision()}
                        disabled={loadingSupervision}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${loadingSupervision ? 'animate-spin' : ''}`}
                        />
                        Mesurer
                      </button>
                    </div>
                  </div>

                  {supervision?.metrics ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
                      {[
                        { label: 'Comptes actifs', val: supervision.metrics.active_profiles },
                        { label: 'Contenus publiés', val: supervision.metrics.published_contents },
                        {
                          label: 'En attente validation',
                          val: supervision.metrics.pending_contents,
                        },
                        {
                          label: 'Événements publiés',
                          val: supervision.metrics.published_events,
                        },
                        {
                          label: 'Demandes ouvertes',
                          val: supervision.metrics.open_support_requests,
                        },
                        {
                          label: 'Erreurs non résolues',
                          val: supervision.metrics.unresolved_errors_count,
                        },
                      ].map((m) => (
                        <div
                          key={m.label}
                          className="p-3.5 rounded-lg bg-[#F8F6F0] dark:bg-[#101410] border border-[#DFDAD0] dark:border-[#2C3F33]"
                        >
                          <p className="text-[11px] text-[#78655A] dark:text-[#A8A095]">{m.label}</p>
                          <p className="text-xl font-serif font-semibold tabular-nums mt-0.5">
                            {m.val}
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2]">
                      Les métriques RPC agrégées nécessitent la migration{' '}
                      <span className="font-mono">202612180001</span>.
                    </p>
                  )}
                </div>

                <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 sm:p-6 space-y-4">
                  <h3 className="text-lg font-serif font-semibold flex items-center gap-2">
                    <FileSpreadsheet className="w-4 h-4 text-[#A68438]" />
                    Exports CSV sécurisés (protection anti-injection Excel)
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                    {[
                      {
                        label: 'Membres & rôles',
                        count: `${workspace.members.length} comptes`,
                        onClick: handleExportMembersCsv,
                      },
                      {
                        label: 'Contenus & publications',
                        count: `${workspace.contents.length} entrées`,
                        onClick: handleExportContentsCsv,
                      },
                      {
                        label: 'Médiathèque',
                        count: `${workspace.media.length} médias`,
                        onClick: handleExportMediaCsv,
                      },
                      {
                        label: 'Paramètres (sensibles masqués)',
                        count: `${workspace.settings.length} clés`,
                        onClick: handleExportSettingsCsv,
                      },
                    ].map((exp) => (
                      <button
                        key={exp.label}
                        type="button"
                        onClick={exp.onClick}
                        className="p-4 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0]/60 dark:bg-[#101410] hover:border-[#A68438] text-left space-y-1.5 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center justify-between text-[#1B4332] dark:text-[#A68438]">
                          <Download className="w-4 h-4" />
                          <span className="text-[11px] tabular-nums">{exp.count}</span>
                        </div>
                        <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                          {exp.label}
                        </p>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* GESTION FINANCIÈRE & COTISATIONS */}
            {activeSection === 'finance' && (
              <FinanceWorkspace mode={roles.includes('administrator') ? 'admin' : 'readonly'} />
            )}

            {/* 15. JOURNAL D'AUDIT & ERREURS */}
            {activeSection === 'audit' && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start text-xs">
                <div className="lg:col-span-7 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 sm:p-6 space-y-4">
                  <h2 className="text-xl font-serif font-semibold flex items-center gap-2">
                    <Clock className="w-4 h-4 text-[#A68438]" />
                    Journal des opérations sensibles ({supervision?.auditLogs.length ?? 0})
                  </h2>
                  {(supervision?.auditLogs ?? []).length === 0 ? (
                    <p className="text-[#5C4033] dark:text-[#D5CFC2]">
                      Aucune opération enregistrée pour le moment.
                    </p>
                  ) : (
                    <div className="divide-y divide-[#EFECE4] dark:divide-[#2C3F33]">
                      {supervision?.auditLogs.map((log) => (
                        <div key={log.id} className="py-3 space-y-0.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-mono text-[11px] text-[#A68438]">
                              {log.action_type}
                            </span>
                            <span className="text-[11px] text-[#78655A] dark:text-[#A8A095] tabular-nums">
                              {formatGabonDateTime(log.created_at)}
                            </span>
                          </div>
                          <p className="text-[#111411] dark:text-[#F8F6F0]">{log.summary}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="lg:col-span-5 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 sm:p-6 space-y-4">
                  <h2 className="text-xl font-serif font-semibold">
                    Erreurs techniques ({supervision?.errors.length ?? 0})
                  </h2>
                  {(supervision?.errors ?? []).length === 0 ? (
                    <p className="text-[#5C4033] dark:text-[#D5CFC2]">
                      Aucune erreur technique signalée.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {supervision?.errors.map((errItem) => (
                        <div
                          key={errItem.id}
                          className="p-3 rounded-lg border border-[#EFECE4] dark:border-[#2C3F33] flex items-start justify-between gap-2"
                        >
                          <div className="space-y-0.5 min-w-0">
                            <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                              [{errItem.severity}] {errItem.source}
                            </p>
                            <p className="text-[#5C4033] dark:text-[#D5CFC2] break-words">
                              {errItem.message}
                            </p>
                          </div>
                          {!errItem.resolved && (
                            <button
                              type="button"
                              disabled={busyKey === `err:${errItem.id}`}
                              onClick={() => void handleResolveError(errItem.id)}
                              className="px-2.5 py-1 border border-[#DFDAD0] dark:border-[#2C3F33] rounded shrink-0 cursor-pointer"
                            >
                              Résolu
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* 15b. TRADUCTIONS DYNAMIQUES (5 LANGUES) */}
            {activeSection === 'translations' && (
              <TranslationsManagerSection
                actorId={user?.id ?? ''}
                contents={workspace.contents}
                events={workspace.events}
                media={workspace.media}
                canValidateAndPublish={isDirection}
                onFeedback={setFeedback}
              />
            )}

            {/* 15c. GESTION DE LA COMMUNAUTÉ (Commentaires, Avis, Membres numérotés, Statistiques) */}
            {activeSection === 'community' && (
              <CommunityManagerSection
                media={workspace.media}
                contents={workspace.contents}
                members={workspace.members}
                canModerate={isDirection}
                onFeedback={setFeedback}
              />
            )}

            {/* 15d. ASSISTANT IA ADMINISTRATIF */}
            {activeSection === 'ai_assistant' && (
              <AdminAIAssistantSection
                workspace={workspace}
                analytics={analytics}
                onFeedback={setFeedback}
                onRefreshWorkspace={() => loadWorkspace(true)}
                onNavigateToSection={(target) => navigateToSection(target)}
              />
            )}

            {/* 15e. MESSAGERIE INSTANTANÉE (PARTICIPATION STRICTE — ZERO ACCÈS AUX CONVERSATIONS TIERCES) */}
            {activeSection === 'messages' && (
              <div className="space-y-3">
                <div className="rounded-lg border border-[#1B4332]/25 bg-[#F8F6F0] dark:bg-[#161B16] dark:border-[#2C3F33] px-4 py-2.5 text-[11px] text-[#5C4033] dark:text-[#D5CFC2] flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#1B4332] dark:text-[#A68438] shrink-0" />
                  <span>
                    Confidentialité garantie : seuls les échanges auxquels votre compte participe s’affichent ici. Les conversations privées entre patients et direction spirituelle restent strictement cloisonnées.
                  </span>
                </div>
                <MessagingWorkspace
                  heading="Messages"
                  allowPermanentDelete={roles.includes('administrator')}
                  onUnreadCountChange={setUnreadChatCount}
                  initialConversationId={pendingConversationId}
                  onInitialConversationHandled={() => setPendingConversationId(null)}
                  heightClassName="h-[calc(100dvh-15rem)] min-h-[540px] max-h-[820px]"
                />
              </div>
            )}

            {/* 15f. SUPERVISION MESSAGERIE (SANS ACCÈS AUTOMATIQUE AUX CONVERSATIONS PRIVÉES) */}
            {activeSection === 'messaging_supervision' && (
              <MessagingSupervisionSection
                isAdministrator={isDirection}
                onFeedback={setFeedback}
              />
            )}

            {/* 16. PARAMÈTRES DU SITE (16 CATÉGORIES + AUTO-SAVE + HISTORIQUE) */}
            {activeSection === 'settings' && (
              <div className="space-y-6">
                <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 sm:p-6 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <h2 className="text-xl font-serif font-semibold">
                        Centre de paramètres (16 catégories)
                      </h2>
                      <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2]">
                        Sauvegarde automatique avec contrôle de version. Les paramètres critiques ou
                        GPS requièrent une confirmation explicite.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowSettingsHistory((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer"
                    >
                      <History className="w-3.5 h-3.5" />
                      {showSettingsHistory
                        ? 'Masquer l’historique'
                        : 'Historique & restauration'}
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5 text-[11px]">
                    {SETTING_CATEGORIES.map((cat) => {
                      const selected = activeSettingCategory === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setActiveSettingCategory(cat.id)}
                          className={`px-2.5 py-1 rounded-md border transition-colors cursor-pointer ${
                            selected
                              ? 'bg-[#1B4332] text-[#F8F6F0] border-[#1B4332]'
                              : 'bg-[#F8F6F0] dark:bg-[#101410] text-[#5C4033] dark:text-[#D5CFC2] border-[#DFDAD0] dark:border-[#2C3F33]'
                          }`}
                        >
                          {cat.label}
                        </button>
                      );
                    })}
                  </div>

                  {filteredSettings.length === 0 ? (
                    <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2] py-4">
                      Aucun paramètre dans cette catégorie pour le moment (les nouveaux paramètres
                      sont ajoutés lors de l’exécution de la migration 202612180001).
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 text-xs">
                      {filteredSettings.map((setting) => {
                        const entryState = autoSaveStatuses[setting.key];
                        const requiresConfirm = Boolean(
                          setting.requires_confirmation || setting.is_sensitive
                        );
                        const draftValue = settingDrafts[setting.key] ?? setting.value;

                        return (
                          <div
                            key={setting.key}
                            className="p-4 rounded-lg border border-[#EFECE4] dark:border-[#2C3F33] bg-[#F8F6F0]/50 dark:bg-[#101410]/60 space-y-2.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <label className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                                {setting.label}
                                {requiresConfirm && (
                                  <span className="ml-2 text-[10px] font-normal text-[#A68438]">
                                    (Confirmation requise)
                                  </span>
                                )}
                              </label>
                              <div className="flex items-center gap-2 text-[11px] tabular-nums">
                                <span className="text-[#78655A] dark:text-[#A8A095]">
                                  v{setting.version ?? 1}
                                </span>
                                {entryState?.status === 'dirty' && (
                                  <span className="text-[#A68438]">Modification…</span>
                                )}
                                {entryState?.status === 'saving' && (
                                  <span className="text-[#1B4332] dark:text-[#6EE7B7]">
                                    Enregistrement…
                                  </span>
                                )}
                                {entryState?.status === 'saved' && (
                                  <span className="text-[#1B4332] dark:text-[#6EE7B7] inline-flex items-center gap-1">
                                    <CheckCircle2 className="w-3 h-3" /> Enregistré
                                  </span>
                                )}
                                {entryState?.status === 'conflict' && (
                                  <span className="text-[#8B261D] dark:text-[#FCA5A5] font-medium">
                                    Conflit détecté
                                  </span>
                                )}
                                {entryState?.status === 'error' && (
                                  <span className="text-[#8B261D] dark:text-[#FCA5A5]">
                                    Erreur
                                  </span>
                                )}
                              </div>
                            </div>

                            <textarea
                              rows={setting.value_type === 'textarea' ? 3 : 2}
                              value={draftValue}
                              onChange={(e) => handleSettingInputChange(setting, e.target.value)}
                              className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#FFFFFF] dark:bg-[#161B16] dark:text-[#F8F6F0]"
                            />

                            {entryState?.status === 'conflict' && (
                              <div className="p-2.5 rounded-md bg-[#FFFFFF] dark:bg-[#161B16] border border-[#8B261D]/40 text-[#8B261D] dark:text-[#FCA5A5] space-y-2">
                                <p>{entryState.errorMessage}</p>
                                <p className="text-[11px] text-[#5C4033] dark:text-[#D5CFC2]">
                                  Valeur distante (v{entryState.conflictVersion}) :{' '}
                                  <span className="font-mono">
                                    {entryState.conflictValue || '(vide)'}
                                  </span>
                                </p>
                                <div className="flex flex-wrap gap-2">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const remoteVal = entryState.conflictValue ?? '';
                                      const remoteVer =
                                        entryState.conflictVersion ?? (setting.version ?? 1) + 1;
                                      setSettingDrafts((prev) => ({
                                        ...prev,
                                        [setting.key]: remoteVal,
                                      }));
                                      setWorkspace((prev) => ({
                                        ...prev,
                                        settings: prev.settings.map((s) =>
                                          s.key === setting.key
                                            ? { ...s, value: remoteVal, version: remoteVer }
                                            : s
                                        ),
                                      }));
                                      clearStatus(setting.key);
                                    }}
                                    className="px-2.5 py-1 border border-[#DFDAD0] dark:border-[#2C3F33] rounded text-[#111411] dark:text-[#F8F6F0] cursor-pointer"
                                  >
                                    Charger la valeur distante
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const remoteVer =
                                        entryState.conflictVersion ?? (setting.version ?? 1) + 1;
                                      scheduleAutoSave(setting.key, draftValue, remoteVer, true);
                                    }}
                                    className="px-2.5 py-1 bg-[#8B261D] text-[#FFFFFF] rounded cursor-pointer"
                                  >
                                    Écraser avec ma valeur
                                  </button>
                                </div>
                              </div>
                            )}

                            {entryState?.status === 'error' && entryState.errorMessage && (
                              <p className="text-[11px] text-[#8B261D] dark:text-[#FCA5A5]">
                                {entryState.errorMessage}
                              </p>
                            )}

                            {pendingConfirmKey === setting.key ? (
                              <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-md bg-[#EFECE4] dark:bg-[#1E251F] border border-[#A68438]/50">
                                <span className="text-[11px] text-[#5C4033] dark:text-[#D5CFC2]">
                                  Confirmer la mise à jour de ce paramètre sensible ?
                                </span>
                                <div className="flex gap-2">
                                  <button
                                    type="button"
                                    onClick={() => handleSaveSettingClick(setting)}
                                    className="px-3 py-1 bg-[#1B4332] text-[#F8F6F0] rounded cursor-pointer"
                                  >
                                    Confirmer
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setPendingConfirmKey(null)}
                                    className="px-3 py-1 border border-[#DFDAD0] dark:border-[#2C3F33] rounded cursor-pointer"
                                  >
                                    Annuler
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[10px] font-mono text-[#78655A] dark:text-[#A8A095] truncate">
                                  {setting.key}
                                </span>
                                <button
                                  type="button"
                                  disabled={entryState?.status === 'saving'}
                                  onClick={() => handleSaveSettingClick(setting)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#1B4332] text-[#F8F6F0] rounded-md hover:bg-[#143326] cursor-pointer disabled:opacity-50 shrink-0"
                                >
                                  <Save className="w-3 h-3" />
                                  {requiresConfirm ? 'Valider et enregistrer' : 'Enregistrer'}
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {showSettingsHistory && (
                  <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 sm:p-6 space-y-4">
                    <div className="flex items-center justify-between">
                      <h3 className="text-lg font-serif font-semibold flex items-center gap-2">
                        <History className="w-4 h-4 text-[#A68438]" />
                        Historique fiable des modifications &amp; restauration
                      </h3>
                      <button
                        type="button"
                        onClick={() => void loadHistory()}
                        disabled={loadingHistory}
                        className="text-xs underline cursor-pointer"
                      >
                        {loadingHistory ? 'Chargement…' : 'Actualiser'}
                      </button>
                    </div>
                    {settingsHistory.length === 0 ? (
                      <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2]">
                        Aucun historique enregistré (disponible dès l’activation de la migration
                        202612180001).
                      </p>
                    ) : (
                      <div className="divide-y divide-[#EFECE4] dark:divide-[#2C3F33] text-xs">
                        {settingsHistory.map((h) => (
                          <div
                            key={h.id}
                            className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="space-y-0.5 min-w-0">
                              <p className="font-semibold font-mono">
                                {h.setting_key} · v{h.version} · {h.outcome}
                              </p>
                              <p className="text-[#5C4033] dark:text-[#D5CFC2] truncate">
                                Ancien : {h.old_value ?? '(vide)'} → Nouveau :{' '}
                                {h.new_value ?? '(vide)'}
                              </p>
                              <p className="text-[11px] text-[#78655A] dark:text-[#A8A095] tabular-nums">
                                {formatGabonDateTime(h.created_at)} {h.note ? `· ${h.note}` : ''}
                              </p>
                            </div>
                            {isDirection && h.old_value !== null && (
                              <button
                                type="button"
                                disabled={busyKey === `restore:${h.id}`}
                                onClick={() => void handleRestoreSettingHistory(h.id)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] shrink-0 cursor-pointer"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                                Restaurer
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {activeSettingCategory === 'notifications' && (
                  <LoginNotificationsPanel
                    adminId={user?.id ?? ''}
                    settings={workspace.settings}
                    isAdministrator={isDirection}
                    onRefreshSettings={async () => {
                      await Promise.all([loadWorkspace(true), refreshSiteConfig()]);
                    }}
                    onFeedback={setFeedback}
                  />
                )}
              </div>
            )}

            {/* 16b. NOTIFICATIONS ET SÉCURITÉ (Inscriptions, connexions, alertes e-mail, MFA) */}
            {activeSection === 'notifications_security' && (
              <div className="space-y-6">
                <LoginNotificationsPanel
                  adminId={user?.id ?? ''}
                  settings={workspace.settings}
                  isAdministrator={isDirection}
                  onRefreshSettings={async () => {
                    await Promise.all([loadWorkspace(true), refreshSiteConfig()]);
                  }}
                  onFeedback={setFeedback}
                />
                <MfaSecurityCard />
              </div>
            )}

            {/* 17. SÉCURITÉ & PERMISSIONS */}
            {activeSection === 'security' && (
              <div className="space-y-6">
                <MfaSecurityCard />

                <DirectionGovernancePanel
                  members={workspace.members}
                  initialSubTab={governanceSubTab}
                  onRefreshMembers={async () => {
                    await Promise.all([loadWorkspace(true), refreshMemberData()]);
                  }}
                />

                <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 sm:p-6 space-y-4">
                  <div className="space-y-1">
                    <h2 className="text-xl font-serif font-semibold flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-[#A68438]" />
                      Matrice de contrôle d’accès (RBAC &amp; RLS)
                    </h2>
                    <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2]">
                      Toutes les permissions sont contrôlées côté base de données Supabase par des
                      politiques Row Level Security. Aucune clé <span className="font-mono">service_role</span>{' '}
                      n’est présente dans le navigateur.
                    </p>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[#DFDAD0] dark:border-[#2C3F33] text-[#78655A] dark:text-[#A8A093]">
                          <th className="py-2.5 pr-4 font-semibold">Domaine</th>
                          <th className="py-2.5 px-3 font-medium">Membre</th>
                          <th className="py-2.5 px-3 font-medium">Patient</th>
                          <th className="py-2.5 px-3 font-medium">Éditeur</th>
                          <th className="py-2.5 px-3 font-medium">Responsable</th>
                          <th className="py-2.5 pl-3 font-medium">Admin technique</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFECE4] dark:divide-[#2C3F33]">
                        {RBAC_MATRIX.map((row) => (
                          <tr key={row.area}>
                            <td className="py-2.5 pr-4 font-medium">{row.area}</td>
                            <td className="py-2.5 px-3 text-[#5C4033] dark:text-[#D5CFC2]">
                              {row.member}
                            </td>
                            <td className="py-2.5 px-3 text-[#5C4033] dark:text-[#D5CFC2]">
                              {row.patient}
                            </td>
                            <td className="py-2.5 px-3 text-[#5C4033] dark:text-[#D5CFC2]">
                              {row.editor}
                            </td>
                            <td className="py-2.5 px-3 font-medium text-[#1B4332] dark:text-[#A68438]">
                              {row.spiritual_responsible}
                            </td>
                            <td className="py-2.5 pl-3 font-medium text-[#1B4332] dark:text-[#A68438]">
                              {row.administrator}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 sm:p-6 space-y-3 text-xs">
                  <h3 className="text-lg font-serif font-semibold">
                    État des politiques Storage &amp; Realtime
                  </h3>
                  <ul className="space-y-2 text-[#5C4033] dark:text-[#D5CFC2]">
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-[#1B4332] dark:text-[#6EE7B7] shrink-0 mt-0.5" />
                      <span>
                        Bucket <span className="font-mono">public-media</span> : téléversement
                        direct authentifié (JWT), validation des signatures binaires (JPEG, PNG,
                        WebP, GIF, MP4, WebM, PDF) et limites par type (10 Mo / 20 Mo / 50 Mo).
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 text-[#1B4332] dark:text-[#6EE7B7] shrink-0 mt-0.5" />
                      <span>
                        Buckets privés (<span className="font-mono">member-docs</span>,{' '}
                        <span className="font-mono">patient-docs</span>) : inchangés et non
                        exposés dans la médiathèque.
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      {mediaMigrationPending ? (
                        <AlertTriangle className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4 text-[#1B4332] dark:text-[#6EE7B7] shrink-0 mt-0.5" />
                      )}
                      <span>
                        Migration <span className="font-mono">202612200001</span> (politiques
                        UPDATE/DELETE sur <span className="font-mono">public-media</span>, RPC{' '}
                        <span className="font-mono">get_public_media_storage_usage</span>,
                        publication Realtime étendue) :{' '}
                        <strong>
                          {mediaMigrationPending
                            ? 'en attente d’exécution manuelle dans Supabase SQL Editor'
                            : 'détectée et opérationnelle'}
                        </strong>
                        .
                      </span>
                    </li>
                  </ul>
                </div>
              </div>
            )}
          </motion.div>
        </main>
      </div>

      {/* Fiche détaillée profil utilisateur */}
      {detailMember && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] shadow-2xl overflow-hidden">
            <div className="px-5 py-4 bg-[#F8F6F0] dark:bg-[#101410] border-b border-[#EFECE4] dark:border-[#2C3F33] flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <MemberAvatar
                  src={detailMember.profile.avatar_url}
                  name={detailMember.profile.full_name}
                  email={detailMember.profile.email}
                  size="md"
                />
                <div className="min-w-0">
                  <p className="font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] truncate">
                    {detailMember.profile.full_name || 'Membre sans nom'}
                  </p>
                  <p className="font-mono text-[11px] text-[#1B4332] dark:text-[#A68438]">
                    {formatMemberNumber(detailMember.profile.member_number)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDetailMember(null)}
                className="p-1.5 rounded hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-2.5 text-xs">
              <div className="flex justify-between gap-2 border-b border-[#EFECE4] dark:border-[#253B2F] pb-1.5">
                <span className="text-[#78655A]">E-mail</span>
                <span className="font-medium text-right break-all">{detailMember.profile.email || '—'}</span>
              </div>
              <div className="flex justify-between gap-2 border-b border-[#EFECE4] dark:border-[#253B2F] pb-1.5">
                <span className="text-[#78655A]">Téléphone</span>
                <span>{detailMember.profile.phone || '—'}</span>
              </div>
              <div className="flex justify-between gap-2 border-b border-[#EFECE4] dark:border-[#253B2F] pb-1.5">
                <span className="text-[#78655A]">Localisation</span>
                <span>
                  {[detailMember.profile.city, detailMember.profile.country].filter(Boolean).join(', ') || '—'}
                </span>
              </div>
              <div className="flex justify-between gap-2 border-b border-[#EFECE4] dark:border-[#253B2F] pb-1.5">
                <span className="text-[#78655A]">Statut</span>
                <span className="font-semibold">{detailMember.profile.account_status}</span>
              </div>
              <div className="flex justify-between gap-2 border-b border-[#EFECE4] dark:border-[#253B2F] pb-1.5">
                <span className="text-[#78655A]">Fournisseur</span>
                <span>{detailMember.profile.auth_provider}</span>
              </div>
              <div className="flex justify-between gap-2 border-b border-[#EFECE4] dark:border-[#253B2F] pb-1.5">
                <span className="text-[#78655A]">Inscription</span>
                <span className="tabular-nums">{formatGabonDateTime(detailMember.profile.created_at)}</span>
              </div>
              <div className="pt-1 space-y-1">
                <span className="text-[#78655A] block">Rôles attribués</span>
                <div className="flex flex-wrap gap-1.5">
                  {detailMember.roles.map((r) => (
                    <span
                      key={r}
                      className="px-2 py-0.5 rounded-full text-[10px] border border-[#1B4332]/25 bg-[#1B4332]/10 text-[#1B4332] dark:text-[#E8DFC8] dark:border-[#A68438]/30 font-medium"
                    >
                      {r}
                    </span>
                  ))}
                </div>
              </div>
            </div>
            <div className="px-5 py-3 bg-[#F8F6F0] dark:bg-[#101410] border-t border-[#EFECE4] dark:border-[#2C3F33] flex justify-end gap-2 text-xs">
              {roles.includes('administrator') && detailMember.profile.id !== user.id && (
                <button
                  type="button"
                  onClick={() => {
                    const m = detailMember;
                    setDetailMember(null);
                    setDeleteTargetMember(m);
                  }}
                  className="px-3.5 py-1.5 rounded-md border border-[#8B261D]/40 text-[#8B261D] dark:text-[#FCA5A5] cursor-pointer"
                >
                  Archiver / Supprimer
                </button>
              )}
              <button
                type="button"
                onClick={() => setDetailMember(null)}
                className="px-4 py-1.5 rounded-md bg-[#1B4332] text-[#F8F6F0] cursor-pointer"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modale archivage logique / suppression définitive */}
      {deleteTargetMember && (
        <UserDeletionModal
          member={deleteTargetMember}
          onClose={() => setDeleteTargetMember(null)}
          onCompleted={async (_res, message) => {
            await Promise.all([loadWorkspace(true), loadAnalytics(), loadBadges()]);
            setFeedback({ type: 'ok', text: message });
          }}
        />
      )}

      {/* Modale procédure exceptionnelle auditée (double contrôle) */}
      {exceptionalDirectionTarget && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void submitExceptionalDirectionRequest(e)}
            className="w-full max-w-lg rounded-2xl bg-[#F8F6F0] dark:bg-[#161B16] border border-[#A68438]/60 p-6 space-y-4 shadow-2xl"
          >
            <div className="space-y-1.5">
              <h3 className="text-xl font-serif font-semibold text-[#1B4332] dark:text-[#F8F6F0] flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-[#A68438] shrink-0" />
                Procédure exceptionnelle protégée
              </h3>
              <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2]">
                Cible : <strong>{exceptionalDirectionTarget.label}</strong> (
                {exceptionalDirectionTarget.actionType === 'revoke_direction_role'
                  ? `Retrait du rôle ${getRoleLabel(exceptionalDirectionTarget.targetRole ?? 'administrator')}`
                  : exceptionalDirectionTarget.actionType === 'archive_direction_account'
                  ? 'Archivage d’un compte de direction'
                  : 'Suspension d’un compte de direction'}
                ). Par sécurité, cette action ne s’exécute pas immédiatement : elle doit être
                validée par un <strong>autre compte de direction</strong> (principe des quatre
                yeux) dans <strong>14. Sécurité → Comptes de direction</strong>.
              </p>
            </div>
            <div className="space-y-1.5">
              <label
                htmlFor="exceptional-direction-justification"
                className="text-xs font-medium text-[#1B4332] dark:text-[#E8DFC8] block"
              >
                Justification formelle et traçable (minimum 20 caractères)
              </label>
              <textarea
                id="exceptional-direction-justification"
                required
                rows={4}
                minLength={20}
                value={exceptionalDirectionJustification}
                onChange={(e) => setExceptionalDirectionJustification(e.target.value)}
                placeholder="Expliquez le motif précis de cette demande exceptionnelle…"
                className="w-full px-3 py-2 text-xs rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#111411] text-[#111411] dark:text-[#F8F6F0] focus:outline-none focus:border-[#A68438]"
              />
              <p className="text-[11px] text-[#78655A] dark:text-[#A8A093] tabular-nums">
                {exceptionalDirectionJustification.trim().length} / 20 caractères minimum
              </p>
            </div>
            <div className="flex justify-end gap-2 text-xs">
              <button
                type="button"
                disabled={submittingExceptionalDirection}
                onClick={() => setExceptionalDirectionTarget(null)}
                className="px-4 py-2 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] text-[#5C4033] dark:text-[#D5CFC2] hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer disabled:opacity-50"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={
                  submittingExceptionalDirection ||
                  exceptionalDirectionJustification.trim().length < 20
                }
                className="px-4 py-2 rounded-lg bg-[#1B4332] text-[#F8F6F0] border border-[#A68438]/60 font-medium hover:bg-[#153628] cursor-pointer disabled:opacity-50"
              >
                {submittingExceptionalDirection
                  ? 'Enregistrement…'
                  : 'Soumettre au double contrôle'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
