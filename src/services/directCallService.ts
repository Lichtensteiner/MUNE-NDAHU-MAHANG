import { supabase } from './supabaseClient';
import { formatCallDuration } from '../utils/webrtc';
import type {
  ActiveDirectCallInfo,
  DirectCallAccessInfo,
  DirectCallRow,
  DirectCallStartResult,
  DirectCallStatus,
  DirectCallType,
} from '../types/messaging';

export const DIRECT_CALL_RING_TIMEOUT_MS = 45_000; // 45 s avant appel manqué

const ACTIVE_STATUSES = new Set<DirectCallStatus>([
  'ringing',
  'accepted',
  'connecting',
  'connected',
]);

const TERMINAL_STATUSES = new Set<DirectCallStatus>([
  'rejected',
  'missed',
  'busy',
  'cancelled',
  'ended',
  'failed',
]);

export function isActiveCallStatus(status: DirectCallStatus): boolean {
  return ACTIVE_STATUSES.has(status);
}

export function isTerminalCallStatus(status: DirectCallStatus): boolean {
  return TERMINAL_STATUSES.has(status);
}

export function isDirectCallsMigrationMissing(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code) : '';
  const msg =
    'message' in error ? String((error as { message?: unknown }).message).toLowerCase() : '';
  return (
    code === 'PGRST205' ||
    code === 'PGRST202' ||
    code === '42P01' ||
    code === '42883' ||
    msg.includes('conversation_calls') && (msg.includes('not find') || msg.includes('does not exist')) ||
    msg.includes('initiate_direct_call') && (msg.includes('not find') || msg.includes('does not exist')) ||
    msg.includes('get_my_active_direct_call') && (msg.includes('not find') || msg.includes('does not exist'))
  );
}

function formatCallError(error: unknown): string {
  if (isDirectCallsMigrationMissing(error)) {
    return 'Activez d’abord la migration SQL 202701010001_direct_messaging_calls.sql dans Supabase SQL Editor pour débloquer les appels directs.';
  }
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message?: unknown }).message || 'Erreur lors de l’appel.');
  }
  return 'Erreur lors de l’appel.';
}

export interface CallLogDescription {
  label: string;
  tone: 'neutral' | 'missed' | 'active';
  direction: 'incoming' | 'outgoing';
  canCallBack: boolean;
}

export function describeCallLogEntry(
  call: DirectCallRow,
  currentUserId: string
): CallLogDescription {
  const isOutgoing = call.caller_id === currentUserId;
  const kindLabel = call.call_type === 'video' ? 'Appel vidéo' : 'Appel audio';
  const durationLabel =
    call.duration_seconds && call.duration_seconds > 0
      ? ` · ${formatCallDuration(call.duration_seconds)}`
      : '';

  switch (call.status) {
    case 'missed':
      return {
        label: isOutgoing ? `${kindLabel} sans réponse` : `${kindLabel} manqué`,
        tone: 'missed',
        direction: isOutgoing ? 'outgoing' : 'incoming',
        canCallBack: true,
      };
    case 'rejected':
      return {
        label: isOutgoing ? `${kindLabel} refusé` : `${kindLabel} décliné`,
        tone: 'missed',
        direction: isOutgoing ? 'outgoing' : 'incoming',
        canCallBack: true,
      };
    case 'busy':
      return {
        label: isOutgoing
          ? `${kindLabel} — correspondant occupé`
          : `${kindLabel} manqué (occupé)`,
        tone: 'missed',
        direction: isOutgoing ? 'outgoing' : 'incoming',
        canCallBack: true,
      };
    case 'cancelled':
      return {
        label: isOutgoing ? `${kindLabel} annulé` : `${kindLabel} interrompu`,
        tone: 'neutral',
        direction: isOutgoing ? 'outgoing' : 'incoming',
        canCallBack: !isOutgoing,
      };
    case 'failed':
      return {
        label: `${kindLabel} non établi`,
        tone: 'missed',
        direction: isOutgoing ? 'outgoing' : 'incoming',
        canCallBack: true,
      };
    case 'ended':
      return {
        label: `${kindLabel}${durationLabel}`,
        tone: 'neutral',
        direction: isOutgoing ? 'outgoing' : 'incoming',
        canCallBack: false,
      };
    default:
      return {
        label: `${kindLabel} en cours…`,
        tone: 'active',
        direction: isOutgoing ? 'outgoing' : 'incoming',
        canCallBack: false,
      };
  }
}

