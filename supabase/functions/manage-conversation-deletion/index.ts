// =============================================================================
// Supabase Edge Function : manage-conversation-deletion
// Projet : MUNE NDAHU MAHANG — C.I.T.R.A.B. (Ntoum, Gabon)
// Objet :
//   Supprimer de façon cohérente un message ou une conversation entière
//   UNIQUEMENT pour un participant autorisé (ZERO accès automatique aux
//   conversations privées patient <-> responsable spirituel).
//
// Ordre transactionnel & résilience aux erreurs :
//   1. Vérifie JWT + participation stricte via le client utilisateur (RLS).
//   2. Supprime d'abord les enregistrements en base via RPC sécurisée
//      (garantit zéro lien cassé côté utilisateur si la base échoue).
//   3. Purge ensuite les pièces jointes du bucket privé 'message-attachments'
//      par lots de 100 via service_role (même celles uploadées par le pair).
//   4. Journalise métadonnées uniquement (sans contenu privé) dans audit_logs,
//      y compris les éventuels fichiers Storage non purgés pour reprise manuelle.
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
const BUCKET_ID = 'message-attachments';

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

function isSafeAttachmentPath(path: string, conversationId: string): boolean {
  if (!path || path.includes('..') || path.includes('\\')) return false;
  return path.startsWith(`${conversationId}/`);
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

  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData?.user) {
    return json(req, 401, { error: 'Session invalide ou expirée.' });
  }
  const actor = userData.user;

  let body: { action?: unknown; messageId?: unknown; conversationId?: unknown };
  try {
    body = await req.json();
  } catch {
    return json(req, 400, { error: 'Corps JSON invalide.' });
  }

  const action = typeof body.action === 'string' ? body.action.trim() : '';
  if (action !== 'delete_message' && action !== 'delete_conversation') {
    return json(req, 400, { error: 'Action invalide (delete_message ou delete_conversation).' });
  }

  const targetId =
    action === 'delete_message'
      ? typeof body.messageId === 'string'
        ? body.messageId.trim()
        : ''
      : typeof body.conversationId === 'string'
      ? body.conversationId.trim()
      : '';

  if (!UUID_REGEX.test(targetId)) {
    return json(req, 400, { error: 'Identifiant cible invalide.' });
  }

  // Rôles de l'acteur pour le journal d'audit (lecture seule)
  const { data: rolesRows } = await adminClient
    .from('user_roles')
    .select('role')
    .eq('user_id', actor.id);
  const actorRoles = (rolesRows ?? []).map((r) => String(r.role));

  // 1. Suppression en base via RPC exécutée SOUS L'IDENTITÉ DU DEMANDEUR
  //    (applique strictement les contrôles participant / auteur / admin participant)
  const rpcName =
    action === 'delete_message'
      ? 'delete_message_as_participant'
      : 'delete_conversation_as_participant';
  const rpcArgs =
    action === 'delete_message'
      ? { _message_id: targetId }
      : { _conversation_id: targetId };

  const { data: rpcResult, error: rpcErr } = await userClient.rpc(rpcName, rpcArgs);
  if (rpcErr) {
    const isForbidden =
      rpcErr.message.toLowerCase().includes('refus') ||
      rpcErr.message.toLowerCase().includes('seul l’auteur');
    const isNotFound = rpcErr.message.toLowerCase().includes('introuvable');
    return json(req, isForbidden ? 403 : isNotFound ? 404 : 500, {
      error: rpcErr.message || 'Échec de la suppression en base de données.',
    });
  }

  const resultObj = (rpcResult ?? {}) as {
    conversation_id?: string;
    message_number?: number | null;
    deleted_messages_count?: number;
    storage_paths?: unknown;
  };
  const conversationId = String(resultObj.conversation_id ?? '');
  const rawPaths = Array.isArray(resultObj.storage_paths)
    ? resultObj.storage_paths.map((p) => String(p ?? ''))
    : [];
  const validPaths = conversationId
    ? rawPaths.filter((p) => isSafeAttachmentPath(p, conversationId))
    : [];
  const rejectedPaths = rawPaths.filter((p) => !validPaths.includes(p));

  // 2. Purge Storage par lots de 100 avec détection explicite des erreurs
  const failedStoragePaths: string[] = [...rejectedPaths];
  const storageErrors: string[] = [];

  for (let i = 0; i < validPaths.length; i += 100) {
    const chunk = validPaths.slice(i, i + 100);
    const { error: rmErr } = await adminClient.storage.from(BUCKET_ID).remove(chunk);
    if (rmErr) {
      failedStoragePaths.push(...chunk);
      storageErrors.push(rmErr.message);
    }
  }

  const storageCleanupStatus =
    validPaths.length === 0 && rejectedPaths.length === 0
      ? 'none'
      : failedStoragePaths.length === 0
      ? 'ok'
      : 'partial_failure';

  // 3. Audit minimal SANS contenu de message privé
  await adminClient.from('audit_logs').insert({
    actor_id: actor.id,
    actor_roles: actorRoles,
    target_user_id: null,
    action:
      storageCleanupStatus === 'partial_failure'
        ? `${action}_storage_cleanup_failed`
        : action,
    resource_type: action === 'delete_message' ? 'messages' : 'conversations',
    resource_id: targetId,
    previous_value: {
      conversation_id: conversationId || null,
      message_number: resultObj.message_number ?? null,
      deleted_messages_count: resultObj.deleted_messages_count ?? 1,
      attachments_count: rawPaths.length,
    },
    new_value: {
      deleted: true,
      storage_cleanup_status: storageCleanupStatus,
      failed_storage_paths: failedStoragePaths,
      storage_errors: storageErrors,
    },
    justification:
      action === 'delete_message'
        ? 'Suppression unitaire par participant autorisé'
        : 'Suppression de conversation par participant autorisé',
    is_exceptional: false,
  });

  return json(req, 200, {
    ok: true,
    action,
    conversationId,
    deletedAttachmentsCount: validPaths.length - (failedStoragePaths.length - rejectedPaths.length),
    storageCleanupStatus,
    failedStoragePaths,
    warning:
      storageCleanupStatus === 'partial_failure'
        ? `Message/conversation supprimé en base, mais ${failedStoragePaths.length} pièce(s) jointe(s) n’ont pas pu être purgées du Storage (incident journalisé pour reprise).`
        : null,
  });
});
