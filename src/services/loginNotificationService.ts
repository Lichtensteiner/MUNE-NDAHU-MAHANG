import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabaseClient';
import type {
  LoginAlertServiceStatus,
  LoginEventType,
  LoginNotificationEvent,
} from '../types/domain';

const SESSION_GUARD_PREFIX = 'mnm_login_notif_sent:';

export interface LoginAlertRules {
  alertsEnabled: boolean;
  newLoginsEnabled: boolean;
  adminLoginsEnabled: boolean;
  recipientEmail: string;
}

export function isValidAlertEmail(email: string): boolean {
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

/**
 * Règle pure (testable unitairement) déterminant si une alerte e-mail doit être déclenchée.
 */
export function shouldDispatchLoginAlert(
  isAdminLogin: boolean,
  rules: LoginAlertRules
): { dispatch: boolean; reason: string | null } {
  if (!rules.alertsEnabled) {
    return { dispatch: false, reason: 'alerts_disabled' };
  }
  if (!rules.newLoginsEnabled) {
    return { dispatch: false, reason: 'new_logins_disabled' };
  }
  if (isAdminLogin && !rules.adminLoginsEnabled) {
    return { dispatch: false, reason: 'admin_logins_disabled' };
  }
  if (!isValidAlertEmail(rules.recipientEmail)) {
    return { dispatch: false, reason: 'invalid_recipient_email' };
  }
  return { dispatch: true, reason: null };
}

/**
 * Clé anti-doublon déterministe basée sur l'utilisateur, le type d'événement
 * et l'horodatage last_sign_in_at (ou une fenêtre de 2 minutes).
 * Ne contient jamais de jeton, mot de passe ni donnée sensible.
 */
export function buildLoginDedupKey(
  userId: string,
  eventType: LoginEventType,
  lastSignInAt?: string | null
): string {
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

function isMissingTableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code) : '';
  const message =
    'message' in error ? String((error as { message?: unknown }).message).toLowerCase() : '';
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    message.includes('could not find the table') ||
    message.includes('does not exist')
  );
}

/**
 * Déclenche de manière asynchrone la Supabase Edge Function `notify-admin-login`.
 * Ne bloque jamais la connexion et évite les doublons par sessionStorage + dedup_key serveur.
 */
export async function triggerAdminLoginNotification(
  session: Session | null,
  explicitEventType?: LoginEventType
): Promise<void> {
  if (!supabase || !session?.user?.id || !session.access_token) return;

  const user = session.user;
  const provider =
    typeof user.app_metadata?.provider === 'string'
      ? user.app_metadata.provider.toLowerCase()
      : 'email';
  const eventType: LoginEventType =
    explicitEventType ?? (provider === 'google' ? 'oauth_login' : 'login');

  const dedupKey = buildLoginDedupKey(user.id, eventType, user.last_sign_in_at);
  const storageKey = `${SESSION_GUARD_PREFIX}${dedupKey}`;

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
      body: {
        action: 'notify',
        eventType,
        dedupKey,
      },
      headers: {
        Authorization: `Bearer ${session.access_token}`,
      },
    });
  } catch {
    // Échec réseau ou Edge Function pas encore déployée : ne jamais bloquer la connexion utilisateur
  }
}

export async function fetchLoginNotificationEvents(limit = 50): Promise<{
  events: LoginNotificationEvent[];
  migrationPending: boolean;
}> {
  if (!supabase) return { events: [], migrationPending: true };

  const { data, error } = await supabase
    .from('login_notification_events')
    .select(
      'id, user_id, user_name, user_email, auth_provider, event_type, is_admin_login, dedup_key, recipient_email, notification_status, provider_name, provider_message_id, error_detail, occurred_at, sent_at, created_at'
    )
    .order('occurred_at', { ascending: false })
    .limit(limit);

  if (error) {
    if (isMissingTableError(error)) {
      return { events: [], migrationPending: true };
    }
    return { events: [], migrationPending: false };
  }

  return {
    events: (data ?? []) as LoginNotificationEvent[],
    migrationPending: false,
  };
}

export async function fetchLoginAlertServiceStatus(): Promise<LoginAlertServiceStatus> {
  if (!supabase) {
    return {
      available: false,
      provider: 'resend',
      apiKeyConfigured: false,
      fromConfigured: false,
      dashboardUrlConfigured: false,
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
        diagnostic:
          'Edge Function notify-admin-login non déployée ou inaccessible (voir supabase/EMAIL_NOTIFICATIONS_SETUP.md).',
      };
    }
    const payload = data as {
      ok?: boolean;
      provider?: string;
      apiKeyConfigured?: boolean;
      fromConfigured?: boolean;
      dashboardUrlConfigured?: boolean;
    };
    return {
      available: Boolean(payload.ok),
      provider: payload.provider ?? 'resend',
      apiKeyConfigured: Boolean(payload.apiKeyConfigured),
      fromConfigured: Boolean(payload.fromConfigured),
      dashboardUrlConfigured: Boolean(payload.dashboardUrlConfigured),
    };
  } catch {
    return {
      available: false,
      provider: 'resend',
      apiKeyConfigured: false,
      fromConfigured: false,
      dashboardUrlConfigured: false,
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
          'Fonction serveur indisponible. Déployez supabase/functions/notify-admin-login puis réessayez.',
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
          'Événement enregistré en attente : le secret RESEND_API_KEY n’est pas encore configuré dans Supabase.',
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
