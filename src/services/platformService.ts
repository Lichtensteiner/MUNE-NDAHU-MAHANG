import { ENV_CONFIG } from '../config/env';
import { supabase } from './supabaseClient';
import { sanitizeTextField } from './memberService';
import {
  appointmentRequestSchema,
  confidentialMessageSchema,
  getFirstZodErrorMessage,
  patientRecordSchema,
  supportRequestSchema,
} from '../utils/validation';
import type {
  AdminActivityLog,
  AdminPlatformMetrics,
  AdminTask,
  AppNotification,
  AppRole,
  AppointmentAvailability,
  AppointmentItem,
  AppointmentStatus,
  ConsultationMode,
  EventRegistration,
  PatientDocument,
  PatientRecord,
  PrivateMessage,
  SupportRequest,
  SystemErrorLog,
} from '../types/domain';

export type SupabaseErrorKind =
  | 'config_error'
  | 'missing_table'
  | 'permission_denied'
  | 'auth_expired'
  | 'schema_mismatch'
  | 'network'
  | 'unknown';

export interface PatientTableError {
  table: string;
  kind: SupabaseErrorKind;
  code: string | null;
  message: string;
}

export interface PatientSpaceDiagnostic {
  configError: string | null;
  missingTables: string[];
  permissionErrors: PatientTableError[];
  otherErrors: PatientTableError[];
}

function getErrorMeta(error: unknown): { code: string; message: string; lower: string } {
  if (!error || typeof error !== 'object') {
    const message = typeof error === 'string' ? error : '';
    return { code: '', message, lower: message.toLowerCase() };
  }
  const code = 'code' in error && error.code != null ? String(error.code) : '';
  const message = 'message' in error && error.message != null ? String(error.message) : '';
  return { code, message, lower: message.toLowerCase() };
}

export function classifySupabaseError(error: unknown): SupabaseErrorKind {
  const { code, lower } = getErrorMeta(error);

  if (
    code === '42P01' ||
    code === 'PGRST205' ||
    /relation\s+"?[^"]+"?\s+does not exist/i.test(lower) ||
    lower.includes('could not find the table')
  ) {
    return 'missing_table';
  }

  if (
    code === '42501' ||
    lower.includes('row-level security') ||
    lower.includes('permission denied')
  ) {
    return 'permission_denied';
  }

  if (
    code === 'PGRST301' ||
    lower.includes('jwt expired') ||
    lower.includes('invalid jwt') ||
    lower.includes('invalid api key') ||
    lower.includes('not authenticated')
  ) {
    return 'auth_expired';
  }

  if (
    code === '42703' ||
    code === 'PGRST204' ||
    code === '42883' ||
    /column\s+"?[^"]+"?\s+does not exist/i.test(lower) ||
    /could not find the\s+'[^']+'\s+column/i.test(lower) ||
    /function\s+.+\s+does not exist/i.test(lower)
  ) {
    return 'schema_mismatch';
  }

  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('load failed')
  ) {
    return 'network';
  }

  return 'unknown';
}

function isMissingTable(error: unknown): boolean {
  if (!error) return false;
  return classifySupabaseError(error) === 'missing_table';
}

function formatPatientSupabaseError(error: unknown, tableName: string): string {
  const { code, message } = getErrorMeta(error);
  const kind = classifySupabaseError(error);

  switch (kind) {
    case 'missing_table':
      return `La table « ${tableName} » n’existe pas encore dans Supabase (${code || '42P01'}). Exécutez manuellement la migration 202612180001 puis 202612270001 dans Supabase SQL Editor.`;
    case 'permission_denied':
      return `Accès refusé par la politique de sécurité RLS sur « ${tableName} » (${code || '42501'}). Vérifiez que votre compte dispose bien du rôle « patient » et que vous agissez uniquement sur votre propre dossier.`;
    case 'auth_expired':
      return `Votre session Supabase a expiré ou la clé API est invalide (${code || 'AUTH'}). Reconnectez-vous puis réessayez.`;
    case 'schema_mismatch':
      return `Incompatibilité de schéma détectée sur « ${tableName} » (${code || 'SCHEMA'}) : ${message || 'colonne ou fonction attendue absente'}.`;
    case 'network':
      return `Impossible de joindre Supabase pour accéder à « ${tableName} ». Vérifiez votre connexion réseau et l’URL du projet.`;
    default:
      return message
        ? `Erreur Supabase sur « ${tableName} »${code ? ` (${code})` : ''} : ${message}`
        : `Opération impossible sur « ${tableName} ».`;
  }
}

