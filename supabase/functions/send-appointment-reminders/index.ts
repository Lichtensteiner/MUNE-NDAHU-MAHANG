// ==============================================================================
// SUPABASE EDGE FUNCTION : send-appointment-reminders
// Projet : MUNE NDAHU MAHANG — C.I.T.R.A.B. (Ntoum, Gabon)
//
// Rôle :
//   1. Exécute public.dispatch_due_appointment_reminders(50) pour créer les
//      notifications internes (public.user_notifications) sans doublon.
//   2. Envoie par e-mail (via Resend, si RESEND_API_KEY & RESEND_FROM_EMAIL sont
//      configurés) les rappels déjà validés en file avec channel_email_status='pending'.
//   3. Respecte strictement le fuseau horaire Africa/Libreville (UTC+1).
//   4. N'inclut JAMAIS de motif clinique, dossier patient ou message privé.
//
// Sécurité :
//   - Déclenchée par Supabase Cron / pg_net (en-tête x-webhook-secret),
//     par SUPABASE_SERVICE_ROLE_KEY, ou par un JWT direction spirituelle/admin.
//   - Comparaison à temps constant du secret webhook.
//   - Aucun secret ni donnée sensible retourné au client.
//
// Secrets Supabase (optionnels pour l'e-mail, obligatoires pour Resend) :
//   - RESEND_API_KEY
//   - RESEND_FROM_EMAIL
//   - REMINDER_WEBHOOK_SECRET (recommandé pour pg_net / cron externe)
//   - PUBLIC_APP_URL (ex. https://mune-ndahu-mahang.vercel.app)
//   - ALLOWED_ORIGINS (optionnel, CSV d'origines)
//   - SUPABASE_URL (injecté automatiquement)
//   - SUPABASE_SERVICE_ROLE_KEY (injecté automatiquement)
// ==============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

interface ReminderRow {
  id: string;
  appointment_id: string;
  recipient_user_id: string;
  recipient_role: 'patient' | 'spiritual_responsible';
  reminder_offset_minutes: 1440 | 60 | 15;
  appointment_scheduled_for: string;
  consultation_mode: 'in_person' | 'remote' | 'video' | 'audio' | 'whatsapp';
  consultation_type_label: string;
  target_url: string | null;
}

const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
];

function constantTimeEquals(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getAllowedOrigin(request: Request): string {
  const origin = request.headers.get('origin') ?? '';
  const raw = Deno.env.get('ALLOWED_ORIGINS') ?? '';
  const list = raw.split(',').map((s) => s.trim()).filter(Boolean);
  const allow = new Set([...DEFAULT_ALLOWED_ORIGINS, ...list]);
  if (origin && allow.has(origin)) return origin;
  if (
    list.length === 0 &&
    (origin.endsWith('.vercel.app') || origin.endsWith('.netlify.app') || origin.endsWith('.run.app'))
  ) {
    return origin;
  }
  return list[0] ?? 'http://localhost:3000';
}

function corsHeaders(request: Request): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': getAllowedOrigin(request),
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-webhook-secret',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

function formatGabonParts(iso: string): { dateLabel: string; timeLabel: string } {
  const dt = new Date(iso);
  const dateLabel = new Intl.DateTimeFormat('fr-FR', {
    dateStyle: 'full',
    timeZone: 'Africa/Libreville',
  }).format(dt);
  const timeLabel = new Intl.DateTimeFormat('fr-FR', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Africa/Libreville',
  }).format(dt);
  return { dateLabel, timeLabel };
}

function offsetLabel(minutes: number): string {
  if (minutes === 1440) return 'dans 24 heures';
  if (minutes === 60) return 'dans 1 heure';
  return 'dans 15 minutes';
}

