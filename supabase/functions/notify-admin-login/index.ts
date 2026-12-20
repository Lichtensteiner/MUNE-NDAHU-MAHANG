// ==============================================================================
// SUPABASE EDGE FUNCTION : notify-admin-login
// Projet : MUNE NDAHU MAHANG — C.I.T.R.A.G. (Ntoum, Gabon)
// Envoie une notification e-mail HTML institutionnelle à l'administrateur
// via Resend après authentification réussie (e-mail ou Google OAuth).
//
// Secrets Supabase requis (NE JAMAIS mettre côté frontend) :
//   - RESEND_API_KEY
//   - RESEND_FROM_EMAIL (ex: "MUNE NDAHU MAHANG <notifications@votre-domaine.org>")
//   - ADMIN_DASHBOARD_URL (ex: "https://votre-site.netlify.app/administration")
//   - ALLOWED_ORIGINS (optionnel, CSV d'origines autorisées)
//   - SUPABASE_URL (injecté automatiquement par Supabase)
//   - SUPABASE_SERVICE_ROLE_KEY (injecté automatiquement par Supabase)
// ==============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
];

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
  // Autorise uniquement les déploiements Netlify / AI Studio si aucune liste stricte n'est définie
  if (
    configured.length === 0 &&
    (origin.endsWith('.netlify.app') || origin.endsWith('.run.app'))
  ) {
    return origin;
  }
  return configured[0] ?? 'http://localhost:3000';
}

function buildCorsHeaders(request: Request): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': getAllowedOrigin(request),
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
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

function formatGabonDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat('fr-FR', {
      dateStyle: 'full',
      timeStyle: 'medium',
      timeZone: 'Africa/Libreville',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function providerLabel(provider: string): string {
  const lower = provider.toLowerCase();
  if (lower === 'google') return 'Google OAuth';
  if (lower === 'email') return 'E-mail et mot de passe';
  return provider;
}

function eventLabel(eventType: string): string {
  switch (eventType) {
    case 'oauth_login':
      return 'Connexion via Google';
    case 'signup_login':
      return 'Première connexion après inscription';
    case 'test_alert':
      return 'Test de notification administrateur';
    default:
      return 'Connexion utilisateur';
  }
}

function buildEmailHtml(params: {
  userName: string | null;
  userEmail: string;
  occurredAt: string;
  authProvider: string;
  eventType: string;
  isAdminLogin: boolean;
  dashboardUrl: string;
}): string {
  const safeName = escapeHtml(params.userName || 'Non renseigné');
  const safeEmail = escapeHtml(params.userEmail);
  const safeDate = escapeHtml(formatGabonDate(params.occurredAt));
  const safeProvider = escapeHtml(providerLabel(params.authProvider));
  const safeEvent = escapeHtml(eventLabel(params.eventType));
  const safeRoleNote = params.isAdminLogin
    ? 'Compte disposant de droits administrateur'
    : 'Compte utilisateur standard';
  const safeUrl = escapeHtml(params.dashboardUrl);

  return `<!doctype html>
<html lang="fr">
  <head>
    <meta charset="UTF-8" />
    <title>Nouvelle connexion détectée – MUNE NDAHU MAHANG</title>
  </head>
  <body style="margin:0;padding:0;background-color:#F8F6F0;font-family:'Plus Jakarta Sans',Arial,sans-serif;color:#111411;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F8F6F0;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#FFFFFF;border:1px solid #DFDAD0;border-radius:12px;overflow:hidden;">
            <tr>
              <td style="background-color:#111411;padding:24px 28px;border-bottom:3px solid #A68438;">
                <p style="margin:0;font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:#A68438;">
                  Institution C.I.T.R.A.G. · Ntoum, Gabon
                </p>
                <h1 style="margin:6px 0 0;font-size:22px;font-family:Georgia,serif;font-weight:600;color:#F8F6F0;">
                  MUNE NDAHU MAHANG
                </h1>
              </td>
            </tr>
            <tr>
              <td style="padding:28px;">
                <p style="margin:0 0 8px;font-size:12px;text-transform:uppercase;letter-spacing:0.12em;color:#1B4332;font-weight:600;">
                  Alerte de sécurité
                </p>
                <h2 style="margin:0 0 16px;font-size:20px;font-family:Georgia,serif;color:#111411;">
                  Nouvelle connexion détectée
                </h2>
                <p style="margin:0 0 20px;font-size:14px;line-height:1.6;color:#5C4033;">
                  Une authentification réussie vient d’être enregistrée sur la plateforme officielle
                  <strong>MUNE NDAHU MAHANG – C.I.T.R.A.G.</strong>
                </p>

                <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#F8F6F0;border:1px solid #DFDAD0;border-radius:8px;padding:16px 18px;font-size:13px;">
                  <tr>
                    <td style="padding:6px 0;color:#78655A;width:42%;">Utilisateur</td>
                    <td style="padding:6px 0;color:#111411;font-weight:600;">${safeName}</td>
                  </tr>
                  <tr>
                    <td style="padding:6px 0;color:#78655A;border-top:1px solid #EFECE4;">Adresse e-mail</td>
                    <td style="padding:6px 0;color:#111411;border-top:1px solid #EFECE4;">${safeEmail}</td>
                  </tr>
                  <tr>
                    <td style="padding:6px 0;color:#78655A;border-top:1px solid #EFECE4;">Date et heure (Gabon)</td>
                    <td style="padding:6px 0;color:#111411;border-top:1px solid #EFECE4;">${safeDate}</td>
                  </tr>
                  <tr>
                    <td style="padding:6px 0;color:#78655A;border-top:1px solid #EFECE4;">Authentification</td>
                    <td style="padding:6px 0;color:#111411;border-top:1px solid #EFECE4;">${safeProvider}</td>
                  </tr>
                  <tr>
                    <td style="padding:6px 0;color:#78655A;border-top:1px solid #EFECE4;">Type d’événement</td>
                    <td style="padding:6px 0;color:#111411;border-top:1px solid #EFECE4;">${safeEvent}</td>
                  </tr>
                  <tr>
                    <td style="padding:6px 0;color:#78655A;border-top:1px solid #EFECE4;">Profil</td>
                    <td style="padding:6px 0;color:#1B4332;font-weight:600;border-top:1px solid #EFECE4;">${safeRoleNote}</td>
                  </tr>
                </table>

                <div style="margin:24px 0 8px;">
                  <a href="${safeUrl}" style="display:inline-block;background-color:#1B4332;color:#F8F6F0;text-decoration:none;font-size:13px;font-weight:600;padding:12px 22px;border-radius:6px;border:1px solid #A68438;">
                    Ouvrir le tableau de bord administrateur
                  </a>
                </div>
                <p style="margin:14px 0 0;font-size:11px;line-height:1.5;color:#78655A;">
                  Aucun mot de passe, jeton de session ni secret d’authentification n’est transmis dans ce message.
                </p>
              </td>
            </tr>
            <tr>
              <td style="background-color:#111411;padding:16px 28px;font-size:11px;color:#C9C2B2;text-align:center;">
                © 2026 MUNE NDAHU MAHANG — Institution C.I.T.R.A.G. · Notification système automatique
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

  const authHeader = request.headers.get('Authorization') ?? '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    return new Response(JSON.stringify({ error: 'Jeton d’authentification requis.' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  // Vérification cryptographique côté serveur de l'utilisateur connecté
  const { data: userData, error: userErr } = await admin.auth.getUser(token);
  if (userErr || !userData?.user) {
    return new Response(JSON.stringify({ error: 'Session invalide ou expirée.' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const verifiedUser = userData.user;
  let body: {
    action?: 'notify' | 'status' | 'test';
    eventType?: string;
    dedupKey?: string;
  } = {};
  try {
    body = (await request.json()) ?? {};
  } catch {
    body = {};
  }

  const action = body.action ?? 'notify';

  // Lecture des rôles réels de l'utilisateur en base
  const { data: roleRows } = await admin
    .from('user_roles')
    .select('role')
    .eq('user_id', verifiedUser.id);
  const roles = (roleRows ?? []).map((r) => String((r as { role: string }).role));
  const isAdmin = roles.includes('administrator');

  const resendApiKey = (Deno.env.get('RESEND_API_KEY') ?? '').trim();
  const resendFrom = (
    Deno.env.get('RESEND_FROM_EMAIL') ?? 'MUNE NDAHU MAHANG <onboarding@resend.dev>'
  ).trim();
  const dashboardUrl = (
    Deno.env.get('ADMIN_DASHBOARD_URL') ?? 'https://mune-ndahu-mahang.netlify.app/administration'
  ).trim();

  // Action STATUS (administrateur uniquement)
  if (action === 'status') {
    if (!isAdmin) {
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
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  // Chargement des paramètres de notification depuis site_settings
  const { data: settingsRows } = await admin
    .from('site_settings')
    .select('key, value')
    .in('key', [
      'login_alerts_enabled',
      'login_alerts_recipient_email',
      'login_alerts_new_logins_enabled',
      'login_alerts_admin_logins_enabled',
      'login_alerts_cooldown_seconds',
    ]);

  const settings = new Map<string, string>();
  for (const row of (settingsRows ?? []) as Array<{ key: string; value: string }>) {
    settings.set(row.key, String(row.value ?? '').trim());
  }

  const alertsEnabled = (settings.get('login_alerts_enabled') ?? 'true') === 'true';
  const newLoginsEnabled = (settings.get('login_alerts_new_logins_enabled') ?? 'true') === 'true';
  const adminLoginsEnabled = (settings.get('login_alerts_admin_logins_enabled') ?? 'false') === 'true';
  const recipientEmail = settings.get('login_alerts_recipient_email') ?? '';
  const cooldownRaw = Number(settings.get('login_alerts_cooldown_seconds') ?? '120');
  const cooldownSeconds = Number.isFinite(cooldownRaw)
    ? Math.min(3600, Math.max(30, Math.trunc(cooldownRaw)))
    : 120;

  // Profil (nom lisible)
  const { data: profileRow } = await admin
    .from('profiles')
    .select('full_name, email, auth_provider')
    .eq('id', verifiedUser.id)
    .maybeSingle();

  const userName =
    (profileRow as { full_name?: string | null } | null)?.full_name ??
    (typeof verifiedUser.user_metadata?.full_name === 'string'
      ? verifiedUser.user_metadata.full_name
      : typeof verifiedUser.user_metadata?.name === 'string'
        ? verifiedUser.user_metadata.name
        : null);
  const userEmail =
    verifiedUser.email ??
    (profileRow as { email?: string | null } | null)?.email ??
    'inconnu';
  const authProvider =
    (typeof verifiedUser.app_metadata?.provider === 'string'
      ? verifiedUser.app_metadata.provider
      : (profileRow as { auth_provider?: string | null } | null)?.auth_provider) ?? 'email';

  const isTest = action === 'test';
  if (isTest && !isAdmin) {
    return new Response(JSON.stringify({ error: 'Accès réservé aux administrateurs.' }), {
      status: 403,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const safeEventType = isTest
    ? 'test_alert'
    : body.eventType === 'oauth_login' || body.eventType === 'signup_login'
      ? body.eventType
      : authProvider.toLowerCase() === 'google'
        ? 'oauth_login'
        : 'login';

  const bucket = Math.floor(Date.now() / (cooldownSeconds * 1000));
  const rawDedup =
    typeof body.dedupKey === 'string' && body.dedupKey.trim()
      ? body.dedupKey.trim().slice(0, 140)
      : `${verifiedUser.id}:${safeEventType}:${bucket}`;
  const dedupKey = isTest ? `test:${verifiedUser.id}:${Date.now()}` : `login:${rawDedup}`;
  const occurredAt = new Date().toISOString();

  // Vérification des règles de déclenchement (sauf test explicite)
  let skipReason: string | null = null;
  if (!isTest) {
    if (!alertsEnabled) {
      skipReason = 'Alertes de connexion désactivées dans les paramètres.';
    } else if (!newLoginsEnabled) {
      skipReason = 'Alertes sur nouvelles connexions désactivées.';
    } else if (isAdmin && !adminLoginsEnabled) {
      skipReason = 'Alertes sur connexions administrateurs désactivées.';
    }
  }
  if (!skipReason && !isValidEmail(recipientEmail)) {
    skipReason = 'Adresse e-mail administrateur destinataire absente ou invalide.';
  }

  // Protection anti-abus / délai minimal par utilisateur (hors test)
  if (!skipReason && !isTest) {
    const cutoffIso = new Date(Date.now() - cooldownSeconds * 1000).toISOString();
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

  // Insertion préalable avec clé unique dedup_key (empêche tout doublon concurrent)
  const initialStatus = skipReason ? 'skipped' : resendApiKey ? 'pending' : 'pending';
  const { data: insertedRow, error: insertErr } = await admin
    .from('login_notification_events')
    .insert({
      user_id: verifiedUser.id,
      user_name: userName,
      user_email: userEmail,
      auth_provider: authProvider,
      event_type: safeEventType,
      is_admin_login: isAdmin,
      dedup_key: dedupKey,
      recipient_email: isValidEmail(recipientEmail) ? recipientEmail : null,
      notification_status: initialStatus,
      provider_name: 'resend',
      error_detail: skipReason ?? (!resendApiKey ? 'RESEND_API_KEY non configuré dans les secrets Supabase.' : null),
      occurred_at: occurredAt,
    })
    .select('id')
    .single();

  if (insertErr) {
    if (insertErr.code === '23505') {
      return new Response(
        JSON.stringify({ ok: true, status: 'skipped', reason: 'duplicate_event' }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    return new Response(
      JSON.stringify({ ok: false, error: 'Impossible d’enregistrer l’événement de connexion.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  if (skipReason || !resendApiKey) {
    return new Response(
      JSON.stringify({
        ok: true,
        status: initialStatus,
        reason: skipReason ?? 'resend_api_key_missing',
        eventId: insertedRow.id,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  const subject = isTest
    ? 'Test de notification – MUNE NDAHU MAHANG'
    : 'Nouvelle connexion détectée – MUNE NDAHU MAHANG';

  const html = buildEmailHtml({
    userName,
    userEmail,
    occurredAt,
    authProvider,
    eventType: safeEventType,
    isAdminLogin: isAdmin,
    dashboardUrl,
  });

  const sendResult = await sendViaResend({
    apiKey: resendApiKey,
    from: resendFrom,
    to: recipientEmail,
    subject,
    html,
  });

  if (sendResult.ok) {
    await admin
      .from('login_notification_events')
      .update({
        notification_status: 'sent',
        provider_message_id: sendResult.id ?? null,
        sent_at: new Date().toISOString(),
        error_detail: null,
      })
      .eq('id', insertedRow.id);

    return new Response(
      JSON.stringify({ ok: true, status: 'sent', eventId: insertedRow.id }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  await admin
    .from('login_notification_events')
    .update({
      notification_status: 'failed',
      error_detail: sendResult.error ?? 'Échec d’envoi Resend.',
    })
    .eq('id', insertedRow.id);

  return new Response(
    JSON.stringify({
      ok: false,
      status: 'failed',
      eventId: insertedRow.id,
      error: 'Échec de l’envoi via Resend.',
    }),
    { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  );
});