// -----------------------------------------------------------------------------
// 1. NOTIFICATIONS CIBLÉES & REALTIME SÉCURISÉ
// -----------------------------------------------------------------------------
export async function fetchMyNotifications(): Promise<{
  items: AppNotification[];
  migrationPending: boolean;
}> {
  if (!supabase) return { items: [], migrationPending: true };
  const { data, error } = await supabase
    .from('notifications')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(40);

  if (error) {
    if (isMissingTable(error)) return { items: [], migrationPending: true };
    return { items: [], migrationPending: false };
  }
  return { items: (data ?? []) as AppNotification[], migrationPending: false };
}

export async function markNotificationRead(id: string): Promise<void> {
  if (!supabase) return;
  await supabase
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('id', id);
}

export async function sendTargetedNotification(params: {
  createdBy: string;
  recipientUserId?: string | null;
  recipientRole?: Exclude<AppRole, 'visitor'> | null;
  title: string;
  body: string;
  priority?: 'normal' | 'high' | 'urgent';
}): Promise<void> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const title = sanitizeTextField(params.title, 160);
  const body = sanitizeTextField(params.body, 1200);
  if (!title || !body) throw new Error('Titre et message obligatoires.');
  if (!params.recipientUserId && !params.recipientRole) {
    throw new Error('Cible utilisateur ou rôle obligatoire.');
  }

  const { error } = await supabase.from('notifications').insert({
    created_by: params.createdBy,
    recipient_user_id: params.recipientUserId ?? null,
    recipient_role: params.recipientRole ?? null,
    title,
    body,
    priority: params.priority ?? 'normal',
  });
  if (error) throw new Error(error.message);
}

// -----------------------------------------------------------------------------
// 2. FORMULAIRE CONTACT & ASSISTANCE
// -----------------------------------------------------------------------------
export async function submitSupportRequest(params: {
  userId?: string | null;
  senderName: string;
  senderEmail: string;
  subject: string;
  message: string;
  category?: 'contact' | 'assistance' | 'patient_access';
}): Promise<{ persisted: boolean }> {
  if (!supabase) return { persisted: false };
  const parsed = supportRequestSchema.safeParse({
    senderName: params.senderName,
    senderEmail: params.senderEmail,
    subject: params.subject?.trim() || 'Demande d’information',
    message: params.message,
    category: params.category ?? 'contact',
  });
  if (!parsed.success) {
    throw new Error(getFirstZodErrorMessage(parsed.error));
  }

  const { error } = await supabase.from('support_requests').insert({
    user_id: params.userId ?? null,
    sender_name: parsed.data.senderName,
    sender_email: parsed.data.senderEmail,
    subject: parsed.data.subject,
    message: parsed.data.message,
    category: parsed.data.category,
  });

  if (error) {
    if (isMissingTable(error)) return { persisted: false };
    throw new Error(error.message);
  }
  return { persisted: true };
}

export async function fetchMySupportRequests(userId: string): Promise<SupportRequest[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('support_requests')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error || !data) return [];
  return data as SupportRequest[];
}

export async function fetchAllSupportRequests(): Promise<SupportRequest[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('support_requests')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(60);
  if (error || !data) return [];
  return data as SupportRequest[];
}

export async function replySupportRequest(params: {
  id: string;
  responderId: string;
  status: SupportRequest['status'];
  response: string;
}): Promise<void> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { error } = await supabase
    .from('support_requests')
    .update({
      status: params.status,
      admin_response: sanitizeTextField(params.response, 2000),
      responded_by: params.responderId,
    })
    .eq('id', params.id);
  if (error) throw new Error(error.message);
}

// -----------------------------------------------------------------------------
// 3. INSCRIPTIONS ÉVÉNEMENTS MEMBRES
// -----------------------------------------------------------------------------
export async function fetchMyEventRegistrations(userId: string): Promise<EventRegistration[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('event_registrations')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
  if (error || !data) return [];
  return data as EventRegistration[];
}

export async function registerForTempleEvent(params: {
  eventId: string;
  userId: string;
  note?: string;
}): Promise<void> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { error } = await supabase.from('event_registrations').upsert(
    {
      event_id: params.eventId,
      user_id: params.userId,
      status: 'registered',
      note: sanitizeTextField(params.note, 500),
    },
    { onConflict: 'event_id,user_id' }
  );
  if (error) throw new Error(error.message);
}

