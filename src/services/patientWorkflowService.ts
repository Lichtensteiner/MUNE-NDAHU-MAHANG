import { supabase } from './supabaseClient';
import { classifySupabaseError } from './platformService';
import {
  availabilitySlotSchema,
  getFirstZodErrorMessage,
  patientAccompanimentRequestSchema,
  patientReplySchema,
} from '../utils/validation';
import {
  DEFAULT_CONSULTATION_CATEGORIES,
  isWebRtcConsultationMode,
} from '../utils/consultationSchedule';
import type {
  AppointmentAvailability,
  AppointmentItem,
  ConsultationCategory,
  ConsultationPrivateNote,
  ManagedOnlineConsultation,
  NimaAvailabilitySettings,
  NimaBlockedPeriod,
  OnlineConsultationStatus,
  PatientAccompanimentRequest,
  PatientRequestHistoryItem,
  PatientRequestStatus,
  PreferredContactMode,
  TraditionalBranchKnowledge,
  VideoRoomAccessInfo,
  WorkflowUserNotification,
} from '../types/domain';

export const PATIENT_REQUEST_STATUS_ORDER: PatientRequestStatus[] = [
  'new_request',
  'awaiting_review',
  'additional_info_requested',
  'awaiting_consultant_reply',
  'accepted',
  'refused',
  'appointment_proposed',
  'appointment_confirmed',
  'rescheduled',
  'consultation_in_progress',
  'consultation_completed',
  'cancelled',
];

export const PATIENT_REQUEST_STATUS_META: Record<
  PatientRequestStatus,
  { label: string; shortLabel: string; badgeClass: string; stepIndex: number }
> = {
  new_request: {
    label: 'Nouvelle demande',
    shortLabel: 'Nouvelle',
    badgeClass: 'bg-[#A68438]/15 text-[#7A5E1F] dark:text-[#E5C97B] border-[#A68438]/40',
    stepIndex: 0,
  },
  awaiting_review: {
    label: 'En attente d’examen',
    shortLabel: 'À examiner',
    badgeClass: 'bg-[#EFECE4] dark:bg-[#222922] text-[#5C4033] dark:text-[#D5CFC2] border-[#DFDAD0] dark:border-[#34463B]',
    stepIndex: 1,
  },
  admin_review: {
    label: 'Vérification administrative',
    shortLabel: 'Vérification',
    badgeClass: 'bg-[#EFECE4] dark:bg-[#222922] text-[#5C4033] dark:text-[#D5CFC2] border-[#DFDAD0] dark:border-[#34463B]',
    stepIndex: 1,
  },
  awaiting_spiritual_decision: {
    label: 'En attente de décision du Nima',
    shortLabel: 'En attente Nima',
    badgeClass: 'bg-[#A68438]/20 text-[#6F5219] dark:text-[#E5C97B] border-[#A68438]/50',
    stepIndex: 2,
  },
  additional_info_requested: {
    label: 'Informations complémentaires demandées',
    shortLabel: 'Infos demandées',
    badgeClass: 'bg-[#FFF3E0] dark:bg-[#2D2112] text-[#9A4E00] dark:text-[#F6C177] border-[#D9822B]/40',
    stepIndex: 2,
  },
  awaiting_consultant_reply: {
    label: 'En attente de réponse du consultant',
    shortLabel: 'Réponse attendue',
    badgeClass: 'bg-[#FFF3E0] dark:bg-[#2D2112] text-[#9A4E00] dark:text-[#F6C177] border-[#D9822B]/40',
    stepIndex: 2,
  },
  accepted: {
    label: 'Acceptée',
    shortLabel: 'Acceptée',
    badgeClass: 'bg-[#1B4332]/15 text-[#1B4332] dark:text-[#86C8A5] border-[#1B4332]/35',
    stepIndex: 3,
  },
  refused: {
    label: 'Refusée',
    shortLabel: 'Refusée',
    badgeClass: 'bg-[#FFF5F5] dark:bg-[#261616] text-[#8B2626] dark:text-[#F5B7B1] border-[#9B2C2C]/35',
    stepIndex: 3,
  },
  appointment_proposed: {
    label: 'En attente de confirmation du rendez-vous',
    shortLabel: 'RDV proposé',
    badgeClass: 'bg-[#A68438]/15 text-[#7A5E1F] dark:text-[#E5C97B] border-[#A68438]/45',
    stepIndex: 4,
  },
  appointment_confirmed: {
    label: 'Rendez-vous confirmé',
    shortLabel: 'RDV confirmé',
    badgeClass: 'bg-[#1B4332]/20 text-[#1B4332] dark:text-[#86C8A5] border-[#1B4332]/45',
    stepIndex: 5,
  },
  rescheduled: {
    label: 'Reportée',
    shortLabel: 'Reportée',
    badgeClass: 'bg-[#A68438]/20 text-[#6F5219] dark:text-[#E5C97B] border-[#A68438]/45',
    stepIndex: 4,
  },
  consultation_in_progress: {
    label: 'Consultation en cours',
    shortLabel: 'En cours',
    badgeClass: 'bg-[#1B4332] text-[#F8F6F0] border-[#A68438]/55',
    stepIndex: 6,
  },
  accompaniment_in_progress: {
    label: 'Accompagnement en cours',
    shortLabel: 'En accompagnement',
    badgeClass: 'bg-[#1B4332] text-[#F8F6F0] border-[#A68438]/55',
    stepIndex: 6,
  },
  consultation_completed: {
    label: 'Consultation terminée',
    shortLabel: 'Terminée',
    badgeClass: 'bg-[#EFECE4] dark:bg-[#1E241E] text-[#5C4033] dark:text-[#B4ACA0] border-[#DFDAD0] dark:border-[#2C3F33]',
    stepIndex: 7,
  },
  cancelled: {
    label: 'Annulée',
    shortLabel: 'Annulée',
    badgeClass: 'bg-[#FFF5F5] dark:bg-[#261616] text-[#8B2626] dark:text-[#F5B7B1] border-[#9B2C2C]/35',
    stepIndex: 7,
  },
  closed: {
    label: 'Dossier clôturé',
    shortLabel: 'Clôturé',
    badgeClass: 'bg-[#EFECE4] dark:bg-[#1E241E] text-[#5C4033] dark:text-[#B4ACA0] border-[#DFDAD0] dark:border-[#2C3F33]',
    stepIndex: 7,
  },
};

