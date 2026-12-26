// =============================================================================
// Supabase Edge Function : get-turn-credentials
// Projet : MUNE NDAHU MAHANG — C.I.T.R.A.B. (Ntoum, Gabon)
// Objet :
//   Fournir côté serveur la liste des serveurs STUN/TURN (STUN existants +
//   relais Metered Open Relay) aux participants authentifiés d'un appel direct
//   ou d'une visioconférence sur rendez-vous.
//
// Sécurité :
//   - verify_jwt = true (par défaut dans Supabase, non désactivé dans config.toml).
//   - Vérification explicite du JWT via auth.getUser().
//   - Vérification d'appartenance à l'appel ou à la consultation si resourceId fourni.
//   - La clé METERED_API_KEY (et les éventuels identifiants statiques TURN)
//     restent STRICTEMENT dans Supabase Edge Function Secrets — jamais dans src/.
//   - Repli propre sur les serveurs STUN par défaut si Metered n'est pas encore
//     configuré ou temporairement indisponible.
// =============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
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
const DEFAULT_STUN_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

function json(req: Request, status: number, payload: Record<string, unknown>) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...buildCorsHeaders(req),
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'private, no-store',
    },
  });
}

function normalizeMeteredDomain(raw: string): string | null {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '');

  if (!cleaned) return null;
  // Si seul le sous-domaine est renseigné (ex: "mon-temple"), compléter avec .metered.live
  const host = cleaned.includes('.') ? cleaned : `${cleaned}.metered.live`;
  const isAllowedHost =
    /^[a-z0-9-]+(\.[a-z0-9-]+)*\.metered\.(live|ca)$/.test(host);
  return isAllowedHost ? host : null;
}

function isSafeIceUrl(url: string): boolean {
  const trimmed = url.trim().toLowerCase();
  return (
    trimmed.startsWith('stun:') ||
    trimmed.startsWith('turn:') ||
    trimmed.startsWith('turns:')
  );
}

function sanitizeIceServerEntry(raw: unknown): RTCIceServer | null {
  if (!raw || typeof raw !== 'object') return null;
  const entry = raw as Record<string, unknown>;
  let urls: string | string[];

  if (typeof entry.urls === 'string') {
    if (!isSafeIceUrl(entry.urls)) return null;
    urls = entry.urls.trim();
  } else if (Array.isArray(entry.urls)) {
    const valid = entry.urls
      .filter((u): u is string => typeof u === 'string' && isSafeIceUrl(u))
      .map((u) => u.trim());
    if (valid.length === 0) return null;
    urls = valid;
  } else {
    return null;
  }

  const out: RTCIceServer = { urls };
  if (typeof entry.username === 'string' && entry.username.trim()) {
    out.username = entry.username.trim();
  }
  if (typeof entry.credential === 'string' && entry.credential.trim()) {
    out.credential = entry.credential.trim();
  }
  return out;
}

function mergeIceServers(
  base: RTCIceServer[],
  additions: RTCIceServer[]
): RTCIceServer[] {
  const seen = new Set<string>();
  const result: RTCIceServer[] = [];

  for (const server of [...base, ...additions]) {
    const key = Array.isArray(server.urls)
      ? server.urls.map((u) => u.trim().toLowerCase()).sort().join('|')
      : String(server.urls).trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    result.push(server);
  }
  return result;
}

