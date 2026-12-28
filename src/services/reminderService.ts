import { supabase } from './supabaseClient';
import { classifySupabaseError } from './platformService';
import type { ConsultationMode } from '../types/domain';

export const REMINDER_TIMEZONE = 'Africa/Libreville';
export const REMINDER_OFFSETS_MINUTES = [1440, 60, 15] as const;
export type ReminderOffsetMinutes = (typeof REMINDER_OFFSETS_MINUTES)[number];

export type ReminderStatus = 'pending' | 'sent' | 'skipped' | 'cancelled' | 'failed';
export type ReminderEmailStatus = 'pending' | 'sent' | 'skipped' | 'failed';
export type ReminderRecipientRole = 'patient' | 'spiritual_responsible';

export interface AppointmentReminderItem {
  id: string;
  appointment_id: string;
  recipient_user_id: string;
  recipient_role: ReminderRecipientRole;
  reminder_offset_minutes: ReminderOffsetMinutes;
  appointment_scheduled_for: string;
  scheduled_for: string;
  consultation_mode: ConsultationMode;
  consultation_type_label: string;
  target_url: string | null;
  status: ReminderStatus;
  channel_in_app_sent_at: string | null;
  channel_email_status: ReminderEmailStatus;
  channel_email_sent_at: string | null;
  notification_id: string | null;
  dedup_key: string;
  attempts: number;
  last_error: string | null;
  sent_at: string | null;
  cancelled_at: string | null;
  cancel_reason: string | null;
  created_at: string;
  updated_at: string;
}

export interface SpiritualAgendaItem {
  appointment_id: string;
  preferred_date: string;
  consultation_mode: ConsultationMode;
  status: string;
  consultation_status: string;
  patient_display_name: string;
  linked_reference_code: string | null;
  video_room_code: string | null;
  reminders_pending_count: number;
  reminders_sent_count: number;
  reminders_cancelled_count: number;
}

export const REMINDER_OFFSET_LABELS: Record<ReminderOffsetMinutes, string> = {
  1440: '24 heures avant',
  60: '1 heure avant',
  15: '15 minutes avant',
};

export const REMINDER_STATUS_META: Record<
  ReminderStatus,
  { label: string; badgeClass: string }
> = {
  pending: {
    label: 'Programmé',
    badgeClass: 'bg-[#A68438]/15 text-[#7A5E1F] dark:text-[#E5C97B] border-[#A68438]/40',
  },
  sent: {
    label: 'Envoyé',
    badgeClass: 'bg-[#1B4332]/15 text-[#1B4332] dark:text-[#86C8A5] border-[#1B4332]/40',
  },
  cancelled: {
    label: 'Annulé',
    badgeClass: 'bg-[#EFECE4] dark:bg-[#222922] text-[#5C4033] dark:text-[#B4ACA0] border-[#DFDAD0] dark:border-[#34463B]',
  },
  skipped: {
    label: 'Ignoré',
    badgeClass: 'bg-[#EFECE4] dark:bg-[#1E241E] text-[#78655A] border-[#DFDAD0] dark:border-[#2C3F33]',
  },
  failed: {
    label: 'Échec',
    badgeClass: 'bg-[#FFF5F5] dark:bg-[#261616] text-[#8B2626] dark:text-[#F5B7B1] border-[#9B2C2C]/35',
  },
};

export function formatGabonDateParts(isoDate: string): {
  dateLabel: string;
  timeLabel: string;
  dayKey: string;
} {
  const dt = new Date(isoDate);
  if (Number.isNaN(dt.getTime())) {
    return { dateLabel: 'Date à confirmer', timeLabel: '--:--', dayKey: '' };
  }
  const dateLabel = new Intl.DateTimeFormat('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: REMINDER_TIMEZONE,
  }).format(dt);
  const timeLabel = new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: REMINDER_TIMEZONE,
  }).format(dt);
  const dayKey = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: REMINDER_TIMEZONE,
  }).format(dt);
  return { dateLabel, timeLabel, dayKey };
}

export function buildReminderDedupKey(
  appointmentId: string,
  role: ReminderRecipientRole,
  offsetMinutes: ReminderOffsetMinutes,
  appointmentScheduledIso: string
): string {
  const epochSeconds = Math.floor(new Date(appointmentScheduledIso).getTime() / 1000);
  return `appt:${appointmentId}:role:${role}:off:${offsetMinutes}:at:${epochSeconds}`;
}

