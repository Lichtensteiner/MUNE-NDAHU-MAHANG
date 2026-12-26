import { GoogleGenAI } from '@google/genai';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';

const GEMINI_MODEL = 'gemini-helium';
const ADMIN_RATE_LIMIT_PER_MIN = 20;
const PUBLIC_RATE_LIMIT_PER_MIN = 15;
const MAX_BODY_BYTES = 128 * 1024;

type AIProviderName = 'gemini' | 'openai' | 'anthropic';

interface RateBucket {
  count: number;
  resetAt: number;
}

const adminRateBuckets = new Map<string, RateBucket>();
const publicRateBuckets = new Map<string, RateBucket>();

function checkRateLimit(
  store: Map<string, RateBucket>,
  key: string,
  limit: number
): boolean {
  const now = Date.now();
  const entry = store.get(key);
  if (!entry || now >= entry.resetAt) {
    store.set(key, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= limit) {
    return false;
  }
  entry.count += 1;
  return true;
}

function getConfiguredProviders(): AIProviderName[] {
  const list: AIProviderName[] = [];
  if (process.env.GEMINI_API_KEY?.trim()) list.push('gemini');
  if (process.env.OPENAI_API_KEY?.trim()) list.push('openai');
  if (process.env.ANTHROPIC_API_KEY?.trim()) list.push('anthropic');
  return list;
}

function resolveActiveProvider(): { provider: AIProviderName; model: string; available: boolean } {
  const requested = (process.env.AI_PROVIDER ?? 'gemini').trim().toLowerCase();
  const configured = getConfiguredProviders();

  if (requested === 'openai' && configured.includes('openai')) {
    return { provider: 'openai', model: process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini', available: true };
  }
  if (requested === 'anthropic' && configured.includes('anthropic')) {
    return {
      provider: 'anthropic',
      model: process.env.ANTHROPIC_MODEL?.trim() || 'claude-3-5-sonnet-latest',
      available: true,
    };
  }
  if (configured.includes('gemini')) {
    return { provider: 'gemini', model: GEMINI_MODEL, available: true };
  }
  if (configured.length > 0) {
    const first = configured[0];
    return {
      provider: first,
      model:
        first === 'openai'
          ? process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini'
          : process.env.ANTHROPIC_MODEL?.trim() || 'claude-3-5-sonnet-latest',
      available: true,
    };
  }
  return { provider: 'gemini', model: GEMINI_MODEL, available: false };
}

function sendJson(res: ServerResponse, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('AI_KEY_MISSING');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

function estimateCostUsd(promptTokens: number, completionTokens: number): number {
  // Estimation indicative (flash-class) : ~0.10$/1M input, ~0.40$/1M output
  return Number(((promptTokens * 0.0000001) + (completionTokens * 0.0000004)).toFixed(6));
}

function stripEmails(text: string): string {
  return text.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[e-mail masqué]');
}

async function verifyAdminBearerToken(
  req: IncomingMessage
): Promise<{ userId: string } | { error: string; status: number }> {
  const authHeader = req.headers.authorization ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    return { error: 'Authentification requise pour utiliser l’assistant administratif.', status: 401 };
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    return { error: 'Jeton d’authentification manquant.', status: 401 };
  }

  const supabaseUrl = (process.env.VITE_SUPABASE_URL ?? process.env.SUPABASE_URL ?? '').trim().replace(/\/+$/, '');
  const supabaseAnon = (process.env.VITE_SUPABASE_ANON_KEY ?? process.env.SUPABASE_ANON_KEY ?? '').trim();

  if (!supabaseUrl || !supabaseAnon) {
    return { error: 'Configuration Supabase serveur incomplète.', status: 500 };
  }

  try {
    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: {
        Authorization: `Bearer ${token}`,
        apikey: supabaseAnon,
      },
    });
    if (!userRes.ok) {
      return { error: 'Session expirée ou non valide. Veuillez vous reconnecter.', status: 401 };
    }
    const userJson = (await userRes.json()) as { id?: string };
    const userId = userJson.id;
    if (!userId) {
      return { error: 'Impossible de vérifier l’identité du compte.', status: 401 };
    }

    const rolesRes = await fetch(
      `${supabaseUrl}/rest/v1/user_roles?select=role&user_id=eq.${encodeURIComponent(userId)}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          apikey: supabaseAnon,
        },
      }
    );
    if (!rolesRes.ok) {
      return { error: 'Impossible de vérifier les autorisations du compte.', status: 403 };
    }
    const rolesJson = (await rolesRes.json()) as Array<{ role?: string }>;
    const allowed = rolesJson.some(
      (r) =>
        r.role === 'administrator' ||
        r.role === 'spiritual_responsible' ||
        r.role === 'responsible'
    );
    if (!allowed) {
      return {
        error: 'Accès réservé aux administrateurs et au responsable spirituel.',
        status: 403,
      };
    }

    return { userId };
  } catch {
    return { error: 'Erreur lors de la vérification de la session.', status: 502 };
  }
}

function getClientIp(req: IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function buildAdminSystemInstruction(mode: string): string {
  const base =
    'Tu es l’assistant IA administratif officiel de MUNE NDAHU MAHANG – C.I.T.R.A.B. (Centre Initiatique Traditionnel « Bwiti », Ntoum, Gabon, sous l’autorité spirituelle de Papa Eli). ' +
    'Règles impératives : ' +
    '1. Réponds en français institutionnel, sobre, clair et respectueux. ' +
    '2. N’invente JAMAIS de chiffres, de biographies, de dates, de promesses médicales ni de secrets initiatiques. ' +
    '3. Si une donnée demandée est absente du contexte fourni, signale-le explicitement. ' +
    '4. Respecte la Loi gabonaise n°025/2023 (APDPVP) : ne cite aucune donnée privée ni adresse e-mail. ' +
    '5. Aucune vente ni expédition d’iboga. ' +
    '6. L’IA ne publie jamais automatiquement : toute proposition reste un brouillon à valider par l’administrateur.';

  if (mode === 'analytics') {
    return (
      base +
      ' Tu analyses EXCLUSIVEMENT les indicateurs chiffrés réels fournis dans le contexte JSON. ' +
      'Présente : (1) synthèse claire, (2) tendances observables, (3) données manquantes éventuelles, (4) recommandations éditoriales concrètes.'
    );
  }

  return (
    base +
    ' Quand l’utilisateur demande de rédiger, corriger, améliorer, résumer, traduire ou préparer une publication/annonce, renvoie un JSON strict respectant le schéma fourni avec "answer" (explication concise), "suggestedTitle" (titre proposé ou chaîne vide), "suggestedCategory" (vie_temple, ceremonies_evenements, activites_communautaires, culture_traditions, actualites, galerie_photo, archives ou chaîne vide), et "suggestedHtml" (contenu structuré propre utilisant uniquement h2, h3, p, ul, ol, li, strong, em, u, br).'
  );
}

function parseAiStructuredJson(raw: string): {
  answer: string;
  suggestedTitle: string;
  suggestedCategory: string;
  suggestedHtml: string;
} {
  const trimmed = raw.trim();
  try {
    const parsed = JSON.parse(trimmed) as {
      answer?: string;
      suggestedTitle?: string;
      suggestedCategory?: string;
      suggestedHtml?: string;
    };
    return {
      answer: typeof parsed.answer === 'string' && parsed.answer.trim() ? parsed.answer.trim() : trimmed,
      suggestedTitle: typeof parsed.suggestedTitle === 'string' ? parsed.suggestedTitle.trim() : '',
      suggestedCategory: typeof parsed.suggestedCategory === 'string' ? parsed.suggestedCategory.trim() : '',
      suggestedHtml: typeof parsed.suggestedHtml === 'string' ? parsed.suggestedHtml.trim() : '',
    };
  } catch {
    return {
      answer: trimmed,
      suggestedTitle: '',
      suggestedCategory: '',
      suggestedHtml: '',
    };
  }
}

export function aiServerPlugin(): Plugin {
  return {
    name: 'citrag-ai-server',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const urlPath = (req.url ?? '').split('?')[0];
        if (!urlPath.startsWith('/api/ai/')) {
          return next();
        }

        // 1. Statut du service IA (aucune clé exposée)
        if (urlPath === '/api/ai/status' && req.method === 'GET') {
          const active = resolveActiveProvider();
          return sendJson(res, 200, {
            available: active.available,
            provider: active.provider,
            model: active.model,
            endpointMode: active.available ? 'server_proxy' : 'unavailable',
            rateLimitPerMinute: PUBLIC_RATE_LIMIT_PER_MIN,
            adminRateLimitPerMinute: ADMIN_RATE_LIMIT_PER_MIN,
            configuredProviders: getConfiguredProviders(),
            diagnostic: active.available
              ? 'Service IA prêt côté serveur.'
              : 'Aucune clé serveur configurée pour ce fournisseur (configurez GEMINI_API_KEY dans les secrets serveur).',
          });
        }

        // 2. Assistant IA administratif (authentifié administrator / responsible)
        if (urlPath === '/api/ai/admin-chat' && req.method === 'POST') {
          const authCheck = await verifyAdminBearerToken(req);
          if ('error' in authCheck) {
            return sendJson(res, authCheck.status, { error: authCheck.error });
          }

          if (!checkRateLimit(adminRateBuckets, authCheck.userId, ADMIN_RATE_LIMIT_PER_MIN)) {
            return sendJson(res, 429, {
              error: 'Limite de requêtes atteinte. Veuillez patienter une minute avant de réessayer.',
              code: 'RATE_LIMITED',
            });
          }

          let body: Record<string, unknown>;
          try {
            body = await readJsonBody(req);
          } catch (err) {
            const msg = err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE'
              ? 'Requête trop volumineuse.'
              : 'Format JSON invalide.';
            return sendJson(res, 400, { error: msg });
          }

          const message = stripEmails(typeof body.message === 'string' ? body.message.trim() : '');
          const mode = typeof body.mode === 'string' ? body.mode : 'editorial';
          const contextText = stripEmails(
            typeof body.contextText === 'string' ? body.contextText.slice(0, 14_000) : ''
          );
          const historyRaw = Array.isArray(body.history) ? body.history.slice(-8) : [];

          if (!message || message.length > 4000) {
            return sendJson(res, 400, {
              error: 'Le message doit contenir entre 1 et 4 000 caractères.',
            });
          }

          const active = resolveActiveProvider();
          if (!active.available || active.provider !== 'gemini') {
            return sendJson(res, 503, {
              error:
                'Le service IA serveur n’est pas disponible pour le fournisseur actif. Vérifiez les secrets serveur.',
              code: 'AI_UNAVAILABLE',
            });
          }

          const startedAt = Date.now();
          try {
            const ai = createGeminiClient();
            const historyLines = historyRaw
              .filter(
                (h): h is { role: string; content: string } =>
                  Boolean(h && typeof h === 'object' && typeof (h as { content?: unknown }).content === 'string')
              )
              .map((h) => `${h.role === 'assistant' ? 'Assistant' : 'Admin'} : ${stripEmails(h.content).slice(0, 800)}`)
              .join('\n');

            const fullPrompt = [
              contextText ? `--- CONTEXTE OFFICIEL / DONNÉES RÉELLES ---\n${contextText}` : '',
              historyLines ? `--- HISTORIQUE RÉCENT ---\n${historyLines}` : '',
              `--- DEMANDE ADMINISTRATEUR ---\n${message}`,
            ]
              .filter(Boolean)
              .join('\n\n');

            const useStructured = mode !== 'analytics';
            const interaction = await ai.interactions.create({
              model: active.model,
              input: fullPrompt,
              system_instruction: buildAdminSystemInstruction(mode),
              store: false,
              generation_config: { thinking_level: 'low' },
              ...(useStructured
                ? {
                    response_format: {
                      type: 'text',
                      mime_type: 'application/json',
                      schema: {
                        type: 'object',
                        properties: {
                          answer: { type: 'string' },
                          suggestedTitle: { type: 'string' },
                          suggestedCategory: { type: 'string' },
                          suggestedHtml: { type: 'string' },
                        },
                        required: ['answer', 'suggestedTitle', 'suggestedCategory', 'suggestedHtml'],
                      },
                    },
                  }
                : {}),
            });

            const rawOutput = interaction.output_text?.trim() || '';
            if (!rawOutput) {
              return sendJson(res, 502, {
                error: 'Le modèle n’a renvoyé aucune réponse exploitable.',
                code: 'EMPTY_RESPONSE',
              });
            }

            const structured = useStructured
              ? parseAiStructuredJson(rawOutput)
              : { answer: rawOutput, suggestedTitle: '', suggestedCategory: '', suggestedHtml: '' };

            const promptTokens = estimateTokens(fullPrompt);
            const completionTokens = estimateTokens(rawOutput);
            const durationMs = Date.now() - startedAt;

            return sendJson(res, 200, {
              text: structured.answer,
              suggestedTitle: structured.suggestedTitle,
              suggestedCategory: structured.suggestedCategory,
              suggestedHtml: structured.suggestedHtml,
              provider: active.provider,
              model: active.model,
              promptTokens,
              completionTokens,
              estimatedCostUsd: estimateCostUsd(promptTokens, completionTokens),
              durationMs,
            });
          } catch (err) {
            const detail = err instanceof Error ? err.message : 'Erreur upstream IA';
            const isQuota = detail.includes('429') || detail.toUpperCase().includes('RESOURCE_EXHAUSTED');
            const isAuthErr = detail.includes('403') || detail.toUpperCase().includes('API_KEY_INVALID');
            return sendJson(res, isQuota ? 429 : 502, {
              error: isQuota
                ? 'Quota du service IA temporairement atteint. Réessayez plus tard.'
                : isAuthErr
                  ? 'La clé serveur Gemini configurée est invalide ou refusée.'
                  : 'La génération IA a échoué. Vérifiez la disponibilité du service.',
              code: isQuota ? 'QUOTA_EXCEEDED' : isAuthErr ? 'KEY_INVALID' : 'UPSTREAM_ERROR',
              durationMs: Date.now() - startedAt,
            });
          }
        }

        // 3. Synthèse conversationnelle de la recherche publique (données déjà filtrées RLS)
        if (urlPath === '/api/ai/smart-search' && req.method === 'POST') {
          const ip = getClientIp(req);
          if (!checkRateLimit(publicRateBuckets, ip, PUBLIC_RATE_LIMIT_PER_MIN)) {
            return sendJson(res, 429, {
              error: 'Trop de recherches en peu de temps. Veuillez patienter quelques secondes.',
            });
          }

          let body: Record<string, unknown>;
          try {
            body = await readJsonBody(req);
          } catch {
            return sendJson(res, 400, { error: 'Format JSON invalide.' });
          }

          const query = stripEmails(typeof body.query === 'string' ? body.query.trim() : '').slice(0, 300);
          const candidates = Array.isArray(body.candidates) ? body.candidates.slice(0, 12) : [];

          if (!query) {
            return sendJson(res, 400, { error: 'Veuillez saisir une recherche.' });
          }

          const active = resolveActiveProvider();
          if (!active.available || active.provider !== 'gemini') {
            return sendJson(res, 200, {
              summary: null,
              provider: active.provider,
              model: active.model,
              aiUsed: false,
            });
          }

          const sanitizedCandidates = candidates
            .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
            .map((c, idx) => ({
              index: idx + 1,
              title: stripEmails(String(c.title ?? '')).slice(0, 140),
              category: stripEmails(String(c.category ?? '')).slice(0, 60),
              description: stripEmails(String(c.description ?? '')).slice(0, 240),
              date: String(c.date ?? '').slice(0, 30),
            }));

          const startedAt = Date.now();
          try {
            const ai = createGeminiClient();
            const prompt =
              `Question du visiteur : "${query}"\n\n` +
              `Contenus publics autorisés trouvés (${sanitizedCandidates.length}) :\n` +
              JSON.stringify(sanitizedCandidates, null, 2);

            const interaction = await ai.interactions.create({
              model: active.model,
              input: prompt,
              system_instruction:
                'Tu es le guide de recherche publique du site MUNE NDAHU MAHANG – C.I.T.R.A.B. (Ntoum, Gabon). ' +
                'Résume en 2 à 3 phrases claires et respectueuses uniquement les contenus publics fournis. ' +
                'Si aucun résultat ne correspond, dis-le honnêtement sans rien inventer et suggère d’explorer /temple, /galerie ou /evenements. ' +
                'Ne dévoile jamais de secret initiatique ni d’information privée.',
              store: false,
              generation_config: { thinking_level: 'minimal' },
            });

            const summary = interaction.output_text?.trim() || null;
            return sendJson(res, 200, {
              summary,
              provider: active.provider,
              model: active.model,
              aiUsed: Boolean(summary),
              promptTokens: estimateTokens(prompt),
              completionTokens: estimateTokens(summary ?? ''),
              durationMs: Date.now() - startedAt,
            });
          } catch {
            return sendJson(res, 200, {
              summary: null,
              provider: active.provider,
              model: active.model,
              aiUsed: false,
              durationMs: Date.now() - startedAt,
            });
          }
        }

        return sendJson(res, 404, { error: 'Route IA introuvable.' });
      });
    },
  };
}
