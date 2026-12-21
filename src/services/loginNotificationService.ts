import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabaseClient';
import type {
  AuthNotificationStats,
  LoginAlertServiceStatus,
  LoginEventCategory,
  LoginEventType,
  LoginNotificationEvent,
} from '../types/domain';

export const DEFAULT_ADMIN_ALERT_EMAIL = 'ludo.consulting3@gmail.com';
const SESSION_GUARD_PREFIX = 'mnm_auth_notif_sent:';

export interface LoginAlertRules {
  alertsEnabled: boolean;
  recipientEmail: string;
}

export function isValidAlertEmail(email: string): boolean {
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

/**
 * Classifie un événement d'authentification en distinguant impérativement
 * une nouvelle inscription d'une connexion normale.
 */
export function classifyAuthEvent(params: {
  provider?: string | null;
  createdAt?: string | null;
  lastSignInAt?: string | null;
}): { category: Exclude<LoginEventCategory, 'test'>; eventType: LoginEventType } {
  const provider = (params.provider ?? 'email').trim().toLowerCase();
  const isGoogle = provider === 'google';
  const createdMs = params.createdAt ? new Date(params.createdAt).getTime() : NaN;
  const signInMs = params.lastSignInAt ? new Date(params.lastSignInAt).getTime() : NaN;

  const isSignup =
    Number.isFinite(createdMs) && Number.isFinite(signInMs)
      ? Math.abs(signInMs - createdMs) <= 90_000
      : false;

  if (isSignup) {
    return {
      category: 'signup',
      eventType: isGoogle ? 'signup_google' : 'signup_email',
    };
  }
  return {
    category: 'login',
    eventType: isGoogle ? 'login_google' : 'login_email',
  };
}

/**
 * Règle simple déterminant si une notification e-mail doit être envoyée.
 */
export function shouldDispatchLoginAlert(
  rules: LoginAlertRules
): { dispatch: boolean; reason: string | null } {
  if (!rules.alertsEnabled) {
    return { dispatch: false, reason: 'alerts_disabled' };
  }
  if (!isValidAlertEmail(rules.recipientEmail)) {
    return { dispatch: false, reason: 'invalid_recipient_email' };
  }
  return { dispatch: true, reason: null };
}

/**
 * Clé anti-doublon déterministe (inscription unique ou fenêtre de 2 min pour connexion).
 * Ne contient jamais de mot de passe ni de jeton.
 */
export function buildLoginDedupKey(
  userId: string,
  eventType: LoginEventType,
  lastSignInAt?: string | null
): string {
  if (eventType === 'signup_email' || eventType === 'signup_google') {
    return `srv:signup:${userId}`;
  }
  if (lastSignInAt) {
    const parsed = new Date(lastSignInAt);
    if (!Number.isNaN(parsed.getTime())) {
      const bucket = Math.floor(parsed.getTime() / 120000);
      return `${userId}:${eventType}:${bucket}`;
    }
  }
  const bucket = Math.floor(Date.now() / 120000);
  return `${userId}:${eventType}:${bucket}`;
}

export function formatGabonDateAndTime(iso: string): { date: string; time: string } {
  try {
    const dt = new Date(iso);
    const date = new Intl.DateTimeFormat('fr-FR', {
      dateStyle: 'medium',
      timeZone: 'Africa/Libreville',
    }).format(dt);
    const time = new Intl.DateTimeFormat('fr-FR', {
      timeStyle: 'medium',
      timeZone: 'Africa/Libreville',
    }).format(dt);
    return { date, time: `${time} (Africa/Libreville)` };
  } catch {
    return { date: iso, time: 'Africa/Libreville' };
  }
}

function isMissingObjectError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code) : '';
  const message =
    'message' in error ? String((error as { message?: unknown }).message).toLowerCase() : '';
  return (
    code === 'PGRST205' ||
    code === 'PGRST202' ||
    code === '42P01' ||
    code === '42703' ||
    message.includes('could not find the table') ||
    message.includes('does not exist')
  );
}

/**
 * Relais non bloquant vers la Supabase Edge Function `notify-admin-login`.
 * Ne transmet aucune donnée falsifiable : le serveur lit l'événement du trigger
 * PostgreSQL ou vérifie directement le compte via Supabase Auth.
 */
export async function triggerAdminLoginNotification(
  session: Session | null
): Promise<void> {
  if (!supabase || !session?.user?.id || !session.access_token) return;

  const user = session.user;
  const signInStamp = user.last_sign_in_at ?? user.created_at ?? '';
  const storageKey = `${SESSION_GUARD_PREFIX}${user.id}:${signInStamp}`;

  if (typeof window !== 'undefined') {
    try {
      if (window.sessionStorage.getItem(storageKey)) {
        return;
      }
      window.sessionStorage.setItem(storageKey, '1');
    } catch {
      // ignore storage quota / privacy mode
    }
  }

  try {
    await supabase.functions.invoke('notify-admin-login', {
      body: { action: 'notify' },
      headers: {
        Authorization: `Bearer ${session.access_token}`,
      },
    });
  } catch {
    // Ne bloque jamais la connexion utilisateur en cas d'indisponibilité réseau/Resend
  }
}

