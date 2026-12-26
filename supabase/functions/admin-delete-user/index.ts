// =============================================================================
// Supabase Edge Function : admin-delete-user
// Projet : MUNE NDAHU MAHANG — C.I.T.R.A.B. (Ntoum, Gabon)
// Objet :
//   - mode = 'preview'   : aperçu chiffré des conséquences avant action
//                          (recommande 'archive' dès qu'un historique existe).
//   - mode = 'archive'   : désactivation logique recommandée (account_status =
//                          'archived' + blocage connexion Auth) préservant
//                          demandes, rendez-vous, messages et historiques.
//   - mode = 'permanent' : suppression définitive (confirmation explicite
//                          obligatoire + protection dernier administrateur +
//                          blocage auto-suppression + audit immuable).
//
// Sécurité :
//   - SUPABASE_SERVICE_ROLE_KEY reste STRICTEMENT côté serveur.
//   - Vérification JWT via auth.getUser() + contrôle rôle 'administrator'.
// =============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const DEFAULT_ALLOWED_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
];

function getAllowedOrigin(req: Request): string {
  const origin = req.headers.get('origin') ?? '';
  const raw =
    Deno.env.get('ALLOWED_ORIGINS') ??
    Deno.env.get('APP_ORIGIN') ??
    '';
  const configured = raw
    .split(',')
    .map((v) => v.trim())
    .filter((v) => v && v !== '*');
  const allowlist = new Set([...DEFAULT_ALLOWED_ORIGINS, ...configured]);
  if (origin && allowlist.has(origin)) return origin;
  if (
    configured.length === 0 &&
    (origin.endsWith('.vercel.app') ||
      origin.endsWith('.netlify.app') ||
      origin.endsWith('.run.app'))
  ) {
    return origin;
  }
  return configured[0] ?? 'http://localhost:3000';
}

function buildCorsHeaders(req: Request): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': getAllowedOrigin(req),
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(req: Request, status: number, payload: Record<string, unknown>) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { ...buildCorsHeaders(req), 'Content-Type': 'application/json; charset=utf-8' },
  });
}