export const ONLINE_CONSULTATION_STATUS_ORDER: OnlineConsultationStatus[] = [
  'awaiting_confirmation',
  'confirmed',
  'awaiting_consultation',
  'in_progress',
  'completed',
  'cancelled',
  'no_show',
];

export const ONLINE_CONSULTATION_STATUS_META: Record<
  OnlineConsultationStatus,
  { label: string; badgeClass: string }
> = {
  awaiting_confirmation: {
    label: 'En attente de confirmation',
    badgeClass: 'bg-[#A68438]/15 text-[#7A5E1F] dark:text-[#E5C97B] border-[#A68438]/45',
  },
  confirmed: {
    label: 'Confirmé',
    badgeClass: 'bg-[#1B4332]/15 text-[#1B4332] dark:text-[#86C8A5] border-[#1B4332]/40',
  },
  awaiting_consultation: {
    label: 'En attente de consultation',
    badgeClass: 'bg-[#A68438]/25 text-[#6F5219] dark:text-[#F0D384] border-[#A68438]/55',
  },
  in_progress: {
    label: 'En cours',
    badgeClass: 'bg-[#1B4332] text-[#F8F6F0] border-[#A68438]',
  },
  completed: {
    label: 'Terminé',
    badgeClass: 'bg-[#EFECE4] dark:bg-[#222922] text-[#5C4033] dark:text-[#D5CFC2] border-[#DFDAD0] dark:border-[#34463B]',
  },
  cancelled: {
    label: 'Annulé',
    badgeClass: 'bg-[#FFF5F5] dark:bg-[#261616] text-[#8B2626] dark:text-[#F5B7B1] border-[#9B2C2C]/35',
  },
  no_show: {
    label: 'Non honoré',
    badgeClass: 'bg-[#FFF3E0] dark:bg-[#2D2112] text-[#9A4E00] dark:text-[#F6C177] border-[#D9822B]/40',
  },
};

