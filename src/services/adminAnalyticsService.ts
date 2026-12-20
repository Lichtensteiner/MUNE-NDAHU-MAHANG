import { supabase } from './supabaseClient';
import { MEDIA_CATEGORY_LABELS } from './mediaStorageService';
import type {
  AdminActivityLog,
  AdminMemberSummary,
  AdminTask,
  AppNotification,
  MediaCategory,
  MediaItem,
  SiteContentItem,
  SupportRequest,
  TempleEvent,
} from '../types/domain';

export type AnalyticsRangeKey = '7d' | '30d' | '90d' | '12m' | 'custom';

export interface DateRangeBounds {
  start: Date;
  end: Date;
  label: string;
}

export interface TimeSeriesPoint {
  key: string;
  label: string;
  value: number;
  secondary?: number;
}

export interface BreakdownSlice {
  key: string;
  label: string;
  value: number;
  color: string;
}

export interface RecentActivityEntry {
  id: string;
  kind: 'member' | 'event' | 'content' | 'media' | 'support' | 'admin';
  title: string;
  subtitle: string;
  timestamp: string;
}

export interface RawAppointmentMeta {
  id: string;
  status: string;
  consultation_mode: string;
  created_at: string;
}

export interface RawEventRegistrationMeta {
  id: string;
  event_id: string;
  status: string;
  created_at: string;
}

export interface AdminAnalyticsBundle {
  appointments: RawAppointmentMeta[];
  eventRegistrations: RawEventRegistrationMeta[];
  notifications: AppNotification[];
  auditLogs: AdminActivityLog[];
  supportRequests: SupportRequest[];
  tasks: AdminTask[];
  appointmentsAccessible: boolean;
  extendedReady: boolean;
}

export function resolveDateRange(
  range: AnalyticsRangeKey,
  customStart?: string,
  customEnd?: string,
  now = new Date()
): DateRangeBounds {
  const end = new Date(now);
  end.setHours(23, 59, 59, 999);

  if (range === 'custom' && customStart && customEnd) {
    const s = new Date(`${customStart}T00:00:00`);
    const e = new Date(`${customEnd}T23:59:59.999`);
    if (!Number.isNaN(s.getTime()) && !Number.isNaN(e.getTime()) && s <= e) {
      return { start: s, end: e, label: `${customStart} → ${customEnd}` };
    }
  }

  const start = new Date(now);
  if (range === '7d') {
    start.setDate(start.getDate() - 6);
    start.setHours(0, 0, 0, 0);
    return { start, end, label: '7 derniers jours' };
  }
  if (range === '30d') {
    start.setDate(start.getDate() - 29);
    start.setHours(0, 0, 0, 0);
    return { start, end, label: '30 derniers jours' };
  }
  if (range === '90d') {
    start.setDate(start.getDate() - 89);
    start.setHours(0, 0, 0, 0);
    return { start, end, label: '90 derniers jours' };
  }

  start.setMonth(start.getMonth() - 11);
  start.setDate(1);
  start.setHours(0, 0, 0, 0);
  return { start, end, label: '12 derniers mois' };
}

export function isWithinRange(isoDate: string | null | undefined, bounds: DateRangeBounds): boolean {
  if (!isoDate) return false;
  const ts = new Date(isoDate).getTime();
  if (Number.isNaN(ts)) return false;
  return ts >= bounds.start.getTime() && ts <= bounds.end.getTime();
}