async function safeCount(
  admin: ReturnType<typeof createClient>,
  table: string,
  column: string,
  value: string
): Promise<number> {
  try {
    const { count, error } = await admin
      .from(table)
      .select(column, { count: 'exact', head: true })
      .eq(column, value);
    if (error) return 0;
    return count ?? 0;
  } catch {
    return 0;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: buildCorsHeaders(req) });
  }
  if (req.method !== 'POST') {
    return json(req, 405, { error: 'Méthode non autorisée.' });
  }
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
    return json(req, 500, { error: 'Configuration serveur Supabase incomplète.' });
  }

  const authHeader = req.headers.get('Authorization') ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    return json(req, 401, { error: 'Authentification requise.' });
  }

  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // 1. Vérifier l'identité du demandeur
  const { data: callerData, error: callerErr } = await userClient.auth.getUser();
  if (callerErr || !callerData?.user) {
    return json(req, 401, { error: 'Session invalide ou expirée.' });
  }
  const actor = callerData.user;

  // 2. Vérifier le rôle administrator côté serveur (jamais côté navigateur seul)
  const { data: actorRolesRows, error: actorRolesErr } = await adminClient
    .from('user_roles')
    .select('role')
    .eq('user_id', actor.id);

  if (actorRolesErr) {
    return json(req, 500, { error: 'Impossible de vérifier vos droits.' });
  }
  const actorRoles = (actorRolesRows ?? []).map((r) => String(r.role));
  if (!actorRoles.includes('administrator')) {
    return json(req, 403, {
      error: 'Action réservée exclusivement au rôle administrateur.',
    });
  }

  // 3. Valider la charge utile
  let body: {
    targetUserId?: unknown;
    mode?: unknown;
    confirmationText?: unknown;
    reason?: unknown;
  };
  try {
    body = await req.json();
  } catch {
    return json(req, 400, { error: 'Corps JSON invalide.' });
  }

  const targetUserId = typeof body.targetUserId === 'string' ? body.targetUserId.trim() : '';
  const mode = typeof body.mode === 'string' ? body.mode.trim() : 'preview';
  const confirmationText =
    typeof body.confirmationText === 'string' ? body.confirmationText.trim() : '';
  const reason =
    typeof body.reason === 'string' ? body.reason.trim().slice(0, 500) : '';

  if (!UUID_REGEX.test(targetUserId)) {
    return json(req, 400, { error: 'Identifiant utilisateur invalide.' });
  }
  if (mode !== 'preview' && mode !== 'archive' && mode !== 'permanent') {
    return json(req, 400, { error: 'Mode invalide (preview, archive ou permanent attendu).' });
  }

  // 4. Charger le profil cible & ses rôles
  const { data: targetProfile, error: profileErr } = await adminClient
    .from('profiles')
    .select('id, email, full_name, account_status, member_number')
    .eq('id', targetUserId)
    .maybeSingle();

  if (profileErr) {
    return json(req, 500, { error: 'Erreur lors de la lecture du compte cible.' });
  }
  if (!targetProfile) {
    return json(req, 404, { error: 'Compte utilisateur introuvable.' });
  }

  const { data: targetRolesRows } = await adminClient
    .from('user_roles')
    .select('role')
    .eq('user_id', targetUserId);
  const targetRoles = (targetRolesRows ?? []).map((r) => String(r.role));
  const targetIsAdmin = targetRoles.includes('administrator');
  const targetIsDirection =
    targetIsAdmin || targetRoles.includes('spiritual_responsible');

  // 5. Compter les administrateurs actifs pour bloquer la suppression du dernier
  const { data: allAdminRoles } = await adminClient
    .from('user_roles')
    .select('user_id')
    .eq('role', 'administrator');
  const adminUserIds = Array.from(new Set((allAdminRoles ?? []).map((r) => String(r.user_id))));

  let activeAdminCount = 0;
  if (adminUserIds.length > 0) {
    const { count } = await adminClient
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .in('id', adminUserIds)
      .eq('account_status', 'active');
    activeAdminCount = count ?? 0;
  }

  const isSelf = actor.id === targetUserId;
  const isLastActiveAdmin =
    targetIsAdmin && targetProfile.account_status === 'active' && activeAdminCount <= 1;

  // 6. Bilan d'impact complet (uniquement des compteurs, zéro contenu privé exposé)
  const [
    accompanimentRequests,
    appointments,
    privateMessages,
    chatMessages,
    postComments,
    communityReviews,
    activityLogs,
    patientRecords,
  ] = await Promise.all([
    safeCount(adminClient, 'patient_accompaniment_requests', 'patient_id', targetUserId),
    safeCount(adminClient, 'appointments', 'patient_id', targetUserId),
    safeCount(adminClient, 'private_messages', 'sender_id', targetUserId),
    safeCount(adminClient, 'messages', 'sender_id', targetUserId),
    safeCount(adminClient, 'post_comments', 'user_id', targetUserId),
    safeCount(adminClient, 'community_reviews', 'user_id', targetUserId),
    safeCount(adminClient, 'user_activity_logs', 'user_id', targetUserId),
    safeCount(adminClient, 'patient_records', 'patient_id', targetUserId),
  ]);

  const impact = {
    accompaniment_requests: accompanimentRequests,
    appointments,
    private_messages: privateMessages,
    chat_messages: chatMessages,
    post_comments: postComments,
    community_reviews: communityReviews,
    activity_logs: activityLogs,
    patient_records: patientRecords,
  };

  const totalHistoricalRecords =
    accompanimentRequests +
    appointments +
    privateMessages +
    chatMessages +
    postComments +
    communityReviews +
    patientRecords;

  const recommendedMode = 'archive' as const;
  const blockingReason = isSelf
    ? 'Vous ne pouvez pas désactiver ni supprimer votre propre compte administrateur.'
    : isLastActiveAdmin
    ? 'Opération bloquée : il s’agit du dernier administrateur actif de la plateforme.'
    : null;

  if (mode === 'preview') {
    return json(req, 200, {
      ok: true,
      mode: 'preview',
      target: {
        id: targetProfile.id,
        full_name: targetProfile.full_name,
        email: targetProfile.email,
        account_status: targetProfile.account_status,
        member_number: targetProfile.member_number ?? null,
        roles: targetRoles,
        is_direction: targetIsDirection,
      },
      impact,
      totalHistoricalRecords,
      hasSensitiveHistory: totalHistoricalRecords > 0,
      recommendedMode,
      canProceed: blockingReason === null,
      blockingReason,
      expectedPermanentConfirmation: targetProfile.email || 'SUPPRIMER',
    });
  }

  // 7. Blocages stricts avant toute écriture
  if (blockingReason) {
    return json(req, 409, { error: blockingReason });
  }

  // 8. Mode ARCHIVE (désactivation logique recommandée — préserve 100 % des données)
  if (mode === 'archive') {
    const { error: updateErr } = await adminClient
      .from('profiles')
      .update({ account_status: 'archived' })
      .eq('id', targetUserId);

    if (updateErr) {
      return json(req, 500, { error: `Échec de l’archivage du profil : ${updateErr.message}` });
    }

    // Bloquer la connexion Auth sans supprimer le compte ni ses données liées
    const { error: banErr } = await adminClient.auth.admin.updateUserById(targetUserId, {
      ban_duration: '876000h',
    });

    // Journalisation (sans bloquer si la table d'audit n'est pas encore migrée)
    await adminClient.from('admin_deletion_audit_logs').insert({
      actor_id: actor.id,
      actor_email_snapshot: actor.email ?? null,
      target_user_id_snapshot: targetUserId,
      target_member_number: targetProfile.member_number ?? null,
      target_email_snapshot: targetProfile.email ?? null,
      target_roles_snapshot: targetRoles,
      operation_mode: 'archive',
      impact_counts: impact,
      reason: reason || 'Archivage logique depuis le tableau de bord administrateur',
    });

    await adminClient.from('audit_logs').insert({
      actor_id: actor.id,
      actor_roles: actorRoles,
      target_user_id: targetUserId,
      action: 'user_archived',
      resource_type: 'profiles',
      resource_id: targetUserId,
      previous_value: { account_status: targetProfile.account_status },
      new_value: { account_status: 'archived', auth_banned: !banErr },
      justification: reason || 'Désactivation logique préservant les historiques',
      is_exceptional: targetIsDirection,
    });

    return json(req, 200, {
      ok: true,
      mode: 'archive',
      authBanApplied: !banErr,
      warning: banErr
        ? 'Profil archivé, mais le blocage Auth n’a pas pu être appliqué automatiquement.'
        : null,
      impact,
    });
  }

  // 9. Mode PERMANENT (confirmation explicite stricte obligatoire)
  const expectedConfirm = (targetProfile.email || 'SUPPRIMER').toLowerCase();
  if (confirmationText.toLowerCase() !== expectedConfirm) {
    return json(req, 400, {
      error: `Confirmation invalide. Saisissez exactement : ${targetProfile.email || 'SUPPRIMER'}`,
    });
  }

  // Nettoyage best-effort des pièces jointes Storage appartenant à l'utilisateur
  const failedStoragePaths: string[] = [];
  try {
    const { data: userAtts } = await adminClient
      .from('message_attachments')
      .select('storage_path')
      .eq('uploader_id', targetUserId)
      .eq('bucket_id', 'message-attachments');

    const paths = (userAtts ?? [])
      .map((a) => String(a.storage_path ?? ''))
      .filter((p) => p && !p.includes('..'));

    for (let i = 0; i < paths.length; i += 100) {
      const chunk = paths.slice(i, i + 100);
      const { error: rmErr } = await adminClient.storage
        .from('message-attachments')
        .remove(chunk);
      if (rmErr) {
        failedStoragePaths.push(...chunk);
      }
    }
  } catch {
    // Non bloquant : tracé dans l'audit
  }

  // Journaliser AVANT la suppression physique pour garantir la trace même si cascade
  const { error: delAuditErr } = await adminClient
    .from('admin_deletion_audit_logs')
    .insert({
      actor_id: actor.id,
      actor_email_snapshot: actor.email ?? null,
      target_user_id_snapshot: targetUserId,
      target_member_number: targetProfile.member_number ?? null,
      target_email_snapshot: targetProfile.email ?? null,
      target_roles_snapshot: targetRoles,
      operation_mode: 'permanent',
      impact_counts: {
        ...impact,
        failed_storage_paths: failedStoragePaths.length,
      },
      reason: reason || 'Suppression définitive confirmée depuis l’administration',
    });

  await adminClient.from('audit_logs').insert({
    actor_id: actor.id,
    actor_roles: actorRoles,
    target_user_id: null,
    action: 'user_permanently_deleted',
    resource_type: 'auth.users',
    resource_id: targetUserId,
    previous_value: {
      member_number: targetProfile.member_number ?? null,
      roles: targetRoles,
      account_status: targetProfile.account_status,
      impact,
    },
    new_value: {
      deleted: true,
      failed_storage_paths_count: failedStoragePaths.length,
    },
    justification: reason || 'Suppression définitive confirmée par administrateur',
    is_exceptional: true,
  });

  // Exécuter la suppression définitive côté Auth (cascade vers profiles et tables liées)
  const { error: deleteErr } = await adminClient.auth.admin.deleteUser(targetUserId);
  if (deleteErr) {
    return json(req, 500, {
      error: `Échec de la suppression définitive : ${deleteErr.message}`,
    });
  }

  return json(req, 200, {
    ok: true,
    mode: 'permanent',
    deletedUserId: targetUserId,
    auditRecorded: !delAuditErr,
    failedStoragePaths,
    warning:
      failedStoragePaths.length > 0
        ? `${failedStoragePaths.length} pièce(s) jointe(s) n’ont pas pu être purgées du Storage (références journalisées).`
        : null,
  });
});
