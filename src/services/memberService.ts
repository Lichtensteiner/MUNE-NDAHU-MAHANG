import type { User } from '@supabase/supabase-js';
import { supabase } from './supabaseClient';
import { getFirstZodErrorMessage, profileUpdateSchema } from '../utils/validation';
import { normalizeAppRole, normalizeRoleList } from '../config/permissions';
import type {
  AppRole,
  ConsentType,
  MemberBundle,
  MemberProfile,
  PreferencesUpdatePayload,
  ProfileUpdatePayload,
  UserActivityLog,
  UserConsent,
  UserPreferences,
  UserRoleRecord,
} from '../types/domain';

export function sanitizeAvatarUrl(rawUrl?: unknown): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function sanitizeTextField(value: string | null | undefined, maxLen: number): string | null {
  if (!value) return null;
  const cleaned = value.trim().slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : null;
}

function isMissingTableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code) : '';
  const message = 'message' in error ? String((error as { message?: unknown }).message).toLowerCase() : '';
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    message.includes('could not find the table') ||
    message.includes('does not exist')
  );
}

export function buildFallbackProfileFromUser(user: User): MemberProfile {
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const appMeta = (user.app_metadata ?? {}) as Record<string, unknown>;

  const rawName =
    (typeof meta.full_name === 'string' && meta.full_name) ||
    (typeof meta.name === 'string' && meta.name) ||
    (user.email ? user.email.split('@')[0] : 'Membre MUNE NDAHU MAHANG');

  const avatar = sanitizeAvatarUrl(meta.avatar_url ?? meta.picture);
  const provider =
    typeof appMeta.provider === 'string' && appMeta.provider.trim()
      ? appMeta.provider
      : 'email';

  const nowIso = new Date().toISOString();

  return {
    id: user.id,
    full_name: sanitizeTextField(rawName, 120),
    email: user.email ?? null,
    avatar_url: avatar,
    phone: null,
    country: null,
    city: null,
    account_status: 'active',
    profile_completed: false,
    auth_provider: provider,
    created_at: user.created_at ?? nowIso,
    updated_at: user.updated_at ?? nowIso,
    last_login_at: user.last_sign_in_at ?? nowIso,
  };
}

export function defaultPreferences(userId: string): UserPreferences {
  return {
    user_id: userId,
    language: 'fr',
    notification_email: true,
    notification_push: false,
    theme: 'ivory',
    display_density: 'comfortable',
    reduce_animations: false,
    privacy_flags: {
      show_profile_to_members: false,
      allow_location_share: false,
    },
    version: 1,
  };
}