function buildReminderEmailHtml(params: {
  recipientRole: 'patient' | 'spiritual_responsible';
  offsetMinutes: number;
  dateLabel: string;
  timeLabel: string;
  consultationTypeLabel: string;
  consultationMode: 'in_person' | 'remote' | 'video' | 'audio' | 'whatsapp';
  actionUrl: string | null;
}): string {
  const modeText =
    params.consultationMode === 'video'
      ? 'Visioconférence privée (à distance)'
      : params.consultationMode === 'audio'
        ? 'Appel audio privé (à distance)'
        : params.consultationMode === 'whatsapp'
          ? 'Consultation via WhatsApp'
          : params.consultationMode === 'remote'
            ? 'Visioconférence privée (à distance)'
            : 'En présentiel à Ntoum (Gabon)';
  const safeOffset = escapeHtml(offsetLabel(params.offsetMinutes));
  const safeDate = escapeHtml(params.dateLabel);
  const safeTime = escapeHtml(params.timeLabel);
  const safeType = escapeHtml(params.consultationTypeLabel);
  const safeMode = escapeHtml(modeText);
  const buttonLabel =
    params.consultationMode === 'remote' ||
    params.consultationMode === 'video' ||
    params.consultationMode === 'audio'
      ? 'Rejoindre la consultation'
      : 'Consulter mon espace';

  return `<!doctype html>
<html lang="fr">
  <head><meta charset="UTF-8" /><title>Rappel de rendez-vous – MUNE NDAHU MAHANG</title></head>
  <body style="margin:0;padding:0;background:#F8F6F0;font-family:Arial,sans-serif;color:#111411;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:28px 16px;">
      <tr><td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#FFFFFF;border:1px solid #DFDAD0;border-radius:12px;overflow:hidden;">
          <tr>
            <td style="background:#111411;padding:20px 24px;border-bottom:3px solid #A68438;">
              <p style="margin:0;font-size:11px;letter-spacing:0.15em;text-transform:uppercase;color:#A68438;">C.I.T.R.A.B. · Ntoum, Gabon</p>
              <h1 style="margin:6px 0 0;font-size:20px;font-family:Georgia,serif;color:#F8F6F0;">MUNE NDAHU MAHANG</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:24px;font-size:14px;line-height:1.55;">
              <p style="margin:0 0 12px;">Bonjour,</p>
              <p style="margin:0 0 16px;">Ceci est un rappel automatique : votre rendez-vous confirmé a lieu <strong>${safeOffset}</strong>.</p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="8" style="background:#F8F6F0;border:1px solid #DFDAD0;border-radius:8px;font-size:13px;">
                <tr><td><strong>Date :</strong></td><td>${safeDate}</td></tr>
                <tr><td><strong>Heure :</strong></td><td>${safeTime} (Africa/Libreville)</td></tr>
                <tr><td><strong>Type :</strong></td><td>${safeType}</td></tr>
                <tr><td><strong>Mode :</strong></td><td>${safeMode}</td></tr>
              </table>
              ${
                params.actionUrl
                  ? `<p style="margin:20px 0 0;"><a href="${escapeHtml(params.actionUrl)}" style="display:inline-block;padding:12px 20px;background:#1B4332;color:#F8F6F0;text-decoration:none;border-radius:8px;font-weight:bold;">${escapeHtml(buttonLabel)}</a></p>`
                  : ''
              }
              <p style="margin:20px 0 0;font-size:11px;color:#78655A;">
                Pour préserver votre confidentialité, aucun détail personnel ni contenu de consultation ne figure dans cet e-mail.
              </p>
            </td>
          </tr>
        </table>
      </td></tr>
    </table>
  </body>
</html>`;
}