export async function initiateDirectCall(
  conversationId: string,
  callType: DirectCallType
): Promise<DirectCallStartResult> {
  if (!supabase) throw new Error('Client Supabase indisponible.');
  const { data, error } = await supabase.rpc('initiate_direct_call', {
    _conversation_id: conversationId,
    _call_type: callType,
  });

  if (error) {
    if (isDirectCallsMigrationMissing(error)) {
      return {
        ok: false,
        reason: 'migration_pending',
        call: null,
        caller_name: '',
        caller_avatar_url: null,
        callee_name: '',
        callee_avatar_url: null,
      };
    }
    throw new Error(formatCallError(error));
  }

  return data as DirectCallStartResult;
}

export async function respondToDirectCall(
  callId: string,
  decision: 'accept' | 'reject'
): Promise<{
  ok: boolean;
  call: DirectCallRow;
  peer_name: string;
  peer_avatar_url: string | null;
}> {
  if (!supabase) throw new Error('Client Supabase indisponible.');
  const { data, error } = await supabase.rpc('respond_to_direct_call', {
    _call_id: callId,
    _decision: decision,
  });
  if (error) throw new Error(formatCallError(error));
  return data as {
    ok: boolean;
    call: DirectCallRow;
    peer_name: string;
    peer_avatar_url: string | null;
  };
}

export async function updateDirectCallState(
  callId: string,
  action: 'connecting' | 'connected' | 'end' | 'missed' | 'failed',
  endReason?: string
): Promise<DirectCallRow | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('update_direct_call_state', {
    _call_id: callId,
    _action: action,
    _end_reason: endReason ?? null,
  });
  if (error) {
    if (isDirectCallsMigrationMissing(error)) return null;
    throw new Error(formatCallError(error));
  }
  return (data as DirectCallRow) ?? null;
}

export async function getDirectCallAccess(
  callId: string
): Promise<DirectCallAccessInfo> {
  if (!supabase) throw new Error('Client Supabase indisponible.');
  const { data, error } = await supabase.rpc('get_direct_call_access', {
    _call_id: callId,
  });
  if (error) throw new Error(formatCallError(error));
  const row = data as DirectCallAccessInfo | null;
  if (!row?.room_token) {
    throw new Error('Accès à la session d’appel refusé.');
  }
  return row;
}

export async function getMyActiveDirectCall(): Promise<{
  active: ActiveDirectCallInfo | null;
  migrationPending: boolean;
}> {
  if (!supabase) return { active: null, migrationPending: false };
  const { data, error } = await supabase.rpc('get_my_active_direct_call');
  if (error) {
    if (isDirectCallsMigrationMissing(error)) {
      return { active: null, migrationPending: true };
    }
    return { active: null, migrationPending: false };
  }
  if (!data) return { active: null, migrationPending: false };
  return {
    active: data as ActiveDirectCallInfo,
    migrationPending: false,
  };
}

export async function listConversationCallHistory(
  conversationId: string,
  limit = 30
): Promise<{ calls: DirectCallRow[]; migrationPending: boolean }> {
  if (!supabase) return { calls: [], migrationPending: false };
  const { data, error } = await supabase.rpc('list_conversation_call_history', {
    _conversation_id: conversationId,
    _limit: limit,
  });
  if (error) {
    if (isDirectCallsMigrationMissing(error)) {
      return { calls: [], migrationPending: true };
    }
    return { calls: [], migrationPending: false };
  }
  return {
    calls: (Array.isArray(data) ? data : []) as DirectCallRow[],
    migrationPending: false,
  };
}