export async function fetchMemberBundle(user: User): Promise<MemberBundle> {
  const fallbackProfile = buildFallbackProfileFromUser(user);
  const fallbackBundle: MemberBundle = {
    profile: fallbackProfile,
    roles: ['member'],
    roleRecords: [],
    preferences: defaultPreferences(user.id),
    activities: [],
    consents: [],
    migrationPending: false,
  };

  if (!supabase) {
    return { ...fallbackBundle, migrationPending: true };
  }

  const [profileRes, rolesRes, prefsRes, logsRes, consentsRes] = await Promise.all([
    supabase
      .from('profiles')
      .select(
        'id, full_name, email, avatar_url, phone, country, city, account_status, profile_completed, auth_provider, created_at, updated_at, last_login_at'
      )
      .eq('id', user.id)
      .maybeSingle(),
    supabase
      .from('user_roles')
      .select('id, user_id, role, granted_by, created_at')
      .eq('user_id', user.id),
    supabase
      .from('user_preferences')
      .select('id, user_id, language, notification_email, notification_push, theme, created_at, updated_at')
      .eq('user_id', user.id)
      .maybeSingle(),
    supabase
      .from('user_activity_logs')
      .select('id, user_id, activity_type, description, created_at')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(20),
    supabase
      .from('user_consents')
      .select('id, user_id, consent_type, consent_version, accepted, accepted_at, withdrawn_at, created_at')
      .eq('user_id', user.id),
  ]);

  const anyMissingTable =
    isMissingTableError(profileRes.error) ||
    isMissingTableError(rolesRes.error) ||
    isMissingTableError(prefsRes.error) ||
    isMissingTableError(logsRes.error) ||
    isMissingTableError(consentsRes.error);

  if (anyMissingTable) {
    return {
      ...fallbackBundle,
      migrationPending: true,
    };
  }

  const profileData = profileRes.data as MemberProfile | null;
  const resolvedProfile: MemberProfile = profileData
    ? {
        ...profileData,
        avatar_url: sanitizeAvatarUrl(profileData.avatar_url) ?? fallbackProfile.avatar_url,
        full_name: profileData.full_name ?? fallbackProfile.full_name,
        email: profileData.email ?? fallbackProfile.email,
      }
    : fallbackProfile;

  const roleRecords: UserRoleRecord[] = [];
  for (const rawRecord of (rolesRes.data ?? []) as UserRoleRecord[]) {
    const normalized = normalizeAppRole(rawRecord.role);
    if (normalized) {
      roleRecords.push({ ...rawRecord, role: normalized });
    }
  }
  const extractedRoles = normalizeRoleList(roleRecords.map((r) => r.role));
  const resolvedRoles: AppRole[] = extractedRoles.length > 0 ? extractedRoles : ['member'];

  const prefsData = prefsRes.data as UserPreferences | null;
  const resolvedPrefs = prefsData
    ? { ...defaultPreferences(user.id), ...prefsData }
    : defaultPreferences(user.id);

  const activities = (logsRes.data ?? []) as UserActivityLog[];
  const consents = (consentsRes.data ?? []) as UserConsent[];

  return {
    profile: resolvedProfile,
    roles: resolvedRoles,
    roleRecords,
    preferences: resolvedPrefs,
    activities,
    consents,
    migrationPending: false,
  };
}

export async function logSafeActivity(
  userId: string,
  activityType: string,
  description: string
): Promise<void> {
  if (!supabase) return;
  const safeType = sanitizeTextField(activityType, 80);
  const safeDesc = sanitizeTextField(description, 500);
  if (!safeType || !safeDesc) return;

  await supabase.from('user_activity_logs').insert({
    user_id: userId,
    activity_type: safeType,
    description: safeDesc,
  });
}

export async function updateMemberProfile(
  userId: string,
  payload: ProfileUpdatePayload
): Promise<MemberProfile> {
  if (!supabase) {
    throw new Error('Client Supabase non initialisé.');
  }

  const parsed = profileUpdateSchema.safeParse({
    full_name: payload.full_name,
    phone: payload.phone,
    country: payload.country,
    city: payload.city,
  });
  if (!parsed.success) {
    throw new Error(getFirstZodErrorMessage(parsed.error));
  }

  const fullName = parsed.data.full_name;
  const phone = sanitizeTextField(parsed.data.phone, 30);
  const country = sanitizeTextField(parsed.data.country, 80);
  const city = sanitizeTextField(parsed.data.city, 80);
  const completed = Boolean(fullName && (phone || country || city));

  const { data, error } = await supabase
    .from('profiles')
    .update({
      full_name: fullName,
      phone,
      country,
      city,
      profile_completed: completed,
    })
    .eq('id', userId)
    .select(
      'id, full_name, email, avatar_url, phone, country, city, account_status, profile_completed, auth_provider, created_at, updated_at, last_login_at'
    )
    .single();

  if (error) {
    if (isMissingTableError(error)) {
      throw new Error(
        'La table profiles n’est pas encore déployée sur Supabase. Exécutez la migration SQL 202612170001_google_auth_and_members.sql.'
      );
    }
    throw new Error(error.message);
  }

  await logSafeActivity(userId, 'profile_updated', 'Mise à jour de la fiche personnelle membre.');
  return data as MemberProfile;
}

