import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Bell,
  BookOpen,
  Calendar,
  CheckCircle2,
  History,
  HelpCircle,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  MapPin,
  MessageCircle,
  Newspaper,
  Save,
  Settings,
  ShieldCheck,
  User as UserIcon,
  Wallet,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { normalizeLanguageCode } from '../i18n/config';
import { MemberDuesPanel } from '../components/finance/MemberDuesPanel';
import { LanguageSelector } from '../components/LanguageSelector';
import { MemberAvatar } from '../components/MemberAvatar';
import { MessagingWorkspace } from '../components/messaging/MessagingWorkspace';
import { OnlineUsersPanel } from '../components/presence/OnlineUsersPanel';
import { TEMPLE_EASE } from '../components/MotionPrimitives';
import { PasswordSecurityCard } from '../components/PasswordSecurityCard';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { SpaceSwitcher } from '../components/rbac/SpaceSwitcher';
import { WorkspaceShell, type WorkspaceNavItem } from '../components/workspace/WorkspaceShell';
import {
  WorkspaceAlertBanner,
  WorkspaceEmptyState,
  WorkspaceHeroHeader,
  WorkspaceSectionCard,
  WorkspaceStatRow,
  WorkspaceStatusText,
} from '../components/workspace/WorkspacePrimitives';
import { useAuth } from '../contexts/AuthContext';
import { useSiteConfig } from '../contexts/SiteConfigContext';
import { useTheme } from '../contexts/ThemeContext';
import { fetchPublishedContents, fetchPublishedEvents } from '../services/cmsPublicService';
import {
  createVoluntaryLocationShare,
  fetchMyActiveLocationShares,
  requestBrowserPosition,
  revokeLocationShare,
} from '../services/geolocationService';
import {
  saveMemberConsent,
  updateMemberPreferences,
  updateMemberProfile,
} from '../services/memberService';
import {
  fetchMyEventRegistrations,
  fetchMyNotifications,
  fetchMySupportRequests,
  markNotificationRead,
  registerForTempleEvent,
  submitSupportRequest,
} from '../services/platformService';
import {
  fetchMyCommunityNotifications,
  markAllCommunityNotificationsRead,
  markCommunityNotificationRead,
} from '../services/communityService';
import { fetchUnreadChatCount } from '../services/messagingService';
import { supabase } from '../services/supabaseClient';
import type {
  AppNotification,
  AppRole,
  CommunityUserNotification,
  ConsentType,
  DisplayDensity,
  EventRegistration,
  LocationShare,
  SiteContentItem,
  SupportedLanguage,
  SupportRequest,
  TempleEvent,
  ThemeMode,
} from '../types/domain';
import { formatGabonDateTime } from '../utils/formatters';

type MemberTab =
  | 'apercu'
  | 'cotisations'
  | 'profil'
  | 'messages'
  | 'securite'
  | 'activites'
  | 'notifications'
  | 'evenements'
  | 'assistance'
  | 'localisation'
  | 'parametres';

const TAB_LIST: { id: MemberTab; label: string; icon: React.ReactNode }[] = [
  { id: 'apercu', label: 'Tableau de bord', icon: <LayoutDashboard className="w-4 h-4" /> },
  { id: 'cotisations', label: 'Mes cotisations', icon: <Wallet className="w-4 h-4" /> },
  { id: 'messages', label: 'Messages', icon: <MessageCircle className="w-4 h-4" /> },
  { id: 'profil', label: 'Ma fiche personnelle', icon: <UserIcon className="w-4 h-4" /> },
  { id: 'securite', label: 'Sécurité & mot de passe', icon: <KeyRound className="w-4 h-4" /> },
  { id: 'notifications', label: 'Mes notifications', icon: <Bell className="w-4 h-4" /> },
  { id: 'evenements', label: 'Événements', icon: <Calendar className="w-4 h-4" /> },
  { id: 'assistance', label: 'Assistance', icon: <HelpCircle className="w-4 h-4" /> },
  { id: 'localisation', label: 'Partage position', icon: <MapPin className="w-4 h-4" /> },
  { id: 'activites', label: 'Historique & sécurité', icon: <History className="w-4 h-4" /> },
  { id: 'parametres', label: 'Paramètres', icon: <Settings className="w-4 h-4" /> },
];

const ROLE_LABELS: Record<AppRole, string> = {
  visitor: 'Visiteur',
  member: 'Membre',
  patient: 'Patient habilité',
  spiritual_responsible: 'Responsable spirituel',
  editor: 'Éditeur validé',
  administrator: 'Administrateur',
};

const CONSENT_ITEMS: { type: ConsentType; title: string; detail: string }[] = [
  {
    type: 'terms_of_use',
    title: 'Conditions générales d’utilisation — MUNE NDAHU MAHANG (C.I.T.R.A.B.)',
    detail: 'Respect de la charte institutionnelle de MUNE NDAHU MAHANG.',
  },
  {
    type: 'privacy_policy_apdpvp',
    title: 'Politique de confidentialité (Loi n°025/2023 · APDPVP Gabon)',
    detail: 'Traitement strictement confidentiel de vos données personnelles de membre.',
  },
  {
    type: 'location_share',
    title: 'Partage volontaire et temporaire de géolocalisation',
    detail: 'Déclenché uniquement par vous, limité dans le temps et révocable à tout moment.',
  },
];

