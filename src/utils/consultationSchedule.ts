import type {
  AppointmentItem,
  ConsultationCategory,
  ConsultationMode,
  NimaAvailabilitySettings,
  NimaBlockedPeriod,
  PatientAccompanimentRequest,
  PatientRequestStatus,
  PreferredContactMode,
} from '../types/domain';

export const CONSULTATION_TIMEZONE = 'Africa/Libreville';

export const DEFAULT_CONSULTATION_CATEGORIES: ConsultationCategory[] = [
  {
    id: 'default-consultation-spirituelle',
    slug: 'consultation_spirituelle',
    label: 'Consultation spirituelle',
    description:
      'Entretien d’écoute, de discernement et de guidance dans le respect des traditions du temple.',
    default_duration_minutes: 45,
    supports_video: true,
    supports_audio: true,
    supports_whatsapp: true,
    is_active: true,
    display_order: 10,
  },
  {
    id: 'default-consultation-divinatoire',
    slug: 'consultation_divinatoire',
    label: 'Consultation divinatoire traditionnelle',
    description:
      'Consultation traditionnelle proposée uniquement lorsqu’elle est adaptée au format à distance.',
    default_duration_minutes: 60,
    supports_video: true,
    supports_audio: false,
    supports_whatsapp: true,
    is_active: true,
    display_order: 20,
  },
  {
    id: 'default-orientation-spirituelle',
    slug: 'orientation_spirituelle',
    label: 'Orientation spirituelle',
    description:
      'Aide à la clarification de votre démarche personnelle et des étapes de votre parcours.',
    default_duration_minutes: 45,
    supports_video: true,
    supports_audio: true,
    supports_whatsapp: true,
    is_active: true,
    display_order: 30,
  },
  {
    id: 'default-interpretation-reves',
    slug: 'interpretation_reves',
    label: 'Interprétation traditionnelle des rêves',
    description: 'Lecture symbolique et traditionnelle de vos songes dans la discrétion.',
    default_duration_minutes: 30,
    supports_video: true,
    supports_audio: true,
    supports_whatsapp: true,
    is_active: true,
    display_order: 40,
  },
  {
    id: 'default-accompagnement-personnel',
    slug: 'accompagnement_personnel',
    label: 'Accompagnement personnel',
    description: 'Suivi régulier et écoute confidentielle adaptés à votre situation.',
    default_duration_minutes: 45,
    supports_video: true,
    supports_audio: true,
    supports_whatsapp: true,
    is_active: true,
    display_order: 50,
  },
  {
    id: 'default-autre-demande',
    slug: 'autre_demande',
    label: 'Autre demande',
    description: 'Demande particulière précisée librement dans votre description.',
    default_duration_minutes: 45,
    supports_video: true,
    supports_audio: true,
    supports_whatsapp: true,
    is_active: true,
    display_order: 60,
  },
];

export const WORKING_DAY_OPTIONS: Array<{ value: number; label: string; short: string }> = [
  { value: 1, label: 'Lundi', short: 'Lun' },
  { value: 2, label: 'Mardi', short: 'Mar' },
  { value: 3, label: 'Mercredi', short: 'Mer' },
  { value: 4, label: 'Jeudi', short: 'Jeu' },
  { value: 5, label: 'Vendredi', short: 'Ven' },
  { value: 6, label: 'Samedi', short: 'Sam' },
  { value: 7, label: 'Dimanche', short: 'Dim' },
];

export const CONSULTATION_MODE_LABELS: Record<PreferredContactMode, string> = {
  video: 'Visioconférence',
  audio: 'Appel audio',
  whatsapp: 'WhatsApp',
  remote: 'À distance (visioconférence)',
  in_person: 'En présentiel à Ntoum',
  undecided: 'À convenir avec le Nima',
};

export function isWebRtcConsultationMode(mode: string): boolean {
  return mode === 'video' || mode === 'audio' || mode === 'remote';
}

export function isRemoteConsultationMode(mode: string): boolean {
  return mode === 'video' || mode === 'audio' || mode === 'whatsapp' || mode === 'remote';
}

export function getGabonLocalParts(isoDate: string): {
  dayKey: string;
  isoWeekday: number;
  timeHHMM: string;
} {
  const dt = new Date(isoDate);
  if (Number.isNaN(dt.getTime())) {
    return { dayKey: '', isoWeekday: 0, timeHHMM: '' };
  }
  const dayKey = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: CONSULTATION_TIMEZONE,
  }).format(dt);
  const timeHHMM = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: CONSULTATION_TIMEZONE,
  }).format(dt);
  const weekdayShort = new Intl.DateTimeFormat('en-US', {
    weekday: 'short',
    timeZone: CONSULTATION_TIMEZONE,
  }).format(dt);
  const map: Record<string, number> = {
    Mon: 1,
    Tue: 2,
    Wed: 3,
    Thu: 4,
    Fri: 5,
    Sat: 6,
    Sun: 7,
  };
  return { dayKey, isoWeekday: map[weekdayShort] ?? 0, timeHHMM };
}

export interface SlotConflictResult {
  available: boolean;
  reason: string | null;
}