export function buildTimeSeriesFromDates(
  dates: string[],
  bounds: DateRangeBounds,
  secondaryDates?: string[]
): TimeSeriesPoint[] {
  const spanDays = Math.max(
    1,
    Math.ceil((bounds.end.getTime() - bounds.start.getTime()) / (24 * 60 * 60 * 1000))
  );
  const useMonths = spanDays > 95;
  const buckets = new Map<string, { label: string; value: number; secondary: number }>();

  const monthFmt = new Intl.DateTimeFormat('fr-FR', { month: 'short', year: '2-digit' });
  const dayFmt = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit' });

  const cursor = new Date(bounds.start);
  if (useMonths) {
    cursor.setDate(1);
    while (cursor <= bounds.end) {
      const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`;
      buckets.set(key, { label: monthFmt.format(cursor), value: 0, secondary: 0 });
      cursor.setMonth(cursor.getMonth() + 1);
    }
  } else {
    const stepDays = spanDays <= 14 ? 1 : spanDays <= 35 ? 2 : 7;
    while (cursor <= bounds.end) {
      const key = cursor.toISOString().slice(0, 10);
      buckets.set(key, { label: dayFmt.format(cursor), value: 0, secondary: 0 });
      cursor.setDate(cursor.getDate() + stepDays);
    }
  }

  const bucketKeys = Array.from(buckets.keys()).sort();
  if (bucketKeys.length === 0) return [];

  const increment = (iso: string, field: 'value' | 'secondary') => {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime()) || d < bounds.start || d > bounds.end) return;
    const rawKey = useMonths
      ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      : d.toISOString().slice(0, 10);

    let chosenKey = bucketKeys[0];
    for (const k of bucketKeys) {
      if (k <= rawKey) chosenKey = k;
      else break;
    }
    const entry = buckets.get(chosenKey);
    if (entry) entry[field] += 1;
  };

  for (const iso of dates) increment(iso, 'value');
  if (secondaryDates) {
    for (const iso of secondaryDates) increment(iso, 'secondary');
  }

  return bucketKeys.map((key) => {
    const item = buckets.get(key)!;
    return {
      key,
      label: item.label,
      value: item.value,
      secondary: secondaryDates ? item.secondary : undefined,
    };
  });
}

const CHART_PALETTE = [
  '#1B4332',
  '#A68438',
  '#5C4033',
  '#2D6A4F',
  '#C4A152',
  '#78655A',
  '#40916C',
];

export function buildMediaCategoryBreakdown(media: MediaItem[]): BreakdownSlice[] {
  const counts = new Map<string, number>();
  for (const item of media) {
    const cat = (item.category ?? 'galerie_photo') as MediaCategory;
    counts.set(cat, (counts.get(cat) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .map(([key, value], idx) => ({
      key,
      label: MEDIA_CATEGORY_LABELS[key as MediaCategory] ?? key,
      value,
      color: CHART_PALETTE[idx % CHART_PALETTE.length],
    }));
}

export function buildRecentActivities(params: {
  members: AdminMemberSummary[];
  events: TempleEvent[];
  contents: SiteContentItem[];
  media: MediaItem[];
  supportRequests: SupportRequest[];
  auditLogs: AdminActivityLog[];
}): RecentActivityEntry[] {
  const entries: RecentActivityEntry[] = [];

  for (const m of params.members.slice(0, 6)) {
    entries.push({
      id: `mem-${m.profile.id}`,
      kind: 'member',
      title: `Inscription : ${m.profile.full_name || m.profile.email || 'Nouveau membre'}`,
      subtitle: `Rôles : ${m.roles.join(', ')}`,
      timestamp: m.profile.created_at,
    });
  }
  for (const ev of [...params.events]
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, 5)) {
    entries.push({
      id: `ev-${ev.id}`,
      kind: 'event',
      title: `Événement : ${ev.title}`,
      subtitle: `Statut : ${ev.status}`,
      timestamp: ev.created_at,
    });
  }
  for (const c of [...params.contents]
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, 5)) {
    entries.push({
      id: `cnt-${c.id}`,
      kind: 'content',
      title: `Publication : ${c.title}`,
      subtitle: `Catégorie : ${c.category} · ${c.status}`,
      timestamp: c.created_at,
    });
  }
  for (const m of [...params.media]
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, 5)) {
    entries.push({
      id: `med-${m.id}`,
      kind: 'media',
      title: `Média ajouté : ${m.title}`,
      subtitle: `Type : ${m.media_type} · ${m.status}`,
      timestamp: m.created_at,
    });
  }
  for (const req of params.supportRequests.slice(0, 5)) {
    entries.push({
      id: `sup-${req.id}`,
      kind: 'support',
      title: `Demande reçue : ${req.subject}`,
      subtitle: `${req.sender_name} · ${req.category} (${req.status})`,
      timestamp: req.created_at,
    });
  }
  for (const log of params.auditLogs.slice(0, 8)) {
    entries.push({
      id: `log-${log.id}`,
      kind: 'admin',
      title: log.summary,
      subtitle: log.action_type,
      timestamp: log.created_at,
    });
  }

  return entries
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, 18);
}

/**
 * Charge uniquement les métadonnées non confidentielles nécessaires aux graphiques et indicateurs.
 * Ne lit JAMAIS patient_records, patient_documents ni private_messages.
 */
export async function fetchAdminAnalyticsBundle(): Promise<AdminAnalyticsBundle> {
  if (!supabase) {
    return {
      appointments: [],
      eventRegistrations: [],
      notifications: [],
      auditLogs: [],
      supportRequests: [],
      tasks: [],
      appointmentsAccessible: false,
      extendedReady: false,
    };
  }

  const [apptRes, regRes, notifRes, auditRes, supRes, taskRes] = await Promise.all([
    supabase
      .from('appointments')
      .select('id, status, consultation_mode, created_at')
      .order('created_at', { ascending: false })
      .limit(500),
    supabase
      .from('event_registrations')
      .select('id, event_id, status, created_at')
      .order('created_at', { ascending: false })
      .limit(500),
    supabase
      .from('notifications')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50),
    supabase
      .from('admin_activity_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(50),
    supabase
      .from('support_requests')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100),
    supabase
      .from('admin_tasks')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(100),
  ]);

  const extendedReady = !supRes.error && !taskRes.error && !auditRes.error;
  return {
    appointments: (!apptRes.error ? apptRes.data ?? [] : []) as RawAppointmentMeta[],
    eventRegistrations: (!regRes.error ? regRes.data ?? [] : []) as RawEventRegistrationMeta[],
    notifications: (!notifRes.error ? notifRes.data ?? [] : []) as AppNotification[],
    auditLogs: (!auditRes.error ? auditRes.data ?? [] : []) as AdminActivityLog[],
    supportRequests: (!supRes.error ? supRes.data ?? [] : []) as SupportRequest[],
    tasks: (!taskRes.error ? taskRes.data ?? [] : []) as AdminTask[],
    appointmentsAccessible: !apptRes.error,
    extendedReady,
  };
}
