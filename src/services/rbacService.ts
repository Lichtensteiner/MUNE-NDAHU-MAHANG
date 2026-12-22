import { supabase } from './supabaseClient';
import {
  isProtectedDirectionRole,
  normalizeRoleList,
} from '../config/permissions';
import type {
  AccountStatus,
  AuditLogEntry,
  DirectionChangeActionType,
  DirectionChangeRequest,
  OfficialRole,
  PatientAccessRequest,
  PatientAccessScope,
  PatientCareAssignment,
} from '../types/domain';

function isMissingRbacObjectError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code) : '';
  const msg = 'message' in error ? String((error as { message?: unknown }).message).toLowerCase() : '';
  return (
    code === 'PGRST205' ||
    code === 'PGRST202' ||
    code === '42P01' ||
    code === '42883' ||
    msg.includes('could not find the table') ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist')
  );
}

export async function manageUserRoleWithAudit(params: {
  actorId: string;
  targetUserId: string;
  role: OfficialRole;
  operation: 'grant' | 'revoke';
  justification?: string;
}): Promise<{ roles: OfficialRole[]; usedLegacyFallback: boolean }> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');

  if (params.operation === 'revoke' && params.role === 'member') {
    throw new Error('Le rôle de base member est conservé pour tout compte actif.');
  }
  if (params.operation === 'revoke' && isProtectedDirectionRole(params.role)) {
    throw new Error(
      'Le retrait d’un rôle de direction (administrator / spiritual_responsible) exige la procédure exceptionnelle auditée (double contrôle).'
    );
  }

  const { data, error } = await supabase.rpc('direction_manage_user_role', {
    _target_user_id: params.targetUserId,
    _role: params.role,
    _operation: params.operation,
    _justification: params.justification?.trim() || null,
  });

  if (!error && data && typeof data === 'object' && 'roles' in data) {
    const rawRoles = Array.isArray((data as { roles?: unknown }).roles)
      ? ((data as { roles: unknown[] }).roles)
      : [];
    return { roles: normalizeRoleList(rawRoles), usedLegacyFallback: false };
  }

  if (error && !isMissingRbacObjectError(error)) {
    throw new Error(error.message);
  }

  // Fallback rétrocompatible si la migration SQL 202612270001 n'est pas encore exécutée
  throw new Error(
    'La fonction sécurisée direction_manage_user_role n’est pas encore déployée sur Supabase. Veuillez d’abord examiner puis exécuter la migration 202612270001_rbac_five_roles_and_audit.sql.'
  );
}

export async function updateAccountStatusWithAudit(params: {
  actorId: string;
  targetUserId: string;
  targetRoles: OfficialRole[];
  status: AccountStatus;
  justification?: string;
}): Promise<void> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');

  if (params.actorId === params.targetUserId && params.status !== 'active') {
    throw new Error('Vous ne pouvez pas suspendre ou archiver votre propre compte.');
  }
  if (
    params.targetRoles.some((r) => isProtectedDirectionRole(r)) &&
    params.status !== 'active'
  ) {
    throw new Error(
      'La suspension ou l’archivage d’un compte de direction exige la procédure exceptionnelle auditée.'
    );
  }

  const { error } = await supabase.rpc('direction_set_account_status', {
    _target_user_id: params.targetUserId,
    _new_status: params.status,
    _justification: params.justification?.trim() || null,
  });

  if (error) {
    if (isMissingRbacObjectError(error)) {
      throw new Error(
        'La fonction direction_set_account_status nécessite la migration 202612270001_rbac_five_roles_and_audit.sql.'
      );
    }
    throw new Error(error.message);
  }
}

export async function fetchAuditLogs(limit = 80): Promise<{
  entries: AuditLogEntry[];
  migrationPending: boolean;
}> {
  if (!supabase) return { entries: [], migrationPending: true };
  const { data, error } = await supabase
    .from('audit_logs')
    .select(
      'id, actor_id, actor_roles, target_user_id, action, resource_type, resource_id, previous_value, new_value, justification, is_exceptional, created_at'
    )
    .order('created_at', { ascending: false })
    .limit(Math.max(10, Math.min(200, limit)));

  if (error) {
    if (isMissingRbacObjectError(error)) {
      return { entries: [], migrationPending: true };
    }
    throw new Error(error.message);
  }
  return { entries: (data ?? []) as AuditLogEntry[], migrationPending: false };
}

export async function fetchDirectionChangeRequests(): Promise<{
  requests: DirectionChangeRequest[];
  migrationPending: boolean;
}> {
  if (!supabase) return { requests: [], migrationPending: true };
  const { data, error } = await supabase
    .from('direction_change_requests')
    .select(
      'id, requested_by, target_user_id, action_type, target_role, justification, status, reviewed_by, review_note, created_at, reviewed_at'
    )
    .order('created_at', { ascending: false })
    .limit(100);

  if (error) {
    if (isMissingRbacObjectError(error)) {
      return { requests: [], migrationPending: true };
    }
    throw new Error(error.message);
  }
  return { requests: (data ?? []) as DirectionChangeRequest[], migrationPending: false };
}

