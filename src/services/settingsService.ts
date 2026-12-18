import { supabase } from './supabaseClient';
import type { SiteSetting, SiteSettingsHistoryEntry } from '../types/domain';

export type SaveSettingOutcome =
  | { status: 'saved'; setting: SiteSetting }
  | {
      status: 'conflict';
      currentVersion: number;
      currentValue: string;
      updatedAt: string;
    };

const SENSITIVE_KEY_PATTERNS = ['secret', 'password', 'token', 'private_key', 'service_role'];

export function isPotentiallySecretSettingKey(key: string): boolean {
  const lower = key.toLowerCase();
  return SENSITIVE_KEY_PATTERNS.some((p) => lower.includes(p));
}

export async function saveSettingWithConflictCheck(params: {
  userId: string;
  key: string;
  value: string;
  expectedVersion: number;
  note?: string;
}): Promise<SaveSettingOutcome> {
  if (!supabase) {
    throw new Error('Client Supabase non initialisé.');
  }

  const cleanValue = params.value.trim().slice(0, 4000);
  if (isPotentiallySecretSettingKey(params.key)) {
    throw new Error('Les secrets techniques ne doivent jamais être enregistrés dans site_settings.');
  }

  // Tentative atomique via RPC 202612180001
  const { data: rpcData, error: rpcError } = await supabase.rpc('save_site_setting_with_version', {
    _key: params.key,
    _value: cleanValue,
    _expected_version: params.expectedVersion,
    _note: params.note ?? 'Sauvegarde automatique',
  });

  if (!rpcError && rpcData && typeof rpcData === 'object') {
    const payload = rpcData as {
      conflict?: boolean;
      current_version?: number;
      current_value?: string;
      updated_at?: string;
      setting?: SiteSetting;
    };
    if (payload.conflict) {
      return {
        status: 'conflict',
        currentVersion: payload.current_version ?? params.expectedVersion + 1,
        currentValue: payload.current_value ?? '',
        updatedAt: payload.updated_at ?? new Date().toISOString(),
      };
    }
    if (payload.setting) {
      return { status: 'saved', setting: payload.setting };
    }
  }

  // Rétrocompatibilité contrôlée si la RPC 202612180001 n'est pas encore déployée
  const msg = rpcError?.message?.toLowerCase() ?? '';
  if (
    rpcError &&
    !msg.includes('could not find the function') &&
    !msg.includes('does not exist')
  ) {
    throw new Error(rpcError.message);
  }

  const { data: updated, error: updateErr } = await supabase
    .from('site_settings')
    .update({ value: cleanValue, updated_by: params.userId })
    .eq('key', params.key)
    .select('*')
    .single();

  if (updateErr) {
    throw new Error(updateErr.message);
  }

  return { status: 'saved', setting: updated as SiteSetting };
}

export async function fetchSiteSettingsHistory(limit = 50): Promise<SiteSettingsHistoryEntry[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('site_settings_history')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error || !data) return [];
  return data as SiteSettingsHistoryEntry[];
}

export async function restoreSiteSettingVersion(historyId: string): Promise<SiteSetting> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { data, error } = await supabase.rpc('restore_site_setting_from_history', {
    _history_id: historyId,
  });
  if (error) throw new Error(error.message);
  return data as SiteSetting;
}