export function checkNimaSlotAvailability(params: {
  startIso: string;
  durationMinutes: number;
  existingAppointments: Array<
    Pick<AppointmentItem, 'id' | 'preferred_date' | 'status' | 'consultation_status' | 'duration_minutes'>
  >;
  blockedPeriods: Array<Pick<NimaBlockedPeriod, 'start_at' | 'end_at' | 'reason'>>;
  settings: Pick<
    NimaAvailabilitySettings,
    'working_days' | 'day_start_time' | 'day_end_time' | 'max_consultations_per_day'
  > | null;
  excludeAppointmentId?: string | null;
}): SlotConflictResult {
  const startMs = new Date(params.startIso).getTime();
  if (Number.isNaN(startMs)) {
    return { available: false, reason: 'Date ou heure invalide.' };
  }
  const dur = Math.min(Math.max(Math.floor(params.durationMinutes || 45), 15), 180);
  const endMs = startMs + dur * 60_000;
  const endIso = new Date(endMs).toISOString();

  // 1. Périodes bloquées
  for (const bp of params.blockedPeriods) {
    const bStart = new Date(bp.start_at).getTime();
    const bEnd = new Date(bp.end_at).getTime();
    if (!Number.isNaN(bStart) && !Number.isNaN(bEnd) && startMs < bEnd && endMs > bStart) {
      return {
        available: false,
        reason: bp.reason
          ? `Période bloquée : ${bp.reason}`
          : 'Ce créneau tombe dans une période bloquée de l’agenda du Nima.',
      };
    }
  }

  // 2. Chevauchement avec un rendez-vous actif
  for (const appt of params.existingAppointments) {
    if (params.excludeAppointmentId && appt.id === params.excludeAppointmentId) continue;
    if (!appt.preferred_date) continue;
    const effStatus = appt.consultation_status ?? appt.status;
    if (
      appt.status === 'cancelled' ||
      appt.status === 'refused' ||
      appt.status === 'no_show' ||
      appt.status === 'completed' ||
      effStatus === 'cancelled' ||
      effStatus === 'no_show' ||
      effStatus === 'completed'
    ) {
      continue;
    }
    const aStart = new Date(appt.preferred_date).getTime();
    const aDur = Math.min(Math.max(Math.floor(appt.duration_minutes ?? 45), 15), 180);
    const aEnd = aStart + aDur * 60_000;
    if (startMs < aEnd && endMs > aStart) {
      return {
        available: false,
        reason: 'Conflit horaire : un autre rendez-vous est déjà prévu sur cette plage.',
      };
    }
  }

  // 3. Règles hebdomadaires et plafond quotidien (Africa/Libreville)
  if (params.settings) {
    const startParts = getGabonLocalParts(params.startIso);
    const endParts = getGabonLocalParts(endIso);
    if (!params.settings.working_days.includes(startParts.isoWeekday)) {
      return {
        available: false,
        reason: 'Le jour choisi ne fait pas partie des jours de consultation configurés.',
      };
    }
    const sTime = params.settings.day_start_time.slice(0, 5);
    const eTime = params.settings.day_end_time.slice(0, 5);
    if (
      startParts.timeHHMM < sTime ||
      endParts.timeHHMM > eTime ||
      startParts.dayKey !== endParts.dayKey
    ) {
      return {
        available: false,
        reason: `Créneau hors des horaires autorisés (${sTime} – ${eTime}, Africa/Libreville).`,
      };
    }

    const activeCountSameDay = params.existingAppointments.filter((appt) => {
      if (params.excludeAppointmentId && appt.id === params.excludeAppointmentId) return false;
      if (!appt.preferred_date) return false;
      if (appt.status === 'cancelled' || appt.status === 'refused' || appt.status === 'no_show') {
        return false;
      }
      return getGabonLocalParts(appt.preferred_date).dayKey === startParts.dayKey;
    }).length;

    if (activeCountSameDay >= params.settings.max_consultations_per_day) {
      return {
        available: false,
        reason: `Plafond quotidien atteint (${params.settings.max_consultations_per_day} consultations max le ${startParts.dayKey}).`,
      };
    }
  }

  return { available: true, reason: null };
}

export interface NimaDashboardCounters {
  newRequests: number;
  pending: number;
  accepted: number;
  refused: number;
  additionalInfo: number;
  scheduledAppointments: number;
  completed: number;
  rescheduled: number;
  cancelled: number;
}

export function computeNimaDashboardCounters(
  requests: Array<Pick<PatientAccompanimentRequest, 'status'>>
): NimaDashboardCounters {
  const c: NimaDashboardCounters = {
    newRequests: 0,
    pending: 0,
    accepted: 0,
    refused: 0,
    additionalInfo: 0,
    scheduledAppointments: 0,
    completed: 0,
    rescheduled: 0,
    cancelled: 0,
  };

  for (const r of requests) {
    switch (r.status as PatientRequestStatus) {
      case 'new_request':
        c.newRequests += 1;
        break;
      case 'awaiting_review':
      case 'admin_review':
      case 'awaiting_spiritual_decision':
      case 'awaiting_consultant_reply':
        c.pending += 1;
        break;
      case 'additional_info_requested':
        c.additionalInfo += 1;
        break;
      case 'accepted':
        c.accepted += 1;
        break;
      case 'refused':
        c.refused += 1;
        break;
      case 'appointment_proposed':
      case 'appointment_confirmed':
      case 'consultation_in_progress':
      case 'accompaniment_in_progress':
        c.scheduledAppointments += 1;
        break;
      case 'rescheduled':
        c.rescheduled += 1;
        break;
      case 'consultation_completed':
      case 'closed':
        c.completed += 1;
        break;
      case 'cancelled':
        c.cancelled += 1;
        break;
    }
  }
  return c;
}

export function formatConsultationModeShort(mode: ConsultationMode | PreferredContactMode): string {
  return CONSULTATION_MODE_LABELS[mode] ?? String(mode);
}