export async function requestExceptionalDirectionChange(params: {
  targetUserId: string;
  actionType: DirectionChangeActionType;
  targetRole: 'spiritual_responsible' | 'administrator' | null;
  justification: string;
}): Promise<string> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const trimmed = params.justification.trim();
  if (trimmed.length < 20) {
    throw new Error('Une justification écrite détaillée (minimum 20 caractères) est obligatoire.');
  }

  const { data, error } = await supabase.rpc('direction_request_exceptional_change', {
    _target_user_id: params.targetUserId,
    _action_type: params.actionType,
    _target_role: params.targetRole,
    _justification: trimmed,
  });

  if (error) {
    if (isMissingRbacObjectError(error)) {
      throw new Error(
        'La procédure exceptionnelle de direction nécessite la migration 202612270001_rbac_five_roles_and_audit.sql.'
      );
    }
    throw new Error(error.message);
  }
  return String(data);
}

export async function reviewExceptionalDirectionChange(params: {
  requestId: string;
  approve: boolean;
  reviewNote: string;
}): Promise<void> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { error } = await supabase.rpc('direction_review_exceptional_change', {
    _request_id: params.requestId,
    _approve: params.approve,
    _review_note: params.reviewNote.trim(),
  });
  if (error) throw new Error(error.message);
}

export async function fetchPatientCareAssignments(): Promise<{
  assignments: PatientCareAssignment[];
  accessRequests: PatientAccessRequest[];
  migrationPending: boolean;
}> {
  if (!supabase) return { assignments: [], accessRequests: [], migrationPending: true };
  const [assignRes, reqRes] = await Promise.all([
    supabase
      .from('patient_care_assignments')
      .select(
        'id, patient_id, assigned_user_id, allowed_scopes, patient_consented, granted_by, status, expires_at, revoked_at, note, created_at, updated_at'
      )
      .order('created_at', { ascending: false })
      .limit(100),
    supabase
      .from('patient_access_requests')
      .select(
        'id, actor_id, patient_id, requested_scopes, justification, status, reviewed_by, review_note, expires_at, created_at, reviewed_at'
      )
      .order('created_at', { ascending: false })
      .limit(100),
  ]);

  if (isMissingRbacObjectError(assignRes.error) || isMissingRbacObjectError(reqRes.error)) {
    return { assignments: [], accessRequests: [], migrationPending: true };
  }
  return {
    assignments: (assignRes.data ?? []) as PatientCareAssignment[],
    accessRequests: (reqRes.data ?? []) as PatientAccessRequest[],
    migrationPending: false,
  };
}

export async function requestExceptionalPatientAccess(params: {
  patientId: string;
  scopes: PatientAccessScope[];
  justification: string;
}): Promise<string> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  if (params.justification.trim().length < 20) {
    throw new Error('Une justification écrite détaillée (minimum 20 caractères) est obligatoire.');
  }
  if (params.scopes.length === 0) {
    throw new Error('Sélectionnez au moins un périmètre strictement nécessaire.');
  }

  const { data, error } = await supabase.rpc('request_exceptional_patient_access', {
    _patient_id: params.patientId,
    _scopes: params.scopes,
    _justification: params.justification.trim(),
  });
  if (error) {
    if (isMissingRbacObjectError(error)) {
      throw new Error(
        'La procédure d’accès exceptionnel patient nécessite la migration 202612270001_rbac_five_roles_and_audit.sql.'
      );
    }
    throw new Error(error.message);
  }
  return String(data);
}

export async function reviewExceptionalPatientAccess(params: {
  requestId: string;
  approve: boolean;
  reviewNote: string;
  durationHours?: number;
}): Promise<void> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { error } = await supabase.rpc('review_exceptional_patient_access', {
    _request_id: params.requestId,
    _approve: params.approve,
    _review_note: params.reviewNote.trim(),
    _duration_hours: params.durationHours ?? 24,
  });
  if (error) throw new Error(error.message);
}

export async function revokePatientCareAssignment(assignmentId: string): Promise<void> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { error } = await supabase
    .from('patient_care_assignments')
    .update({ status: 'revoked', revoked_at: new Date().toISOString() })
    .eq('id', assignmentId);
  if (error) throw new Error(error.message);
}

export async function grantPatientCareAssignment(params: {
  patientId: string;
  assignedUserId: string;
  allowedScopes: PatientAccessScope[];
  patientConsented: boolean;
  note?: string;
}): Promise<void> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  if (params.allowedScopes.length === 0) {
    throw new Error('Sélectionnez au moins un périmètre d’accompagnement.');
  }
  const { error } = await supabase.from('patient_care_assignments').upsert(
    {
      patient_id: params.patientId,
      assigned_user_id: params.assignedUserId,
      allowed_scopes: params.allowedScopes,
      patient_consented: params.patientConsented,
      status: 'active',
      revoked_at: null,
      note: params.note?.trim() || null,
    },
    { onConflict: 'patient_id,assigned_user_id' }
  );
  if (error) {
    if (isMissingRbacObjectError(error)) {
      throw new Error(
        'La table patient_care_assignments nécessite la migration 202612270001_rbac_five_roles_and_audit.sql.'
      );
    }
    throw new Error(error.message);
  }
}