export function resolveConsultationStatus(appt: {
  status: string;
  consultation_status?: string | null;
}): OnlineConsultationStatus {
  const c = appt.consultation_status;
  if (
    c === 'awaiting_confirmation' ||
    c === 'confirmed' ||
    c === 'awaiting_consultation' ||
    c === 'in_progress' ||
    c === 'completed' ||
    c === 'cancelled' ||
    c === 'no_show'
  ) {
    return c;
  }
  switch (appt.status) {
    case 'confirmed':
      return 'confirmed';
    case 'awaiting_consultation':
      return 'awaiting_consultation';
    case 'in_progress':
      return 'in_progress';
    case 'completed':
      return 'completed';
    case 'cancelled':
    case 'refused':
      return 'cancelled';
    case 'no_show':
      return 'no_show';
    default:
      return 'awaiting_confirmation';
  }
}

export function canJoinVideoConsultation(appt: {
  consultation_mode: string;
  status: string;
  consultation_status?: string | null;
}): boolean {
  if (!isWebRtcConsultationMode(appt.consultation_mode)) return false;
  const resolved = resolveConsultationStatus(appt);
  return (
    resolved === 'confirmed' ||
    resolved === 'awaiting_consultation' ||
    resolved === 'in_progress'
  );
}

export function formatWorkflowError(error: unknown, fallback = 'Opération impossible.'): string {
  const kind = classifySupabaseError(error);
  const raw = error && typeof error === 'object' && 'message' in error
    ? String(error.message)
    : error instanceof Error
      ? error.message
      : '';

  if (kind === 'missing_table' || kind === 'schema_mismatch') {
    return 'Ce module attend l’exécution manuelle de la migration 202612290001_patient_workflow_and_video_consultations.sql dans Supabase SQL Editor.';
  }
  if (kind === 'permission_denied') {
    return 'Accès refusé par la protection RLS. Vérifiez les rôles attribués à votre compte.';
  }
  if (kind === 'auth_expired') {
    return 'Votre session a expiré. Veuillez vous reconnecter.';
  }
  if (kind === 'network') {
    return 'Impossible de joindre Supabase. Vérifiez votre connexion Internet.';
  }
  return raw || fallback;
}

export function isWorkflowMigrationPendingError(error: unknown): boolean {
  const kind = classifySupabaseError(error);
  return kind === 'missing_table' || kind === 'schema_mismatch';
}

// -----------------------------------------------------------------------------
// 1. DEMANDES D'ACCOMPAGNEMENT (PATIENT, ADMINISTRATION, DIRECTION)
// -----------------------------------------------------------------------------
export async function fetchPatientRequests(): Promise<{
  items: PatientAccompanimentRequest[];
  migrationPending: boolean;
  error: string | null;
}> {
  if (!supabase) {
    return { items: [], migrationPending: false, error: 'Client Supabase non configuré.' };
  }
  const { data, error } = await supabase
    .from('patient_accompaniment_requests')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(150);

  if (error) {
    return {
      items: [],
      migrationPending: isWorkflowMigrationPendingError(error),
      error: isWorkflowMigrationPendingError(error) ? null : formatWorkflowError(error),
    };
  }
  return {
    items: (data ?? []) as PatientAccompanimentRequest[],
    migrationPending: false,
    error: null,
  };
}

export async function fetchPatientRequestHistory(
  requestId: string
): Promise<PatientRequestHistoryItem[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('patient_request_history')
    .select('*')
    .eq('request_id', requestId)
    .order('created_at', { ascending: true });

  if (error) return [];
  return (data ?? []) as PatientRequestHistoryItem[];
}