export function isEligibleForReminders(appt: {
  status: string;
  consultation_status?: string | null;
  preferred_date: string | null;
}): boolean {
  if (!appt.preferred_date) return false;
  if (Number.isNaN(new Date(appt.preferred_date).getTime())) return false;
  const eff = appt.consultation_status ?? appt.status;
  if (appt.status !== 'confirmed') return false;
  if (
    eff === 'completed' ||
    eff === 'cancelled' ||
    eff === 'no_show' ||
    eff === 'refused' ||
    eff === 'postponed'
  ) {
    return false;
  }
  return true;
}

export interface PlannedReminderDraft {
  appointment_id: string;
  recipient_user_id: string;
  recipient_role: ReminderRecipientRole;
  reminder_offset_minutes: ReminderOffsetMinutes;
  appointment_scheduled_for: string;
  scheduled_for: string;
  consultation_mode: ConsultationMode;
  consultation_type_label: string;
  target_url: string;
  dedup_key: string;
}

/**
 * Calcule les rappels attendus (24h, 1h, 15min) pour un rendez-vous confirmé,
 * sans aucune information confidentielle (ni motif ni note clinique).
 */
export function computeExpectedReminders(params: {
  appointmentId: string;
  patientId: string;
  responsibleId: string | null;
  status: string;
  consultationStatus?: string | null;
  preferredDate: string | null;
  consultationMode: ConsultationMode;
  nowIso?: string;
}): PlannedReminderDraft[] {
  if (
    !isEligibleForReminders({
      status: params.status,
      consultation_status: params.consultationStatus,
      preferred_date: params.preferredDate,
    })
  ) {
    return [];
  }

  const apptMs = new Date(params.preferredDate!).getTime();
  const nowMs = params.nowIso ? new Date(params.nowIso).getTime() : Date.now();
  if (apptMs <= nowMs) return [];

  const isWebRtc =
    params.consultationMode === 'video' ||
    params.consultationMode === 'audio' ||
    params.consultationMode === 'remote';

  const typeLabel =
    params.consultationMode === 'video'
      ? 'Consultation spirituelle (visioconférence)'
      : params.consultationMode === 'audio'
        ? 'Consultation spirituelle (appel audio)'
        : params.consultationMode === 'whatsapp'
          ? 'Consultation spirituelle (WhatsApp)'
          : params.consultationMode === 'remote'
            ? 'Consultation spirituelle à distance'
            : 'Consultation spirituelle en présentiel';

  const patientUrl = isWebRtc
    ? `/espace-patient?tab=consultations&appointment=${params.appointmentId}`
    : '/espace-patient?tab=rdv';

  const dirUrl = isWebRtc
    ? `/espace-direction-spirituelle?tab=consultations&appointment=${params.appointmentId}`
    : '/espace-direction-spirituelle?tab=agenda';

  const drafts: PlannedReminderDraft[] = [];

  for (const offset of REMINDER_OFFSETS_MINUTES) {
    const triggerMs = apptMs - offset * 60_000;
    if (triggerMs <= nowMs - 2 * 60_000) continue;

    const scheduledFor = new Date(triggerMs).toISOString();
    drafts.push({
      appointment_id: params.appointmentId,
      recipient_user_id: params.patientId,
      recipient_role: 'patient',
      reminder_offset_minutes: offset,
      appointment_scheduled_for: params.preferredDate!,
      scheduled_for: scheduledFor,
      consultation_mode: params.consultationMode,
      consultation_type_label: typeLabel,
      target_url: patientUrl,
      dedup_key: buildReminderDedupKey(
        params.appointmentId,
        'patient',
        offset,
        params.preferredDate!
      ),
    });

    if (params.responsibleId) {
      drafts.push({
        appointment_id: params.appointmentId,
        recipient_user_id: params.responsibleId,
        recipient_role: 'spiritual_responsible',
        reminder_offset_minutes: offset,
        appointment_scheduled_for: params.preferredDate!,
        scheduled_for: scheduledFor,
        consultation_mode: params.consultationMode,
        consultation_type_label: typeLabel,
        target_url: dirUrl,
        dedup_key: buildReminderDedupKey(
          params.appointmentId,
          'spiritual_responsible',
          offset,
          params.preferredDate!
        ),
      });
    }
  }

  return drafts;
}

/**
 * Simule la réconciliation (création / annulation / report) à l'identique du
 * trigger PostgreSQL `sync_reminders_for_appointment` — utilisé pour les tests.
 */