export const MemberSpacePage: React.FC = () => {
  const { t, i18n } = useTranslation();
  const {
    user,
    profile,
    roles,
    preferences,
    activities,
    consents,
    migrationPending,
    refreshMemberData,
    signOut,
  } = useAuth();
  const { isFeatureEnabled } = useSiteConfig();
  const { setThemeMode } = useTheme();

  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab') as MemberTab | null;
  const activeTab: MemberTab =
    tabParam && TAB_LIST.some((t) => t.id === tabParam) ? tabParam : 'apercu';

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [country, setCountry] = useState('');
  const [city, setCity] = useState('');

  const [language, setLanguage] = useState<SupportedLanguage>('fr');
  const [notifEmail, setNotifEmail] = useState(true);
  const [notifPush, setNotifPush] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>('ivory');
  const [density, setDensity] = useState<DisplayDensity>('comfortable');
  const [reduceAnimations, setReduceAnimations] = useState(false);

  const [notifications, setNotifications] = useState<AppNotification[]>([]);
  const [communityNotifs, setCommunityNotifs] = useState<CommunityUserNotification[]>([]);
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [pendingConversationId, setPendingConversationId] = useState<string | null>(null);
  const [recentNews, setRecentNews] = useState<SiteContentItem[]>([]);
  const [recentPublications, setRecentPublications] = useState<SiteContentItem[]>([]);
  const [events, setEvents] = useState<TempleEvent[]>([]);
  const [registrations, setRegistrations] = useState<EventRegistration[]>([]);
  const [supportRequests, setSupportRequests] = useState<SupportRequest[]>([]);
  const [locationShares, setLocationShares] = useState<LocationShare[]>([]);

  const [supportSubject, setSupportSubject] = useState('');
  const [supportMessage, setSupportMessage] = useState('');
  const [sharePurpose, setSharePurpose] = useState('Arrivée au sanctuaire de Ntoum');
  const [shareMinutes, setShareMinutes] = useState(30);

  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [savingConsent, setSavingConsent] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadExtendedMemberData = useCallback(async () => {
    if (!user) return;
    const [
      notifRes,
      commNotifRes,
      evList,
      newsList,
      pubList,
      regList,
      supList,
      shareList,
      chatUnread,
    ] = await Promise.all([
      fetchMyNotifications(),
      fetchMyCommunityNotifications(40),
      fetchPublishedEvents(),
      fetchPublishedContents('news').catch(() => []),
      fetchPublishedContents('publication').catch(() => []),
      fetchMyEventRegistrations(user.id),
      fetchMySupportRequests(user.id),
      fetchMyActiveLocationShares(user.id),
      fetchUnreadChatCount(user.id),
    ]);
    setNotifications(notifRes.items);
    setCommunityNotifs(commNotifRes.items);
    setUnreadChatCount(chatUnread);
    setEvents(evList);
    setRecentNews(newsList.slice(0, 4));
    setRecentPublications(pubList.slice(0, 4));
    setRegistrations(regList);
    setSupportRequests(supList);
    setLocationShares(shareList);
  }, [user]);

  useEffect(() => {
    void loadExtendedMemberData();
  }, [loadExtendedMemberData]);

  // Abonnement Realtime strictement filtré sur l'utilisateur connecté
  useEffect(() => {
    const client = supabase;
    if (!client || !user || !isFeatureEnabled('realtime_notifications')) return;
    const channel = client
      .channel(`member-notifications-${user.id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `recipient_user_id=eq.${user.id}`,
        },
        () => {
          void loadExtendedMemberData();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'user_notifications',
        },
        () => {
          void loadExtendedMemberData();
        }
      )
      .subscribe();

    return () => {
      void client.removeChannel(channel);
    };
  }, [isFeatureEnabled, loadExtendedMemberData, user]);

  useEffect(() => {
    if (profile) {
      setFullName(profile.full_name ?? '');
      setPhone(profile.phone ?? '');
      setCountry(profile.country ?? '');
      setCity(profile.city ?? '');
    }
  }, [profile]);

  useEffect(() => {
    if (preferences) {
      setLanguage(preferences.language);
      setNotifEmail(preferences.notification_email);
      setNotifPush(preferences.notification_push);
      setTheme(preferences.theme);
      setDensity(preferences.display_density ?? 'comfortable');
      setReduceAnimations(Boolean(preferences.reduce_animations));
    }
  }, [preferences]);

  if (!user || !profile) {
    return null;
  }

  const selectTab = (tab: MemberTab) => {
    setFeedback(null);
    if (tab === 'apercu') {
      setSearchParams({});
    } else {
      setSearchParams({ tab });
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSavingProfile(true);
    try {
      await updateMemberProfile(user.id, {
        full_name: fullName,
        phone: phone || null,
        country: country || null,
        city: city || null,
      });
      await refreshMemberData();
      setFeedback({ type: 'ok', text: 'Votre fiche personnelle a été mise à jour avec succès.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erreur lors de la mise à jour du profil.',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSavePreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSavingPrefs(true);
    try {
      const activeLang = normalizeLanguageCode(i18n.language || language);
      await updateMemberPreferences(user.id, {
        language: activeLang,
        notification_email: notifEmail,
        notification_push: notifPush,
        theme,
        display_density: density,
        reduce_animations: reduceAnimations,
      });
      setThemeMode(theme);
      await refreshMemberData();
      setFeedback({ type: 'ok', text: 'Vos préférences ont été enregistrées sur le serveur.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible d’enregistrer les préférences.',
      });
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleConsentToggle = async (type: ConsentType, nextAccepted: boolean) => {
    setFeedback(null);
    setSavingConsent(type);
    try {
      await saveMemberConsent(user.id, type, nextAccepted);
      await refreshMemberData();
      setFeedback({ type: 'ok', text: 'Votre choix de consentement a été enregistré.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible de mettre à jour le consentement.',
      });
    } finally {
      setSavingConsent(null);
    }
  };

  const handleShareLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setBusyAction(true);
    try {
      const coords = await requestBrowserPosition();
      await createVoluntaryLocationShare({
        userId: user.id,
        coords,
        purpose: sharePurpose,
        durationMinutes: shareMinutes,
      });
      await loadExtendedMemberData();
      setFeedback({
        type: 'ok',
        text: `Partage temporaire activé pour ${shareMinutes} minutes avec le responsable spirituel.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible de partager votre position.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleRevokeShare = async (shareId: string) => {
    setFeedback(null);
    setBusyAction(true);
    try {
      await revokeLocationShare(shareId, user.id);
      await loadExtendedMemberData();
      setFeedback({ type: 'ok', text: 'Partage de géolocalisation interrompu immédiatement.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible d’interrompre le partage.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  const handleSendSupport = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setBusyAction(true);
    try {
      await submitSupportRequest({
        userId: user.id,
        senderName: profile.full_name || user.email || 'Membre',
        senderEmail: profile.email || user.email || '',
        subject: supportSubject,
        message: supportMessage,
        category: 'assistance',
      });
      setSupportSubject('');
      setSupportMessage('');
      await loadExtendedMemberData();
      setFeedback({ type: 'ok', text: 'Votre demande d’assistance a bien été enregistrée.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Envoi impossible.',
      });
    } finally {
      setBusyAction(false);
    }
  };

  const providerLabel =
    profile.auth_provider === 'google' ? 'Google OAuth' : 'Adresse e-mail';
  const unreadCount =
    notifications.filter((n) => !n.read_at).length +
    communityNotifs.filter((n) => !n.is_read).length;

  const activeTabMeta = TAB_LIST.find((t) => t.id === activeTab) ?? TAB_LIST[0];

  const navItems: WorkspaceNavItem[] = [
    { id: 'apercu', label: 'Tableau de bord', icon: <LayoutDashboard className="w-[18px] h-[18px]" />, group: 'Communauté' },
    { id: 'cotisations', label: 'Mes cotisations', icon: <Wallet className="w-[18px] h-[18px]" />, group: 'Communauté' },
    { id: 'evenements', label: 'Événements', icon: <Calendar className="w-[18px] h-[18px]" />, group: 'Communauté', badge: events.length > 0 ? events.length : undefined, badgeTone: 'neutral' },
    { id: 'messages', label: 'Messages', icon: <MessageCircle className="w-[18px] h-[18px]" />, group: 'Communauté', badge: unreadChatCount },
    { id: 'notifications', label: 'Notifications', icon: <Bell className="w-[18px] h-[18px]" />, group: 'Communauté', badge: unreadCount },
    { id: 'profil', label: 'Ma fiche personnelle', icon: <UserIcon className="w-[18px] h-[18px]" />, group: 'Mon compte' },
    { id: 'assistance', label: 'Assistance', icon: <HelpCircle className="w-[18px] h-[18px]" />, group: 'Mon compte' },
    { id: 'localisation', label: 'Partage position', icon: <MapPin className="w-[18px] h-[18px]" />, group: 'Mon compte' },
    { id: 'activites', label: 'Historique', icon: <History className="w-[18px] h-[18px]" />, group: 'Sécurité & réglages' },
    { id: 'securite', label: 'Sécurité & mot de passe', icon: <KeyRound className="w-[18px] h-[18px]" />, group: 'Sécurité & réglages' },
    { id: 'parametres', label: 'Paramètres', icon: <Settings className="w-[18px] h-[18px]" />, group: 'Sécurité & réglages' },
  ];

  const roleShortcuts = (
    <>
      {roles.includes('patient') && (
        <Link to="/espace-patient" className="flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[var(--ws-sidebar-muted)] hover:text-[var(--ws-sidebar-text)] hover:bg-[var(--ws-sidebar-surface)] transition-colors">
          <Lock className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Espace Patient</span>
        </Link>
      )}
      {roles.includes('editor') && (
        <Link to="/espace-editeur" className="flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[var(--ws-sidebar-muted)] hover:text-[var(--ws-sidebar-text)] hover:bg-[var(--ws-sidebar-surface)] transition-colors">
          <Newspaper className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Espace Éditeur</span>
        </Link>
      )}
      {roles.includes('spiritual_responsible') && (
        <Link to="/espace-direction-spirituelle" className="flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[var(--ws-sidebar-muted)] hover:text-[var(--ws-sidebar-text)] hover:bg-[var(--ws-sidebar-surface)] transition-colors">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Direction spirituelle</span>
        </Link>
      )}
      {(roles.includes('spiritual_responsible') || roles.includes('administrator')) && (
        <Link to="/administration" className="flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs font-medium text-[var(--ws-sidebar-muted)] hover:text-[var(--ws-sidebar-text)] hover:bg-[var(--ws-sidebar-surface)] transition-colors">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Administration</span>
        </Link>
      )}
    </>
  );

  return (
    <WorkspaceShell
      spaceId="member"
      spaceLabel="Espace Membre"
      spaceSubtitle="Communauté & tradition"
      pageTitle={activeTabMeta.label}
      pageBreadcrumb="Vie communautaire"
      navItems={navItems}
      navGroups={[
        { id: 'Communauté', label: 'Communauté' },
        { id: 'Mon compte', label: 'Mon compte' },
        { id: 'Sécurité & réglages', label: 'Sécurité & réglages', collapsible: true, defaultOpen: true },
      ]}
      activeId={activeTab}
      onSelect={(id) => selectTab(id as MemberTab)}
      onOpenProfile={() => selectTab('profil')}
      footerLinks={
        roles.some((r) => r !== 'member' && r !== 'visitor') ? roleShortcuts : undefined
      }
    >
      {locationShares.length > 0 && (
        <WorkspaceAlertBanner
          tone="info"
          title="Partage volontaire de position actif"
          message={`Visible uniquement par le responsable spirituel jusqu’à ${formatGabonDateTime(locationShares[0].expires_at)}.`}
          action={
            <button
              type="button"
              disabled={busyAction}
              onClick={() => void handleRevokeShare(locationShares[0].id)}
              className="px-3 py-1.5 rounded-lg bg-[#8B261D] text-[#FFFFFF] text-xs font-medium cursor-pointer"
            >
              Interrompre
            </button>
          }
        />
      )}

      {migrationPending && (
        <WorkspaceAlertBanner
          tone="warning"
          title="Base de données Supabase en attente de migration SQL"
          message="Exécutez les migrations SQL dans votre SQL Editor Supabase pour activer l’ensemble des fonctionnalités persistantes."
        />
      )}

      {feedback && (
        <WorkspaceAlertBanner
          tone={feedback.type === 'ok' ? 'success' : 'error'}
          message={feedback.text}
          onDismiss={() => setFeedback(null)}
        />
      )}

      <motion.div
        key={activeTab}
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2, ease: TEMPLE_EASE }}
        className="space-y-6"
      >
        {activeTab === 'apercu' && (
          <div className="space-y-6">
            <WorkspaceHeroHeader
              kicker="MUNE NDAHU MAHANG · C.I.T.R.A.B. — Communauté de Ntoum"
              title={`Bienvenue, ${profile.full_name || 'Membre'}`}
              subtitle={`${profile.email} · Connexion via ${providerLabel} · ${roles.map((r) => ROLE_LABELS[r]).join(', ')}`}
              avatar={
                <MemberAvatar
                  src={profile.avatar_url}
                  name={profile.full_name}
                  email={profile.email}
                  size="lg"
                />
              }
              actions={
                <>
                  <SpaceSwitcher variant="compact" className="sm:hidden" />
                  <button
                    type="button"
                    onClick={() => selectTab('messages')}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#1B4332] text-[#F8F6F0] hover:bg-[#143326] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <MessageCircle className="w-4 h-4" />
                    Messagerie
                  </button>
                  <button
                    type="button"
                    onClick={() => selectTab('profil')}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border border-[var(--ws-border)] text-[var(--ws-text)] hover:bg-[var(--ws-surface-muted)] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Modifier ma fiche
                  </button>
                </>
              }
            />

            <WorkspaceStatRow
              items={[
                {
                  label: 'Statut du compte',
                  value: profile.account_status === 'active' ? 'Actif' : profile.account_status,
                  detail: profile.profile_completed
                    ? 'Fiche personnelle complétée'
                    : 'Coordonnées à compléter',
                  icon: <ShieldCheck className="w-4 h-4" />,
                  onClick: () => selectTab('profil'),
                },
                {
                  label: 'Inscriptions événements',
                  value: registrations.length,
                  detail: `${events.length} événement(s) publié(s)`,
                  icon: <Calendar className="w-4 h-4" />,
                  onClick: () => selectTab('evenements'),
                },
                {
                  label: 'Notifications non lues',
                  value: unreadCount,
                  detail: 'Alertes & vie communautaire',
                  icon: <Bell className="w-4 h-4" />,
                  onClick: () => selectTab('notifications'),
                },
                {
                  label: 'Messages non lus',
                  value: unreadChatCount,
                  detail: 'Conversations privées',
                  icon: <MessageCircle className="w-4 h-4" />,
                  onClick: () => selectTab('messages'),
                },
              ]}
            />

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
              <div className="xl:col-span-7 space-y-6">
                <WorkspaceSectionCard
                  title="Actualités de la communauté"
                  subtitle="Dernières communications officielles publiées"
                  action={
                    <Link
                      to="/actualites"
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#1B4332] dark:text-[#E6C978] hover:underline whitespace-nowrap"
                    >
                      Tout voir
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  }
                >
                  {recentNews.length === 0 ? (
                    <WorkspaceEmptyState
                      icon={<Newspaper className="w-5 h-5" />}
                      title="Aucune actualité récente"
                      description="Les prochaines nouvelles de MUNE NDAHU MAHANG apparaîtront ici dès leur publication."
                    />
                  ) : (
                    <div className="divide-y divide-[var(--ws-border)]">
                      {recentNews.map((item) => (
                        <article key={item.id} className="py-3.5 first:pt-0 last:pb-0 space-y-1">
                          <div className="flex items-center justify-between gap-3">
                            <h4 className="font-serif text-base font-semibold text-[var(--ws-text)] leading-snug">
                              {item.title}
                            </h4>
                            <span className="text-[11px] text-[var(--ws-text-subtle)] tabular-nums shrink-0">
                              {formatGabonDateTime(item.published_at || item.created_at)}
                            </span>
                          </div>
                          {item.subtitle && (
                            <p className="text-xs text-[var(--ws-text-muted)] line-clamp-2">
                              {item.subtitle}
                            </p>
                          )}
                        </article>
                      ))}
                    </div>
                  )}
                </WorkspaceSectionCard>

                <WorkspaceSectionCard
                  title="Publications récentes"
                  subtitle="Textes et repères culturels validés par le temple"
                  action={
                    <Link
                      to="/publications"
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#1B4332] dark:text-[#E6C978] hover:underline whitespace-nowrap"
                    >
                      Médiathèque
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  }
                >
                  {recentPublications.length === 0 ? (
                    <WorkspaceEmptyState
                      icon={<BookOpen className="w-5 h-5" />}
                      title="Aucune publication disponible"
                      description="Les textes institutionnels et enseignements validés seront listés ici."
                    />
                  ) : (
                    <div className="divide-y divide-[var(--ws-border)]">
                      {recentPublications.map((pub) => (
                        <article key={pub.id} className="py-3 first:pt-0 last:pb-0 space-y-0.5">
                          <h4 className="text-sm font-semibold text-[var(--ws-text)]">
                            {pub.title}
                          </h4>
                          <p className="text-xs text-[var(--ws-text-muted)] line-clamp-2">
                            {pub.subtitle || pub.body}
                          </p>
                        </article>
                      ))}
                    </div>
                  )}
                </WorkspaceSectionCard>
              </div>

              <div className="xl:col-span-5 space-y-6">
                <OnlineUsersPanel
                  title="Utilisateurs en ligne"
                  onOpenConversation={(conversationId) => {
                    setPendingConversationId(conversationId);
                    selectTab('messages');
                  }}
                />
                <WorkspaceSectionCard
                  title="Prochains événements"
                  subtitle="Rencontres et rassemblements à Ntoum"
                  action={
                    <button
                      type="button"
                      onClick={() => selectTab('evenements')}
                      className="text-xs font-medium text-[#1B4332] dark:text-[#E6C978] hover:underline cursor-pointer whitespace-nowrap"
                    >
                      Gérer
                    </button>
                  }
                >
                  {events.length === 0 ? (
                    <WorkspaceEmptyState
                      icon={<Calendar className="w-5 h-5" />}
                      title="Aucun événement programmé"
                      description="Les prochaines dates officielles apparaîtront ici."
                    />
                  ) : (
                    <div className="divide-y divide-[var(--ws-border)]">
                      {events.slice(0, 4).map((ev) => {
                        const isRegistered = registrations.some((r) => r.event_id === ev.id);
                        return (
                          <div key={ev.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-sm font-semibold text-[var(--ws-text)] leading-snug">
                                {ev.title}
                              </p>
                              {isRegistered && (
                                <WorkspaceStatusText tone="success" label="Inscrit" />
                              )}
                            </div>
                            <p className="text-[11px] text-[var(--ws-text-subtle)] tabular-nums">
                              {formatGabonDateTime(ev.event_date)} · {ev.location}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </WorkspaceSectionCard>

                <WorkspaceSectionCard title="Synthèse de votre fiche">
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
                    <div>
                      <dt className="text-[var(--ws-text-subtle)]">Nom complet</dt>
                      <dd className="font-medium text-[var(--ws-text)] mt-0.5">
                        {profile.full_name || 'À compléter'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--ws-text-subtle)]">Téléphone</dt>
                      <dd className="font-medium text-[var(--ws-text)] mt-0.5 tabular-nums">
                        {profile.phone || 'Non renseigné'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--ws-text-subtle)]">Localisation</dt>
                      <dd className="font-medium text-[var(--ws-text)] mt-0.5">
                        {[profile.city, profile.country].filter(Boolean).join(', ') ||
                          'Non renseigné'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[var(--ws-text-subtle)]">Inscrit le</dt>
                      <dd className="font-medium text-[var(--ws-text)] mt-0.5 tabular-nums">
                        {formatGabonDateTime(profile.created_at)}
                      </dd>
                    </div>
                  </dl>
                </WorkspaceSectionCard>

                <PWAInstallButton variant="card" />

                <div className="p-4 rounded-xl bg-[var(--ws-surface-muted)] border border-[var(--ws-border)] flex items-start gap-3 text-xs text-[var(--ws-text-muted)]">
                  <Lock className="w-4 h-4 text-[#1B4332] dark:text-[#E6C978] shrink-0 mt-0.5" />
                  <p className="leading-relaxed">
                    <strong className="text-[var(--ws-text)]">Confidentialité :</strong> vos
                    informations communautaires restent strictement séparées de tout dossier
                    d’accompagnement individuel.
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

          {activeTab === 'profil' && (
            <div className="space-y-6">
              <form
                onSubmit={handleSaveProfile}
                className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-5"
              >
                <div className="space-y-1">
                  <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                    Ma fiche personnelle
                  </h2>
                  <p className="text-xs text-[#5C4033] dark:text-[#C9C2B2]">
                    Mettez à jour vos informations de contact. Votre rôle, votre adresse e-mail et
                    votre statut restent protégés côté serveur.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                  <div>
                    <label className="block text-xs font-medium text-[#5C4033] dark:text-[#C9C2B2] mb-1">
                      Nom complet
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5C4033] dark:text-[#C9C2B2] mb-1">
                      Adresse e-mail (gérée par {providerLabel})
                    </label>
                    <input
                      type="email"
                      disabled
                      value={profile.email ?? ''}
                      className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#EFECE4] dark:bg-[#0E120F] text-[#78655A]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5C4033] dark:text-[#C9C2B2] mb-1">
                      Téléphone (optionnel)
                    </label>
                    <input
                      type="tel"
                      maxLength={30}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="Ex. +241 …"
                      className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5C4033] dark:text-[#C9C2B2] mb-1">
                      Pays de résidence
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={country}
                      onChange={(e) => setCountry(e.target.value)}
                      placeholder="Gabon, France, …"
                      className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-[#5C4033] dark:text-[#C9C2B2] mb-1">
                      Ville
                    </label>
                    <input
                      type="text"
                      maxLength={80}
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      placeholder="Libreville, Ntoum, …"
                      className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={savingProfile || migrationPending}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md hover:bg-[#143326] transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingProfile ? 'Enregistrement…' : 'Enregistrer ma fiche'}
                </button>
              </form>

              <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-4">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#1B4332] dark:text-[#A68438]" />
                  <h3 className="text-lg font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                    Consentements et protection des données
                  </h3>
                </div>
                <div className="divide-y divide-[#EFECE4] dark:divide-[#253B2F]">
                  {CONSENT_ITEMS.map((item) => {
                    const current = consents.find((c) => c.consent_type === item.type);
                    const accepted = Boolean(current?.accepted);
                    return (
                      <div
                        key={item.type}
                        className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="text-xs space-y-0.5">
                          <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                            {item.title}
                          </p>
                          <p className="text-[#5C4033] dark:text-[#C9C2B2]">{item.detail}</p>
                          {current?.accepted_at && (
                            <p className="text-[11px] text-[#78655A] tabular-nums">
                              Accepté le {formatGabonDateTime(current.accepted_at)}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={migrationPending || savingConsent === item.type}
                          onClick={() => void handleConsentToggle(item.type, !accepted)}
                          className={`px-3.5 py-2 text-xs font-medium rounded-md border shrink-0 cursor-pointer disabled:opacity-50 ${
                            accepted
                              ? 'bg-[#1B4332] text-[#F8F6F0] border-[#1B4332]'
                              : 'bg-[#F8F6F0] dark:bg-[#111411] text-[#111411] dark:text-[#F8F6F0] border-[#DFDAD0] dark:border-[#2C3F33]'
                          }`}
                        >
                          {savingConsent === item.type
                            ? 'Enregistrement…'
                            : accepted
                            ? 'Accepté (Retirer)'
                            : 'Accepter'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'notifications' && (
            <div className="space-y-6">
              <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                    Interactions communautaires ({communityNotifs.length})
                  </h2>
                  {communityNotifs.some((n) => !n.is_read) && (
                    <button
                      type="button"
                      onClick={() => {
                        const unreadIds = communityNotifs
                          .filter((n) => !n.is_read)
                          .map((n) => n.id);
                        void markAllCommunityNotificationsRead(unreadIds).then(() =>
                          loadExtendedMemberData()
                        );
                      }}
                      className="px-3 py-1.5 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md text-[11px] hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer"
                    >
                      Tout marquer lu
                    </button>
                  )}
                </div>
                {communityNotifs.length === 0 ? (
                  <p className="text-xs text-[#5C4033] dark:text-[#C9C2B2]">
                    Aucune notification communautaire pour le moment. Les réponses à vos
                    commentaires et la validation de vos avis apparaîtront ici en temps réel.
                  </p>
                ) : (
                  <div className="divide-y divide-[#EFECE4] dark:divide-[#253B2F] text-xs">
                    {communityNotifs.map((n) => (
                      <div key={n.id} className="py-3.5 flex items-start justify-between gap-4">
                        <div className="space-y-1 min-w-0">
                          <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                            {n.title}{' '}
                            {!n.is_read && <span className="text-[#A68438]">· Nouveau</span>}
                          </p>
                          <p className="text-[#5C4033] dark:text-[#C9C2B2]">{n.body}</p>
                          <div className="flex flex-wrap items-center gap-3 text-[11px]">
                            <span className="text-[#78655A] tabular-nums">
                              {formatGabonDateTime(n.created_at)}
                            </span>
                            {n.target_url && n.target_url.startsWith('/') && (
                              <Link
                                to={n.target_url}
                                className="text-[#1B4332] dark:text-[#A68438] hover:underline"
                              >
                                Consulter →
                              </Link>
                            )}
                          </div>
                        </div>
                        {!n.is_read && (
                          <button
                            type="button"
                            onClick={() => {
                              void markCommunityNotificationRead(n.id).then(() =>
                                loadExtendedMemberData()
                              );
                            }}
                            className="px-2.5 py-1 border border-[#DFDAD0] dark:border-[#2C3F33] rounded text-[11px] cursor-pointer shrink-0"
                          >
                            Marquer lu
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-4">
                <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                  Notifications officielles ({notifications.length})
                </h2>
                {notifications.length === 0 ? (
                  <p className="text-xs text-[#5C4033] dark:text-[#C9C2B2]">
                    Aucune notification ciblée pour le moment. Les annonces officielles et alertes
                    autorisées apparaîtront ici en temps réel.
                  </p>
                ) : (
                  <div className="divide-y divide-[#EFECE4] dark:divide-[#253B2F] text-xs">
                    {notifications.map((n) => (
                      <div key={n.id} className="py-3.5 flex items-start justify-between gap-4">
                        <div className="space-y-1">
                          <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                            {n.title} {!n.read_at && <span className="text-[#A68438]">· Nouveau</span>}
                          </p>
                          <p className="text-[#5C4033] dark:text-[#C9C2B2]">{n.body}</p>
                          <div className="flex flex-wrap items-center gap-3 text-[11px]">
                            <span className="text-[#78655A] tabular-nums">
                              {formatGabonDateTime(n.created_at)}
                            </span>
                            {n.action_url && n.action_url.startsWith('/') && (
                              <Link
                                to={n.action_url}
                                className="text-[#1B4332] dark:text-[#A68438] hover:underline font-medium"
                              >
                                Consulter →
                              </Link>
                            )}
                          </div>
                        </div>
                        {!n.read_at && (
                          <button
                            type="button"
                            onClick={() => {
                              void markNotificationRead(n.id).then(() => loadExtendedMemberData());
                            }}
                            className="px-2.5 py-1 border border-[#DFDAD0] dark:border-[#2C3F33] rounded text-[11px] cursor-pointer shrink-0"
                          >
                            Marquer lu
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTab === 'evenements' && (
            <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                  Événements et mes inscriptions
                </h2>
                <Link to="/calendrier" className="text-[#1B4332] dark:text-[#A68438] hover:underline">
                  Calendrier public →
                </Link>
              </div>
              {events.length === 0 ? (
                <p className="text-[#5C4033] dark:text-[#C9C2B2]">
                  Aucun événement publié pour le moment. Les rencontres validées par Papa Eli
                  s’afficheront ici.
                </p>
              ) : (
                <div className="divide-y divide-[#EFECE4] dark:divide-[#253B2F]">
                  {events.map((ev) => {
                    const reg = registrations.find((r) => r.event_id === ev.id);
                    return (
                      <div key={ev.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="space-y-1">
                          <p className="text-[#A68438] tabular-nums">{formatGabonDateTime(ev.event_date)}</p>
                          <p className="text-sm font-semibold text-[#111411] dark:text-[#F8F6F0]">
                            {ev.title}
                          </p>
                          <p className="text-[#5C4033] dark:text-[#C9C2B2]">{ev.location}</p>
                        </div>
                        {reg ? (
                          <span className="px-3 py-1.5 rounded bg-[#1B4332]/15 text-[#1B4332] dark:text-[#A68438] font-medium">
                            Inscrit ({reg.status})
                          </span>
                        ) : ev.registration_open ? (
                          <button
                            type="button"
                            onClick={() => {
                              void registerForTempleEvent({ eventId: ev.id, userId: user.id }).then(() =>
                                loadExtendedMemberData()
                              );
                            }}
                            className="px-3.5 py-2 bg-[#1B4332] text-[#F8F6F0] rounded-md font-medium cursor-pointer"
                          >
                            M’inscrire
                          </button>
                        ) : (
                          <span className="text-[#78655A]">Inscriptions fermées</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {activeTab === 'assistance' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 text-xs">
              <form
                onSubmit={handleSendSupport}
                className="lg:col-span-5 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-4"
              >
                <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                  Centre d’assistance membre
                </h2>
                <input
                  type="text"
                  required
                  value={supportSubject}
                  onChange={(e) => setSupportSubject(e.target.value)}
                  placeholder="Objet de votre demande…"
                  className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
                />
                <textarea
                  rows={4}
                  required
                  value={supportMessage}
                  onChange={(e) => setSupportMessage(e.target.value)}
                  placeholder="Décrivez votre besoin…"
                  className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
                />
                <button
                  type="submit"
                  disabled={busyAction}
                  className="w-full py-2.5 bg-[#1B4332] text-[#F8F6F0] rounded-md font-medium cursor-pointer disabled:opacity-50"
                >
                  Envoyer au centre d’assistance
                </button>
              </form>
              <div className="lg:col-span-7 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-3">
                <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                  Historique de mes demandes ({supportRequests.length})
                </h2>
                {supportRequests.length === 0 ? (
                  <p className="text-[#5C4033] dark:text-[#C9C2B2]">Aucune demande soumise.</p>
                ) : (
                  supportRequests.map((s) => (
                    <div key={s.id} className="py-3 border-b border-[#EFECE4] dark:border-[#253B2F] space-y-1">
                      <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                        {s.subject} · <span className="text-[#A68438]">{s.status}</span>
                      </p>
                      <p className="text-[#5C4033] dark:text-[#C9C2B2]">{s.message}</p>
                      {s.admin_response && (
                        <p className="text-[#1B4332] dark:text-[#A68438]">
                          Réponse : {s.admin_response}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {activeTab === 'localisation' && (
            <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-4 text-xs">
              <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                Partage de position volontaire et temporaire
              </h2>
              <p className="text-[#5C4033] dark:text-[#C9C2B2] leading-relaxed">
                Uniquement déclenché par votre action explicite pour faciliter votre accueil à Ntoum.
                Visible exclusivement par le responsable spirituel autorisé pendant la durée choisie,
                et révocable à tout instant.
              </p>
              {!isFeatureEnabled('member_location_share') ? (
                <p className="text-[#8B261D]">
                  Le module de partage temporaire est désactivé par l’administration.
                </p>
              ) : (
                <form onSubmit={handleShareLocation} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                  <div className="sm:col-span-2">
                    <label className="block font-medium mb-1">Motif précis</label>
                    <input
                      type="text"
                      required
                      maxLength={240}
                      value={sharePurpose}
                      onChange={(e) => setSharePurpose(e.target.value)}
                      className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
                    />
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Durée maximale</label>
                    <select
                      value={shareMinutes}
                      onChange={(e) => setShareMinutes(Number(e.target.value))}
                      className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
                    >
                      <option value={15}>15 minutes</option>
                      <option value={30}>30 minutes</option>
                      <option value={60}>1 heure</option>
                      <option value={120}>2 heures</option>
                    </select>
                  </div>
                  <button
                    type="submit"
                    disabled={busyAction}
                    className="sm:col-span-3 inline-flex items-center justify-center gap-2 py-2.5 px-4 bg-[#1B4332] text-[#F8F6F0] rounded-md font-medium cursor-pointer disabled:opacity-50"
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    {busyAction ? 'Détection…' : 'Partager ma position actuelle temporairement'}
                  </button>
                </form>
              )}
            </div>
          )}

          {activeTab === 'cotisations' && <MemberDuesPanel />}

          {activeTab === 'messages' && (
            <MessagingWorkspace
              heading="Messages"
              onUnreadCountChange={setUnreadChatCount}
              initialConversationId={pendingConversationId}
              onInitialConversationHandled={() => setPendingConversationId(null)}
            />
          )}

          {activeTab === 'securite' && <PasswordSecurityCard />}

          {activeTab === 'activites' && (
            <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-4">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-[#1B4332] dark:text-[#A68438]" />
                <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                  Historique d’activité et de connexions
                </h2>
              </div>
              {activities.length === 0 ? (
                <p className="text-xs text-[#5C4033] dark:text-[#C9C2B2]">
                  Aucune trace enregistrée pour le moment dans{' '}
                  <span className="font-mono">user_activity_logs</span>.
                </p>
              ) : (
                <div className="divide-y divide-[#EFECE4] dark:divide-[#253B2F]">
                  {activities.map((log) => (
                    <div
                      key={log.id}
                      className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <p className="font-medium text-[#111411] dark:text-[#F8F6F0]">
                          {log.description}
                        </p>
                        <p className="text-[11px] text-[#78655A] font-mono">{log.activity_type}</p>
                      </div>
                      <span className="text-[11px] text-[#78655A] tabular-nums shrink-0">
                        {formatGabonDateTime(log.created_at)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTab === 'parametres' && (
            <form
              onSubmit={handleSavePreferences}
              className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-5"
            >
              <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                {t('nav.account.settings')}
              </h2>

              <LanguageSelector variant="card" />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">

                <div>
                  <label className="block text-xs font-medium text-[#5C4033] dark:text-[#C9C2B2] mb-1">
                    Mode d’affichage (Thème)
                  </label>
                  <select
                    value={theme}
                    onChange={(e) => {
                      const val = e.target.value as ThemeMode;
                      setTheme(val);
                      setThemeMode(val);
                    }}
                    className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
                  >
                    <option value="ivory">Mode clair (Ivoire officiel)</option>
                    <option value="dark">Mode sombre</option>
                    <option value="auto">Mode automatique (Système)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#5C4033] dark:text-[#C9C2B2] mb-1">
                    Densité d’affichage
                  </label>
                  <select
                    value={density}
                    onChange={(e) =>
                      setDensity(e.target.value === 'compact' ? 'compact' : 'comfortable')
                    }
                    className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
                  >
                    <option value="comfortable">Confortable</option>
                    <option value="compact">Compacte</option>
                  </select>
                </div>
              </div>

              <div className="space-y-2.5 text-xs text-[#5C4033] dark:text-[#C9C2B2]">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notifEmail}
                    onChange={(e) => setNotifEmail(e.target.checked)}
                    className="accent-[#1B4332]"
                  />
                  <span>Recevoir les notifications officielles par e-mail</span>
                </label>
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notifPush}
                    onChange={(e) => setNotifPush(e.target.checked)}
                    className="accent-[#1B4332]"
                  />
                  <span>Activer les notifications navigateur lorsque disponibles</span>
                </label>
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={reduceAnimations}
                    onChange={(e) => setReduceAnimations(e.target.checked)}
                    className="accent-[#1B4332]"
                  />
                  <span>Réduire les animations (accessibilité et connexions légères)</span>
                </label>
              </div>

              <div className="pt-2 flex flex-wrap items-center justify-between gap-4 border-t border-[#EFECE4] dark:border-[#253B2F]">
                <button
                  type="submit"
                  disabled={savingPrefs || migrationPending}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md hover:bg-[#143326] transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingPrefs ? 'Enregistrement…' : 'Enregistrer mes paramètres'}
                </button>

                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-[#8B261D] border border-[#8B261D]/30 rounded-md hover:bg-[#EFECE4] dark:hover:bg-[#1E261E] transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Se déconnecter de cette session
                </button>
              </div>
            </form>
          )}
        </motion.div>
    </WorkspaceShell>
  );
};
