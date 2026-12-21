import { supabase } from './supabaseClient';
import type { AdminAnalyticsBundle } from './adminAnalyticsService';
import type { AdminWorkspaceData } from './adminService';
import type {
  AIConversation,
  AIConversationType,
  AIKnowledgeCategory,
  AIKnowledgeItem,
  AIMessage,
  AIProviderName,
  AIServiceStatus,
  AIUsageFeature,
  AIUsageSummary,
  AdminCommunityStats,
  ContentCategory,
  MediaCategory,
  MediaItem,
  SiteContentItem,
} from '../types/domain';
import { richTextToPlainText, sanitizeRichTextHtml } from '../utils/richText';
import type { SmartSearchResult } from './smartSearchEngine';

export interface AdminChatRequest {
  accessToken: string;
  message: string;
  mode: 'editorial' | 'analytics';
  contextText?: string;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
}

export interface AdminChatResponse {
  text: string;
  suggestedTitle: string;
  suggestedCategory: string;
  suggestedHtml: string;
  provider: AIProviderName;
  model: string;
  promptTokens: number;
  completionTokens: number;
  estimatedCostUsd: number;
  durationMs: number;
}

export interface SmartSearchSummaryResponse {
  summary: string | null;
  provider: AIProviderName | null;
  model: string | null;
  aiUsed: boolean;
}

function stripEmails(text: string): string {
  return text.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[e-mail masqué]');
}

function isMissingTableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code) : '';
  const message =
    'message' in error ? String((error as { message?: unknown }).message).toLowerCase() : '';
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    code === 'PGRST202' ||
    message.includes('could not find the table') ||
    message.includes('does not exist')
  );
}

export function isAiMigrationMissing(error: unknown): boolean {
  return isMissingTableError(error);
}