// -----------------------------------------------------------------------------
// 4. ESPACE PATIENT CONFIDENTIEL & RESPONSABLE SPIRITUEL
// (Jamais accessible au rôle 'administrator' technique)
// -----------------------------------------------------------------------------
export async function fetchMyPatientSpace(patientId: string): Promise<{
  record: PatientRecord | null;
  appointments: AppointmentItem[];
  documents: PatientDocument[];
  messages: PrivateMessage[];
  availability: AppointmentAvailability[];
  migrationPending: boolean;
  diagnostic: PatientSpaceDiagnostic;
}> {
  if (!supabase) {
    return {
      record: null,
      appointments: [],
      documents: [],
      messages: [],
      availability: [],
      migrationPending: false,
      diagnostic: {
        configError:
          ENV_CONFIG.configDiagnostic ||
          'Le client Supabase n’est pas initialisé (VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY manquantes ou invalides).',
        missingTables: [],
        permissionErrors: [],
        otherErrors: [],
      },
    };
  }

  const [recRes, apptRes, docRes, msgRes, availRes] = await Promise.all([
    supabase.from('patient_records').select('*').eq('patient_id', patientId).maybeSingle(),
    supabase
      .from('appointments')
      .select('*')
      .eq('patient_id', patientId)
      .order('created_at', { ascending: false }),
    supabase
      .from('patient_documents')
      .select('*')
      .eq('patient_id', patientId)
      .order('created_at', { ascending: false }),
    supabase
      .from('private_messages')
      .select('*')
      .eq('patient_id', patientId)
      .order('created_at', { ascending: true }),
    supabase
      .from('appointment_availability')
      .select('*')
      .eq('is_booked', false)
      .gt('start_at', new Date().toISOString())
      .order('start_at', { ascending: true }),
  ]);

  const diagnostic: PatientSpaceDiagnostic = {
    configError: null,
    missingTables: [],
    permissionErrors: [],
    otherErrors: [],
  };

  const results: Array<{ table: string; error: unknown }> = [
    { table: 'patient_records', error: recRes.error },
    { table: 'appointments', error: apptRes.error },
    { table: 'patient_documents', error: docRes.error },
    { table: 'private_messages', error: msgRes.error },
    { table: 'appointment_availability', error: availRes.error },
  ];

  for (const { table, error } of results) {
    if (!error) continue;
    const { code, message } = getErrorMeta(error);
    const kind = classifySupabaseError(error);
    if (kind === 'missing_table') {
      diagnostic.missingTables.push(table);
    } else if (kind === 'permission_denied') {
      diagnostic.permissionErrors.push({ table, kind, code: code || null, message });
    } else {
      diagnostic.otherErrors.push({ table, kind, code: code || null, message });
    }
  }

  return {
    record: recRes.error ? null : ((recRes.data as PatientRecord | null) ?? null),
    appointments: apptRes.error ? [] : ((apptRes.data ?? []) as AppointmentItem[]),
    documents: docRes.error ? [] : ((docRes.data ?? []) as PatientDocument[]),
    messages: msgRes.error ? [] : ((msgRes.data ?? []) as PrivateMessage[]),
    availability: availRes.error ? [] : ((availRes.data ?? []) as AppointmentAvailability[]),
    migrationPending: diagnostic.missingTables.length > 0,
    diagnostic,
  };
}

export async function saveOwnPatientRecord(params: {
  patientId: string;
  isAdultAttested: boolean;
  intakeNotes: string;
}): Promise<void> {
  if (!supabase) {
    throw new Error(ENV_CONFIG.configDiagnostic || 'Client Supabase non initialisé.');
  }
  const parsed = patientRecordSchema.safeParse({
    patientId: params.patientId,
    isAdultAttested: params.isAdultAttested,
    intakeNotes: params.intakeNotes,
  });
  if (!parsed.success) {
    throw new Error(getFirstZodErrorMessage(parsed.error));
  }
  const { error } = await supabase.from('patient_records').upsert(
    {
      patient_id: parsed.data.patientId,
      is_adult_attested: parsed.data.isAdultAttested,
      intake_notes: sanitizeTextField(parsed.data.intakeNotes, 3000),
    },
    { onConflict: 'patient_id' }
  );
  if (error) throw new Error(formatPatientSupabaseError(error, 'patient_records'));
}