Deno.serve(async (req: Request) => {
  const headers = corsHeaders(req);
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers });
  }
  if (req.method !== 'POST') {
    return new Response(JSON.stringify({ error: 'Méthode non autorisée.' }), {
      status: 405,
      headers: { ...headers, 'Content-Type': 'application/json' },
    });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  if (!supabaseUrl || !serviceKey) {
    return new Response(JSON.stringify({ error: 'Configuration Supabase manquante.' }), {
      status: 500,
      headers: { ...headers, 'Content-Type': 'application/json' },
    });
  }

  const adminClient = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Authentification : secret webhook (cron-job.org), service_role, ou rôle direction/admin
  const MIN_WEBHOOK_SECRET_LENGTH = 24;
  const webhookSecret = (Deno.env.get('REMINDER_WEBHOOK_SECRET') ?? '').trim();
  const providedSecret = (req.headers.get('x-webhook-secret') ?? '').trim();
  const authHeader = req.headers.get('authorization') ?? '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';

  let authorized = false;
  if (
    webhookSecret.length >= MIN_WEBHOOK_SECRET_LENGTH &&
    providedSecret.length >= MIN_WEBHOOK_SECRET_LENGTH &&
    constantTimeEquals(webhookSecret, providedSecret)
  ) {
    authorized = true;
  } else if (bearer && constantTimeEquals(bearer, serviceKey)) {
    authorized = true;
  } else if (bearer) {
    const { data: userData } = await adminClient.auth.getUser(bearer);
    if (userData?.user?.id) {
      const uid = userData.user.id;
      const [{ data: isResp }, { data: isAdmin }] = await Promise.all([
        adminClient.rpc('has_role', { _user_id: uid, _role: 'spiritual_responsible' }),
        adminClient.rpc('has_role', { _user_id: uid, _role: 'administrator' }),
      ]);
      authorized = Boolean(isResp || isAdmin);
    }
  }

  if (!authorized) {
    return new Response(JSON.stringify({ error: 'Non autorisé.' }), {
      status: 401,
      headers: { ...headers, 'Content-Type': 'application/json' },
    });
  }

  const startedAtMs = Date.now();
  const MAX_RUNTIME_MS = 20_000;
  const STALE_LOCK_MS = 2 * 60_000;
  const runId = crypto.randomUUID().slice(0, 8);

  // 1. Déclenchement atomique des rappels internes dus (user_notifications)
  const { data: dispatched, error: dispatchError } = await adminClient.rpc(
    'dispatch_due_appointment_reminders',
    { _max_batch: 50 }
  );

  if (dispatchError) {
    return new Response(
      JSON.stringify({ error: dispatchError.message, inAppDispatched: 0, emailsSent: 0 }),
      { status: 500, headers: { ...headers, 'Content-Type': 'application/json' } }
    );
  }

  const inAppDispatched = Array.isArray(dispatched) ? dispatched.length : 0;

  // 2. Envoi optionnel par e-mail via Resend avec verrou atomique anti-doublon
  //    (claim-before-send) + en-tête Idempotency-Key côté Resend.
  const resendApiKey = (Deno.env.get('RESEND_API_KEY') ?? '').trim();
  const resendFrom = (Deno.env.get('RESEND_FROM_EMAIL') ?? '').trim();
  const appBaseUrl = (Deno.env.get('PUBLIC_APP_URL') ?? '').replace(/\/+$/, '');
  const emailConfigured = Boolean(resendApiKey && resendFrom);

  const { data: pendingEmails } = await adminClient
    .from('appointment_reminders')
    .select(
      'id, appointment_id, recipient_user_id, recipient_role, reminder_offset_minutes, appointment_scheduled_for, consultation_mode, consultation_type_label, target_url, last_error'
    )
    .eq('status', 'sent')
    .eq('channel_email_status', 'pending')
    .order('sent_at', { ascending: true })
    .limit(40);

  let emailsSent = 0;
  let emailsSkipped = 0;
  let emailsFailed = 0;
  let emailsLocked = 0;
  let stoppedForBudget = false;

  for (const row of (pendingEmails ?? []) as Array<ReminderRow & { last_error: string | null }>) {
    if (Date.now() - startedAtMs >= MAX_RUNTIME_MS) {
      stoppedForBudget = true;
      break;
    }

    // Verrouillage optimiste atomique avant tout envoi (évite les doubles envois si 2 appels se chevauchent)
    const nowMs = Date.now();
    const currentLock = row.last_error;
    const claimToken = `sending:${nowMs}:${runId}`;
    let claimedRows: Array<{ id: string }> | null = null;

    if (currentLock === null) {
      const res = await adminClient
        .from('appointment_reminders')
        .update({ last_error: claimToken })
        .eq('id', row.id)
        .eq('channel_email_status', 'pending')
        .is('last_error', null)
        .select('id');
      claimedRows = res.data as Array<{ id: string }> | null;
    } else if (currentLock.startsWith('sending:')) {
      const parts = currentLock.split(':');
      const lockTs = Number(parts[1] ?? '0');
      if (!Number.isFinite(lockTs) || nowMs - lockTs < STALE_LOCK_MS) {
        emailsLocked += 1;
        continue;
      }
      const res = await adminClient
        .from('appointment_reminders')
        .update({ last_error: claimToken })
        .eq('id', row.id)
        .eq('channel_email_status', 'pending')
        .eq('last_error', currentLock)
        .select('id');
      claimedRows = res.data as Array<{ id: string }> | null;
    } else {
      const res = await adminClient
        .from('appointment_reminders')
        .update({ last_error: claimToken })
        .eq('id', row.id)
        .eq('channel_email_status', 'pending')
        .eq('last_error', currentLock)
        .select('id');
      claimedRows = res.data as Array<{ id: string }> | null;
    }

    if (!claimedRows || claimedRows.length === 0) {
      emailsLocked += 1;
      continue;
    }

    if (!emailConfigured) {
      await adminClient
        .from('appointment_reminders')
        .update({
          channel_email_status: 'skipped',
          last_error: 'Resend non configuré (notifications internes actives).',
        })
        .eq('id', row.id)
        .eq('last_error', claimToken);
      emailsSkipped += 1;
      continue;
    }

    const { data: prof } = await adminClient
      .from('profiles')
      .select('email')
      .eq('id', row.recipient_user_id)
      .maybeSingle();

    const recipientEmail = typeof prof?.email === 'string' ? prof.email.trim() : '';
    if (!recipientEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(recipientEmail)) {
      await adminClient
        .from('appointment_reminders')
        .update({ channel_email_status: 'skipped', last_error: 'Adresse e-mail absente.' })
        .eq('id', row.id)
        .eq('last_error', claimToken);
      emailsSkipped += 1;
      continue;
    }

    const { dateLabel, timeLabel } = formatGabonParts(row.appointment_scheduled_for);
    const fullActionUrl = appBaseUrl && row.target_url ? `${appBaseUrl}${row.target_url}` : null;
    const html = buildReminderEmailHtml({
      recipientRole: row.recipient_role,
      offsetMinutes: row.reminder_offset_minutes,
      dateLabel,
      timeLabel,
      consultationTypeLabel: row.consultation_type_label,
      consultationMode: row.consultation_mode,
      actionUrl: fullActionUrl,
    });

    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
          // Seconde barrière anti-doublon native côté Resend (24 h)
          'Idempotency-Key': `reminder-email-${row.id}`,
        },
        body: JSON.stringify({
          from: resendFrom,
          to: [recipientEmail],
          subject: `Rappel de rendez-vous (${offsetLabel(row.reminder_offset_minutes)}) – MUNE NDAHU MAHANG`,
          html,
        }),
      });

      if (resp.ok) {
        await adminClient
          .from('appointment_reminders')
          .update({
            channel_email_status: 'sent',
            channel_email_sent_at: new Date().toISOString(),
            last_error: null,
          })
          .eq('id', row.id)
          .eq('last_error', claimToken);
        emailsSent += 1;
      } else {
        const errBody = (await resp.text()).slice(0, 300);
        await adminClient
          .from('appointment_reminders')
          .update({ channel_email_status: 'failed', last_error: `Resend ${resp.status}: ${errBody}` })
          .eq('id', row.id)
          .eq('last_error', claimToken);
        emailsFailed += 1;
      }
    } catch (err) {
      await adminClient
        .from('appointment_reminders')
        .update({
          channel_email_status: 'failed',
          last_error: String(err).slice(0, 300),
        })
        .eq('id', row.id)
        .eq('last_error', claimToken);
      emailsFailed += 1;
    }
  }

  return new Response(
    JSON.stringify({
      ok: true,
      timezone: 'Africa/Libreville',
      inAppDispatched,
      emailConfigured,
      emailsSent,
      emailsSkipped,
      emailsFailed,
      emailsLocked,
      stoppedForBudget,
    }),
    { status: 200, headers: { ...headers, 'Content-Type': 'application/json' } }
  );
});
