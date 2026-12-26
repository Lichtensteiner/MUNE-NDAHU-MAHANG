// ==============================================================================
// SUPABASE EDGE FUNCTION : citrag-ai
// Projet : MUNE NDAHU MAHANG — C.I.T.R.A.B. (Ntoum, Gabon)
// Passerelle IA multi-fournisseurs configurable via SECRETS SUPABASE uniquement :
//   - AI_PROVIDER : "gemini" | "openai" | "anthropic" (défaut : "gemini")
//   - GEMINI_API_KEY (pour Gemini)
//   - OPENAI_API_KEY + optionnel OPENAI_MODEL (pour OpenAI)
//   - ANTHROPIC_API_KEY + optionnel ANTHROPIC_MODEL (pour Claude)
//   - SUPABASE_URL + SUPABASE_ANON_KEY (injectés par Supabase)
//   - ALLOWED_ORIGINS (optionnel, CSV d'origines autorisées)
// NE JAMAIS exposer ces clés dans VITE_*.
// ==============================================================================

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

const DEFAULT_ORIGINS = [
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:5173',
];

function getAllowedOrigin(request: Request): string {
  const origin = request.headers.get('origin') ?? '';
  const configured = (Deno.env.get('ALLOWED_ORIGINS') ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
  const allowlist = new Set([...DEFAULT_ORIGINS, ...configured]);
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

function corsHeaders(request: Request): Record<string, string> {
  return {
    'Access-Control-Allow-Origin': getAllowedOrigin(request),
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

function jsonResp(request: Request, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(request), 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function stripEmails(text: string): string {
  return text.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[e-mail masqué]');
}

interface RateBucket {
  count: number;
  resetAt: number;
}
const adminRateBuckets = new Map<string, RateBucket>();
const publicRateBuckets = new Map<string, RateBucket>();

function checkRateLimit(store: Map<string, RateBucket>, key: string, limit: number): boolean {
  const now = Date.now();
  const entry = store.get(key);
  if (!entry || now >= entry.resetAt) {
    store.set(key, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= limit) return false;
  entry.count += 1;
  return true;
}

function getClientKey(request: Request): string {
  const fwd = request.headers.get('x-forwarded-for') ?? '';
  return fwd.split(',')[0]?.trim() || 'anon';
}

async function callConfiguredProvider(
  systemInstruction: string,
  prompt: string
): Promise<{ text: string; provider: string; model: string }> {
  const provider = (Deno.env.get('AI_PROVIDER') ?? 'gemini').toLowerCase();

  if (provider === 'openai') {
    const apiKey = Deno.env.get('OPENAI_API_KEY')?.trim();
    if (!apiKey) throw new Error('OPENAI_API_KEY manquante dans les secrets Supabase.');
    const model = Deno.env.get('OPENAI_MODEL')?.trim() || 'gpt-4o-mini';
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: systemInstruction },
          { role: 'user', content: prompt },
        ],
      }),
    });
    if (!res.ok) throw new Error(`OpenAI HTTP ${res.status}`);
    const data = await res.json();
    const text = String(data?.choices?.[0]?.message?.content ?? '').trim();
    return { text, provider: 'openai', model };
  }

  if (provider === 'anthropic') {
    const apiKey = Deno.env.get('ANTHROPIC_API_KEY')?.trim();
    if (!apiKey) throw new Error('ANTHROPIC_API_KEY manquante dans les secrets Supabase.');
    const model = Deno.env.get('ANTHROPIC_MODEL')?.trim() || 'claude-3-5-sonnet-latest';
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        max_tokens: 1500,
        system: systemInstruction,
        messages: [{ role: 'user', content: prompt }],
      }),
    });
    if (!res.ok) throw new Error(`Anthropic HTTP ${res.status}`);
    const data = await res.json();
    const text = String(data?.content?.[0]?.text ?? '').trim();
    return { text, provider: 'anthropic', model };
  }

  // Fournisseur par défaut : Gemini via API REST v1beta
  const apiKey = Deno.env.get('GEMINI_API_KEY')?.trim();
  if (!apiKey) throw new Error('GEMINI_API_KEY manquante dans les secrets Supabase.');
  const model = Deno.env.get('GEMINI_MODEL')?.trim() || 'gemini-helium';
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/interactions`,
    {
      method: 'POST',
      headers: {
        'x-goog-api-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        system_instruction: systemInstruction,
        input: prompt,
        store: false,
      }),
    }
  );
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
  const data = await res.json();
  const text = String(data?.output_text ?? '').trim();
  return { text, provider: 'gemini', model };
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(request) });
  }
  if (request.method !== 'POST') {
    return jsonResp(request, 405, { error: 'Méthode non autorisée.' });
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return jsonResp(request, 400, { error: 'Format JSON invalide.' });
  }

  const action = String(body.action ?? '');

  if (action === 'status') {
    const provider = (Deno.env.get('AI_PROVIDER') ?? 'gemini').toLowerCase();
    const configured: string[] = [];
    if (Deno.env.get('GEMINI_API_KEY')?.trim()) configured.push('gemini');
    if (Deno.env.get('OPENAI_API_KEY')?.trim()) configured.push('openai');
    if (Deno.env.get('ANTHROPIC_API_KEY')?.trim()) configured.push('anthropic');
    return jsonResp(request, 200, {
      available: configured.length > 0,
      provider,
      model:
        provider === 'openai'
          ? Deno.env.get('OPENAI_MODEL')?.trim() || 'gpt-4o-mini'
          : provider === 'anthropic'
            ? Deno.env.get('ANTHROPIC_MODEL')?.trim() || 'claude-3-5-sonnet-latest'
            : Deno.env.get('GEMINI_MODEL')?.trim() || 'gemini-helium',
      endpointMode: configured.length > 0 ? 'edge_function' : 'unavailable',
      rateLimitPerMinute: 15,
      adminRateLimitPerMinute: 20,
      configuredProviders: configured,
    });
  }

  if (action === 'admin_chat') {
    const authHeader = request.headers.get('authorization') ?? '';
    if (!authHeader.startsWith('Bearer ')) {
      return jsonResp(request, 401, { error: 'Authentification requise.' });
    }
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const supabaseAnon = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
    const client = createClient(supabaseUrl, supabaseAnon, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await client.auth.getUser();
    if (userErr || !userData.user) {
      return jsonResp(request, 401, { error: 'Session non valide.' });
    }
    const { data: roleRows } = await client
      .from('user_roles')
      .select('role')
      .eq('user_id', userData.user.id);
    const allowed = (roleRows ?? []).some(
      (r: { role: string }) =>
        r.role === 'administrator' ||
        r.role === 'spiritual_responsible' ||
        r.role === 'responsible'
    );
    if (!allowed) {
      return jsonResp(request, 403, { error: 'Accès réservé à l’administration.' });
    }
    if (!checkRateLimit(adminRateBuckets, userData.user.id, 20)) {
      return jsonResp(request, 429, { error: 'Limite de requêtes atteinte. Patientez une minute.' });
    }

    const message = stripEmails(String(body.message ?? '').trim()).slice(0, 4000);
    const contextText = stripEmails(String(body.contextText ?? '').trim()).slice(0, 14000);
    if (!message) return jsonResp(request, 400, { error: 'Message vide.' });

    const systemInstruction =
      'Tu es l’assistant IA administratif officiel de MUNE NDAHU MAHANG – C.I.T.R.A.B. (Ntoum, Gabon). ' +
      'Réponds en français sobre et professionnel. N’invente jamais de chiffres ni de secrets initiatiques. ' +
      'Ne publie jamais automatiquement : toute proposition reste un brouillon à valider.';

    const startedAt = Date.now();
    try {
      const result = await callConfiguredProvider(
        systemInstruction,
        contextText ? `${contextText}\n\nDemande : ${message}` : message
      );
      return jsonResp(request, 200, {
        text: result.text,
        suggestedTitle: '',
        suggestedCategory: '',
        suggestedHtml: '',
        provider: result.provider,
        model: result.model,
        durationMs: Date.now() - startedAt,
      });
    } catch (err) {
      return jsonResp(request, 502, {
        error: err instanceof Error ? err.message : 'Erreur IA',
      });
    }
  }

  if (action === 'smart_search') {
    if (!checkRateLimit(publicRateBuckets, getClientKey(request), 15)) {
      return jsonResp(request, 429, { error: 'Trop de recherches en peu de temps. Veuillez patienter.' });
    }
    const query = stripEmails(String(body.query ?? '').trim()).slice(0, 300);
    const rawCandidates = Array.isArray(body.candidates) ? body.candidates.slice(0, 12) : [];
    const candidates = rawCandidates
      .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
      .map((c, idx) => ({
        index: idx + 1,
        title: stripEmails(String(c.title ?? '')).slice(0, 140),
        category: stripEmails(String(c.category ?? '')).slice(0, 60),
        description: stripEmails(String(c.description ?? '')).slice(0, 240),
        date: String(c.date ?? '').slice(0, 30),
      }));
    if (!query) return jsonResp(request, 400, { error: 'Requête vide.' });
    try {
      const result = await callConfiguredProvider(
        'Résume en 2 à 3 phrases claires en français uniquement les contenus publics fournis. N’invente aucune information.',
        `Question : "${query}"\nRésultats : ${JSON.stringify(candidates)}`
      );
      return jsonResp(request, 200, {
        summary: result.text || null,
        provider: result.provider,
        model: result.model,
        aiUsed: Boolean(result.text),
      });
    } catch {
      return jsonResp(request, 200, { summary: null, aiUsed: false });
    }
  }

  return jsonResp(request, 404, { error: 'Action IA inconnue.' });
});