export function reconcileRemindersOnChange(
  existing: Array<Pick<PlannedReminderDraft, 'dedup_key' | 'appointment_scheduled_for' | 'consultation_mode'> & { status: ReminderStatus; cancel_reason: string | null }>,
  nextAppt: Parameters<typeof computeExpectedReminders>[0]
): {
  cancelledKeys: Array<{ dedup_key: string; reason: string }>;
  created: PlannedReminderDraft[];
} {
  const expected = computeExpectedReminders(nextAppt);
  const expectedKeys = new Set(expected.map((e) => e.dedup_key));
  const existingKeys = new Set(existing.map((e) => e.dedup_key));

  const cancelledKeys: Array<{ dedup_key: string; reason: string }> = [];
  for (const item of existing) {
    if (item.status !== 'pending') continue;
    if (!isEligibleForReminders({
      status: nextAppt.status,
      consultation_status: nextAppt.consultationStatus,
      preferred_date: nextAppt.preferredDate,
    })) {
      const reason = nextAppt.consultationStatus ?? nextAppt.status;
      cancelledKeys.push({ dedup_key: item.dedup_key, reason });
    } else if (
      item.appointment_scheduled_for !== nextAppt.preferredDate ||
      item.consultation_mode !== nextAppt.consultationMode
    ) {
      cancelledKeys.push({ dedup_key: item.dedup_key, reason: 'rescheduled' });
    } else if (!expectedKeys.has(item.dedup_key)) {
      cancelledKeys.push({ dedup_key: item.dedup_key, reason: 'past_appointment' });
    }
  }

  const created = expected.filter((draft) => !existingKeys.has(draft.dedup_key));
  return { cancelledKeys, created };
}

export function formatReminderReasonLabel(reason: string | null): string {
  switch (reason) {
    case 'rescheduled':
      return 'Reprogrammé (nouvelle date)';
    case 'cancelled':
      return 'Rendez-vous annulé';
    case 'refused':
      return 'Rendez-vous refusé';
    case 'completed':
      return 'Consultation terminée';
    case 'no_show':
      return 'Consultation non honorée';
    case 'postponed':
      return 'Rendez-vous reporté';
    case 'past_appointment':
      return 'Échéance dépassée';
    default:
      return reason || 'Annulé';
  }
}

// -----------------------------------------------------------------------------
// WRAPPERS SUPABASE
// -----------------------------------------------------------------------------
export async function fetchMyAppointmentReminders(): Promise<{
  items: AppointmentReminderItem[];
  migrationPending: boolean;
  error: string | null;
}> {
  if (!supabase) {
    return { items: [], migrationPending: false, error: 'Client Supabase non configuré.' };
  }
  const { data, error } = await supabase.rpc('list_my_appointment_reminders');
  if (error) {
    const kind = classifySupabaseError(error);
    if (kind === 'missing_table' || kind === 'schema_mismatch') {
      return { items: [], migrationPending: true, error: null };
    }
    return { items: [], migrationPending: false, error: error.message };
  }
  return {
    items: (data ?? []) as AppointmentReminderItem[],
    migrationPending: false,
    error: null,
  };
}

export async function fetchSpiritualAgenda(
  fromIso: string,
  toIso: string
): Promise<{
  items: SpiritualAgendaItem[];
  migrationPending: boolean;
  error: string | null;
}> {
  if (!supabase) {
    return { items: [], migrationPending: false, error: 'Client Supabase non configuré.' };
  }
  const { data, error } = await supabase.rpc('get_spiritual_agenda', {
    _from_date: fromIso,
    _to_date: toIso,
  });
  if (error) {
    const kind = classifySupabaseError(error);
    if (kind === 'missing_table' || kind === 'schema_mismatch') {
      return { items: [], migrationPending: true, error: null };
    }
    return { items: [], migrationPending: false, error: error.message };
  }
  return {
    items: (data ?? []) as SpiritualAgendaItem[],
    migrationPending: false,
    error: null,
  };
}

export async function triggerDueRemindersDispatch(): Promise<{
  ok: boolean;
  message: string;
}> {
  if (!supabase) {
    return { ok: false, message: 'Client Supabase non configuré.' };
  }
  const { data, error } = await supabase.functions.invoke('send-appointment-reminders', {
    method: 'POST',
  });
  if (error) {
    return {
      ok: false,
      message:
        'La fonction Edge send-appointment-reminders n’est pas encore déployée dans Supabase (voir supabase/REMINDERS_CRONJOB_SETUP.md pour activer le déclenchement via cron-job.org).',
    };
  }
  const payload = data as {
    inAppDispatched?: number;
    emailsSent?: number;
    emailConfigured?: boolean;
  } | null;
  const inApp = payload?.inAppDispatched ?? 0;
  const emails = payload?.emailsSent ?? 0;
  const emailInfo = payload?.emailConfigured
    ? `${emails} e-mail(s) envoyé(s)`
    : 'e-mail non configuré (notifications internes actives)';
  return {
    ok: true,
    message: `Vérification effectuée : ${inApp} rappel(s) interne(s) envoyé(s), ${emailInfo}.`,
  };
}