export async function submitPatientAccompanimentRequest(input: {
  contactFullName: string;
  contactPhone?: string | null;
  contactEmail?: string | null;
  contactCity?: string | null;
  contactCountry?: string | null;
  preferredMode: PreferredContactMode;
  categoryId?: string | null;
  generalSubject: string;
  requestDescription?: string | null;
  isBwitiInitiated?: boolean | null;
  knowsTraditionalBranch?: TraditionalBranchKnowledge;
  traditionalBranch?: string | null;
  consultedNimaBefore?: boolean | null;
  privacyConsent?: boolean;
}): Promise<PatientAccompanimentRequest> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const parsed = patientAccompanimentRequestSchema.safeParse(input);
  if (!parsed.success) {
    throw new Error(getFirstZodErrorMessage(parsed.error));
  }

  // Essayer d'abord la RPC enrichie (202701090001)
  const v2 = await supabase.rpc('submit_consultation_request_v2', {
    _contact_full_name: parsed.data.contactFullName,
    _contact_phone: parsed.data.contactPhone || null,
    _contact_email: parsed.data.contactEmail || null,
    _contact_city: parsed.data.contactCity || null,
    _contact_country: parsed.data.contactCountry || null,
    _preferred_mode: parsed.data.preferredMode,
    _category_id:
      parsed.data.categoryId && !parsed.data.categoryId.startsWith('default-')
        ? parsed.data.categoryId
        : null,
    _general_subject: parsed.data.generalSubject,
    _request_description: parsed.data.requestDescription || null,
    _is_bwiti_initiated: parsed.data.isBwitiInitiated ?? null,
    _knows_traditional_branch: parsed.data.knowsTraditionalBranch ?? 'unknown',
    _traditional_branch:
      parsed.data.knowsTraditionalBranch === 'yes' ? parsed.data.traditionalBranch || null : null,
    _consulted_nima_before: parsed.data.consultedNimaBefore ?? null,
    _privacy_consent: Boolean(parsed.data.privacyConsent),
  });

  if (!v2.error) {
    return v2.data as PatientAccompanimentRequest;
  }

  // Repli rétrocompatible si 202701090001 n'est pas encore appliquée manuellement
  if (isWorkflowMigrationPendingError(v2.error)) {
    const legacyMode =
      parsed.data.preferredMode === 'in_person'
        ? 'in_person'
        : parsed.data.preferredMode === 'undecided'
          ? 'undecided'
          : 'remote';
    const legacySubject = [
      parsed.data.generalSubject,
      parsed.data.requestDescription ? `— ${parsed.data.requestDescription.slice(0, 350)}` : '',
    ]
      .filter(Boolean)
      .join(' ')
      .slice(0, 990);

    const { data, error } = await supabase.rpc('submit_patient_request', {
      _contact_full_name: parsed.data.contactFullName,
      _contact_phone: parsed.data.contactPhone || null,
      _contact_email: parsed.data.contactEmail || null,
      _contact_city: parsed.data.contactCity || null,
      _contact_country: parsed.data.contactCountry || null,
      _preferred_mode: legacyMode,
      _general_subject: legacySubject,
    });
    if (error) throw new Error(formatWorkflowError(error));
    return data as PatientAccompanimentRequest;
  }

  throw new Error(formatWorkflowError(v2.error));
}

export async function adminProcessPatientRequest(input: {
  requestId: string;
  action:
    | 'start_review'
    | 'flag_incomplete'
    | 'clear_incomplete'
    | 'flag_duplicate'
    | 'request_admin_correction'
    | 'forward_to_spiritual';
  note?: string;
  duplicateOfRequestId?: string | null;
}): Promise<PatientAccompanimentRequest> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { data, error } = await supabase.rpc('admin_process_patient_request', {
    _request_id: input.requestId,
    _action: input.action,
    _note: input.note?.trim() || null,
    _duplicate_of_request_id: input.duplicateOfRequestId || null,
  });
  if (error) throw new Error(formatWorkflowError(error));
  return data as PatientAccompanimentRequest;
}

export async function replyToPatientRequest(input: {
  requestId: string;
  replyMessage: string;
}): Promise<PatientAccompanimentRequest> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const parsed = patientReplySchema.safeParse(input);
  if (!parsed.success) throw new Error(getFirstZodErrorMessage(parsed.error));

  const { data, error } = await supabase.rpc('patient_reply_to_request', {
    _request_id: parsed.data.requestId,
    _reply_message: parsed.data.replyMessage,
  });
  if (error) throw new Error(formatWorkflowError(error));
  return data as PatientAccompanimentRequest;
}