async function fetchMeteredApiServers(
  domain: string,
  apiKey: string
): Promise<RTCIceServer[] | null> {
  const host = normalizeMeteredDomain(domain);
  if (!host || !apiKey.trim()) return null;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5000);
  try {
    const endpoint = `https://${host}/api/v1/turn/credentials?apiKey=${encodeURIComponent(
      apiKey.trim()
    )}`;
    const res = await fetch(endpoint, {
      method: 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!Array.isArray(data)) return null;
    const sanitized = data
      .map(sanitizeIceServerEntry)
      .filter((s): s is RTCIceServer => s !== null);
    return sanitized.length > 0 ? sanitized : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

function readStaticMeteredServers(): RTCIceServer[] {
  const rawUrls = (
    Deno.env.get('METERED_TURN_URLS') ??
    Deno.env.get('TURN_URLS') ??
    ''
  ).trim();
  const username = (
    Deno.env.get('METERED_TURN_USERNAME') ??
    Deno.env.get('TURN_USERNAME') ??
    ''
  ).trim();
  const credential = (
    Deno.env.get('METERED_TURN_CREDENTIAL') ??
    Deno.env.get('TURN_CREDENTIAL') ??
    ''
  ).trim();

  if (!rawUrls || !username || !credential) return [];

  const urls = rawUrls
    .split(',')
    .map((u) => u.trim())
    .filter(isSafeIceUrl);

  if (urls.length === 0) return [];
  return [{ urls, username, credential }];
}

function hasTurnEntry(servers: RTCIceServer[]): boolean {
  return servers.some((s) => {
    const list = Array.isArray(s.urls) ? s.urls : [s.urls];
    return list.some((u) => {
      const lower = String(u).trim().toLowerCase();
      return lower.startsWith('turn:') || lower.startsWith('turns:');
    });
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: buildCorsHeaders(req) });
  }
  if (req.method !== 'POST') {
    return json(req, 405, { error: 'Méthode non autorisée.' });
  }
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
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

  // 1. Vérifier que l'appelant possède une session authentifiée valide
  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData?.user) {
    return json(req, 401, { error: 'Session invalide ou expirée.' });
  }

  // 2. Valider le contexte d'appel et vérifier la participation côté base
  let body: { context?: unknown; resourceId?: unknown } = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  const context = typeof body.context === 'string' ? body.context.trim() : '';
  const resourceId = typeof body.resourceId === 'string' ? body.resourceId.trim() : '';

  if (context && resourceId) {
    if (!UUID_REGEX.test(resourceId)) {
      return json(req, 400, { error: 'Identifiant de ressource invalide.' });
    }
    if (context === 'direct_call') {
      const { error: accessErr } = await userClient.rpc('get_direct_call_access', {
        _call_id: resourceId,
      });
      if (accessErr) {
        return json(req, 403, { error: 'Accès refusé à cet appel privé.' });
      }
    } else if (context === 'consultation') {
      const { error: accessErr } = await userClient.rpc('verify_video_room_access', {
        _appointment_id: resourceId,
      });
      if (accessErr) {
        return json(req, 403, { error: 'Accès refusé à cette consultation privée.' });
      }
    } else {
      return json(req, 400, { error: 'Contexte invalide.' });
    }
  }

  // 3. Charger les relais TURN Metered depuis les secrets serveur (jamais exposés au build)
  const meteredDomain = Deno.env.get('METERED_DOMAIN') ?? '';
  const meteredApiKey = Deno.env.get('METERED_API_KEY') ?? '';

  let meteredServers: RTCIceServer[] = [];
  let source: 'metered_api' | 'metered_static' | 'stun_only' = 'stun_only';

  if (meteredDomain.trim() && meteredApiKey.trim()) {
    const apiServers = await fetchMeteredApiServers(meteredDomain, meteredApiKey);
    if (apiServers && apiServers.length > 0) {
      meteredServers = apiServers;
      source = 'metered_api';
    }
  }

  if (meteredServers.length === 0) {
    const staticServers = readStaticMeteredServers();
    if (staticServers.length > 0) {
      meteredServers = staticServers;
      source = 'metered_static';
    }
  }

  const iceServers = mergeIceServers(DEFAULT_STUN_SERVERS, meteredServers);
  return json(req, 200, {
    ok: true,
    iceServers,
    turnEnabled: hasTurnEntry(iceServers),
    source,
    ttlSeconds: 300,
  });
});
