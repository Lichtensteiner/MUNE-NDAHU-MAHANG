// ==============================================================================
// SUPABASE EDGE FUNCTION : notify-admin-login (version simplifiée)
// Projet : MUNE NDAHU MAHANG — C.I.T.R.A.B. (Ntoum, Gabon)
// Envoie automatiquement un e-mail via Resend à l'adresse administrateur
// (par défaut : ludo.consulting3@gmail.com) lors de :
//   - une nouvelle inscription (Google ou e-mail)
//   - une nouvelle connexion (Google ou e-mail/mot de passe)
//
// Sécurité :
// - Déclenchée par trigger PostgreSQL (pg_net + x-webhook-secret) OU relais
//   serveur authentifié via JWT Supabase (auth.getUser).
// - Ignore toute donnée falsifiable (aucun eventType / dedupKey client lu).
// - Aucun mot de passe, access token, refresh token ni clé API envoyé.
// - Déduplication stricte côté serveur (inscription unique + cooldown 120 s).
//
// Secrets Supabase requis (NE JAMAIS mettre côté frontend) :
//   - RESEND_API_KEY
//   - RESEND_FROM_EMAIL (adresse expéditrice vérifiée chez Resend)
//   - AUTH_NOTIFY_WEBHOOK_SECRET (secret partagé avec Vault pour pg_net)
//   - ADMIN_DASHBOARD_URL (lien vers Administration → Notifications et sécurité)
//   - ALLOWED_ORIGINS (optionnel, CSV d'origines autorisées)
//   - SUPABASE_URL (injecté automatiquement)
//   - SUPABASE_SERVICE_ROLE_KEY (injecté automatiquement)
// ==============================================================================

import { createClient, type SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
];

const DEFAULT_ADMIN_RECIPIENT = 'ludo.consulting3@gmail.com';
const COOLDOWN_SECONDS = 120;
const SIGNUP_WINDOW_MS = 90_000;

interface NotificationEventRow {
  id: string;
  user_id: string;
  user_name: string | null;
  user_email: string | null;
  auth_provider: string;
  event_type: string;
  event_category: string;
  event_source: string;
  event_status: string;
  is_admin_login: boolean;
  dedup_key: string;
  recipient_email: string | null;
  notification_status: string;
  occurred_at: string;
}

interface SimpleAlertConfig {
  alertsEnabled: boolean;
  recipientEmail: string;
}

function constantTimeEquals(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function getAllowedOrigin(request: Request): string {
  const origin = request.headers.get('origin') ?? '';
  const configuredRaw = Deno.env.get('ALLOWED_ORIGINS') ?? '';
  const configured = configuredRaw
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);
  const adminUrl = Deno.env.get('ADMIN_DASHBOARD_URL') ?? '';
  try {
    if (adminUrl) configured.push(new URL(adminUrl).origin);
  } catch {
    // ignore malformed env
  }
  const allowlist = new Set([...DEFAULT_ALLOWED_ORIGINS, ...configured]);
  if (origin && allowlist.has(origin)) {
    return origin;
  }
  if (
    configured.length === 0 &&
    (origin.endsWith('.vercel.app') || origin.endsWith('.netlify.app') || origin.endsWith('.run.app'))
  ) {
    return origin;
  }
  return configured[0] ?? 'http://localhost:3000';
}

function buildCorsHeaders(request: Request): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': getAllowedOrigin(request),
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-webhook-secret',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function isValidEmail(email: string): boolean {
  const trimmed = email.trim();
  if (!trimmed || trimmed.length > 254) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed);
}

function formatGabonDateTime(iso: string): string {
  try {
    const dt = new Date(iso);
    const formatted = new Intl.DateTimeFormat('fr-FR', {
      dateStyle: 'full',
      timeStyle: 'medium',
      timeZone: 'Africa/Libreville',
    }).format(dt);
    return `${formatted} (Africa/Libreville)`;
  } catch {
    return `${iso} (Africa/Libreville)`;
  }
}

function formatMethodLabel(provider: string, category: string): string {
  const lower = provider.trim().toLowerCase();
  if (lower === 'google') return 'Google';
  if (category === 'signup') return 'e-mail';
  return 'e-mail/mot de passe';
}

function buildEmailSubject(category: string): string {
  if (category === 'test') return 'Test de notification – MUNE NDAHU MAHANG';
  if (category === 'signup') return 'Nouvelle inscription – MUNE NDAHU MAHANG';
  return 'Nouvelle connexion – MUNE NDAHU MAHANG';
}