export async function spiritualDecidePatientRequest(input: {
  requestId: string;
  action:
    | 'mark_review'
    | 'accept'
    | 'refuse'
    | 'request_info'
    | 'propose_appointment'
    | 'reschedule'
    | 'cancel'
    | 'assign_companion'
    | 'start_accompaniment'
    | 'complete'
    | 'close';
  message?: string;
  proposedDate?: string;
  consultationMode?: 'video' | 'audio' | 'whatsapp' | 'in_person' | 'remote';
  companionId?: string | null;
  companionConsented?: boolean;
}): Promise<PatientAccompanimentRequest> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { data, error } = await supabase.rpc('spiritual_decide_patient_request', {
    _request_id: input.requestId,
    _action: input.action,
    _message: input.message?.trim() || null,
    _proposed_date: input.proposedDate ? new Date(input.proposedDate).toISOString() : null,
    _consultation_mode: input.consultationMode ?? 'video',
    _companion_id: input.companionId || null,
    _companion_consented: Boolean(input.companionConsented),
  });
  if (error) throw new Error(formatWorkflowError(error));
  return data as PatientAccompanimentRequest;
}

export async function consultantAppointmentAction(input: {
  appointmentId: string;
  action: 'request_reschedule' | 'cancel';
  reason: string;
}): Promise<AppointmentItem> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { data, error } = await supabase.rpc('consultant_appointment_action', {
    _appointment_id: input.appointmentId,
    _action: input.action,
    _reason: input.reason.trim(),
  });
  if (error) throw new Error(formatWorkflowError(error));
  return data as AppointmentItem;
}

export async function respondToProposedAppointment(input: {
  appointmentId: string;
  decision: 'confirm' | 'decline';
  note?: string;
}): Promise<AppointmentItem> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { data, error } = await supabase.rpc('respond_to_proposed_appointment', {
    _appointment_id: input.appointmentId,
    _decision: input.decision,
    _note: input.note?.trim() || null,
  });
  if (error) throw new Error(formatWorkflowError(error));
  return data as AppointmentItem;
}

// -----------------------------------------------------------------------------
// 2. CRÉNEAUX & CONSULTATIONS EN LIGNE
// -----------------------------------------------------------------------------
export async function fetchOpenAvailabilitySlots(): Promise<AppointmentAvailability[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('appointment_availability')
    .select('*')
    .eq('is_booked', false)
    .gte('end_at', new Date().toISOString())
    .order('start_at', { ascending: true })
    .limit(60);

  if (error) return [];
  return (data ?? []) as AppointmentAvailability[];
}

export async function createAvailabilitySlot(input: {
  startAt: string;
  endAt: string;
  mode: 'in_person' | 'remote' | 'both';
}): Promise<AppointmentAvailability> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const parsed = availabilitySlotSchema.safeParse(input);
  if (!parsed.success) throw new Error(getFirstZodErrorMessage(parsed.error));

  const { data, error } = await supabase.rpc('manage_consultation_availability', {
    _action: 'create',
    _start_at: new Date(parsed.data.startAt).toISOString(),
    _end_at: new Date(parsed.data.endAt).toISOString(),
    _mode: parsed.data.mode,
    _availability_id: null,
  });
  if (error) throw new Error(formatWorkflowError(error));
  return data as AppointmentAvailability;
}

export async function deleteAvailabilitySlot(availabilityId: string): Promise<void> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { error } = await supabase.rpc('manage_consultation_availability', {
    _action: 'delete',
    _start_at: null,
    _end_at: null,
    _mode: 'remote',
    _availability_id: availabilityId,
  });
  if (error) throw new Error(formatWorkflowError(error));
}

export async function requestOnlineConsultation(input: {
  availabilityId: string;
  motifSummary: string;
  linkedRequestId?: string | null;
}): Promise<AppointmentItem> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { data, error } = await supabase.rpc('request_online_consultation', {
    _availability_id: input.availabilityId,
    _motif_summary: input.motifSummary.trim(),
    _linked_request_id: input.linkedRequestId || null,
  });
  if (error) throw new Error(formatWorkflowError(error));
  return data as AppointmentItem;
}

export async function fetchManagedOnlineConsultations(): Promise<{
  items: ManagedOnlineConsultation[];
  migrationPending: boolean;
  error: string | null;
}> {
  if (!supabase) {
    return { items: [], migrationPending: false, error: 'Client Supabase non configuré.' };
  }
  const { data, error } = await supabase.rpc('list_managed_online_consultations');
  if (error) {
    return {
      items: [],
      migrationPending: isWorkflowMigrationPendingError(error),
      error: isWorkflowMigrationPendingError(error) ? null : formatWorkflowError(error),
    };
  }
  return {
    items: (data ?? []) as ManagedOnlineConsultation[],
    migrationPending: false,
    error: null,
  };
}