export async function createPatientAppointment(params: {
  patientId: string;
  mode: ConsultationMode;
  preferredDate?: string;
  motifSummary: string;
}): Promise<void> {
  if (!supabase) {
    throw new Error(ENV_CONFIG.configDiagnostic || 'Client Supabase non initialisé.');
  }
  const parsed = appointmentRequestSchema.safeParse({
    patientId: params.patientId,
    mode: params.mode,
    preferredDate: params.preferredDate,
    motifSummary: params.motifSummary,
  });
  if (!parsed.success) {
    throw new Error(getFirstZodErrorMessage(parsed.error));
  }

  const { error } = await supabase.from('appointments').insert({
    patient_id: parsed.data.patientId,
    consultation_mode: parsed.data.mode,
    preferred_date: parsed.data.preferredDate
      ? new Date(parsed.data.preferredDate).toISOString()
      : null,
    motif_summary: parsed.data.motifSummary,
  });
  if (error) throw new Error(formatPatientSupabaseError(error, 'appointments'));
}

export async function sendConfidentialMessage(params: {
  patientId: string;
  senderId: string;
  senderRole: 'patient' | 'spiritual_responsible';
  body: string;
}): Promise<void> {
  if (!supabase) {
    throw new Error(ENV_CONFIG.configDiagnostic || 'Client Supabase non initialisé.');
  }
  const parsed = confidentialMessageSchema.safeParse({
    patientId: params.patientId,
    senderId: params.senderId,
    senderRole: params.senderRole,
    body: params.body,
  });
  if (!parsed.success) {
    throw new Error(getFirstZodErrorMessage(parsed.error));
  }

  const { error } = await supabase.from('private_messages').insert({
    patient_id: parsed.data.patientId,
    sender_id: parsed.data.senderId,
    sender_role: parsed.data.senderRole,
    body: parsed.data.body,
  });
  if (error) throw new Error(formatPatientSupabaseError(error, 'private_messages'));
}

export async function fetchResponsibleQueue(): Promise<{
  appointments: AppointmentItem[];
  messages: PrivateMessage[];
  availability: AppointmentAvailability[];
  migrationPending: boolean;
}> {
  if (!supabase) {
    return { appointments: [], messages: [], availability: [], migrationPending: false };
  }
  const [apptRes, msgRes, availRes] = await Promise.all([
    supabase.from('appointments').select('*').order('created_at', { ascending: false }).limit(50),
    supabase.from('private_messages').select('*').order('created_at', { ascending: false }).limit(60),
    supabase.from('appointment_availability').select('*').order('start_at', { ascending: true }).limit(40),
  ]);

  const missing =
    isMissingTable(apptRes.error) ||
    isMissingTable(msgRes.error) ||
    isMissingTable(availRes.error);
  return {
    appointments: apptRes.error ? [] : ((apptRes.data ?? []) as AppointmentItem[]),
    messages: msgRes.error ? [] : ((msgRes.data ?? []) as PrivateMessage[]),
    availability: availRes.error ? [] : ((availRes.data ?? []) as AppointmentAvailability[]),
    migrationPending: missing,
  };
}

export async function updateAppointmentDecision(params: {
  appointmentId: string;
  responsibleId: string;
  status: AppointmentStatus;
  responsibleNote?: string;
}): Promise<void> {
  if (!supabase) {
    throw new Error(ENV_CONFIG.configDiagnostic || 'Client Supabase non initialisé.');
  }
  const { error } = await supabase
    .from('appointments')
    .update({
      responsible_id: params.responsibleId,
      status: params.status,
      responsible_note: sanitizeTextField(params.responsibleNote, 1500),
    })
    .eq('id', params.appointmentId);
  if (error) throw new Error(formatPatientSupabaseError(error, 'appointments'));
}

// -----------------------------------------------------------------------------
// 5. CENTRE DE SUPERVISION RÉEL, TÂCHES & EXPORTS CSV (ZÉRO FAUSSE STATISTIQUE)
// -----------------------------------------------------------------------------
export interface SupervisionSnapshot {
  latencyMs: number | null;
  connected: boolean;
  checkedAt: string;
  metrics: AdminPlatformMetrics | null;
  errors: SystemErrorLog[];
  auditLogs: AdminActivityLog[];
  tasks: AdminTask[];
  supportRequests: SupportRequest[];
  extendedTablesReady: boolean;
  adminTasksReady: boolean;
}

