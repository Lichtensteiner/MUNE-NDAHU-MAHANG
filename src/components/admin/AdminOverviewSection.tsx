import React, { useMemo, useState } from 'react';
import {
  Activity,
  Bell,
  Calendar,
  CalendarCheck,
  CheckSquare,
  Clock,
  FileText,
  Image as ImageIcon,
  Inbox,
  LifeBuoy,
  ShieldCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import {
  buildMediaCategoryBreakdown,
  buildRecentActivities,
  buildTimeSeriesFromDates,
  isWithinRange,
  resolveDateRange,
  type AdminAnalyticsBundle,
  type AnalyticsRangeKey,
} from '../../services/adminAnalyticsService';
import type { AdminWorkspaceData } from '../../services/adminService';
import { formatGabonDateTime } from '../../utils/formatters';
import { AreaTrendChart, DonutBreakdownChart, GroupedBarChart } from './AdminCharts';

interface AdminOverviewSectionProps {
  workspace: AdminWorkspaceData;
  analytics: AdminAnalyticsBundle;
  onNavigate: (section: string) => void;
}

const RANGE_OPTIONS: { id: AnalyticsRangeKey; label: string }[] = [
  { id: '7d', label: '7 derniers jours' },
  { id: '30d', label: '30 derniers jours' },
  { id: '90d', label: '90 derniers jours' },
  { id: '12m', label: '12 derniers mois' },
  { id: 'custom', label: 'Période personnalisée' },
];

export const AdminOverviewSection: React.FC<AdminOverviewSectionProps> = ({
  workspace,
  analytics,
  onNavigate,
}) => {
  const [range, setRange] = useState<AnalyticsRangeKey>('30d');
  const [customStart, setCustomStart] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().slice(0, 10);
  });
  const [customEnd, setCustomEnd] = useState(() => new Date().toISOString().slice(0, 10));

  const bounds = useMemo(
    () => resolveDateRange(range, customStart, customEnd),
    [range, customStart, customEnd]
  );

  // Indicateurs 100 % réels issus des données Supabase
  const kpis = useMemo(() => {
    const now = Date.now();
    const membersTotal = workspace.members.length;
    const newMembers = workspace.members.filter((m) =>
      isWithinRange(m.profile.created_at, bounds)
    ).length;
    const patientsCount = workspace.members.filter((m) => m.roles.includes('patient')).length;
    const appointmentsTotal = analytics.appointments.length;
    const appointmentsPending = analytics.appointments.filter((a) => a.status === 'pending').length;
    const eventsUpcoming = workspace.events.filter(
      (e) => e.status === 'published' && new Date(e.event_date).getTime() >= now
    ).length;
    const eventsCompleted = workspace.events.filter(
      (e) => e.status === 'published' && new Date(e.event_date).getTime() < now
    ).length;
    const publicationsCount = workspace.contents.length;
    const mediaCount = workspace.media.length;
    const contactPending = analytics.supportRequests.filter(
      (r) => r.category === 'contact' && (r.status === 'open' || r.status === 'in_progress')
    ).length;
    const assistanceCount = analytics.supportRequests.filter(
      (r) => r.category === 'assistance' || r.category === 'patient_access'
    ).length;
    const unreadNotifications = analytics.notifications.filter((n) => !n.read_at).length;
    const activeTasks = analytics.tasks.filter((t) => t.status !== 'done').length;

    return [
      { id: 'members', label: 'Membres totaux', value: membersTotal, icon: <Users className="w-4 h-4" />, target: 'members' },
      { id: 'new_members', label: 'Nouveaux membres', value: newMembers, sub: bounds.label, icon: <UserPlus className="w-4 h-4" />, target: 'members' },
      { id: 'patients', label: 'Patients enregistrés', value: patientsCount, sub: 'Comptage seul', icon: <ShieldCheck className="w-4 h-4" />, target: 'patients' },
      { id: 'appt_total', label: 'Rendez-vous', value: analytics.appointmentsAccessible ? appointmentsTotal : '—', sub: analytics.appointmentsAccessible ? 'Total enregistré' : 'Accès restreint', icon: <CalendarCheck className="w-4 h-4" />, target: 'appointments' },
      { id: 'appt_pending', label: 'RDV en attente', value: analytics.appointmentsAccessible ? appointmentsPending : '—', icon: <Clock className="w-4 h-4" />, target: 'appointments' },
      { id: 'events_up', label: 'Événements à venir', value: eventsUpcoming, icon: <Calendar className="w-4 h-4" />, target: 'events' },
      { id: 'events_done', label: 'Événements terminés', value: eventsCompleted, icon: <Calendar className="w-4 h-4" />, target: 'events' },
      { id: 'publications', label: 'Publications & textes', value: publicationsCount, icon: <FileText className="w-4 h-4" />, target: 'contents' },
      { id: 'media', label: 'Médias enregistrés', value: mediaCount, icon: <ImageIcon className="w-4 h-4" />, target: 'media' },
      { id: 'contact_open', label: 'Contacts non traités', value: contactPending, icon: <Inbox className="w-4 h-4" />, target: 'support' },
      { id: 'assistance', label: 'Demandes d’assistance', value: assistanceCount, icon: <LifeBuoy className="w-4 h-4" />, target: 'support' },
      { id: 'notif_unread', label: 'Notifications non lues', value: unreadNotifications, icon: <Bell className="w-4 h-4" />, target: 'notifications' },
      { id: 'tasks_open', label: 'Tâches en cours', value: activeTasks, icon: <CheckSquare className="w-4 h-4" />, target: 'tasks' },
    ];
  }, [analytics, bounds, workspace]);

  // Séries temporelles réelles
  const memberSeries = useMemo(
    () => buildTimeSeriesFromDates(workspace.members.map((m) => m.profile.created_at), bounds),
    [bounds, workspace.members]
  );

  const monthlyActivitySeries = useMemo(() => {
    const activityDates = [
      ...workspace.members.map((m) => m.profile.created_at),
      ...workspace.contents.map((c) => c.created_at),
      ...workspace.events.map((e) => e.created_at),
      ...workspace.media.map((m) => m.created_at),
      ...analytics.supportRequests.map((s) => s.created_at),
    ];
    return buildTimeSeriesFromDates(
      activityDates,
      bounds,
      analytics.auditLogs.map((l) => l.created_at)
    );
  }, [analytics.auditLogs, analytics.supportRequests, bounds, workspace]);

  const appointmentsSeries = useMemo(
    () =>
      buildTimeSeriesFromDates(
        analytics.appointments.map((a) => a.created_at),
        bounds
      ),
    [analytics.appointments, bounds]
  );

  const eventsParticipationSeries = useMemo(
    () =>
      buildTimeSeriesFromDates(
        workspace.events.map((e) => e.created_at),
        bounds,
        analytics.eventRegistrations.map((r) => r.created_at)
      ),
    [analytics.eventRegistrations, bounds, workspace.events]
  );

  const publicationsSeries = useMemo(
    () =>
      buildTimeSeriesFromDates(
        workspace.contents.map((c) => c.created_at),
        bounds
      ),
    [bounds, workspace.contents]
  );

  const mediaBreakdown = useMemo(
    () => buildMediaCategoryBreakdown(workspace.media),
    [workspace.media]
  );

  const recentActivities = useMemo(
    () =>
      buildRecentActivities({
        members: workspace.members,
        events: workspace.events,
        contents: workspace.contents,
        media: workspace.media,
        supportRequests: analytics.supportRequests,
        auditLogs: analytics.auditLogs,
      }),
    [analytics.auditLogs, analytics.supportRequests, workspace]
  );

  return (
    <div className="space-y-6">
      {/* Filtres de période */}
      <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
        <div className="space-y-0.5">
          <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
            Indicateurs et analyses réelles Supabase
          </p>
          <p className="text-[11px] text-[#78655A] dark:text-[#A8A093]">
            Aucune donnée fictive · Les dossiers cliniques confidentiels restent isolés.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setRange(opt.id)}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap ${
                range === opt.id
                  ? 'bg-[#1B4332] text-[#F8F6F0]'
                  : 'bg-[#F8F6F0] dark:bg-[#101410] border border-[#DFDAD0] dark:border-[#2C3F33] text-[#5C4033] dark:text-[#D5CFC2] hover:border-[#A68438]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {range === 'custom' && (
        <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-4 flex flex-wrap items-end gap-3 text-xs">
          <div>
            <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
              Date de début
            </label>
            <input
              type="date"
              value={customStart}
              onChange={(e) => setCustomStart(e.target.value)}
              className="px-3 py-1.5 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
            />
          </div>
          <div>
            <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
              Date de fin
            </label>
            <input
              type="date"
              value={customEnd}
              onChange={(e) => setCustomEnd(e.target.value)}
              className="px-3 py-1.5 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
            />
          </div>
        </div>
      )}

      {/* 13 Cartes statistiques dynamiques */}
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3.5">
        {kpis.map((card) => (
          <button
            key={card.id}
            type="button"
            onClick={() => onNavigate(card.target)}
            className="text-left bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] hover:border-[#A68438] rounded-xl p-4 space-y-2 transition-colors cursor-pointer"
          >
            <div className="flex items-center justify-between gap-2 text-[#A68438]">
              {card.icon}
              {card.sub && (
                <span className="text-[10px] text-[#78655A] dark:text-[#A8A093] truncate">
                  {card.sub}
                </span>
              )}
            </div>
            <p className="text-2xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] tabular-nums">
              {card.value}
            </p>
            <p className="text-[11px] font-medium text-[#5C4033] dark:text-[#C9C2B2] leading-snug">
              {card.label}
            </p>
          </button>
        ))}
      </div>

      {/* 6 Graphiques interactifs */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <AreaTrendChart
          title="Évolution des inscriptions des membres"
          subtitle={`Période : ${bounds.label}`}
          data={memberSeries}
          primaryLabel="Inscriptions"
          primaryColor="#1B4332"
        />
        <AreaTrendChart
          title="Activité globale de la plateforme"
          subtitle="Créations vs opérations administratives enregistrées"
          data={monthlyActivitySeries}
          primaryLabel="Nouveaux éléments"
          secondaryLabel="Actions admin"
          primaryColor="#1B4332"
          secondaryColor="#A68438"
        />
        <AreaTrendChart
          title="Évolution des rendez-vous"
          subtitle={
            analytics.appointmentsAccessible
              ? 'Comptage agrégé sans données cliniques'
              : 'Réservé au rôle Responsable spirituel (RLS)'
          }
          data={appointmentsSeries}
          primaryLabel="Demandes de RDV"
          primaryColor="#5C4033"
          emptyText={
            analytics.appointmentsAccessible
              ? 'Aucun rendez-vous sur cette période.'
              : 'L’accès détaillé aux rendez-vous exige une autorisation explicite d’accompagnement.'
          }
        />
        <GroupedBarChart
          title="Événements & participation"
          subtitle="Comparaison des créations d’événements et des inscriptions"
          data={eventsParticipationSeries}
          primaryLabel="Événements"
          secondaryLabel="Inscriptions"
          barColor="#1B4332"
          secondaryColor="#A68438"
        />
        <GroupedBarChart
          title="Publications récentes"
          subtitle="Actualités, annonces, publications et sections publiées"
          data={publicationsSeries}
          primaryLabel="Publications"
          barColor="#5C4033"
        />
        <DonutBreakdownChart
          title="Répartition des médias par catégorie"
          subtitle="Catégories institutionnelles enregistrées dans media_items"
          data={mediaBreakdown}
        />
      </div>

      {/* Activité récente */}
      <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-lg font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#A68438]" />
            Activité récente (hors données confidentielles patients)
          </h3>
          <button
            type="button"
            onClick={() => onNavigate('audit')}
            className="text-xs font-medium text-[#1B4332] dark:text-[#A68438] hover:underline cursor-pointer"
          >
            Voir tout le journal →
          </button>
        </div>

        {recentActivities.length === 0 ? (
          <p className="text-xs text-[#78655A] dark:text-[#A8A093] py-6 text-center">
            Aucune activité récente enregistrée.
          </p>
        ) : (
          <ul className="divide-y divide-[#EFECE4] dark:divide-[#2C3F33] text-xs">
            {recentActivities.map((entry) => (
              <li
                key={entry.id}
                className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5"
              >
                <div className="min-w-0">
                  <p className="font-medium text-[#111411] dark:text-[#F8F6F0] truncate">
                    {entry.title}
                  </p>
                  <p className="text-[11px] text-[#78655A] dark:text-[#A8A093] truncate">
                    {entry.subtitle}
                  </p>
                </div>
                <span className="text-[11px] font-mono tabular-nums text-[#78655A] dark:text-[#A8A093] shrink-0">
                  {formatGabonDateTime(entry.timestamp)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
};