export async function manageOnlineConsultation(input: {
  appointmentId: string;
  action: 'confirm' | 'ready' | 'regenerate_code' | 'reschedule' | 'refuse' | 'cancel' | 'complete' | 'no_show';
  note?: string;
  newDate?: string;
}): Promise<AppointmentItem> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { data, error } = await supabase.rpc('manage_online_consultation', {
    _appointment_id: input.appointmentId,
    _action: input.action,
    _note: input.note?.trim() || null,
    _new_date: input.newDate ? new Date(input.newDate).toISOString() : null,
  });
  if (error) throw new Error(formatWorkflowError(error));
  return data as AppointmentItem;
}

// -----------------------------------------------------------------------------
// 3. VISIOCONFÉRENCE WEBRTC (ACCÈS SERVEUR + CONFIGURATION ICE STUN/TURN)
// -----------------------------------------------------------------------------
export async function verifyVideoRoomAccess(
  appointmentId: string
): Promise<VideoRoomAccessInfo> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { data, error } = await supabase.rpc('verify_video_room_access', {
    _appointment_id: appointmentId,
  });
  if (error) throw new Error(formatWorkflowError(error));
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || !row.room_token) {
    throw new Error('Accès à la salle privée refusé ou indisponible.');
  }
  return row as VideoRoomAccessInfo;
}

export async function updateConsultationLifecycle(
  appointmentId: string,
  action: 'start' | 'end'
): Promise<void> {
  if (!supabase) return;
  await supabase.rpc('update_consultation_lifecycle', {
    _appointment_id: appointmentId,
    _action: action,
  });
}

export { buildIceServers } from '../utils/webrtc';

// -----------------------------------------------------------------------------
// 4. NOTIFICATIONS INTERNES (RÉUTILISE public.user_notifications)
// -----------------------------------------------------------------------------
export async function fetchMyWorkflowNotifications(
  limit = 25
): Promise<WorkflowUserNotification[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('user_notifications')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error) return [];
  return (data ?? []) as WorkflowUserNotification[];
}

export async function markWorkflowNotificationRead(notificationId: string): Promise<void> {
  if (!supabase) return;
  await supabase
    .from('user_notifications')
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq('id', notificationId);
}

// -----------------------------------------------------------------------------
// 5. CATÉGORIES ADMINISTRABLES (REPLI PROPRE AVANT MIGRATION 202701090001)
// -----------------------------------------------------------------------------
export async function fetchConsultationCategories(options?: {
  includeInactive?: boolean;
}): Promise<{ items: ConsultationCategory[]; usingFallback: boolean }> {
  if (!supabase) {
    return { items: DEFAULT_CONSULTATION_CATEGORIES, usingFallback: true };
  }
  let query = supabase
    .from('consultation_categories')
    .select('*')
    .order('display_order', { ascending: true });
  if (!options?.includeInactive) {
    query = query.eq('is_active', true);
  }
  const { data, error } = await query;
  if (error || !data || data.length === 0) {
    return { items: DEFAULT_CONSULTATION_CATEGORIES, usingFallback: true };
  }
  return { items: data as ConsultationCategory[], usingFallback: false };
}

export async function upsertConsultationCategory(input: {
  id?: string | null;
  slug?: string;
  label: string;
  description?: string | null;
  defaultDurationMinutes: number;
  supportsVideo: boolean;
  supportsAudio: boolean;
  supportsWhatsapp: boolean;
  isActive: boolean;
  displayOrder?: number;
}): Promise<ConsultationCategory> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { data, error } = await supabase.rpc('upsert_consultation_category', {
    _id: input.id ?? null,
    _slug: input.slug ?? null,
    _label: input.label.trim(),
    _description: input.description?.trim() ?? '',
    _default_duration_minutes: input.defaultDurationMinutes,
    _supports_video: input.supportsVideo,
    _supports_audio: input.supportsAudio,
    _supports_whatsapp: input.supportsWhatsapp,
    _is_active: input.isActive,
    _display_order: input.displayOrder ?? 100,
  });
  if (error) throw new Error(formatWorkflowError(error));
  return data as ConsultationCategory;
}