export async function fetchLoginNotificationEvents(limit = 50): Promise<{
  events: LoginNotificationEvent[];
  migrationPending: boolean;
}> {
  if (!supabase) return { events: [], migrationPending: true };

  const extendedSelect =
    'id, user_id, user_name, user_email, auth_provider, event_type, event_category, event_source, event_status, is_admin_login, dedup_key, recipient_email, notification_status, provider_name, provider_message_id, error_detail, occurred_at, sent_at, created_at';
  const legacySelect =
    'id, user_id, user_name, user_email, auth_provider, event_type, is_admin_login, dedup_key, recipient_email, notification_status, provider_name, provider_message_id, error_detail, occurred_at, sent_at, created_at';

  const { data, error } = await supabase
    .from('login_notification_events')
    .select(extendedSelect)
    .order('occurred_at', { ascending: false })
    .limit(limit);

  if (!error) {
    return { events: (data ?? []) as LoginNotificationEvent[], migrationPending: false };
  }

  if (isMissingObjectError(error)) {
    const fallback = await supabase
      .from('login_notification_events')
      .select(legacySelect)
      .order('occurred_at', { ascending: false })
      .limit(limit);
    if (!fallback.error) {
      return { events: (fallback.data ?? []) as LoginNotificationEvent[], migrationPending: true };
    }
    return { events: [], migrationPending: true };
  }

  return { events: [], migrationPending: false };
}

export async function fetchAuthNotificationStats(days = 30): Promise<AuthNotificationStats | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('get_auth_notification_stats', { p_days: days });
  if (error || !data) return null;
  return data as AuthNotificationStats;
}

export async function fetchLoginAlertServiceStatus(): Promise<LoginAlertServiceStatus> {
  if (!supabase) {
    return {
      available: false,
      provider: 'resend',
      apiKeyConfigured: false,
      fromConfigured: false,
      dashboardUrlConfigured: false,
      webhookSecretConfigured: false,
      diagnostic: 'Client Supabase non initialisé.',
    };
  }

  try {
    const { data, error } = await supabase.functions.invoke('notify-admin-login', {
      body: { action: 'status' },
    });
    if (error || !data) {
      return {
        available: false,
        provider: 'resend',
        apiKeyConfigured: false,
        fromConfigured: false,
        dashboardUrlConfigured: false,
        webhookSecretConfigured: false,
        diagnostic:
          'Fonction serveur notify-admin-login non déployée ou inaccessible (voir supabase/EMAIL_NOTIFICATIONS_SETUP.md).',
      };
    }
    const payload = data as Partial<LoginAlertServiceStatus> & { ok?: boolean };
    return {
      available: Boolean(payload.ok),
      provider: payload.provider ?? 'resend',
      apiKeyConfigured: Boolean(payload.apiKeyConfigured),
      fromConfigured: Boolean(payload.fromConfigured),
      dashboardUrlConfigured: Boolean(payload.dashboardUrlConfigured),
      webhookSecretConfigured: Boolean(payload.webhookSecretConfigured),
    };
  } catch {
    return {
      available: false,
      provider: 'resend',
      apiKeyConfigured: false,
      fromConfigured: false,
      dashboardUrlConfigured: false,
      webhookSecretConfigured: false,
      diagnostic: 'Impossible de joindre la fonction serveur notify-admin-login.',
    };
  }
}

export async function sendTestLoginAlert(): Promise<{
  ok: boolean;
  status: string;
  message: string;
}> {
  if (!supabase) {
    return { ok: false, status: 'unavailable', message: 'Client Supabase non initialisé.' };
  }

  try {
    const { data, error } = await supabase.functions.invoke('notify-admin-login', {
      body: { action: 'test' },
    });
    if (error) {
      return {
        ok: false,
        status: 'failed',
        message:
          'Fonction serveur indisponible. Déployez notify-admin-login puis réessayez.',
      };
    }

    const payload = (data ?? {}) as {
      ok?: boolean;
      status?: string;
      reason?: string;
      error?: string;
    };

    if (payload.status === 'sent') {
      return {
        ok: true,
        status: 'sent',
        message: 'E-mail de test envoyé avec succès à l’adresse administrateur.',
      };
    }
    if (payload.reason === 'resend_api_key_missing') {
      return {
        ok: false,
        status: 'pending',
        message:
          'En attente : la clé API Resend n’est pas encore configurée dans les secrets serveur Supabase.',
      };
    }
    if (payload.reason === 'resend_from_missing') {
      return {
        ok: false,
        status: 'pending',
        message:
          'En attente : l’adresse expéditrice vérifiée Resend n’est pas encore configurée dans les secrets Supabase.',
      };
    }
    if (payload.status === 'skipped') {
      return {
        ok: false,
        status: 'skipped',
        message:
          payload.reason ??
          'Test ignoré : vérifiez l’adresse e-mail destinataire dans les paramètres.',
      };
    }

    return {
      ok: Boolean(payload.ok),
      status: payload.status ?? 'failed',
      message: payload.error ?? 'Échec de l’envoi de l’e-mail de test.',
    };
  } catch {
    return {
      ok: false,
      status: 'failed',
      message: 'Erreur réseau lors de l’appel au service d’envoi.',
    };
  }
}

export async function retryNotificationEvent(eventId: string): Promise<{
  ok: boolean;
  status: string;
  message: string;
}> {
  if (!supabase) {
    return { ok: false, status: 'unavailable', message: 'Client Supabase non initialisé.' };
  }
  try {
    const { data, error } = await supabase.functions.invoke('notify-admin-login', {
      body: { action: 'retry_event', eventId },
    });
    if (error || !data) {
      return { ok: false, status: 'failed', message: 'Impossible de relancer cette notification.' };
    }
    const payload = data as { ok?: boolean; status?: string; error?: string; reason?: string };
    if (payload.status === 'sent') {
      return { ok: true, status: 'sent', message: 'Notification renvoyée avec succès.' };
    }
    return {
      ok: false,
      status: payload.status ?? 'failed',
      message: payload.error ?? payload.reason ?? 'Échec de la nouvelle tentative.',
    };
  } catch {
    return { ok: false, status: 'failed', message: 'Erreur réseau lors de la nouvelle tentative.' };
  }
}
