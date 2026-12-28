import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CalendarCheck,
  CalendarDays,
  Compass,
  HeartHandshake,
  LayoutDashboard,
  Lock,
  MessageCircle,
  RefreshCw,
  ShieldCheck,
  User,
  Users,
  Video,
  Wallet,
} from 'lucide-react';
import { FinanceWorkspace } from '../components/finance/FinanceWorkspace';
import { MfaSecurityCard } from '../components/MfaSecurityCard';
import { MessagingWorkspace } from '../components/messaging/MessagingWorkspace';
import { OnlineUsersPanel } from '../components/presence/OnlineUsersPanel';
import { DirectionGovernancePanel } from '../components/rbac/DirectionGovernancePanel';
import { SpaceSwitcher } from '../components/rbac/SpaceSwitcher';
import { SpiritualAccompanimentPanel } from '../components/spiritual/SpiritualAccompanimentPanel';
import { SpiritualAgendaRemindersPanel } from '../components/spiritual/SpiritualAgendaRemindersPanel';
import {
  WorkspaceAlertBanner,
  WorkspaceEmptyState,
  WorkspaceHeroHeader,
  WorkspaceSectionCard,
  WorkspaceStatRow,
  WorkspaceStatusText,
} from '../components/workspace/WorkspacePrimitives';
import { WorkspaceShell, type WorkspaceNavItem } from '../components/workspace/WorkspaceShell';
import { useAuth } from '../contexts/AuthContext';
import { fetchAdminWorkspace } from '../services/adminService';
import { fetchUnreadChatCount } from '../services/messagingService';
import {
  fetchMyWorkflowNotifications,
  markWorkflowNotificationRead,
} from '../services/patientWorkflowService';
import type { AdminMemberSummary, WorkflowUserNotification } from '../types/domain';
import { formatGabonDateTime } from '../utils/formatters';

type SpiritualTab =
  | 'dashboard'
  | 'agenda'
  | 'accompagnement'
  | 'consultations'
  | 'finance'
  | 'governance'
  | 'messages'
  | 'notifications'
  | 'security'
  | 'profile';

interface ResponsibleSpacePageProps {
  initialTab?: SpiritualTab;
}