export async function fetchSupervisionSnapshot(): Promise<SupervisionSnapshot> {
  const checkedAt = new Date().toISOString();
  if (!supabase) {
    return {
      latencyMs: null,
      connected: false,
      checkedAt,
      metrics: null,
      errors: [],
      auditLogs: [],
      tasks: [],
      supportRequests: [],
      extendedTablesReady: false,
      adminTasksReady: false,
    };
  }

  const start = performance.now();
  const pingRes = await supabase.from('site_features').select('key').limit(1);
  const latencyMs = Math.round(performance.now() - start);
  const connected = !pingRes.error;

  const [metricsRes, errRes, auditRes, tasksRes, supportRes] = await Promise.all([
    supabase.rpc('get_admin_platform_metrics'),
    supabase.from('system_error_logs').select('*').order('created_at', { ascending: false }).limit(25),
    supabase.from('admin_activity_logs').select('*').order('created_at', { ascending: false }).limit(30),
    supabase.from('admin_tasks').select('*').order('created_at', { ascending: false }).limit(100),
    supabase.from('support_requests').select('*').order('created_at', { ascending: false }).limit(40),
  ]);

  const adminTasksReady = !isMissingTable(tasksRes.error);
  const extendedTablesReady = !isMissingTable(errRes.error) && adminTasksReady;

  return {
    latencyMs,
    connected,
    checkedAt,
    metrics: !metricsRes.error && metricsRes.data ? (metricsRes.data as AdminPlatformMetrics) : null,
    errors: (errRes.data ?? []) as SystemErrorLog[],
    auditLogs: (auditRes.data ?? []) as AdminActivityLog[],
    tasks: tasksRes.error ? [] : ((tasksRes.data ?? []) as AdminTask[]),
    supportRequests: (supportRes.data ?? []) as SupportRequest[],
    extendedTablesReady,
    adminTasksReady,
  };
}

export async function createAdminTask(params: {
  createdBy: string;
  title: string;
  description?: string;
  priority?: AdminTask['priority'];
  assignedTo?: string | null;
  dueAt?: string | null;
  status?: AdminTask['status'];
}): Promise<void> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const title = sanitizeTextField(params.title, 180);
  if (!title) throw new Error('Le titre de la tâche est obligatoire.');
  const { error } = await supabase.from('admin_tasks').insert({
    created_by: params.createdBy,
    title,
    description: sanitizeTextField(params.description, 2000) || null,
    priority: params.priority ?? 'normal',
    status: params.status ?? 'todo',
    assigned_to: params.assignedTo || null,
    due_at: params.dueAt || null,
  });
  if (error) throw new Error(error.message);
}

export async function updateAdminTask(
  taskId: string,
  patch: {
    title?: string;
    description?: string | null;
    priority?: AdminTask['priority'];
    status?: AdminTask['status'];
    assigned_to?: string | null;
    due_at?: string | null;
  }
): Promise<void> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const updatePayload: Record<string, unknown> = {};
  if (patch.title !== undefined) {
    const cleanTitle = sanitizeTextField(patch.title, 180);
    if (!cleanTitle) throw new Error('Le titre de la tâche est obligatoire.');
    updatePayload.title = cleanTitle;
  }
  if (patch.description !== undefined) {
    updatePayload.description = patch.description ? sanitizeTextField(patch.description, 2000) : null;
  }
  if (patch.priority !== undefined) updatePayload.priority = patch.priority;
  if (patch.status !== undefined) updatePayload.status = patch.status;
  if (patch.assigned_to !== undefined) updatePayload.assigned_to = patch.assigned_to || null;
  if (patch.due_at !== undefined) updatePayload.due_at = patch.due_at || null;
  const { error } = await supabase.from('admin_tasks').update(updatePayload).eq('id', taskId);
  if (error) throw new Error(error.message);
}

export async function updateAdminTaskStatus(taskId: string, status: AdminTask['status']): Promise<void> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { error } = await supabase.from('admin_tasks').update({ status }).eq('id', taskId);
  if (error) throw new Error(error.message);
}

export async function deleteAdminTask(taskId: string): Promise<void> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { error } = await supabase.from('admin_tasks').delete().eq('id', taskId);
  if (error) throw new Error(error.message);
}

export async function resolveSystemError(errorId: string): Promise<void> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { error } = await supabase.from('system_error_logs').update({ resolved: true }).eq('id', errorId);
  if (error) throw new Error(error.message);
}

export function buildSafeCsvContent(headers: string[], rows: (string | number | null | undefined)[][]): string {
  const escapeCell = (val: string | number | null | undefined) => {
    const str = String(val ?? '');
    const safeFormula = /^[=+\-@]/.test(str) ? `'${str}` : str;
    return `"${safeFormula.replace(/"/g, '""')}"`;
  };
  return [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join('\n');
}