function buildEmailHtml(params: {
  userId: string;
  userName: string | null;
  userEmail: string;
  occurredAt: string;
  authProvider: string;
  eventCategory: string;
  dashboardUrl: string;
}): string {
  const isSignup = params.eventCategory === 'signup';
  const isTest = params.eventCategory === 'test';

  const safeId = escapeHtml(params.userId);
  const safeName = escapeHtml(params.userName?.trim() || 'Non renseigné');
  const safeEmail = escapeHtml(params.userEmail);
  const safeMethod = escapeHtml(formatMethodLabel(params.authProvider, params.eventCategory));
  const safeDateTime = escapeHtml(formatGabonDateTime(params.occurredAt));
  const safeUrl = escapeHtml(params.dashboardUrl);

  const methodHeading = isSignup ? 'Méthode d’inscription' : 'Méthode de connexion';
  const statusLabel = isTest
    ? 'Test administrateur'
    : isSignup
      ? 'Nouvelle inscription'
      : 'Connexion réussie';
  const title = isTest
    ? 'Test de notification'
    : isSignup
      ? 'Nouvelle inscription'
      : 'Nouvelle connexion';
  const accentColor = isSignup ? '#1B4332' : '#A68438';
  const intro = isTest
    ? 'Ce message confirme que les notifications par e-mail de MUNE NDAHU MAHANG fonctionnent correctement.'
    : isSignup
      ? 'Un nouvel utilisateur vient de créer un compte sur MUNE NDAHU MAHANG – C.I.T.R.A.B.'
      : 'Une connexion réussie vient d’être enregistrée sur MUNE NDAHU MAHANG – C.I.T.R.A.B.';

  return `<!doctype html>
<html lang="fr">
  <head>
    <meta charset="UTF-8" />
    <title>${escapeHtml(title)} – MUNE NDAHU MAHANG</title>
  </head>
  <body style="margin:0;padding:0;background-color:#F8F6F0;font-family:'Plus Jakarta Sans',Arial,sans-serif;color:#111411;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F8F6F0;padding:28px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background-color:#FFFFFF;border:1px solid #DFDAD0;border-radius:10px;overflow:hidden;">
            <tr>
              <td style="background-color:#111411;padding:20px 24px;border-bottom:3px solid ${accentColor};">
                <p style="margin:0;font-size:11px;letter-spacing:0.16em;text-transform:uppercase;color:#A68438;">
                  C.I.T.R.A.B. · Ntoum, Gabon
                </p>
                <h1 style="margin:5px 0 0;font-size:20px;font-family:Georgia,serif;font-weight:600;color:#F8F6F0;">
                  MUNE NDAHU MAHANG
                </h1>
              </td>
            </tr>
            <tr>
              <td style="padding:24px;">
                <h2 style="margin:0 0 10px;font-size:19px;font-family:Georgia,serif;color:#111411;">
                  ${escapeHtml(title)}
                </h2>
                <p style="margin:0 0 18px;font-size:13px;line-height:1.6;color:#5C4033;">
                  ${escapeHtml(intro)}
                </p>

                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F8F6F0;border:1px solid #DFDAD0;border-radius:8px;padding:14px 16px;font-size:13px;">
                  <tr>
                    <td style="padding:6px 0;color:#78655A;width:44%;">Nom</td>
                    <td style="padding:6px 0;color:#111411;font-weight:600;">${safeName}</td>
                  </tr>
                  <tr>
                    <td style="padding:6px 0;color:#78655A;border-top:1px solid #EFECE4;">Adresse e-mail</td>
                    <td style="padding:6px 0;color:#111411;border-top:1px solid #EFECE4;">${safeEmail}</td>
                  </tr>
                  <tr>
                    <td style="padding:6px 0;color:#78655A;border-top:1px solid #EFECE4;">Identifiant Supabase</td>
                    <td style="padding:6px 0;color:#111411;font-family:monospace;font-size:12px;border-top:1px solid #EFECE4;">${safeId}</td>
                  </tr>
                  <tr>
                    <td style="padding:6px 0;color:#78655A;border-top:1px solid #EFECE4;">${escapeHtml(methodHeading)}</td>
                    <td style="padding:6px 0;color:#111411;font-weight:600;border-top:1px solid #EFECE4;">${safeMethod}</td>
                  </tr>
                  <tr>
                    <td style="padding:6px 0;color:#78655A;border-top:1px solid #EFECE4;">Date et heure</td>
                    <td style="padding:6px 0;color:#111411;border-top:1px solid #EFECE4;">${safeDateTime}</td>
                  </tr>
                  <tr>
                    <td style="padding:6px 0;color:#78655A;border-top:1px solid #EFECE4;">Statut</td>
                    <td style="padding:6px 0;color:#1B4332;font-weight:700;border-top:1px solid #EFECE4;">${escapeHtml(statusLabel)}</td>
                  </tr>
                </table>

                <div style="margin:22px 0 6px;">
                  <a href="${safeUrl}" style="display:inline-block;background-color:#1B4332;color:#F8F6F0;text-decoration:none;font-size:12px;font-weight:600;padding:10px 18px;border-radius:6px;border:1px solid #A68438;">
                    Ouvrir Notifications et sécurité
                  </a>
                </div>
                <p style="margin:12px 0 0;font-size:11px;line-height:1.5;color:#78655A;">
                  Aucun mot de passe, jeton d’accès ni donnée confidentielle n’est inclus dans cet e-mail.
                </p>
              </td>
            </tr>
            <tr>
              <td style="background-color:#111411;padding:14px 24px;font-size:11px;color:#C9C2B2;text-align:center;">
                © 2026 MUNE NDAHU MAHANG — C.I.T.R.A.B. · Notification automatique
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

async function sendViaResend(params: {
  apiKey: string;
  from: string;
  to: string;
  subject: string;
  html: string;
}): Promise<{ ok: boolean; id?: string; error?: string }> {
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${params.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: params.from,
        to: [params.to],
        subject: params.subject,
        html: params.html,
      }),
    });

    if (!response.ok) {
      const bodyText = await response.text().catch(() => '');
      return {
        ok: false,
        error: `HTTP ${response.status}: ${bodyText.slice(0, 260)}`,
      };
    }

    const json = (await response.json().catch(() => ({}))) as { id?: string };
    return { ok: true, id: json.id };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message.slice(0, 260) : 'Erreur réseau Resend.',
    };
  }
}

async function loadAlertConfig(admin: SupabaseClient): Promise<SimpleAlertConfig> {
  const { data: rows } = await admin
    .from('site_settings')
    .select('key, value')
    .in('key', ['login_alerts_enabled', 'login_alerts_recipient_email']);

  const map = new Map<string, string>();
  for (const r of (rows ?? []) as Array<{ key: string; value: string }>) {
    map.set(r.key, String(r.value ?? '').trim());
  }

  return {
    alertsEnabled: (map.get('login_alerts_enabled') ?? 'true').toLowerCase() === 'true',
    recipientEmail: map.has('login_alerts_recipient_email')
      ? (map.get('login_alerts_recipient_email') ?? '')
      : DEFAULT_ADMIN_RECIPIENT,
  };
}

async function deliverRecordedEvent(params: {
  admin: SupabaseClient;
  row: NotificationEventRow;
  resendApiKey: string;
  resendFrom: string;
  dashboardUrl: string;
  recipientEmail: string;
}): Promise<{ ok: boolean; status: string; reason?: string; error?: string }> {
  const { admin, row, resendApiKey, resendFrom, dashboardUrl } = params;
  const recipient = (params.recipientEmail || row.recipient_email || '').trim();

  if (row.notification_status === 'sent') {
    return { ok: true, status: 'sent', reason: 'already_sent' };
  }
  if (!isValidEmail(recipient)) {
    await admin
      .from('login_notification_events')
      .update({
        notification_status: 'skipped',
        error_detail: 'Adresse destinataire absente ou invalide.',
      })
      .eq('id', row.id);
    return { ok: false, status: 'skipped', reason: 'invalid_recipient_email' };
  }
  if (!resendApiKey) {
    await admin
      .from('login_notification_events')
      .update({
        notification_status: 'pending',
        error_detail: 'Clé API Resend non configurée dans les secrets Supabase.',
      })
      .eq('id', row.id);
    return { ok: false, status: 'pending', reason: 'resend_api_key_missing' };
  }
  if (!resendFrom) {
    await admin
      .from('login_notification_events')
      .update({
        notification_status: 'pending',
        error_detail: 'Adresse expéditrice vérifiée Resend (RESEND_FROM_EMAIL) non configurée.',
      })
      .eq('id', row.id);
    return { ok: false, status: 'pending', reason: 'resend_from_missing' };
  }

  const subject = buildEmailSubject(row.event_category);
  const html = buildEmailHtml({
    userId: row.user_id,
    userName: row.user_name,
    userEmail: row.user_email || 'inconnu',
    occurredAt: row.occurred_at,
    authProvider: row.auth_provider,
    eventCategory: row.event_category,
    dashboardUrl,
  });

  const sendResult = await sendViaResend({
    apiKey: resendApiKey,
    from: resendFrom,
    to: recipient,
    subject,
    html,
  });

  if (sendResult.ok) {
    await admin
      .from('login_notification_events')
      .update({
        notification_status: 'sent',
        recipient_email: recipient,
        provider_message_id: sendResult.id ?? null,
        sent_at: new Date().toISOString(),
        error_detail: null,
      })
      .eq('id', row.id);
    return { ok: true, status: 'sent' };
  }

  await admin
    .from('login_notification_events')
    .update({
      notification_status: 'failed',
      error_detail: (sendResult.error ?? 'Échec d’envoi Resend.').slice(0, 500),
    })
    .eq('id', row.id);

  return { ok: false, status: 'failed', error: sendResult.error ?? 'Échec d’envoi Resend.' };
}

Deno.serve(async (request: Request) => {
  const corsHeaders = buildCorsHeaders(request);

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (request.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Méthode non autorisée.' }), {
      status: 405,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(
      JSON.stringify({ error: 'Configuration serveur Supabase manquante.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  let body: {
    action?: 'notify' | 'status' | 'test' | 'dispatch_event' | 'retry_event';
    eventId?: string;
  } = {};
  try {
    body = (await request.json()) ?? {};
  } catch {
    body = {};
  }
  const action = body.action ?? 'notify';

  const resendApiKey = (Deno.env.get('RESEND_API_KEY') ?? '').trim();
  const resendFrom = (Deno.env.get('RESEND_FROM_EMAIL') ?? '').trim();
  const webhookSecret = (Deno.env.get('AUTH_NOTIFY_WEBHOOK_SECRET') ?? '').trim();
  const dashboardUrl = (
    Deno.env.get('ADMIN_DASHBOARD_URL') ??
    'https://mune-ndahu-mahang.vercel.app/administration?section=notifications_security'
  ).trim();

  // Authentification par secret webhook interne (trigger PostgreSQL pg_net)
  const incomingWebhookSecret = (request.headers.get('x-webhook-secret') ?? '').trim();
  const isWebhookAuthorized = Boolean(
    webhookSecret && incomingWebhookSecret && constantTimeEquals(webhookSecret, incomingWebhookSecret)
  );

  // Sinon, vérification cryptographique du JWT Supabase
  let verifiedUser: Awaited<ReturnType<typeof admin.auth.getUser>>['data']['user'] = null;
  let isAdmin = false;

  if (!isWebhookAuthorized) {
    const authHeader = request.headers.get('Authorization') ?? '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    if (!token) {
      return new Response(JSON.stringify({ error: 'Authentification requise.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const { data: userData, error: userErr } = await admin.auth.getUser(token);
    if (userErr || !userData?.user) {
      return new Response(JSON.stringify({ error: 'Session invalide ou expirée.' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    verifiedUser = userData.user;
    const { data: roleRows } = await admin
      .from('user_roles')
      .select('role')
      .eq('user_id', verifiedUser.id);
    isAdmin = (roleRows ?? []).some((r) => {
      const role = String((r as { role: string }).role);
      return role === 'administrator' || role === 'spiritual_responsible' || role === 'responsible';
    });
  }

  // ---- ACTION 1 : STATUS (admin uniquement) ----
  if (action === 'status') {
    if (!isAdmin && !isWebhookAuthorized) {
      return new Response(JSON.stringify({ error: 'Accès réservé aux administrateurs.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    return new Response(
      JSON.stringify({
        ok: true,
        provider: 'resend',
        apiKeyConfigured: Boolean(resendApiKey),
        fromConfigured: Boolean(resendFrom),
        dashboardUrlConfigured: Boolean(dashboardUrl),
        webhookSecretConfigured: Boolean(webhookSecret),
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  const config = await loadAlertConfig(admin);

  // ---- ACTION 2 : DISPATCH_EVENT (webhook serveur uniquement) ----
  if (action === 'dispatch_event') {
    if (!isWebhookAuthorized) {
      return new Response(JSON.stringify({ error: 'Réservé aux déclencheurs serveur autorisés.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (!body.eventId) {
      return new Response(JSON.stringify({ error: 'eventId requis.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const { data: row } = await admin
      .from('login_notification_events')
      .select('*')
      .eq('id', body.eventId)
      .maybeSingle();
    if (!row) {
      return new Response(JSON.stringify({ error: 'Événement introuvable.' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (!config.alertsEnabled) {
      await admin
        .from('login_notification_events')
        .update({
          notification_status: 'skipped',
          error_detail: 'Notifications désactivées dans les paramètres.',
        })
        .eq('id', body.eventId);
      return new Response(JSON.stringify({ ok: true, status: 'skipped', reason: 'alerts_disabled' }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const result = await deliverRecordedEvent({
      admin,
      row: row as NotificationEventRow,
      resendApiKey,
      resendFrom,
      dashboardUrl,
      recipientEmail: config.recipientEmail,
    });
    return new Response(JSON.stringify(result), {
      status: result.ok || result.status === 'pending' || result.status === 'skipped' ? 200 : 502,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  // ---- ACTION 3 : RETRY_EVENT (admin uniquement) ----
  if (action === 'retry_event') {
    if (!isAdmin && !isWebhookAuthorized) {
      return new Response(JSON.stringify({ error: 'Accès réservé aux administrateurs.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (!body.eventId) {
      return new Response(JSON.stringify({ error: 'eventId requis.' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const { data: row } = await admin
      .from('login_notification_events')
      .select('*')
      .eq('id', body.eventId)
      .maybeSingle();
    if (!row) {
      return new Response(JSON.stringify({ error: 'Événement introuvable.' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const result = await deliverRecordedEvent({
      admin,
      row: row as NotificationEventRow,
      resendApiKey,
      resendFrom,
      dashboardUrl,
      recipientEmail: config.recipientEmail,
    });
    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  // ---- ACTION 4 : TEST (admin uniquement) ----
  if (action === 'test') {
    if (!isAdmin || !verifiedUser) {
      return new Response(JSON.stringify({ error: 'Accès réservé aux administrateurs.' }), {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const skipReason = !isValidEmail(config.recipientEmail)
      ? 'Adresse e-mail administrateur destinataire absente ou invalide.'
      : null;

    const userName =
      (typeof verifiedUser.user_metadata?.full_name === 'string'
        ? verifiedUser.user_metadata.full_name
        : verifiedUser.email?.split('@')[0]) ?? 'Administrateur';
    const occurredAt = new Date().toISOString();

    const { data: insertedRow, error: insertErr } = await admin
      .from('login_notification_events')
      .insert({
        user_id: verifiedUser.id,
        user_name: userName,
        user_email: verifiedUser.email ?? 'admin@citrag.org',
        auth_provider: 'email',
        event_type: 'test_alert',
        event_category: 'test',
        event_source: 'admin_test',
        event_status: 'test',
        is_admin_login: true,
        dedup_key: `test:${verifiedUser.id}:${Date.now()}`,
        recipient_email: isValidEmail(config.recipientEmail) ? config.recipientEmail : null,
        notification_status: skipReason ? 'skipped' : 'pending',
        provider_name: 'resend',
        error_detail: skipReason,
        occurred_at: occurredAt,
      })
      .select('*')
      .single();

    if (insertErr || !insertedRow) {
      return new Response(JSON.stringify({ ok: false, status: 'failed', error: 'Enregistrement impossible.' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (skipReason) {
      return new Response(JSON.stringify({ ok: false, status: 'skipped', reason: skipReason }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const delivered = await deliverRecordedEvent({
      admin,
      row: insertedRow as NotificationEventRow,
      resendApiKey,
      resendFrom,
      dashboardUrl,
      recipientEmail: config.recipientEmail,
    });
    return new Response(JSON.stringify(delivered), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  // ---- ACTION 5 : NOTIFY (relais vérifié côté serveur, sans confiance client) ----
  if (!verifiedUser) {
    return new Response(JSON.stringify({ error: 'Authentification requise.' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  // 1) Si le trigger PostgreSQL a déjà enregistré un événement en attente pour cet utilisateur, on l'envoie.
  const { data: pendingTriggerRows } = await admin
    .from('login_notification_events')
    .select('*')
    .eq('user_id', verifiedUser.id)
    .eq('notification_status', 'pending')
    .eq('event_source', 'server_trigger')
    .order('occurred_at', { ascending: false })
    .limit(1);

  if (pendingTriggerRows && pendingTriggerRows.length > 0) {
    if (!config.alertsEnabled) {
      await admin
        .from('login_notification_events')
        .update({
          notification_status: 'skipped',
          error_detail: 'Notifications désactivées dans les paramètres.',
        })
        .eq('id', (pendingTriggerRows[0] as NotificationEventRow).id);
      return new Response(JSON.stringify({ ok: true, status: 'skipped', reason: 'alerts_disabled' }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const result = await deliverRecordedEvent({
      admin,
      row: pendingTriggerRows[0] as NotificationEventRow,
      resendApiKey,
      resendFrom,
      dashboardUrl,
      recipientEmail: config.recipientEmail,
    });
    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  // 2) Fallback sécurisé si pg_net n'est pas configuré : déduit tout depuis auth.users (verifiedUser).
  const authProvider = (
    typeof verifiedUser.app_metadata?.provider === 'string'
      ? verifiedUser.app_metadata.provider
      : 'email'
  ).toLowerCase();
  const isGoogle = authProvider === 'google';
  const createdMs = new Date(verifiedUser.created_at).getTime();
  const lastSignInMs = verifiedUser.last_sign_in_at
    ? new Date(verifiedUser.last_sign_in_at).getTime()
    : createdMs;
  const isSignup =
    Number.isFinite(createdMs) && Number.isFinite(lastSignInMs)
      ? Math.abs(lastSignInMs - createdMs) <= SIGNUP_WINDOW_MS
      : false;

  const eventCategory = isSignup ? 'signup' : 'login';
  const eventType = isSignup
    ? isGoogle
      ? 'signup_google'
      : 'signup_email'
    : isGoogle
      ? 'login_google'
      : 'login_email';
  const dedupKey = isSignup
    ? `srv:signup:${verifiedUser.id}`
    : `srv:login:${verifiedUser.id}:${Math.floor(lastSignInMs / 1000)}`;

  const skipReason = !config.alertsEnabled
    ? 'Notifications désactivées dans les paramètres.'
    : !isValidEmail(config.recipientEmail)
      ? 'Adresse e-mail administrateur destinataire absente ou invalide.'
      : null;

  if (!skipReason && !isSignup) {
    const cutoffIso = new Date(Date.now() - COOLDOWN_SECONDS * 1000).toISOString();
    const { data: recentRows } = await admin
      .from('login_notification_events')
      .select('id')
      .eq('user_id', verifiedUser.id)
      .in('notification_status', ['sent', 'pending'])
      .gte('occurred_at', cutoffIso)
      .limit(1);

    if (recentRows && recentRows.length > 0) {
      return new Response(
        JSON.stringify({ ok: true, status: 'skipped', reason: 'cooldown_active' }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
  }

  const userName =
    typeof verifiedUser.user_metadata?.full_name === 'string'
      ? verifiedUser.user_metadata.full_name
      : typeof verifiedUser.user_metadata?.name === 'string'
        ? verifiedUser.user_metadata.name
        : null;

  const { data: insertedRow, error: insertErr } = await admin
    .from('login_notification_events')
    .insert({
      user_id: verifiedUser.id,
      user_name: userName,
      user_email: verifiedUser.email ?? 'inconnu',
      auth_provider: authProvider,
      event_type: eventType,
      event_category: eventCategory,
      event_source: 'server_verified',
      event_status: 'succeeded',
      is_admin_login: isAdmin,
      dedup_key: dedupKey,
      recipient_email: isValidEmail(config.recipientEmail) ? config.recipientEmail : null,
      notification_status: skipReason ? 'skipped' : 'pending',
      provider_name: 'resend',
      error_detail: skipReason,
      occurred_at: new Date(lastSignInMs).toISOString(),
    })
    .select('*')
    .single();

  if (insertErr) {
    if (insertErr.code === '23505') {
      return new Response(
        JSON.stringify({ ok: true, status: 'skipped', reason: 'duplicate_event' }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    return new Response(
      JSON.stringify({ ok: false, error: 'Impossible d’enregistrer l’événement.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  if (skipReason) {
    return new Response(
      JSON.stringify({ ok: true, status: 'skipped', reason: skipReason }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  const delivered = await deliverRecordedEvent({
    admin,
    row: insertedRow as NotificationEventRow,
    resendApiKey,
    resendFrom,
    dashboardUrl,
    recipientEmail: config.recipientEmail,
  });

  return new Response(JSON.stringify(delivered), {
    status: 200,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
});