export async function updateMemberPreferences(
  userId: string,
  payload: PreferencesUpdatePayload
): Promise<UserPreferences> {
  if (!supabase) {
    throw new Error('Client Supabase non initialisé.');
  }

  const safeTheme: 'ivory' | 'dark' | 'auto' =
    payload.theme === 'dark' || payload.theme === 'auto' ? payload.theme : 'ivory';
  const safeLanguage: 'fr' | 'en' | 'ja' | 'zh' | 'es' =
    payload.language === 'en' ||
    payload.language === 'ja' ||
    payload.language === 'zh' ||
    payload.language === 'es'
      ? payload.language
      : 'fr';

  const basePayload = {
    user_id: userId,
    language: safeLanguage,
    notification_email: Boolean(payload.notification_email),
    notification_push: Boolean(payload.notification_push),
    theme: safeTheme,
  };

  const extendedPayload = {
    ...basePayload,
    ...(payload.display_density ? { display_density: payload.display_density } : {}),
    ...(typeof payload.reduce_animations === 'boolean'
      ? { reduce_animations: payload.reduce_animations }
      : {}),
    ...(payload.privacy_flags ? { privacy_flags: payload.privacy_flags } : {}),
  };

  let { data, error } = await supabase
    .from('user_preferences')
    .upsert(extendedPayload, { onConflict: 'user_id' })
    .select('id, user_id, language, notification_email, notification_push, theme, created_at, updated_at')
    .single();

  // Rétrocompatibilité si 202612180001 ou 202612210001 n'est pas encore exécutée
  if (error) {
    const msg = error.message.toLowerCase();
    if (
      msg.includes('column') ||
      msg.includes('user_preferences_theme_check') ||
      msg.includes('user_preferences_language_check')
    ) {
      const fallbackTheme = safeTheme === 'dark' ? 'dark' : 'ivory';
      const fallbackLang = safeLanguage === 'en' ? 'en' : 'fr';
      const retry = await supabase
        .from('user_preferences')
        .upsert(
          { ...basePayload, theme: fallbackTheme, language: fallbackLang },
          { onConflict: 'user_id' }
        )
        .select('id, user_id, language, notification_email, notification_push, theme, created_at, updated_at')
        .single();
      data = retry.data;
      error = retry.error;
    }
  }

  if (error) {
    if (isMissingTableError(error)) {
      throw new Error(
        'La table user_preferences n’est pas encore déployée sur Supabase. Exécutez la migration SQL.'
      );
    }
    throw new Error(error.message);
  }

  await logSafeActivity(userId, 'preferences_updated', 'Modification des préférences de langue, thème ou notification.');
  return data as UserPreferences;
}

export async function saveMemberConsent(
  userId: string,
  consentType: ConsentType,
  accepted: boolean,
  consentVersion = '2026-12'
): Promise<UserConsent> {
  if (!supabase) {
    throw new Error('Client Supabase non initialisé.');
  }

  const nowIso = new Date().toISOString();
  const { data, error } = await supabase
    .from('user_consents')
    .upsert(
      {
        user_id: userId,
        consent_type: consentType,
        consent_version: consentVersion,
        accepted,
        accepted_at: accepted ? nowIso : null,
        withdrawn_at: accepted ? null : nowIso,
      },
      { onConflict: 'user_id,consent_type,consent_version' }
    )
    .select('id, user_id, consent_type, consent_version, accepted, accepted_at, withdrawn_at, created_at')
    .single();

  if (error) {
    if (isMissingTableError(error)) {
      throw new Error(
        'La table user_consents n’est pas encore déployée sur Supabase. Exécutez la migration SQL.'
      );
    }
    throw new Error(error.message);
  }

  await logSafeActivity(
    userId,
    'consent_updated',
    `${accepted ? 'Acceptation' : 'Retrait'} du consentement ${consentType} (v${consentVersion}).`
  );

  return data as UserConsent;
}
