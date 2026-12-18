import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  Bell,
  Calendar,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  FileText,
  History,
  Image as ImageIcon,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  Sliders,
  Trash2,
  Users,
} from 'lucide-react';
import { MemberAvatar } from '../components/MemberAvatar';
import { MfaSecurityCard } from '../components/MfaSecurityCard';
import { TEMPLE_EASE } from '../components/MotionPrimitives';
import { useAuth } from '../contexts/AuthContext';
import { useSiteConfig } from '../contexts/SiteConfigContext';
import { useAutoSaveSetting } from '../hooks/useAutoSaveSetting';
import {
  deleteMediaItem,
  deleteSiteContent,
  deleteTempleEvent,
  fetchAdminWorkspace,
  grantUserRole,
  inferSettingCategory,
  revokeUserRole,
  saveMediaItem,
  saveSiteContent,
  saveTempleEvent,
  toggleSiteFeature,
  updateMemberAccountStatus,
  type AdminWorkspaceData,
} from '../services/adminService';
import {
  buildSafeCsvContent,
  createAdminTask,
  fetchSupervisionSnapshot,
  replySupportRequest,
  resolveSystemError,
  sendTargetedNotification,
  updateAdminTaskStatus,
  type SupervisionSnapshot,
} from '../services/platformService';
import {
  fetchSiteSettingsHistory,
  restoreSiteSettingVersion,
} from '../services/settingsService';
import { supabase } from '../services/supabaseClient';
import type {
  AccountStatus,
  AdminTask,
  AppRole,
  ContentCategory,
  EditorialValidationStatus,
  EventStatus,
  MediaItem,
  MediaType,
  SiteContentItem,
  SiteSetting,
  SiteSettingsHistoryEntry,
  SupportRequest,
  TempleEvent,
} from '../types/domain';
import { formatGabonDateTime } from '../utils/formatters';

type AdminTab = 'contents' | 'events' | 'media' | 'features' | 'members' | 'supervision';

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