export async function fetchAIServiceStatus(): Promise<AIServiceStatus> {
  // 1. Proxy serveur local / Vite middleware (/api/ai/status)
  try {
    const res = await fetch('/api/ai/status', {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    const contentType = res.headers.get('content-type') ?? '';
    if (res.ok && contentType.includes('application/json')) {
      const data = (await res.json()) as AIServiceStatus;
      return data;
    }
  } catch {
    // Bascule vers la Supabase Edge Function en environnement statique (Vercel)
  }

  // 2. Fallback Edge Function Supabase (citrag-ai)
  if (supabase) {
    try {
      const { data, error } = await supabase.functions.invoke('citrag-ai', {
        body: { action: 'status' },
      });
      if (!error && data && typeof data === 'object') {
        const d = data as Partial<AIServiceStatus>;
        return {
          available: Boolean(d.available),
          provider: d.provider ?? 'gemini',
          model: d.model ?? 'gemini-helium',
          endpointMode: d.available ? 'edge_function' : 'unavailable',
          rateLimitPerMinute: d.rateLimitPerMinute ?? 15,
          adminRateLimitPerMinute: d.adminRateLimitPerMinute ?? 20,
          configuredProviders: Array.isArray(d.configuredProviders) ? d.configuredProviders : [],
          diagnostic: d.diagnostic,
        };
      }
    } catch {
      // ignore
    }
  }

  return {
    available: false,
    provider: 'gemini',
    model: 'gemini-helium',
    endpointMode: 'unavailable',
    rateLimitPerMinute: 15,
    adminRateLimitPerMinute: 20,
    configuredProviders: [],
    diagnostic:
      'Aucun service IA serveur n’a répondu. Vérifiez le déploiement de la fonction citrag-ai ou les secrets serveur.',
  };
}

export async function sendAdminAIMessage(req: AdminChatRequest): Promise<AdminChatResponse> {
  const safePayload = {
    message: stripEmails(req.message.trim()),
    mode: req.mode,
    contextText: req.contextText ? stripEmails(req.contextText) : undefined,
    history: (req.history ?? []).slice(-8).map((h) => ({
      role: h.role,
      content: stripEmails(h.content),
    })),
  };

  // 1. Proxy serveur (/api/ai/admin-chat)
  let tryEdgeFallback = false;
  try {
    const res = await fetch('/api/ai/admin-chat', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${req.accessToken}`,
      },
      body: JSON.stringify(safePayload),
    });

    const contentType = res.headers.get('content-type') ?? '';
    if (res.ok && contentType.includes('application/json')) {
      return (await res.json()) as AdminChatResponse;
    }

    if (res.status === 404 || !contentType.includes('application/json')) {
      tryEdgeFallback = true;
    } else {
      const errBody = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(
        errBody.error || `Erreur du service IA (${res.status}). Veuillez réessayer.`
      );
    }
  } catch (err) {
    if (err instanceof TypeError) {
      tryEdgeFallback = true;
    } else if (!tryEdgeFallback) {
      throw err;
    }
  }

  // 2. Fallback Edge Function Supabase (déploiement Vercel)
  if (tryEdgeFallback && supabase) {
    const { data, error } = await supabase.functions.invoke('citrag-ai', {
      body: { action: 'admin_chat', ...safePayload },
    });
    if (error) {
      throw new Error(
        'Le service IA n’est pas encore disponible côté serveur. Déployez la fonction Supabase citrag-ai et configurez les secrets serveur.'
      );
    }
    const d = data as Partial<AdminChatResponse> & { error?: string };
    if (d?.error) {
      throw new Error(d.error);
    }
    return {
      text: d.text ?? '',
      suggestedTitle: d.suggestedTitle ?? '',
      suggestedCategory: d.suggestedCategory ?? '',
      suggestedHtml: d.suggestedHtml ?? '',
      provider: d.provider ?? 'gemini',
      model: d.model ?? 'gemini-helium',
      promptTokens: d.promptTokens ?? 0,
      completionTokens: d.completionTokens ?? 0,
      estimatedCostUsd: d.estimatedCostUsd ?? 0,
      durationMs: d.durationMs ?? 0,
    };
  }

  throw new Error('Le service IA serveur est temporairement indisponible.');
}

export async function fetchSmartSearchSummary(
  query: string,
  candidates: SmartSearchResult[]
): Promise<SmartSearchSummaryResponse> {
  const safeCandidates = candidates.slice(0, 10).map((c) => ({
    title: stripEmails(c.title),
    category: stripEmails(c.category),
    description: stripEmails(c.description),
    date: c.date ?? '',
  }));

  try {
    const res = await fetch('/api/ai/smart-search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: stripEmails(query), candidates: safeCandidates }),
    });
    const contentType = res.headers.get('content-type') ?? '';
    if (res.ok && contentType.includes('application/json')) {
      const data = (await res.json()) as SmartSearchSummaryResponse;
      return {
        summary: data.summary ?? null,
        provider: data.provider ?? null,
        model: data.model ?? null,
        aiUsed: Boolean(data.aiUsed),
      };
    }
  } catch {
    // Repli silencieux : les résultats Supabase restent affichés
  }

  if (supabase) {
    try {
      const { data, error } = await supabase.functions.invoke('citrag-ai', {
        body: {
          action: 'smart_search',
          query: stripEmails(query),
          candidates: safeCandidates,
        },
      });
      if (!error && data && typeof data === 'object') {
        const d = data as Partial<SmartSearchSummaryResponse>;
        return {
          summary: d.summary ?? null,
          provider: d.provider ?? null,
          model: d.model ?? null,
          aiUsed: Boolean(d.aiUsed),
        };
      }
    } catch {
      // ignore
    }
  }

  return { summary: null, provider: null, model: null, aiUsed: false };
}

/* =====================================================================
   Persistance Supabase (historique IA, logs, base de connaissances)
   ===================================================================== */

export async function fetchAIConversations(): Promise<{
  items: AIConversation[];
  migrationMissing: boolean;
}> {
  if (!supabase) return { items: [], migrationMissing: false };
  const { data, error } = await supabase
    .from('ai_conversations')
    .select('id, user_id, title, conversation_type, provider, model, is_archived, created_at, updated_at')
    .eq('is_archived', false)
    .order('updated_at', { ascending: false })
    .limit(50);

  if (error) {
    return { items: [], migrationMissing: isMissingTableError(error) };
  }
  return { items: (data ?? []) as AIConversation[], migrationMissing: false };
}

export async function createAIConversation(params: {
  userId: string;
  title: string;
  conversationType: AIConversationType;
  provider?: AIProviderName;
  model?: string;
}): Promise<AIConversation | null> {
  if (!supabase) return null;
  const { data, error } = await supabase
    .from('ai_conversations')
    .insert({
      user_id: params.userId,
      title: params.title.trim().slice(0, 120) || 'Nouvelle conversation',
      conversation_type: params.conversationType,
      provider: params.provider ?? 'gemini',
      model: params.model ?? 'gemini-helium',
    })
    .select('id, user_id, title, conversation_type, provider, model, is_archived, created_at, updated_at')
    .single();

  if (error || !data) return null;
  return data as AIConversation;
}

export async function deleteAIConversation(conversationId: string): Promise<boolean> {
  if (!supabase) return false;
  const { error } = await supabase
    .from('ai_conversations')
    .delete()
    .eq('id', conversationId);
  return !error;
}

export async function fetchAIMessages(conversationId: string): Promise<AIMessage[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('ai_messages')
    .select(
      'id, conversation_id, user_id, role, content, suggested_title, suggested_category, suggested_html, source_media_id, source_content_id, provider, model, prompt_tokens, completion_tokens, duration_ms, created_at'
    )
    .eq('conversation_id', conversationId)
    .order('created_at', { ascending: true });

  if (error || !data) return [];
  return data as AIMessage[];
}

export async function saveAIMessage(params: {
  conversationId: string;
  userId: string;
  role: 'user' | 'assistant';
  content: string;
  suggestedTitle?: string | null;
  suggestedCategory?: string | null;
  suggestedHtml?: string | null;
  sourceMediaId?: string | null;
  sourceContentId?: string | null;
  provider?: AIProviderName | null;
  model?: string | null;
  promptTokens?: number | null;
  completionTokens?: number | null;
  durationMs?: number | null;
}): Promise<AIMessage | null> {
  if (!supabase) return null;
  const safeHtml = params.suggestedHtml ? sanitizeRichTextHtml(params.suggestedHtml) : null;
  const { data, error } = await supabase
    .from('ai_messages')
    .insert({
      conversation_id: params.conversationId,
      user_id: params.userId,
      role: params.role,
      content: params.content.slice(0, 12_000),
      suggested_title: params.suggestedTitle?.slice(0, 200) || null,
      suggested_category: params.suggestedCategory?.slice(0, 80) || null,
      suggested_html: safeHtml || null,
      source_media_id: params.sourceMediaId || null,
      source_content_id: params.sourceContentId || null,
      provider: params.provider ?? null,
      model: params.model ?? null,
      prompt_tokens: params.promptTokens ?? null,
      completion_tokens: params.completionTokens ?? null,
      duration_ms: params.durationMs ?? null,
    })
    .select(
      'id, conversation_id, user_id, role, content, suggested_title, suggested_category, suggested_html, source_media_id, source_content_id, provider, model, prompt_tokens, completion_tokens, duration_ms, created_at'
    )
    .single();

  if (error || !data) return null;
  return data as AIMessage;
}

export async function logAIUsage(params: {
  userId: string;
  feature: AIUsageFeature;
  provider: AIProviderName;
  model: string;
  status: 'ok' | 'error' | 'rate_limited';
  promptTokens?: number;
  completionTokens?: number;
  estimatedCostUsd?: number;
  durationMs?: number;
  errorCode?: string | null;
}): Promise<void> {
  if (!supabase) return;
  await supabase.from('ai_usage_logs').insert({
    user_id: params.userId,
    feature: params.feature,
    provider: params.provider,
    model: params.model,
    status: params.status,
    prompt_tokens: params.promptTokens ?? 0,
    completion_tokens: params.completionTokens ?? 0,
    estimated_cost_usd: params.estimatedCostUsd ?? 0,
    duration_ms: params.durationMs ?? 0,
    error_code: params.errorCode ?? null,
  });
}

export async function fetchAIUsageSummary(days = 30): Promise<AIUsageSummary | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('get_ai_usage_summary', { p_days: days });
  if (error || !data) return null;
  return data as AIUsageSummary;
}

export async function fetchAIKnowledgeItems(publicOnly = false): Promise<{
  items: AIKnowledgeItem[];
  migrationMissing: boolean;
}> {
  if (!supabase) return { items: [], migrationMissing: false };
  let query = supabase
    .from('ai_knowledge_items')
    .select(
      'id, title, category, content, source_url, is_public, is_sensitive_cultural, is_validated, validated_by, validated_at, created_by, created_at, updated_at'
    )
    .order('updated_at', { ascending: false });

  if (publicOnly) {
    query = query
      .eq('is_public', true)
      .eq('is_validated', true)
      .eq('is_sensitive_cultural', false);
  }

  const { data, error } = await query;
  if (error) {
    return { items: [], migrationMissing: isMissingTableError(error) };
  }
  return { items: (data ?? []) as AIKnowledgeItem[], migrationMissing: false };
}

export async function saveAIKnowledgeItem(params: {
  id?: string;
  userId: string;
  title: string;
  category: AIKnowledgeCategory;
  content: string;
  sourceUrl?: string | null;
  isPublic: boolean;
  isSensitiveCultural: boolean;
  isValidated: boolean;
}): Promise<{ item: AIKnowledgeItem | null; error: string | null }> {
  if (!supabase) return { item: null, error: 'Supabase non configuré.' };

  const safeUrl =
    params.sourceUrl && params.sourceUrl.trim().startsWith('/') && !params.sourceUrl.trim().startsWith('//')
      ? params.sourceUrl.trim()
      : null;

  // Par sécurité culturelle : une entrée sensible est exclue de la recherche publique
  const finalPublic = params.isSensitiveCultural ? false : params.isPublic;

  const payload = {
    title: params.title.trim(),
    category: params.category,
    content: params.content.trim(),
    source_url: safeUrl,
    is_public: finalPublic,
    is_sensitive_cultural: params.isSensitiveCultural,
    is_validated: params.isValidated,
    validated_by: params.isValidated ? params.userId : null,
    validated_at: params.isValidated ? new Date().toISOString() : null,
  };

  if (params.id) {
    const { data, error } = await supabase
      .from('ai_knowledge_items')
      .update(payload)
      .eq('id', params.id)
      .select()
      .single();
    if (error) return { item: null, error: error.message };
    return { item: data as AIKnowledgeItem, error: null };
  }

  const { data, error } = await supabase
    .from('ai_knowledge_items')
    .insert({ ...payload, created_by: params.userId })
    .select()
    .single();
  if (error) return { item: null, error: error.message };
  return { item: data as AIKnowledgeItem, error: null };
}

export async function deleteAIKnowledgeItem(id: string): Promise<boolean> {
  if (!supabase) return false;
  const { error } = await supabase.from('ai_knowledge_items').delete().eq('id', id);
  return !error;
}

/* =====================================================================
   Enregistrement STRICTEMENT EN BROUILLON (jamais de publication auto)
   ===================================================================== */

const VALID_MEDIA_CATEGORIES: MediaCategory[] = [
  'vie_temple',
  'ceremonies_evenements',
  'activites_communautaires',
  'culture_traditions',
  'actualites',
  'galerie_photo',
  'archives',
];

export function normalizeSuggestedMediaCategory(raw: string | null | undefined): MediaCategory {
  if (raw && VALID_MEDIA_CATEGORIES.includes(raw as MediaCategory)) {
    return raw as MediaCategory;
  }
  return 'actualites';
}

export async function saveAIDraftContent(params: {
  userId: string;
  title: string;
  category?: ContentCategory;
  html: string;
}): Promise<{ id: string | null; error: string | null }> {
  if (!supabase) return { id: null, error: 'Supabase non configuré.' };

  const sanitizedHtml = sanitizeRichTextHtml(params.html);
  const plainBody = richTextToPlainText(sanitizedHtml);
  const cleanTitle = params.title.trim().slice(0, 180);
  if (!cleanTitle || !plainBody) {
    return { id: null, error: 'Un titre et un contenu sont requis pour créer un brouillon.' };
  }

  const slugBase = cleanTitle
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 60);
  const slug = `${slugBase || 'brouillon-ia'}-${Date.now().toString(36)}`;

  const { data, error } = await supabase
    .from('site_contents')
    .insert({
      slug,
      category: params.category ?? 'publication',
      title: cleanTitle,
      subtitle: plainBody.slice(0, 160),
      body: plainBody,
      status: 'draft', // VERROU : jamais 'published'
      display_order: 0,
      created_by: params.userId,
      updated_by: params.userId,
    })
    .select('id')
    .single();

  if (error) return { id: null, error: error.message };
  return { id: (data as { id: string }).id, error: null };
}

export async function saveAIDraftMedia(params: {
  userId: string;
  sourceMediaId?: string | null;
  title: string;
  category: MediaCategory;
  html: string;
}): Promise<{ id: string | null; error: string | null }> {
  if (!supabase) return { id: null, error: 'Supabase non configuré.' };

  const sanitizedHtml = sanitizeRichTextHtml(params.html);
  const plainBody = richTextToPlainText(sanitizedHtml);
  const cleanTitle = params.title.trim().slice(0, 180);
  if (!cleanTitle || !plainBody) {
    return { id: null, error: 'Titre et contenu requis pour enregistrer le brouillon.' };
  }

  // Si on retravaille un média existant, on crée une mise à jour en brouillon ou on met à jour sans jamais publier
  if (params.sourceMediaId) {
    const { data, error } = await supabase
      .from('media_items')
      .update({
        title: cleanTitle,
        category: params.category,
        description: plainBody,
        description_html: sanitizedHtml,
        status: 'draft', // VERROU : ne publie jamais automatiquement
        updated_by: params.userId,
      })
      .eq('id', params.sourceMediaId)
      .select('id')
      .single();

    if (error) return { id: null, error: error.message };
    return { id: (data as { id: string }).id, error: null };
  }

  // Sinon, crée une entrée éditoriale en brouillon dans site_contents
  return saveAIDraftContent({
    userId: params.userId,
    title: cleanTitle,
    category: 'publication',
    html: sanitizedHtml,
  });
}

/* =====================================================================
   Construction des contextes (sans PII / sans invention de chiffres)
   ===================================================================== */

export function buildEditorialContextText(params: {
  media?: MediaItem | null;
  content?: SiteContentItem | null;
  knowledge?: AIKnowledgeItem[];
}): string {
  const parts: string[] = [];

  if (params.media) {
    const desc = params.media.description_html
      ? richTextToPlainText(params.media.description_html)
      : params.media.description || params.media.subtitle || '';
    parts.push(
      `Publication médiathèque sélectionnée :\n` +
        `- Titre actuel : ${params.media.title}\n` +
        `- Catégorie : ${params.media.category ?? 'actualites'}\n` +
        `- Statut actuel : ${params.media.status}\n` +
        `- Description actuelle :\n${stripEmails(desc).slice(0, 4000)}`
    );
  } else if (params.content) {
    parts.push(
      `Contenu éditorial sélectionné :\n` +
        `- Titre actuel : ${params.content.title}\n` +
        `- Catégorie : ${params.content.category}\n` +
        `- Statut actuel : ${params.content.status}\n` +
        `- Sous-titre : ${stripEmails(params.content.subtitle ?? '')}\n` +
        `- Corps actuel :\n${stripEmails(params.content.body ?? '').slice(0, 4000)}`
    );
  }

  const validKb = (params.knowledge ?? [])
    .filter((k) => k.is_validated && !k.is_sensitive_cultural)
    .slice(0, 6);
  if (validKb.length > 0) {
    parts.push(
      `Repères institutionnels validés (non sensibles) :\n` +
        validKb.map((k) => `• ${k.title} (${k.category}) : ${stripEmails(k.content).slice(0, 450)}`).join('\n')
    );
  }

  return parts.join('\n\n');
}

export interface MonthlyComparisonSeries {
  currentMonthLabel: string;
  previousMonthLabel: string;
  metrics: Array<{
    label: string;
    previous: number;
    current: number;
  }>;
}

export function computeMonthlyComparison(
  workspace: AdminWorkspaceData,
  analytics: AdminAnalyticsBundle
): MonthlyComparisonSeries {
  const now = new Date();
  const currYear = now.getUTCFullYear();
  const currMonth = now.getUTCMonth();
  const prevDate = new Date(Date.UTC(currYear, currMonth - 1, 1));
  const prevYear = prevDate.getUTCFullYear();
  const prevMonth = prevDate.getUTCMonth();

  const fmtMonth = (d: Date) =>
    d.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });

  const inMonth = (iso: string | null | undefined, y: number, m: number) => {
    if (!iso) return false;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return false;
    return d.getUTCFullYear() === y && d.getUTCMonth() === m;
  };

  return {
    currentMonthLabel: fmtMonth(now),
    previousMonthLabel: fmtMonth(prevDate),
    metrics: [
      {
        label: 'Nouveaux membres',
        previous: workspace.members.filter((m) => inMonth(m.profile.created_at, prevYear, prevMonth)).length,
        current: workspace.members.filter((m) => inMonth(m.profile.created_at, currYear, currMonth)).length,
      },
      {
        label: 'Médias publiés',
        previous: workspace.media.filter((m) => m.status === 'published' && inMonth(m.created_at, prevYear, prevMonth)).length,
        current: workspace.media.filter((m) => m.status === 'published' && inMonth(m.created_at, currYear, currMonth)).length,
      },
      {
        label: 'Contenus créés',
        previous: workspace.contents.filter((c) => inMonth(c.created_at, prevYear, prevMonth)).length,
        current: workspace.contents.filter((c) => inMonth(c.created_at, currYear, currMonth)).length,
      },
      {
        label: 'Événements',
        previous: workspace.events.filter((e) => inMonth(e.created_at, prevYear, prevMonth)).length,
        current: workspace.events.filter((e) => inMonth(e.created_at, currYear, currMonth)).length,
      },
      {
        label: 'Messages support',
        previous: analytics.supportRequests.filter((s) => inMonth(s.created_at, prevYear, prevMonth)).length,
        current: analytics.supportRequests.filter((s) => inMonth(s.created_at, currYear, currMonth)).length,
      },
    ],
  };
}

export function buildAnalyticsContextJson(
  workspace: AdminWorkspaceData,
  analytics: AdminAnalyticsBundle,
  communityStats: AdminCommunityStats | null
): string {
  const monthly = computeMonthlyComparison(workspace, analytics);
  const mediaByCategory: Record<string, number> = {};
  for (const m of workspace.media) {
    const k = m.category ?? 'non_classe';
    mediaByCategory[k] = (mediaByCategory[k] ?? 0) + 1;
  }

  const thirtyDaysAgoMs = Date.now() - 30 * 24 * 60 * 60 * 1000;
  const newMembers30d = workspace.members.filter((m) => {
    const t = new Date(m.profile.created_at).getTime();
    return Number.isFinite(t) && t >= thirtyDaysAgoMs;
  }).length;

  const snapshot = {
    source: 'Supabase temps réel (aucune donnée personnelle ni e-mail inclus)',
    date_extraction: new Date().toISOString().slice(0, 10),
    totaux_globaux: {
      membres_total: workspace.members.length,
      membres_nouveaux_30j: newMembers30d,
      medias_total: workspace.media.length,
      medias_publies: workspace.media.filter((m) => m.status === 'published').length,
      medias_brouillons: workspace.media.filter((m) => m.status === 'draft').length,
      contenus_total: workspace.contents.length,
      contenus_publies: workspace.contents.filter((c) => c.status === 'published').length,
      contenus_en_attente: workspace.contents.filter((c) => c.status === 'pending_validation').length,
      evenements_total: workspace.events.length,
      evenements_publies: workspace.events.filter((e) => e.status === 'published').length,
      inscriptions_evenements: analytics.eventRegistrations.length,
      messages_support_ouverts: analytics.supportRequests.filter((s) => s.status === 'open').length,
      rendez_vous_en_attente: analytics.appointmentsAccessible
        ? analytics.appointments.filter((a) => a.status === 'pending').length
        : 'non accessible (cloisonnement RBAC)',
    },
    repartition_medias_par_categorie: mediaByCategory,
    comparaison_mensuelle: monthly,
    engagement_communautaire: communityStats
      ? {
          total_likes: communityStats.total_likes,
          total_commentaires: communityStats.total_comments,
          commentaires_masques: communityStats.hidden_comments,
          total_avis: communityStats.total_reviews,
          avis_en_attente: communityStats.pending_reviews,
          note_moyenne: communityStats.average_rating,
          top_liked: communityStats.top_liked.slice(0, 5),
          top_commented: communityStats.top_commented.slice(0, 5),
        }
      : 'Statistiques communautaires non disponibles (migration 202612230001 non exécutée ou indisponible)',
    donnees_non_mesurees: [
      'Visiteurs uniques du site (aucun tracker public intrusif activé)',
      'Taux de clic par réseau social externe',
    ],
  };

  return JSON.stringify(snapshot, null, 2);
}
