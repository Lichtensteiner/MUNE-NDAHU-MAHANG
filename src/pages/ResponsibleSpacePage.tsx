import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  CalendarCheck,
  CalendarDays,
  HeartHandshake,
  LayoutDashboard,
  Lock,
  MessageCircle,
  ShieldCheck,
  Sparkles,
  User,
  Users,
  Video,
} from 'lucide-react';
import { MfaSecurityCard } from '../components/MfaSecurityCard';
import { MessagingWorkspace } from '../components/messaging/MessagingWorkspace';
import { DirectionGovernancePanel } from '../components/rbac/DirectionGovernancePanel';
import { SpaceSwitcher } from '../components/rbac/SpaceSwitcher';
import { SpiritualAccompanimentPanel } from '../components/spiritual/SpiritualAccompanimentPanel';
import { SpiritualAgendaRemindersPanel } from '../components/spiritual/SpiritualAgendaRemindersPanel';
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
  const [workflowNotifications, setWorkflowNotifications] = useState<WorkflowUserNotification[]>([]);
  const [members, setMembers] = useState<AdminMemberSummary[]>([]);
  const [stats, setStats] = useState({
    accounts: 0,
    contents: 0,
    pendingContents: 0,
    events: 0,
  });
  const [unreadChat, setUnreadChat] = useState(0);
  const [migrationPending, setMigrationPending] = useState(false);

  const loadAll = useCallback(async () => {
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
  }, [user]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  if (!user) return null;

  const unreadNotifCount = workflowNotifications.filter((n) => !n.is_read).length;

  const navItems: Array<{ id: SpiritualTab; label: string; icon: React.ReactNode; badge?: number }> = [
    { id: 'dashboard', label: 'Tableau de bord', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'agenda', label: 'Agenda et rappels', icon: <CalendarDays className="w-4 h-4" /> },
    { id: 'accompagnement', label: 'Accompagnement & suivi', icon: <HeartHandshake className="w-4 h-4" /> },
    { id: 'consultations', label: 'Consultations en ligne', icon: <Video className="w-4 h-4" /> },
    { id: 'governance', label: 'Utilisateurs, rôles & audit', icon: <Users className="w-4 h-4" /> },
    { id: 'messages', label: 'Messages', icon: <MessageCircle className="w-4 h-4" />, badge: unreadChat },
    { id: 'notifications', label: 'Notifications', icon: <Bell className="w-4 h-4" />, badge: unreadNotifCount },
    { id: 'security', label: 'Sécurité & MFA', icon: <ShieldCheck className="w-4 h-4" /> },
    { id: 'profile', label: 'Mon profil', icon: <User className="w-4 h-4" /> },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-8 py-6 sm:py-10 space-y-6">
      <section className="bg-[#111411] text-[#F8F6F0] border border-[#A68438]/45 rounded-2xl p-5 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-[11px] uppercase tracking-[0.2em] text-[#A68438] flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5" />
            Direction Spirituelle · MUNE NDAHU MAHANG (C.I.T.R.A.B.)
          </p>
          <h1 className="text-2xl sm:text-3xl font-serif font-semibold">
            Gouvernance spirituelle &amp; administration générale
          </h1>
          <p className="text-xs text-[#F8F6F0]/75">
            {profile?.full_name || profile?.email} · Autorité administrative identique à
            l’Administrateur (égalité complète).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <SpaceSwitcher variant="dark" />
          <Link
            to="/administration"
            className="px-3.5 py-2 text-xs font-medium bg-[#1B4332] border border-[#A68438]/55 rounded-lg hover:bg-[#143326]"
          >
            Ouvrir la console d’administration
          </Link>
        </div>
      </section>

      {migrationPending && (
        <div className="p-4 bg-[#EFECE4] dark:bg-[#161B16] border border-[#A68438]/50 rounded-xl flex items-start gap-3 text-xs text-[#5C4033] dark:text-[#C9C2B2]">
          <AlertTriangle className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
          <p>
            Certaines fonctions de gouvernance attendent l’exécution manuelle de la migration{' '}
            <span className="font-mono">202612270001_rbac_five_roles_and_audit.sql</span>.
          </p>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <aside className="lg:col-span-3 space-y-1.5">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                tab === item.id
                  ? 'bg-[#1B4332] text-[#F8F6F0] border border-[#A68438]/50'
                  : 'bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] text-[#111411] dark:text-[#F8F6F0] hover:border-[#A68438]/50'
              }`}
            >
              <span className="inline-flex items-center gap-2.5">
                {item.icon}
                {item.label}
              </span>
              {item.badge ? (
                <span className="px-1.5 py-0.5 rounded-full bg-[#A68438] text-[#111411] text-[10px] font-bold">
                  {item.badge}
                </span>
              ) : null}
            </button>
          ))}
        </aside>

        <main className="lg:col-span-9 space-y-5 text-xs">
          {tab === 'dashboard' && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: 'Comptes enregistrés', value: stats.accounts },
                  { label: 'Publications totales', value: stats.contents },
                  { label: 'À valider', value: stats.pendingContents },
                  { label: 'Événements', value: stats.events },
                ].map((kpi) => (
                  <div
                    key={kpi.label}
                    className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-4"
                  >
                    <p className="text-[11px] text-[#78655A] dark:text-[#C9C2B2]">{kpi.label}</p>
                    <p className="text-2xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] mt-1 tabular-nums">
                      {kpi.value}
                    </p>
                  </div>
                ))}
              </div>

              <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#A68438]/45 rounded-2xl p-5 flex items-start gap-3">
                <Lock className="w-5 h-5 text-[#A68438] shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <h2 className="text-base font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                    Confidentialité renforcée des patients et des conversations privées
                  </h2>
                  <p className="text-[#5C4033] dark:text-[#C9C2B2] leading-relaxed">
                    Conformément aux règles institutionnelles, ni le rôle{' '}
                    <strong>Responsable spirituel</strong> ni le rôle <strong>Administrateur</strong>{' '}
                    ne disposent d’un accès automatique général aux dossiers patients, documents
                    personnels ou conversations privées. Toute consultation nécessite une
                    autorisation explicite d’accompagnement ou une demande exceptionnelle justifiée
                    et journalisée dans <span className="font-mono">audit_logs</span>.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => setTab('governance')}
                  className="text-left p-5 rounded-2xl bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] hover:border-[#A68438] space-y-1.5 cursor-pointer"
                >
                  <CalendarCheck className="w-5 h-5 text-[#1B4332] dark:text-[#A68438]" />
                  <p className="font-serif text-lg font-semibold">Comptes, 5 rôles &amp; audit</p>
                  <p className="text-[#78655A] dark:text-[#C9C2B2]">
                    Attribuer des rôles cumulables, consulter l’audit et gérer les demandes protégées.
                  </p>
                </button>
                <Link
                  to="/administration"
                  className="text-left p-5 rounded-2xl bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] hover:border-[#A68438] space-y-1.5"
                >
                  <ShieldCheck className="w-5 h-5 text-[#1B4332] dark:text-[#A68438]" />
                  <p className="font-serif text-lg font-semibold">Paramètres, CMS &amp; supervision</p>
                  <p className="text-[#78655A] dark:text-[#C9C2B2]">
                    Accès complet identique à l’Administrateur sur tous les modules de gestion.
                  </p>
                </Link>
              </div>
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

          {tab === 'governance' && (
            <DirectionGovernancePanel members={members} onRefreshMembers={loadAll} />
          )}

          {tab === 'messages' && <MessagingWorkspace />}

          {tab === 'notifications' && (
            <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-2xl p-5 space-y-3">
              <h2 className="text-lg font-serif font-semibold">Notifications de direction</h2>
              {stats.pendingContents > 0 && (
                <p className="text-[#1B4332] dark:text-[#A68438]">
                  {stats.pendingContents} publication(s) en attente de validation.
                </p>
              )}
              {workflowNotifications.length === 0 ? (
                <p className="text-[#78655A]">Aucune notification récente.</p>
              ) : (
                <div className="divide-y divide-[#EFECE4] dark:divide-[#253B2F]">
                  {workflowNotifications.map((n) => (
                    <div
                      key={n.id}
                      className={`py-2.5 flex items-start justify-between gap-3 ${
                        n.is_read ? 'opacity-70' : ''
                      }`}
                    >
                      <div>
                        <p className="font-medium text-[#111411] dark:text-[#F8F6F0]">{n.title}</p>
                        <p className="text-[#5C4033] dark:text-[#C9C2B2]">{n.body}</p>
                        <p className="text-[11px] text-[#78655A] tabular-nums mt-0.5">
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
                          className="px-2.5 py-1 text-[11px] border border-[#A68438]/45 rounded-md shrink-0 cursor-pointer"
                        >
                          Lu
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'security' && <MfaSecurityCard />}

          {tab === 'profile' && (
            <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-2xl p-5 space-y-2">
              <h2 className="text-lg font-serif font-semibold">Profil de direction spirituelle</h2>
              <p><strong>Nom :</strong> {profile?.full_name || '—'}</p>
              <p><strong>E-mail :</strong> {profile?.email || user.email}</p>
              <p><strong>Statut :</strong> {profile?.account_status || 'active'}</p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
};