const ASSIGNABLE_ROLES: { role: AppRole; label: string }[] = [
  { role: 'member', label: 'Membre' },
  { role: 'patient', label: 'Patient' },
  { role: 'editor', label: 'Éditeur' },
  { role: 'responsible', label: 'Responsable spirituel' },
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

export const AdminDashboardPage: React.FC = () => {
  const { user, profile, roles, refreshMemberData } = useAuth();
  const { refreshSiteConfig } = useSiteConfig();

  const isAdministrator = roles.includes('administrator');
  const [activeTab, setActiveTab] = useState<AdminTab>('contents');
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
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Formulaire Contenu
  const [editingContentId, setEditingContentId] = useState<string | null>(null);
  const [contentCategory, setContentCategory] = useState<ContentCategory>('news');
  const [contentTitle, setContentTitle] = useState('');
  const [contentSubtitle, setContentSubtitle] = useState('');
  const [contentBody, setContentBody] = useState('');
  const [contentImageUrl, setContentImageUrl] = useState('');
  const [contentStatus, setContentStatus] = useState<EditorialValidationStatus>('published');
  const [contentOrder, setContentOrder] = useState('0');
  const [savingContent, setSavingContent] = useState(false);

  // Formulaire Événement
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [eventTitle, setEventTitle] = useState('');
  const [eventDescription, setEventDescription] = useState('');
  const [eventDate, setEventDate] = useState('');
  const [eventLocation, setEventLocation] = useState('MUNE NDAHU MAHANG (C.I.T.R.A.G.) — Ntoum, Estuaire');
  const [eventCapacity, setEventCapacity] = useState('');
  const [eventRegOpen, setEventRegOpen] = useState(false);
  const [eventStatus, setEventStatus] = useState<EventStatus>('published');
  const [savingEvent, setSavingEvent] = useState(false);

  // Formulaire Média
  const [editingMediaId, setEditingMediaId] = useState<string | null>(null);
  const [mediaTitle, setMediaTitle] = useState('');
  const [mediaSubtitle, setMediaSubtitle] = useState('');
  const [mediaType, setMediaType] = useState<MediaType>('photo');
  const [mediaUrl, setMediaUrl] = useState('');
  const [mediaThumb, setMediaThumb] = useState('');
  const [mediaStatus, setMediaStatus] = useState<EditorialValidationStatus>('published');
  const [mediaOrder, setMediaOrder] = useState('0');
  const [savingMedia, setSavingMedia] = useState(false);

  // Paramètres, Historique & Conflits
  const [settingDrafts, setSettingDrafts] = useState<Record<string, string>>({});
  const [activeSettingCategory, setActiveSettingCategory] = useState<string>('all');
  const [pendingConfirmKey, setPendingConfirmKey] = useState<string | null>(null);
  const [showSettingsHistory, setShowSettingsHistory] = useState(false);
  const [settingsHistory, setSettingsHistory] = useState<SiteSettingsHistoryEntry[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Membres
  const [memberSearch, setMemberSearch] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Supervision réelle & Tâches
  const [supervision, setSupervision] = useState<SupervisionSnapshot | null>(null);
  const [loadingSupervision, setLoadingSupervision] = useState(false);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskDesc, setNewTaskDesc] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState<AdminTask['priority']>('normal');
  const [notifRole, setNotifRole] = useState<Exclude<AppRole, 'visitor'>>('member');
  const [notifTitle, setNotifTitle] = useState('');
  const [notifBody, setNotifBody] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  const loadWorkspace = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchAdminWorkspace();
      setWorkspace(data);
      const nextDrafts: Record<string, string> = {};
      for (const s of data.settings) {
        nextDrafts[s.key] = s.value;
      }
      setSettingDrafts(nextDrafts);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erreur de chargement de l’administration.',
      });
    } finally {
      setLoading(false);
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

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const hist = await fetchSiteSettingsHistory(40);
      setSettingsHistory(hist);
    } finally {
      setLoadingHistory(false);
    }
  }, []);

  useEffect(() => {
    void loadWorkspace();
  }, [loadWorkspace]);

  useEffect(() => {
    if (activeTab === 'supervision') {
      void loadSupervision();
    }
  }, [activeTab, loadSupervision]);

  useEffect(() => {
    if (showSettingsHistory) {
      void loadHistory();
    }
  }, [showSettingsHistory, loadHistory]);

  // Synchronisation Realtime multi-onglets sur site_settings
  useEffect(() => {
    if (!supabase) return;
    const channel = supabase
      .channel('admin-site-settings-sync')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'site_settings' },
        (payload) => {
          const row = payload.new as SiteSetting | undefined;
          if (!row?.key) return;
          setWorkspace((prev) => ({
            ...prev,
            settings: prev.settings.map((s) =>
              s.key === row.key
                ? { ...s, ...row, category: row.category ?? s.category ?? inferSettingCategory(row.key) }
                : s
            ),
          }));
          void refreshSiteConfig();
        }
      )
      .subscribe();

    return () => {
      void supabase?.removeChannel(channel);
    };
  }, [refreshSiteConfig]);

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

  if (!user) return null;

  const resetContentForm = () => {
    setEditingContentId(null);
    setContentCategory('news');
    setContentTitle('');
    setContentSubtitle('');
    setContentBody('');
    setContentImageUrl('');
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
    setContentStatus(item.status);
    setContentOrder(String(item.display_order));
    setFeedback(null);
  };

  const handleSaveContent = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSavingContent(true);
    try {
      await saveSiteContent(
        user.id,
        {
          category: contentCategory,
          title: contentTitle,
          subtitle: contentSubtitle,
          body: contentBody,
          image_url: contentImageUrl,
          status: contentStatus,
          display_order: Number(contentOrder) || 0,
        },
        editingContentId ?? undefined
      );
      resetContentForm();
      await loadWorkspace();
      setFeedback({
        type: 'ok',
        text: editingContentId ? 'Contenu mis à jour avec succès.' : 'Nouveau contenu créé avec succès.',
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

  const handleDeleteContent = async (id: string) => {
    setFeedback(null);
    setBusyKey(id);
    try {
      await deleteSiteContent(user.id, id);
      setConfirmDeleteId(null);
      if (editingContentId === id) resetContentForm();
      await loadWorkspace();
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

  const resetEventForm = () => {
    setEditingEventId(null);
    setEventTitle('');
    setEventDescription('');
    setEventDate('');
    setEventLocation('MUNE NDAHU MAHANG (C.I.T.R.A.G.) — Ntoum, Estuaire');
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
      await loadWorkspace();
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
      await loadWorkspace();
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

  const resetMediaForm = () => {
    setEditingMediaId(null);
    setMediaTitle('');
    setMediaSubtitle('');
    setMediaType('photo');
    setMediaUrl('');
    setMediaThumb('');
    setMediaStatus('published');
    setMediaOrder('0');
  };

  const startEditMedia = (m: MediaItem) => {
    setEditingMediaId(m.id);
    setMediaTitle(m.title);
    setMediaSubtitle(m.subtitle ?? '');
    setMediaType(m.media_type);
    setMediaUrl(m.media_url);
    setMediaThumb(m.thumbnail_url ?? '');
    setMediaStatus(m.status);
    setMediaOrder(String(m.display_order));
    setFeedback(null);
  };

  const handleSaveMedia = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSavingMedia(true);
    try {
      await saveMediaItem(
        user.id,
        {
          title: mediaTitle,
          subtitle: mediaSubtitle,
          media_type: mediaType,
          media_url: mediaUrl,
          thumbnail_url: mediaThumb,
          status: mediaStatus,
          display_order: Number(mediaOrder) || 0,
        },
        editingMediaId ?? undefined
      );
      resetMediaForm();
      await loadWorkspace();
      setFeedback({
        type: 'ok',
        text: editingMediaId ? 'Média mis à jour.' : 'Média ajouté à la médiathèque.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible d’enregistrer ce média.',
      });
    } finally {
      setSavingMedia(false);
    }
  };

  const handleDeleteMedia = async (id: string) => {
    setFeedback(null);
    setBusyKey(id);
    try {
      await deleteMediaItem(user.id, id);
      setConfirmDeleteId(null);
      if (editingMediaId === id) resetMediaForm();
      await loadWorkspace();
      setFeedback({ type: 'ok', text: 'Média supprimé.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Suppression impossible.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleFeature = async (key: string, currentEnabled: boolean) => {
    setFeedback(null);
    setBusyKey(key);
    try {
      await toggleSiteFeature(user.id, key, !currentEnabled);
      await Promise.all([loadWorkspace(), refreshSiteConfig()]);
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
      await Promise.all([loadWorkspace(), refreshSiteConfig(), loadHistory()]);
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

  const handleToggleRole = async (targetUserId: string, role: AppRole, hasRole: boolean) => {
    setFeedback(null);
    setBusyKey(`${targetUserId}:${role}`);
    try {
      if (hasRole) {
        await revokeUserRole(user.id, targetUserId, role);
      } else {
        await grantUserRole(user.id, targetUserId, role);
      }
      await Promise.all([loadWorkspace(), refreshMemberData()]);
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
    setBusyKey(`status:${targetUserId}`);
    try {
      await updateMemberAccountStatus(user.id, targetUserId, status);
      await loadWorkspace();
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

  const handleCreateTask = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setBusyKey('create_task');
    try {
      await createAdminTask({
        createdBy: user.id,
        title: newTaskTitle,
        description: newTaskDesc,
        priority: newTaskPriority,
      });
      setNewTaskTitle('');
      setNewTaskDesc('');
      await loadSupervision();
      setFeedback({ type: 'ok', text: 'Tâche ajoutée au suivi administratif.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible de créer cette tâche.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleTaskStatus = async (taskId: string, status: AdminTask['status']) => {
    setBusyKey(`task:${taskId}`);
    try {
      await updateAdminTaskStatus(taskId, status);
      await loadSupervision();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erreur de mise à jour de tâche.',
      });
    } finally {
      setBusyKey(null);
    }
  };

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
      await loadSupervision();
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

  const filteredMembers = workspace.members.filter((m) => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      (m.profile.full_name ?? '').toLowerCase().includes(q) ||
      (m.profile.email ?? '').toLowerCase().includes(q)
    );
  });

  const tabs: { id: AdminTab; label: string; icon: React.ReactNode; count?: number }[] = [
    {
      id: 'contents',
      label: 'Contenus & Pages',
      icon: <FileText className="w-4 h-4" />,
      count: workspace.contents.length,
    },
    {
      id: 'events',
      label: 'Événements',
      icon: <Calendar className="w-4 h-4" />,
      count: workspace.events.length,
    },
    {
      id: 'media',
      label: 'Médiathèque',
      icon: <ImageIcon className="w-4 h-4" />,
      count: workspace.media.length,
    },
    {
      id: 'features',
      label: 'Fonctionnalités & Paramètres',
      icon: <Sliders className="w-4 h-4" />,
      count: workspace.settings.length,
    },
    {
      id: 'members',
      label: 'Membres & Rôles',
      icon: <Users className="w-4 h-4" />,
      count: workspace.members.length,
    },
    {
      id: 'supervision',
      label: 'Supervision & Tâches',
      icon: <Activity className="w-4 h-4" />,
    },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-8 py-8 sm:py-12 space-y-6">
      <motion.section
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, ease: TEMPLE_EASE }}
        className="bg-[#111411] text-[#F8F6F0] border border-[#253B2F] rounded-xl p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6"
      >
        <div className="space-y-2">
          <p className="text-[11px] uppercase tracking-widest text-[#A68438] flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5" />
            Console d’Administration · MUNE NDAHU MAHANG (C.I.T.R.A.G.)
          </p>
          <h1 className="text-2xl sm:text-3xl font-serif font-semibold">
            Gestion des contenus, paramètres temps réel et supervision
          </h1>
          <p className="text-xs text-[#F8F6F0]/75 tabular-nums">
            Connecté : {profile?.email ?? user.email} · Rôle : {roles.join(', ')} · Les dossiers
            patients confidentiels restent strictement isolés.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              void loadWorkspace();
              if (activeTab === 'supervision') void loadSupervision();
            }}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-[#F8F6F0]/25 rounded-md hover:bg-[#FFFFFF]/10 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualiser
          </button>
          <Link
            to="/espace-client"
            className="px-4 py-2 text-xs font-medium bg-[#1B4332] border border-[#A68438]/50 rounded-md hover:bg-[#143326] transition-colors"
          >
            Mon espace membre
          </Link>
        </div>
      </motion.section>

      {workspace.cmsMigrationPending && (
        <div className="p-4 bg-[#EFECE4] dark:bg-[#1C231D] border border-[#A68438]/55 rounded-xl flex items-start gap-3 text-xs text-[#5C4033] dark:text-[#D5CFC2]">
          <AlertTriangle className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
              Migration SQL d’administration requise dans Supabase
            </p>
            <p className="leading-relaxed">
              Exécutez les scripts SQL validés dans votre <strong>SQL Editor</strong> Supabase puis
              cliquez sur <strong>Actualiser</strong>.
            </p>
          </div>
        </div>
      )}

      {feedback && (
        <div
          className={`p-3.5 rounded-lg border text-xs flex items-start gap-2 ${
            feedback.type === 'ok'
              ? 'bg-[#FFFFFF] dark:bg-[#161B16] border-[#1B4332]/40 text-[#1B4332] dark:text-[#6EE7B7]'
              : 'bg-[#FFFFFF] dark:bg-[#161B16] border-[#8B261D]/40 text-[#8B261D] dark:text-[#FCA5A5]'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Onglets d'administration */}
      <div className="flex flex-wrap gap-2 border-b border-[#DFDAD0] dark:border-[#2C3F33] pb-3">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                setConfirmDeleteId(null);
                setFeedback(null);
              }}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-[#1B4332] text-[#F8F6F0]'
                  : 'bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] text-[#5C4033] dark:text-[#D5CFC2] hover:bg-[#EFECE4] dark:hover:bg-[#1E251F]'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && (
                <span className="tabular-nums opacity-75">({tab.count})</span>
              )}
            </button>
          );
        })}
      </div>

      {/* ONGLET 1 : CONTENUS & PAGES */}
      {activeTab === 'contents' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleSaveContent}
            className="lg:col-span-5 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                {editingContentId ? 'Modifier le contenu' : 'Ajouter un contenu'}
              </h2>
              {editingContentId && (
                <button
                  type="button"
                  onClick={resetContentForm}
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
                  {Object.entries(CATEGORY_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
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

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                  Image (https:// ou /assets/…, optionnel)
                </label>
                <input
                  type="text"
                  value={contentImageUrl}
                  onChange={(e) => setContentImageUrl(e.target.value)}
                  placeholder="https://…"
                  className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                />
              </div>
              <div>
                <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                  Ordre
                </label>
                <input
                  type="number"
                  value={contentOrder}
                  onChange={(e) => setContentOrder(e.target.value)}
                  className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingContent || workspace.cmsMigrationPending}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md hover:bg-[#143326] transition-colors cursor-pointer disabled:opacity-50"
            >
              {editingContentId ? <Save className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              {savingContent
                ? 'Enregistrement…'
                : editingContentId
                ? 'Enregistrer les modifications'
                : 'Ajouter au site'}
            </button>
          </form>

          <div className="lg:col-span-7 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-4">
            <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
              Contenus enregistrés ({workspace.contents.length})
            </h2>
            {workspace.contents.length === 0 ? (
              <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2]">
                Aucun contenu personnalisé enregistré pour le moment. Utilisez le formulaire à gauche
                pour publier des actualités, annonces, publications, services autorisés ou FAQ.
              </p>
            ) : (
              <div className="divide-y divide-[#EFECE4] dark:divide-[#2C3F33]">
                {workspace.contents.map((item) => (
                  <div
                    key={item.id}
                    className="py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <p className="text-[11px] text-[#78655A] dark:text-[#A8A095] tabular-nums">
                        {CATEGORY_LABELS[item.category]} · {STATUS_LABELS[item.status]} · Ordre{' '}
                        {item.display_order}
                      </p>
                      <p className="text-sm font-semibold text-[#111411] dark:text-[#F8F6F0]">
                        {item.title}
                      </p>
                      <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2] line-clamp-2">
                        {item.body}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => startEditContent(item)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Modifier
                      </button>
                      {confirmDeleteId === item.id ? (
                        <button
                          type="button"
                          disabled={busyKey === item.id}
                          onClick={() => void handleDeleteContent(item.id)}
                          className="px-2.5 py-1.5 text-xs bg-[#8B261D] text-[#FFFFFF] rounded-md cursor-pointer"
                        >
                          Confirmer
                        </button>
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
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ONGLET 2 : ÉVÉNEMENTS */}
      {activeTab === 'events' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleSaveEvent}
            className="lg:col-span-5 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                {editingEventId ? 'Modifier l’événement' : 'Ajouter un événement'}
              </h2>
              {editingEventId && (
                <button type="button" onClick={resetEventForm} className="underline cursor-pointer">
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
              {editingEventId ? <Save className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              {savingEvent
                ? 'Enregistrement…'
                : editingEventId
                ? 'Mettre à jour l’événement'
                : 'Publier dans le calendrier'}
            </button>
          </form>

          <div className="lg:col-span-7 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-4">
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
                      <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2]">{ev.location}</p>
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
                        <button
                          type="button"
                          disabled={busyKey === ev.id}
                          onClick={() => void handleDeleteEvent(ev.id)}
                          className="px-2.5 py-1.5 text-xs bg-[#8B261D] text-[#FFFFFF] rounded-md cursor-pointer"
                        >
                          Confirmer
                        </button>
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

      {/* ONGLET 3 : MÉDIATHÈQUE */}
      {activeTab === 'media' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form
            onSubmit={handleSaveMedia}
            className="lg:col-span-5 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                {editingMediaId ? 'Modifier le média' : 'Ajouter photo ou vidéo'}
              </h2>
              {editingMediaId && (
                <button type="button" onClick={resetMediaForm} className="underline cursor-pointer">
                  Nouveau
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                  Type
                </label>
                <select
                  value={mediaType}
                  onChange={(e) => setMediaType(e.target.value as MediaType)}
                  className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                >
                  <option value="photo">Photographie</option>
                  <option value="video">Vidéo</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                  Statut
                </label>
                <select
                  value={mediaStatus}
                  onChange={(e) => setMediaStatus(e.target.value as EditorialValidationStatus)}
                  className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                >
                  <option value="published">Publié</option>
                  <option value="pending_validation">En attente Papa Eli</option>
                  <option value="draft">Brouillon</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                Titre
              </label>
              <input
                type="text"
                required
                maxLength={160}
                value={mediaTitle}
                onChange={(e) => setMediaTitle(e.target.value)}
                className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
              />
            </div>

            <div>
              <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                Légende (optionnel)
              </label>
              <input
                type="text"
                maxLength={280}
                value={mediaSubtitle}
                onChange={(e) => setMediaSubtitle(e.target.value)}
                className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
              />
            </div>

            <div>
              <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                URL du média (https:// ou /assets/…)
              </label>
              <input
                type="text"
                required
                value={mediaUrl}
                onChange={(e) => setMediaUrl(e.target.value)}
                placeholder="https://…"
                className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                  Miniature (optionnel)
                </label>
                <input
                  type="text"
                  value={mediaThumb}
                  onChange={(e) => setMediaThumb(e.target.value)}
                  className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                />
              </div>
              <div>
                <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                  Ordre
                </label>
                <input
                  type="number"
                  value={mediaOrder}
                  onChange={(e) => setMediaOrder(e.target.value)}
                  className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={savingMedia || workspace.cmsMigrationPending}
              className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md hover:bg-[#143326] cursor-pointer disabled:opacity-50"
            >
              {editingMediaId ? <Save className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              {savingMedia ? 'Enregistrement…' : editingMediaId ? 'Modifier le média' : 'Ajouter'}
            </button>
          </form>

          <div className="lg:col-span-7 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-4">
            <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
              Médias enregistrés ({workspace.media.length})
            </h2>
            {workspace.media.length === 0 ? (
              <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2]">
                Aucun média additionnel enregistré. Les visuels officiels de base restent affichés
                dans la galerie.
              </p>
            ) : (
              <div className="divide-y divide-[#EFECE4] dark:divide-[#2C3F33]">
                {workspace.media.map((m) => (
                  <div
                    key={m.id}
                    className="py-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <p className="text-[11px] text-[#78655A] dark:text-[#A8A095] tabular-nums">
                        {m.media_type === 'video' ? 'Vidéo' : 'Photo'} · {STATUS_LABELS[m.status]} ·
                        Ordre {m.display_order}
                      </p>
                      <p className="text-sm font-semibold text-[#111411] dark:text-[#F8F6F0]">
                        {m.title}
                      </p>
                      <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2] truncate">
                        {m.media_url}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => startEditMedia(m)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Modifier
                      </button>
                      {confirmDeleteId === m.id ? (
                        <button
                          type="button"
                          disabled={busyKey === m.id}
                          onClick={() => void handleDeleteMedia(m.id)}
                          className="px-2.5 py-1.5 text-xs bg-[#8B261D] text-[#FFFFFF] rounded-md cursor-pointer"
                        >
                          Confirmer
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(m.id)}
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

      {/* ONGLET 4 : FONCTIONNALITÉS & CENTRE DE PARAMÈTRES (16 CATÉGORIES + TEMPS RÉEL + HISTORIQUE) */}
      {activeTab === 'features' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Modules & Fonctionnalités */}
            <div className="lg:col-span-5 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-4">
              <div className="space-y-1">
                <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                  Modules &amp; fonctionnalités ({workspace.features.length})
                </h2>
                <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2]">
                  Activation immédiate sur la plateforme (réservé au rôle{' '}
                  <span className="font-mono">administrator</span>).
                </p>
              </div>
              <div className="divide-y divide-[#EFECE4] dark:divide-[#2C3F33]">
                {workspace.features.map((feat) => (
                  <div
                    key={feat.key}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="space-y-0.5">
                      <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                        {feat.label}
                      </p>
                      <p className="text-[#5C4033] dark:text-[#D5CFC2]">{feat.description}</p>
                    </div>
                    <button
                      type="button"
                      disabled={!isAdministrator || busyKey === feat.key}
                      onClick={() => void handleToggleFeature(feat.key, feat.is_enabled)}
                      className={`px-3.5 py-2 rounded-md font-medium shrink-0 cursor-pointer disabled:opacity-50 ${
                        feat.is_enabled
                          ? 'bg-[#1B4332] text-[#F8F6F0]'
                          : 'bg-[#EFECE4] dark:bg-[#1E251F] text-[#5C4033] dark:text-[#D5CFC2] border border-[#DFDAD0] dark:border-[#2C3F33]'
                      }`}
                    >
                      {busyKey === feat.key ? '…' : feat.is_enabled ? 'Activé' : 'Désactivé'}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Centre de paramètres à 16 catégories avec sauvegarde auto + gestion de conflits */}
            <div className="lg:col-span-7 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                    Centre de paramètres (16 catégories)
                  </h2>
                  <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2]">
                    Sauvegarde automatique avec contrôle de version. Les paramètres critiques ou GPS
                    requièrent une confirmation explicite.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSettingsHistory((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer"
                >
                  <History className="w-3.5 h-3.5" />
                  {showSettingsHistory ? 'Masquer l’historique' : 'Historique & restauration'}
                </button>
              </div>

              {/* Filtres des 16 catégories */}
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
                  Aucun paramètre dans cette catégorie pour le moment (les nouveaux paramètres sont
                  ajoutés lors de l’exécution de la migration 202612180001).
                </p>
              ) : (
                <div className="space-y-4 text-xs">
                  {filteredSettings.map((setting) => {
                    const entryState = autoSaveStatuses[setting.key];
                    const requiresConfirm = Boolean(
                      setting.requires_confirmation || setting.is_sensitive
                    );
                    const draftValue = settingDrafts[setting.key] ?? setting.value;

                    return (
                      <div
                        key={setting.key}
                        className="p-3.5 rounded-lg border border-[#EFECE4] dark:border-[#2C3F33] bg-[#F8F6F0]/50 dark:bg-[#101410]/60 space-y-2"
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
                              <span className="text-[#A68438]">Modification en cours…</span>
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
                                Erreur d’enregistrement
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
                              Valeur distante actuelle (v{entryState.conflictVersion}) :{' '}
                              <span className="font-mono">{entryState.conflictValue || '(vide)'}</span>
                            </p>
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  const remoteVal = entryState.conflictValue ?? '';
                                  const remoteVer = entryState.conflictVersion ?? (setting.version ?? 1) + 1;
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
                            <span className="text-[10px] font-mono text-[#78655A] dark:text-[#A8A095]">
                              {setting.key}
                            </span>
                            <button
                              type="button"
                              disabled={entryState?.status === 'saving'}
                              onClick={() => handleSaveSettingClick(setting)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#1B4332] text-[#F8F6F0] rounded-md hover:bg-[#143326] cursor-pointer disabled:opacity-50"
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
          </div>

          {/* Panneau Historique des paramètres & Restauration sécurisée */}
          {showSettingsHistory && (
            <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] flex items-center gap-2">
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
                        <p className="font-semibold text-[#111411] dark:text-[#F8F6F0] font-mono">
                          {h.setting_key} · v{h.version} · {h.outcome}
                        </p>
                        <p className="text-[#5C4033] dark:text-[#D5CFC2] truncate">
                          Ancien : {h.old_value ?? '(vide)'} → Nouveau : {h.new_value ?? '(vide)'}
                        </p>
                        <p className="text-[11px] text-[#78655A] dark:text-[#A8A095] tabular-nums">
                          {formatGabonDateTime(h.created_at)} {h.note ? `· ${h.note}` : ''}
                        </p>
                      </div>
                      {isAdministrator && h.old_value !== null && (
                        <button
                          type="button"
                          disabled={busyKey === `restore:${h.id}`}
                          onClick={() => void handleRestoreSettingHistory(h.id)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] shrink-0 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          Restaurer l’ancienne valeur
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ONGLET 5 : MEMBRES & RÔLES */}
      {activeTab === 'members' && (
        <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                Membres inscrits et gestion des autorisations
              </h2>
              <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2]">
                Seul l’administrateur peut attribuer ou retirer les rôles (patient, éditeur,
                responsable spirituel, administrateur) ou suspendre un compte.
              </p>
            </div>
            <input
              type="search"
              value={memberSearch}
              onChange={(e) => setMemberSearch(e.target.value)}
              placeholder="Rechercher par nom ou e-mail…"
              className="w-full sm:w-72 px-3 py-2 text-xs border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
            />
          </div>

          <div className="divide-y divide-[#EFECE4] dark:divide-[#2C3F33]">
            {filteredMembers.map(({ profile: m, roles: mRoles }) => (
              <div
                key={m.id}
                className="py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="flex items-start sm:items-center gap-3 min-w-0">
                  <MemberAvatar
                    src={m.avatar_url}
                    name={m.full_name}
                    email={m.email}
                    size="md"
                  />
                  <div className="min-w-0 space-y-0.5 text-xs">
                    <p className="font-semibold text-[#111411] dark:text-[#F8F6F0] truncate">
                      {m.full_name || 'Membre sans nom'}
                    </p>
                    <p className="text-[#5C4033] dark:text-[#D5CFC2] truncate">{m.email}</p>
                    <p className="text-[11px] text-[#78655A] dark:text-[#A8A095] tabular-nums">
                      Inscrit le {formatGabonDateTime(m.created_at)} · Statut :{' '}
                      <strong className="text-[#111411] dark:text-[#F8F6F0]">
                        {m.account_status}
                      </strong>
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  {ASSIGNABLE_ROLES.map(({ role, label }) => {
                    const active = mRoles.includes(role);
                    const locked =
                      !isAdministrator ||
                      role === 'member' ||
                      (m.id === user.id && role === 'administrator');
                    return (
                      <button
                        key={role}
                        type="button"
                        disabled={locked || busyKey === `${m.id}:${role}`}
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

                  {isAdministrator && m.id !== user.id && (
                    <button
                      type="button"
                      disabled={busyKey === `status:${m.id}`}
                      onClick={() =>
                        void handleStatusChange(
                          m.id,
                          m.account_status === 'active' ? 'suspended' : 'active'
                        )
                      }
                      className="px-2.5 py-1.5 rounded-md border border-[#8B261D]/30 text-[#8B261D] dark:text-[#FCA5A5] hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer"
                    >
                      {m.account_status === 'active' ? 'Suspendre' : 'Réactiver'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ONGLET 6 : CENTRE DE SUPERVISION TEMPS RÉEL, TÂCHES & EXPORTS CSV */}
      {activeTab === 'supervision' && (
        <div className="space-y-6">
          {/* État connexion & métriques agrégées réelles */}
          <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                  Supervision réelle de la plateforme
                </h2>
                <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2]">
                  Indicateurs calculés directement depuis PostgreSQL/Supabase (aucune donnée
                  confidentielle patient exposée).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={`px-3 py-1 rounded-md border tabular-nums ${
                    supervision?.connected
                      ? 'border-[#1B4332]/40 text-[#1B4332] dark:text-[#6EE7B7]'
                      : 'border-[#8B261D]/40 text-[#8B261D] dark:text-[#FCA5A5]'
                  }`}
                >
                  {supervision?.connected
                    ? `Base connectée (${supervision.latencyMs ?? 0} ms)`
                    : 'Vérification en cours…'}
                </span>
                <button
                  type="button"
                  onClick={() => void loadSupervision()}
                  disabled={loadingSupervision}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingSupervision ? 'animate-spin' : ''}`} />
                  Mesurer
                </button>
              </div>
            </div>

            {supervision?.metrics ? (
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 text-xs">
                {[
                  { label: 'Comptes actifs', val: supervision.metrics.active_profiles },
                  { label: 'Contenus publiés', val: supervision.metrics.published_contents },
                  { label: 'En attente validation', val: supervision.metrics.pending_contents },
                  { label: 'Événements publiés', val: supervision.metrics.published_events },
                  { label: 'Demandes ouvertes', val: supervision.metrics.open_support_requests },
                  { label: 'Erreurs non résolues', val: supervision.metrics.unresolved_errors_count },
                ].map((m) => (
                  <div
                    key={m.label}
                    className="p-3 rounded-lg bg-[#F8F6F0] dark:bg-[#101410] border border-[#DFDAD0] dark:border-[#2C3F33]"
                  >
                    <p className="text-[11px] text-[#78655A] dark:text-[#A8A095]">{m.label}</p>
                    <p className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] tabular-nums">
                      {m.val}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2]">
                Les métriques agrégées en direct seront disponibles dès l’exécution de la migration{' '}
                <span className="font-mono">202612180001</span>.
              </p>
            )}

            {/* Exports CSV sécurisés */}
            <div className="pt-2 border-t border-[#EFECE4] dark:border-[#2C3F33] flex flex-wrap items-center gap-2 text-xs">
              <span className="font-medium text-[#5C4033] dark:text-[#D5CFC2] mr-1">
                Exports CSV sécurisés :
              </span>
              <button
                type="button"
                onClick={handleExportMembersCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Membres
              </button>
              <button
                type="button"
                onClick={handleExportContentsCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Contenus
              </button>
              <button
                type="button"
                onClick={handleExportSettingsCsv}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" /> Paramètres
              </button>
            </div>
          </div>

          {/* Tâches & Notifications ciblées */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-4 text-xs">
              <h3 className="text-lg font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                Suivi des tâches administratives
              </h3>
              <form onSubmit={handleCreateTask} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <input
                  type="text"
                  required
                  value={newTaskTitle}
                  onChange={(e) => setNewTaskTitle(e.target.value)}
                  placeholder="Nouvelle tâche…"
                  className="sm:col-span-2 px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                />
                <select
                  value={newTaskPriority}
                  onChange={(e) => setNewTaskPriority(e.target.value as AdminTask['priority'])}
                  className="px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                >
                  <option value="low">Priorité basse</option>
                  <option value="normal">Priorité normale</option>
                  <option value="high">Priorité haute</option>
                </select>
                <button
                  type="submit"
                  disabled={busyKey === 'create_task' || !supervision?.extendedTablesReady}
                  className="px-3 py-2 bg-[#1B4332] text-[#F8F6F0] rounded-md cursor-pointer disabled:opacity-50"
                >
                  Ajouter
                </button>
              </form>

              <div className="divide-y divide-[#EFECE4] dark:divide-[#2C3F33]">
                {(supervision?.tasks ?? []).length === 0 ? (
                  <p className="text-[#5C4033] dark:text-[#D5CFC2] py-2">
                    Aucune tâche enregistrée.
                  </p>
                ) : (
                  supervision?.tasks.map((task) => (
                    <div
                      key={task.id}
                      className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div>
                        <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                          {task.title}
                        </p>
                        {task.description && (
                          <p className="text-[#5C4033] dark:text-[#D5CFC2]">{task.description}</p>
                        )}
                      </div>
                      <select
                        value={task.status}
                        disabled={busyKey === `task:${task.id}`}
                        onChange={(e) =>
                          void handleTaskStatus(task.id, e.target.value as AdminTask['status'])
                        }
                        className="px-2.5 py-1.5 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                      >
                        <option value="todo">À faire</option>
                        <option value="in_progress">En cours</option>
                        <option value="waiting">En attente</option>
                        <option value="done">Terminée</option>
                      </select>
                    </div>
                  ))
                )}
              </div>
            </div>

            <form
              onSubmit={handleSendNotification}
              className="lg:col-span-5 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-3 text-xs"
            >
              <h3 className="text-lg font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#A68438]" />
                Notification ciblée par rôle
              </h3>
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
                  <option value="responsible">Responsables spirituels</option>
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
                  rows={3}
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
          </div>

          {/* Demandes de support & Erreurs techniques + Audit */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start text-xs">
            <div className="lg:col-span-6 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-4">
              <h3 className="text-lg font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                Demandes de contact &amp; assistance ({supervision?.supportRequests.length ?? 0})
              </h3>
              {(supervision?.supportRequests ?? []).length === 0 ? (
                <p className="text-[#5C4033] dark:text-[#D5CFC2]">Aucune demande enregistrée.</p>
              ) : (
                <div className="space-y-3">
                  {supervision?.supportRequests.map((req) => (
                    <div
                      key={req.id}
                      className="p-3 rounded-lg border border-[#EFECE4] dark:border-[#2C3F33] space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                          {req.subject} — {req.sender_name}
                        </span>
                        <span className="text-[11px] text-[#78655A] dark:text-[#A8A095]">
                          {req.status}
                        </span>
                      </div>
                      <p className="text-[#5C4033] dark:text-[#D5CFC2]">{req.message}</p>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={replyDrafts[req.id] ?? req.admin_response ?? ''}
                          onChange={(e) =>
                            setReplyDrafts((prev) => ({ ...prev, [req.id]: e.target.value }))
                          }
                          placeholder="Réponse officielle…"
                          className="flex-1 px-2.5 py-1.5 border border-[#DFDAD0] dark:border-[#2C3F33] rounded bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                        />
                        <button
                          type="button"
                          disabled={busyKey === `sup:${req.id}`}
                          onClick={() => void handleReplySupport(req)}
                          className="px-3 py-1.5 bg-[#1B4332] text-[#F8F6F0] rounded cursor-pointer"
                        >
                          Répondre
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="lg:col-span-6 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-4">
              <h3 className="text-lg font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#A68438]" />
                Erreurs techniques &amp; journal d’audit
              </h3>
              {(supervision?.errors ?? []).length === 0 ? (
                <p className="text-[#5C4033] dark:text-[#D5CFC2]">
                  Aucune erreur technique signalée.
                </p>
              ) : (
                <div className="space-y-2">
                  {supervision?.errors.map((errItem) => (
                    <div
                      key={errItem.id}
                      className="p-2.5 rounded border border-[#EFECE4] dark:border-[#2C3F33] flex items-center justify-between gap-2"
                    >
                      <div>
                        <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                          [{errItem.severity}] {errItem.source}
                        </p>
                        <p className="text-[#5C4033] dark:text-[#D5CFC2]">{errItem.message}</p>
                      </div>
                      {!errItem.resolved && (
                        <button
                          type="button"
                          disabled={busyKey === `err:${errItem.id}`}
                          onClick={() => void handleResolveError(errItem.id)}
                          className="px-2.5 py-1 border border-[#DFDAD0] dark:border-[#2C3F33] rounded cursor-pointer"
                        >
                          Résolu
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {(supervision?.auditLogs ?? []).length > 0 && (
                <div className="pt-3 border-t border-[#EFECE4] dark:border-[#2C3F33] space-y-2">
                  <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                    Dernières opérations sensibles journalisées
                  </p>
                  {supervision?.auditLogs.slice(0, 8).map((log) => (
                    <p
                      key={log.id}
                      className="text-[11px] text-[#5C4033] dark:text-[#D5CFC2] tabular-nums"
                    >
                      {formatGabonDateTime(log.created_at)} ·{' '}
                      <span className="font-mono">{log.action_type}</span> — {log.summary}
                    </p>
                  ))}
                </div>
              )}
            </div>
          </div>

          <MfaSecurityCard />
        </div>
      )}
    </div>
  );
};