export const ResponsibleSpacePage: React.FC<ResponsibleSpacePageProps> = ({ initialTab }) => {
  const { user, profile } = useAuth();
  const [searchParams] = useSearchParams();
  const requestedTab = searchParams.get('tab') as SpiritualTab | null;
  const requestedAppointmentId = searchParams.get('appointment');
  const [selectedVideoAppointmentId, setSelectedVideoAppointmentId] = useState<string | null>(
    requestedAppointmentId
  );
  const [tab, setTab] = useState<SpiritualTab>(() => {
    if (initialTab) return initialTab;
    if (
      requestedTab === 'agenda' ||
      requestedTab === 'accompagnement' ||
      requestedTab === 'consultations' ||
      requestedTab === 'finance' ||
      requestedTab === 'governance' ||
      requestedTab === 'messages' ||
      requestedTab === 'notifications' ||
      requestedTab === 'security' ||
      requestedTab === 'profile'
    ) {
      return requestedTab;
    }
    return 'dashboard';
  });
  const [loading, setLoading] = useState(false);
  const [workflowNotifications, setWorkflowNotifications] = useState<WorkflowUserNotification[]>([]);
  const [members, setMembers] = useState<AdminMemberSummary[]>([]);
  const [stats, setStats] = useState({
    accounts: 0,
    contents: 0,
    pendingContents: 0,
    events: 0,
  });
  const [unreadChat, setUnreadChat] = useState(0);
  const [pendingConversationId, setPendingConversationId] = useState<string | null>(null);
  const [migrationPending, setMigrationPending] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ws, unread, notifs] = await Promise.all([
        fetchAdminWorkspace().catch(() => null),
        user ? fetchUnreadChatCount(user.id).catch(() => 0) : Promise.resolve(0),
        fetchMyWorkflowNotifications(25).catch(() => []),
      ]);
      if (ws) {
        setMembers(ws.members);
        setStats({
          accounts: ws.members.length,
          contents: ws.contents.length,
          pendingContents: ws.contents.filter((c) => c.status === 'pending_validation').length,
          events: ws.events.length,
        });
        setMigrationPending(ws.cmsMigrationPending);
      }
      setUnreadChat(unread);
      setWorkflowNotifications(notifs);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  if (!user) return null;

  const unreadNotifCount = workflowNotifications.filter((n) => !n.is_read).length;

  const tabMeta: Record<SpiritualTab, { title: string; breadcrumb: string }> = {
    dashboard: { title: 'Tableau de bord spirituel', breadcrumb: 'Direction' },
    agenda: { title: 'Agenda & rappels', breadcrumb: 'Accompagnement' },
    accompagnement: { title: 'Demandes & suivi', breadcrumb: 'Accompagnement' },
    consultations: { title: 'Consultations en ligne', breadcrumb: 'Accompagnement' },
    finance: { title: 'Rapports financiers', breadcrumb: 'Gouvernance' },
    governance: { title: 'Utilisateurs, rôles & audit', breadcrumb: 'Gouvernance' },
    messages: { title: 'Messages', breadcrumb: 'Échanges' },
    notifications: { title: 'Notifications de direction', breadcrumb: 'Échanges' },
    security: { title: 'Sécurité & MFA', breadcrumb: 'Compte' },
    profile: { title: 'Profil de direction', breadcrumb: 'Compte' },
  };

  const navItems: WorkspaceNavItem[] = [
    { id: 'dashboard', label: 'Tableau de bord', icon: <LayoutDashboard className="w-[18px] h-[18px]" />, group: 'Accompagnement' },
    { id: 'accompagnement', label: 'Demandes & suivi', icon: <HeartHandshake className="w-[18px] h-[18px]" />, group: 'Accompagnement' },
    { id: 'agenda', label: 'Agenda et rappels', icon: <CalendarDays className="w-[18px] h-[18px]" />, group: 'Accompagnement' },
    { id: 'consultations', label: 'Consultations en ligne', icon: <Video className="w-[18px] h-[18px]" />, group: 'Accompagnement' },
    { id: 'finance', label: 'Rapports financiers', icon: <Wallet className="w-[18px] h-[18px]" />, group: 'Gouvernance' },
    { id: 'governance', label: 'Utilisateurs, rôles & audit', icon: <Users className="w-[18px] h-[18px]" />, group: 'Gouvernance' },
    { id: 'messages', label: 'Messages', icon: <MessageCircle className="w-[18px] h-[18px]" />, group: 'Gouvernance', badge: unreadChat },
    { id: 'notifications', label: 'Notifications', icon: <Bell className="w-[18px] h-[18px]" />, group: 'Gouvernance', badge: unreadNotifCount },
    { id: 'security', label: 'Sécurité & MFA', icon: <ShieldCheck className="w-[18px] h-[18px]" />, group: 'Compte' },
    { id: 'profile', label: 'Mon profil', icon: <User className="w-[18px] h-[18px]" />, group: 'Compte' },
  ];

  return (
    <WorkspaceShell
      spaceId="spiritual_responsible"
      spaceLabel="Direction Spirituelle"
      spaceSubtitle="Gouvernance & tradition"
      pageTitle={tabMeta[tab].title}
      pageBreadcrumb={tabMeta[tab].breadcrumb}
      navItems={navItems}
      navGroups={[
        { id: 'Accompagnement', label: 'Accompagnement' },
        { id: 'Gouvernance', label: 'Gouvernance & échanges' },
        { id: 'Compte', label: 'Compte' },
      ]}
      activeId={tab}
      onSelect={(id) => setTab(id as SpiritualTab)}
      onOpenProfile={() => setTab('profile')}
      headerActions={
        <>
          <div className="sm:hidden">
            <SpaceSwitcher variant="compact" />
          </div>
          <button
            type="button"
            onClick={() => void loadAll()}
            title="Actualiser la direction"
            className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-[var(--ws-border)] text-[var(--ws-text-muted)] hover:text-[var(--ws-text)] hover:bg-[var(--ws-surface-muted)] cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <Link
            to="/administration"
            className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#722F37] text-[#F8F6F0] hover:bg-[#5A242B] transition-colors whitespace-nowrap"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Administration
          </Link>
        </>
      }
    >
      {migrationPending && (
        <WorkspaceAlertBanner
          tone="warning"
          title="Migration SQL en attente"
          message="Certaines fonctions de gouvernance attendent l’exécution manuelle de la migration 202612270001_rbac_five_roles_and_audit.sql."
        />
      )}

      {tab === 'dashboard' && (
        <div className="space-y-6">
          <WorkspaceHeroHeader
            kicker="Direction Spirituelle · MUNE NDAHU MAHANG (C.I.T.R.A.B.)"
            title="Gouvernance spirituelle & suivi des accompagnements"
            subtitle={`${profile?.full_name || profile?.email} · Autorité administrative identique à l’Administrateur (égalité complète).`}
            actions={
              <button
                type="button"
                onClick={() => setTab('accompagnement')}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#722F37] text-[#F8F6F0] hover:bg-[#5A242B] transition-colors cursor-pointer whitespace-nowrap"
              >
                <Compass className="w-4 h-4" />
                Traiter les demandes
              </button>
            }
          />

          <WorkspaceStatRow
            items={[
              {
                label: 'Comptes enregistrés',
                value: stats.accounts,
                detail: 'Communauté & membres',
                icon: <Users className="w-4 h-4" />,
                onClick: () => setTab('governance'),
              },
              {
                label: 'Publications totales',
                value: stats.contents,
                detail: 'Contenus du sanctuaire',
                icon: <CalendarCheck className="w-4 h-4" />,
              },
              {
                label: 'À valider',
                value: stats.pendingContents,
                detail: 'En attente d’approbation',
                icon: <AlertTriangle className="w-4 h-4" />,
              },
              {
                label: 'Événements',
                value: stats.events,
                detail: 'Calendrier officiel',
                icon: <CalendarDays className="w-4 h-4" />,
                onClick: () => setTab('agenda'),
              },
            ]}
          />

          <div className="p-5 rounded-2xl bg-[var(--ws-surface)] border border-[#A68438]/45 flex items-start gap-3.5 text-xs">
            <Lock className="w-5 h-5 text-[#A68438] shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h3 className="font-serif text-lg font-semibold text-[var(--ws-text)]">
                Confidentialité renforcée des dossiers et échanges privés
              </h3>
              <p className="text-[var(--ws-text-muted)] leading-relaxed">
                Conformément aux règles institutionnelles, ni le rôle{' '}
                <strong>Responsable spirituel</strong> ni le rôle <strong>Administrateur</strong>{' '}
                ne disposent d’un accès automatique général aux dossiers patients, documents
                personnels ou conversations privées. Toute consultation nécessite une autorisation
                explicite ou une demande exceptionnelle justifiée et journalisée dans{' '}
                <span className="font-mono">audit_logs</span>.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <button
              type="button"
              onClick={() => setTab('agenda')}
              className="text-left p-5 rounded-2xl bg-[var(--ws-surface)] border border-[var(--ws-border)] hover:border-[#A68438] transition-colors space-y-2 cursor-pointer"
            >
              <CalendarDays className="w-5 h-5 text-[#722F37] dark:text-[#E7CA7C]" />
              <p className="font-serif text-lg font-semibold text-[var(--ws-text)]">Agenda &amp; rappels</p>
              <p className="text-xs text-[var(--ws-text-muted)] leading-relaxed">
                Consultez vos rencontres du jour et vos rendez-vous confirmés à venir.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setTab('governance')}
              className="text-left p-5 rounded-2xl bg-[var(--ws-surface)] border border-[var(--ws-border)] hover:border-[#A68438] transition-colors space-y-2 cursor-pointer"
            >
              <Users className="w-5 h-5 text-[#722F37] dark:text-[#E7CA7C]" />
              <p className="font-serif text-lg font-semibold text-[var(--ws-text)]">Comptes, 5 rôles &amp; audit</p>
              <p className="text-xs text-[var(--ws-text-muted)] leading-relaxed">
                Attribuez les rôles cumulables, consultez l’audit et traitez les demandes protégées.
              </p>
            </button>

            <Link
              to="/administration"
              className="text-left p-5 rounded-2xl bg-[var(--ws-surface)] border border-[var(--ws-border)] hover:border-[#A68438] transition-colors space-y-2 flex flex-col justify-between"
            >
              <div className="space-y-2">
                <ShieldCheck className="w-5 h-5 text-[#722F37] dark:text-[#E7CA7C]" />
                <p className="font-serif text-lg font-semibold text-[var(--ws-text)]">Console d’administration</p>
                <p className="text-xs text-[var(--ws-text-muted)] leading-relaxed">
                  Accès complet à égalité avec l’Administrateur sur tous les modules de gestion.
                </p>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-[#722F37] dark:text-[#E7CA7C] pt-2">
                Ouvrir
                <ArrowRight className="w-3.5 h-3.5" />
              </span>
            </Link>
          </div>

          <OnlineUsersPanel
            title="Utilisateurs en ligne"
            onOpenConversation={(conversationId) => {
              setPendingConversationId(conversationId);
              setTab('messages');
            }}
          />
        </div>
      )}

      {tab === 'agenda' && (
        <SpiritualAgendaRemindersPanel
          onOpenRemoteConsultation={(apptId) => {
            setSelectedVideoAppointmentId(apptId);
            setTab('consultations');
          }}
        />
      )}

      {tab === 'accompagnement' && (
        <SpiritualAccompanimentPanel
          mode="accompaniment"
          currentUserId={user.id}
          members={members}
          onOpenMessaging={() => setTab('messages')}
        />
      )}

      {tab === 'consultations' && (
        <SpiritualAccompanimentPanel
          key={selectedVideoAppointmentId ?? 'default'}
          mode="consultations"
          currentUserId={user.id}
          members={members}
          initialAppointmentId={selectedVideoAppointmentId}
        />
      )}

      {tab === 'finance' && <FinanceWorkspace mode="readonly" />}

      {tab === 'governance' && (
        <DirectionGovernancePanel members={members} onRefreshMembers={loadAll} />
      )}

      {tab === 'messages' && (
        <MessagingWorkspace
          onUnreadCountChange={setUnreadChat}
          initialConversationId={pendingConversationId}
          onInitialConversationHandled={() => setPendingConversationId(null)}
        />
      )}

      {tab === 'notifications' && (
        <WorkspaceSectionCard title="Notifications de direction">
          {stats.pendingContents > 0 && (
            <p className="text-xs font-medium text-[#722F37] dark:text-[#E7CA7C] mb-3">
              {stats.pendingContents} publication(s) en attente de validation.
            </p>
          )}
          {workflowNotifications.length === 0 ? (
            <WorkspaceEmptyState
              icon={<Bell className="w-5 h-5" />}
              title="Aucune notification récente"
              description="Les rappels de rendez-vous et alertes d’accompagnement apparaîtront ici."
            />
          ) : (
            <div className="divide-y divide-[var(--ws-border)] text-xs">
              {workflowNotifications.map((n) => (
                <div
                  key={n.id}
                  className={`py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3 ${
                    n.is_read ? 'opacity-65' : ''
                  }`}
                >
                  <div className="space-y-0.5">
                    <p className="font-semibold text-[var(--ws-text)]">{n.title}</p>
                    <p className="text-[var(--ws-text-muted)]">{n.body}</p>
                    <p className="text-[11px] text-[var(--ws-text-subtle)] tabular-nums">
                      {formatGabonDateTime(n.created_at)}
                    </p>
                  </div>
                  {!n.is_read && (
                    <button
                      type="button"
                      onClick={async () => {
                        await markWorkflowNotificationRead(n.id);
                        setWorkflowNotifications((prev) =>
                          prev.map((item) =>
                            item.id === n.id
                              ? { ...item, is_read: true, read_at: new Date().toISOString() }
                              : item
                          )
                        );
                      }}
                      className="px-3 py-1 text-[11px] border border-[#A68438]/50 rounded-lg shrink-0 hover:bg-[var(--ws-surface-muted)] cursor-pointer"
                    >
                      Marquer lu
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </WorkspaceSectionCard>
      )}

      {tab === 'security' && <MfaSecurityCard />}

      {tab === 'profile' && (
        <WorkspaceSectionCard title="Profil de direction spirituelle">
          <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <dt className="text-[var(--ws-text-subtle)]">Nom</dt>
              <dd className="font-medium text-[var(--ws-text)] mt-0.5">{profile?.full_name || '—'}</dd>
            </div>
            <div>
              <dt className="text-[var(--ws-text-subtle)]">E-mail</dt>
              <dd className="font-medium text-[var(--ws-text)] mt-0.5">{profile?.email || user.email}</dd>
            </div>
            <div>
              <dt className="text-[var(--ws-text-subtle)]">Statut</dt>
              <dd className="mt-0.5">
                <WorkspaceStatusText tone="success" label={profile?.account_status || 'active'} />
              </dd>
            </div>
          </dl>
        </WorkspaceSectionCard>
      )}
    </WorkspaceShell>
  );
};