// -----------------------------------------------------------------------------
// 6. OBSERVATIONS PRIVÉES DU NIMA (ZÉRO ACCÈS CONSULTANT / ADMINISTRATEUR)
// -----------------------------------------------------------------------------
export async function fetchConsultationPrivateNotes(requestId: string): Promise<{
  items: ConsultationPrivateNote[];
  migrationPending: boolean;
}> {
  if (!supabase) return { items: [], migrationPending: false };
  const { data, error } = await supabase
    .from('consultation_private_notes')
    .select('*')
    .eq('request_id', requestId)
    .order('created_at', { ascending: false });
  if (error) {
    return { items: [], migrationPending: isWorkflowMigrationPendingError(error) };
  }
  return { items: (data ?? []) as ConsultationPrivateNote[], migrationPending: false };
}

export async function addConsultationPrivateNote(input: {
  requestId: string;
  body: string;
  appointmentId?: string | null;
}): Promise<ConsultationPrivateNote> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { data, error } = await supabase.rpc('add_consultation_private_note', {
    _request_id: input.requestId,
    _body: input.body.trim(),
    _appointment_id: input.appointmentId ?? null,
  });
  if (error) throw new Error(formatWorkflowError(error));
  return data as ConsultationPrivateNote;
}

// -----------------------------------------------------------------------------
// 7. PARAMÈTRES DE DISPONIBILITÉ & PÉRIODES BLOQUÉES DU NIMA (Africa/Libreville)
// -----------------------------------------------------------------------------
export async function fetchNimaAvailabilitySettings(
  responsibleId?: string
): Promise<{ settings: NimaAvailabilitySettings | null; migrationPending: boolean }> {
  if (!supabase) return { settings: null, migrationPending: false };
  let query = supabase.from('nima_availability_settings').select('*').limit(1);
  if (responsibleId) {
    query = query.eq('responsible_id', responsibleId);
  }
  const { data, error } = await query;
  if (error) {
    return { settings: null, migrationPending: isWorkflowMigrationPendingError(error) };
  }
  return { settings: ((data ?? [])[0] as NimaAvailabilitySettings | undefined) ?? null, migrationPending: false };
}

export async function saveNimaAvailabilitySettings(input: {
  workingDays: number[];
  dayStartTime: string;
  dayEndTime: string;
  defaultDurationMinutes: number;
  bufferMinutes: number;
  maxConsultationsPerDay: number;
}): Promise<NimaAvailabilitySettings> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { data, error } = await supabase.rpc('save_nima_availability_settings', {
    _working_days: input.workingDays,
    _day_start_time: input.dayStartTime,
    _day_end_time: input.dayEndTime,
    _default_duration_minutes: input.defaultDurationMinutes,
    _buffer_minutes: input.bufferMinutes,
    _max_consultations_per_day: input.maxConsultationsPerDay,
  });
  if (error) throw new Error(formatWorkflowError(error));
  return data as NimaAvailabilitySettings;
}

export async function fetchNimaBlockedPeriods(): Promise<{
  items: NimaBlockedPeriod[];
  migrationPending: boolean;
}> {
  if (!supabase) return { items: [], migrationPending: false };
  const { data, error } = await supabase
    .from('nima_blocked_periods')
    .select('*')
    .gte('end_at', new Date(Date.now() - 24 * 60 * 60_000).toISOString())
    .order('start_at', { ascending: true });
  if (error) {
    return { items: [], migrationPending: isWorkflowMigrationPendingError(error) };
  }
  return { items: (data ?? []) as NimaBlockedPeriod[], migrationPending: false };
}

export async function manageNimaBlockedPeriod(input: {
  action: 'create' | 'delete';
  startAt?: string;
  endAt?: string;
  reason?: string;
  periodId?: string;
}): Promise<NimaBlockedPeriod> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { data, error } = await supabase.rpc('manage_nima_blocked_period', {
    _action: input.action,
    _start_at: input.startAt ? new Date(input.startAt).toISOString() : null,
    _end_at: input.endAt ? new Date(input.endAt).toISOString() : null,
    _reason: input.reason?.trim() || null,
    _period_id: input.periodId ?? null,
  });
  if (error) throw new Error(formatWorkflowError(error));
  return data as NimaBlockedPeriod;
}

