import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  Check,
  CheckCircle2,
  Copy,
  FileEdit,
  FilePlus2,
  History,
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { RichTextRenderer } from '../RichTextRenderer';
import { useAuth } from '../../contexts/AuthContext';
import type { AdminAnalyticsBundle } from '../../services/adminAnalyticsService';
import type { AdminWorkspaceData } from '../../services/adminService';
import {
  buildAnalyticsContextJson,
  buildEditorialContextText,
  computeMonthlyComparison,
  createAIConversation,
  deleteAIConversation,
  deleteAIKnowledgeItem,
  fetchAIConversations,
  fetchAIKnowledgeItems,
  fetchAIMessages,
  fetchAIServiceStatus,
  fetchAIUsageSummary,
  logAIUsage,
  normalizeSuggestedMediaCategory,
  saveAIDraftContent,
  saveAIDraftMedia,
  saveAIKnowledgeItem,
  saveAIMessage,
  sendAdminAIMessage,
} from '../../services/aiAssistantService';
import { fetchAdminCommunityStats } from '../../services/communityService';
import { MEDIA_CATEGORY_LABELS } from '../../services/mediaStorageService';
import type {
  AIConversation,
  AIKnowledgeCategory,
  AIKnowledgeItem,
  AIMessage,
  AIServiceStatus,
  AIUsageSummary,
  AdminCommunityStats,
  MediaCategory,
} from '../../types/domain';
import { sanitizeRichTextHtml } from '../../utils/richText';

type AITab = 'assistant' | 'analytics' | 'knowledge' | 'config';

interface AdminAIAssistantSectionProps {
  workspace: AdminWorkspaceData;
  analytics: AdminAnalyticsBundle;
  onFeedback: (msg: { type: 'ok' | 'err'; text: string } | null) => void;
  onRefreshWorkspace: () => Promise<void>;
  onNavigateToSection: (section: 'media' | 'contents') => void;
}

const QUICK_SUGGESTIONS: Array<{ label: string; prompt: string; mode?: 'editorial' | 'analytics' }> = [
  {
    label: 'Rédiger',
    prompt:
      'Rédige une publication institutionnelle claire et sobre présentant l’accueil au temple MUNE NDAHU MAHANG à Ntoum, en respectant nos valeurs de confidentialité et de tradition.',
  },
  {
    label: 'Corriger',
    prompt:
      'Corrige l’orthographe, la grammaire et le style du texte sélectionné tout en conservant fidèlement son sens institutionnel.',
  },
  {
    label: 'Résumer',
    prompt:
      'Résume le contenu sélectionné en un paragraphe concis et 3 points clés faciles à lire pour le grand public.',
  },
  {
    label: 'Préparer une annonce',
    prompt:
      'Prépare une annonce officielle annonçant une prochaine rencontre communautaire ouverte au temple (laisse la date et les horaires entre crochets s’ils ne sont pas fournis).',
  },
  {
    label: 'Traduire',
    prompt:
      'Traduis le texte sélectionné en anglais professionnel et respectueux de la terminologie culturelle gabonaise.',
  },
  {
    label: 'Analyser les statistiques',
    prompt:
      'Fais un bilan clair de l’activité réelle du site sur le mois en cours comparé au mois précédent, et propose 3 recommandations éditoriales concrètes.',
    mode: 'analytics',
  },
  {
    label: 'Rechercher une information',
    prompt:
      'Quelles informations officielles validées avons-nous dans notre base documentaire sur le fonctionnement du temple et la confidentialité ?',
  },
];

const KNOWLEDGE_CATEGORY_LABELS: Record<AIKnowledgeCategory, string> = {
  institution: 'Institution',
  temple: 'Le Temple',
  tradition: 'Tradition',
  activites: 'Activités',
  evenements: 'Événements',
  reglement: 'Règlement & APDPVP',
  faq: 'FAQ',
  mediatheque: 'Médiathèque',
};

function formatDateFr(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export const AdminAIAssistantSection: React.FC<AdminAIAssistantSectionProps> = ({
  workspace,
  analytics,
  onFeedback,
  onRefreshWorkspace,
  onNavigateToSection,
}) => {
  const { user, session } = useAuth();
  const [activeTab, setActiveTab] = useState<AITab>('assistant');

  // Conversations & messages
  const [conversations, setConversations] = useState<AIConversation[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AIMessage[]>([]);
  const [migrationMissing, setMigrationMissing] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Saisie & génération
  const [promptInput, setPromptInput] = useState('');
  const [generating, setGenerating] = useState(false);
  const [selectedSourceKey, setSelectedSourceKey] = useState<string>('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Aperçu / édition avant enregistrement en brouillon (JAMAIS de publication auto)
  const [draftTitle, setDraftTitle] = useState('');
  const [draftCategory, setDraftCategory] = useState<MediaCategory>('actualites');
  const [draftHtml, setDraftHtml] = useState('');
  const [draftPreviewMode, setDraftPreviewMode] = useState<'preview' | 'edit'>('preview');
  const [savingDraft, setSavingDraft] = useState(false);

  // Statistiques réelles & studio analytique
  const [communityStats, setCommunityStats] = useState<AdminCommunityStats | null>(null);
  const [analyticsPrompt, setAnalyticsPrompt] = useState('');
  const [analyticsAnswer, setAnalyticsAnswer] = useState<string | null>(null);
  const [analyticsBusy, setAnalyticsBusy] = useState(false);

  // Base de connaissances
  const [knowledgeItems, setKnowledgeItems] = useState<AIKnowledgeItem[]>([]);
  const [kbTitle, setKbTitle] = useState('');
  const [kbCategory, setKbCategory] = useState<AIKnowledgeCategory>('institution');
  const [kbContent, setKbContent] = useState('');
  const [kbSourceUrl, setKbSourceUrl] = useState('');
  const [kbIsPublic, setKbIsPublic] = useState(true);
  const [kbIsSensitive, setKbIsSensitive] = useState(false);
  const [kbIsValidated, setKbIsValidated] = useState(false);
  const [kbSaving, setKbSaving] = useState(false);

  // Statut & consommation (lecture seule — aucune saisie de clé API)
  const [serviceStatus, setServiceStatus] = useState<AIServiceStatus | null>(null);
  const [usageSummary, setUsageSummary] = useState<AIUsageSummary | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);

  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const monthlyComparison = useMemo(
    () => computeMonthlyComparison(workspace, analytics),
    [workspace, analytics]
  );

  const selectedSourceInfo = useMemo(() => {
    if (!selectedSourceKey) return { media: null, content: null };
    if (selectedSourceKey.startsWith('media:')) {
      const id = selectedSourceKey.slice(6);
      return { media: workspace.media.find((m) => m.id === id) ?? null, content: null };
    }
    if (selectedSourceKey.startsWith('content:')) {
      const id = selectedSourceKey.slice(8);
      return { media: null, content: workspace.contents.find((c) => c.id === id) ?? null };
    }
    return { media: null, content: null };
  }, [selectedSourceKey, workspace.media, workspace.contents]);

  const loadInitialData = useCallback(async () => {
    setLoadingHistory(true);
    setStatusLoading(true);
    try {
      const [convRes, kbRes, statusRes, usageRes, commRes] = await Promise.all([
        fetchAIConversations(),
        fetchAIKnowledgeItems(false),
        fetchAIServiceStatus(),
        fetchAIUsageSummary(30),
        fetchAdminCommunityStats().catch(() => ({ stats: null, migrationPending: true })),
      ]);

      setConversations(convRes.items);
      setMigrationMissing(convRes.migrationMissing || kbRes.migrationMissing);
      setKnowledgeItems(kbRes.items);
      setServiceStatus(statusRes);
      setUsageSummary(usageRes);
      setCommunityStats(commRes.stats);

      if (convRes.items.length > 0 && !activeConversationId) {
        setActiveConversationId(convRes.items[0].id);
      }
    } finally {
      setLoadingHistory(false);
      setStatusLoading(false);
    }
  }, [activeConversationId]);

  useEffect(() => {
    void loadInitialData();
  }, []);

  useEffect(() => {
    if (!activeConversationId) {
      setMessages([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      const rows = await fetchAIMessages(activeConversationId);
      if (!cancelled) {
        setMessages(rows);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeConversationId]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, generating]);

  const handleNewConversation = () => {
    setActiveConversationId(null);
    setMessages([]);
    setDraftTitle('');
    setDraftHtml('');
    setPromptInput('');
  };

  const handleDeleteConversation = async (id: string) => {
    const ok = await deleteAIConversation(id);
    if (ok) {
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (activeConversationId === id) {
        setActiveConversationId(null);
        setMessages([]);
      }
      onFeedback({ type: 'ok', text: 'Conversation supprimée de l’historique.' });
    } else {
      onFeedback({ type: 'err', text: 'Impossible de supprimer cette conversation.' });
    }
  };

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      window.setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      onFeedback({ type: 'err', text: 'Copie impossible dans le presse-papiers.' });
    }
  };

  const loadProposalIntoPreview = (msg: AIMessage) => {
    setDraftTitle(msg.suggested_title || selectedSourceInfo.media?.title || selectedSourceInfo.content?.title || '');
    setDraftCategory(normalizeSuggestedMediaCategory(msg.suggested_category));
    setDraftHtml(msg.suggested_html || `<p>${msg.content.replace(/\n/g, '<br/>')}</p>`);
    setDraftPreviewMode('preview');
  };

  const handleSendMessage = async (overridePrompt?: string, overrideMode?: 'editorial' | 'analytics') => {
    const rawPrompt = (overridePrompt ?? promptInput).trim();
    if (!rawPrompt || generating) return;

    if (!user || !session?.access_token) {
      onFeedback({ type: 'err', text: 'Votre session a expiré. Veuillez vous reconnecter.' });
      return;
    }

    const mode = overrideMode ?? 'editorial';
    if (mode === 'analytics' && overrideMode) {
      setActiveTab('analytics');
      setAnalyticsPrompt(rawPrompt);
      await handleRunAnalytics(rawPrompt);
      return;
    }

    setGenerating(true);
    setPromptInput('');
    onFeedback(null);

    try {
      let convId = activeConversationId;
      if (!convId && !migrationMissing) {
        const created = await createAIConversation({
          userId: user.id,
          title: rawPrompt.slice(0, 72),
          conversationType: 'editorial',
          provider: serviceStatus?.provider ?? 'gemini',
          model: serviceStatus?.model ?? 'gemini-helium',
        });
        if (created) {
          convId = created.id;
          setActiveConversationId(created.id);
          setConversations((prev) => [created, ...prev]);
        }
      }

      const tempUserMsg: AIMessage = {
        id: `local-u-${Date.now()}`,
        conversation_id: convId ?? 'local',
        user_id: user.id,
        role: 'user',
        content: rawPrompt,
        created_at: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, tempUserMsg]);

      if (convId && !migrationMissing) {
        void saveAIMessage({
          conversationId: convId,
          userId: user.id,
          role: 'user',
          content: rawPrompt,
          sourceMediaId: selectedSourceInfo.media?.id ?? null,
          sourceContentId: selectedSourceInfo.content?.id ?? null,
        });
      }

      const contextText = buildEditorialContextText({
        media: selectedSourceInfo.media,
        content: selectedSourceInfo.content,
        knowledge: knowledgeItems,
      });

      const historyPayload = messages.slice(-6).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      const reply = await sendAdminAIMessage({
        accessToken: session.access_token,
        message: rawPrompt,
        mode: 'editorial',
        contextText,
        history: historyPayload,
      });

      const assistantMsg: AIMessage = {
        id: `local-a-${Date.now()}`,
        conversation_id: convId ?? 'local',
        user_id: user.id,
        role: 'assistant',
        content: reply.text,
        suggested_title: reply.suggestedTitle || null,
        suggested_category: reply.suggestedCategory || null,
        suggested_html: reply.suggestedHtml ? sanitizeRichTextHtml(reply.suggestedHtml) : null,
        provider: reply.provider,
        model: reply.model,
        prompt_tokens: reply.promptTokens,
        completion_tokens: reply.completionTokens,
        duration_ms: reply.durationMs,
        created_at: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, assistantMsg]);

      if (reply.suggestedHtml || reply.suggestedTitle) {
        loadProposalIntoPreview(assistantMsg);
      }

      if (convId && !migrationMissing) {
        void saveAIMessage({
          conversationId: convId,
          userId: user.id,
          role: 'assistant',
          content: reply.text,
          suggestedTitle: reply.suggestedTitle || null,
          suggestedCategory: reply.suggestedCategory || null,
          suggestedHtml: reply.suggestedHtml || null,
          provider: reply.provider,
          model: reply.model,
          promptTokens: reply.promptTokens,
          completionTokens: reply.completionTokens,
          durationMs: reply.durationMs,
        });
        void logAIUsage({
          userId: user.id,
          feature: 'editorial',
          provider: reply.provider,
          model: reply.model,
          status: 'ok',
          promptTokens: reply.promptTokens,
          completionTokens: reply.completionTokens,
          estimatedCostUsd: reply.estimatedCostUsd,
          durationMs: reply.durationMs,
        }).then(() => fetchAIUsageSummary(30).then((s) => s && setUsageSummary(s)));
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur lors de la génération IA.';
      onFeedback({ type: 'err', text: msg });
      if (!migrationMissing) {
        void logAIUsage({
          userId: user.id,
          feature: 'editorial',
          provider: serviceStatus?.provider ?? 'gemini',
          model: serviceStatus?.model ?? 'gemini-helium',
          status: msg.toLowerCase().includes('limite') ? 'rate_limited' : 'error',
          errorCode: 'ADMIN_CHAT_ERROR',
        });
      }
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveAsDraft = async (target: 'media' | 'content') => {
    if (!user) return;
    if (!draftTitle.trim() || !draftHtml.trim()) {
      onFeedback({ type: 'err', text: 'Renseignez un titre et un contenu avant d’enregistrer le brouillon.' });
      return;
    }

    setSavingDraft(true);
    try {
      const res =
        target === 'media' && selectedSourceInfo.media
          ? await saveAIDraftMedia({
              userId: user.id,
              sourceMediaId: selectedSourceInfo.media.id,
              title: draftTitle,
              category: draftCategory,
              html: draftHtml,
            })
          : await saveAIDraftContent({
              userId: user.id,
              title: draftTitle,
              category: 'publication',
              html: draftHtml,
            });

      if (res.error) {
        onFeedback({ type: 'err', text: `Échec de l’enregistrement en brouillon : ${res.error}` });
      } else {
        await onRefreshWorkspace();
        onFeedback({
          type: 'ok',
          text:
            target === 'media' && selectedSourceInfo.media
              ? 'Proposition enregistrée en BROUILLON dans la médiathèque (non publiée).'
              : 'Proposition enregistrée en BROUILLON dans les publications (non publiée).',
        });
      }
    } finally {
      setSavingDraft(false);
    }
  };

  const handleRunAnalytics = async (customPrompt?: string) => {
    const q = (customPrompt ?? analyticsPrompt).trim() ||
      'Analyse les statistiques réelles du site, compare le mois en cours au mois précédent, signale les données absentes et propose 3 recommandations éditoriales.';

    if (!user || !session?.access_token) {
      onFeedback({ type: 'err', text: 'Session expirée. Veuillez vous reconnecter.' });
      return;
    }

    setAnalyticsBusy(true);
    onFeedback(null);
    try {
      const contextText = buildAnalyticsContextJson(workspace, analytics, communityStats);
      const reply = await sendAdminAIMessage({
        accessToken: session.access_token,
        message: q,
        mode: 'analytics',
        contextText,
      });
      setAnalyticsAnswer(reply.text);

      if (!migrationMissing) {
        void logAIUsage({
          userId: user.id,
          feature: 'analytics',
          provider: reply.provider,
          model: reply.model,
          status: 'ok',
          promptTokens: reply.promptTokens,
          completionTokens: reply.completionTokens,
          estimatedCostUsd: reply.estimatedCostUsd,
          durationMs: reply.durationMs,
        }).then(() => fetchAIUsageSummary(30).then((s) => s && setUsageSummary(s)));
      }
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Analyse IA indisponible.',
      });
    } finally {
      setAnalyticsBusy(false);
    }
  };

  const handleSaveKnowledge = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    if (!kbTitle.trim() || !kbContent.trim()) {
      onFeedback({ type: 'err', text: 'Le titre et le contenu de la fiche sont requis.' });
      return;
    }
    setKbSaving(true);
    try {
      const res = await saveAIKnowledgeItem({
        userId: user.id,
        title: kbTitle,
        category: kbCategory,
        content: kbContent,
        sourceUrl: kbSourceUrl || null,
        isPublic: kbIsPublic,
        isSensitiveCultural: kbIsSensitive,
        isValidated: kbIsValidated,
      });
      if (res.error || !res.item) {
        onFeedback({ type: 'err', text: res.error || 'Impossible d’enregistrer la fiche.' });
      } else {
        setKnowledgeItems((prev) => [res.item!, ...prev]);
        setKbTitle('');
        setKbContent('');
        setKbSourceUrl('');
        setKbIsSensitive(false);
        setKbIsValidated(false);
        onFeedback({ type: 'ok', text: 'Fiche documentaire enregistrée.' });
      }
    } finally {
      setKbSaving(false);
    }
  };

  const handleToggleKnowledge = async (
    item: AIKnowledgeItem,
    patch: { is_validated?: boolean; is_public?: boolean; is_sensitive_cultural?: boolean }
  ) => {
    if (!user) return;
    const res = await saveAIKnowledgeItem({
      id: item.id,
      userId: user.id,
      title: item.title,
      category: item.category,
      content: item.content,
      sourceUrl: item.source_url,
      isPublic: patch.is_public ?? item.is_public,
      isSensitiveCultural: patch.is_sensitive_cultural ?? item.is_sensitive_cultural,
      isValidated: patch.is_validated ?? item.is_validated,
    });
    if (res.item) {
      setKnowledgeItems((prev) => prev.map((k) => (k.id === item.id ? res.item! : k)));
    }
  };

  const handleDeleteKnowledge = async (id: string) => {
    const ok = await deleteAIKnowledgeItem(id);
    if (ok) {
      setKnowledgeItems((prev) => prev.filter((k) => k.id !== id));
      onFeedback({ type: 'ok', text: 'Fiche supprimée de la base de connaissances.' });
    }
  };

  const refreshStatus = async () => {
    setStatusLoading(true);
    try {
      const [statusRes, usageRes] = await Promise.all([
        fetchAIServiceStatus(),
        fetchAIUsageSummary(30),
      ]);
      setServiceStatus(statusRes);
      setUsageSummary(usageRes);
    } finally {
      setStatusLoading(false);
    }
  };

  const maxMonthlyVal = Math.max(
    1,
    ...monthlyComparison.metrics.flatMap((m) => [m.previous, m.current])
  );

  return (
    <div className="space-y-6">
      {/* En-tête institutionnel */}
      <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-[11px] uppercase tracking-[0.14em] text-[#A68438] font-semibold">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Centre IA administratif · Brouillons validés</span>
          </div>
          <h2 className="font-serif text-xl sm:text-2xl font-semibold text-[#111411] dark:text-[#F8F6F0]">
            Assistant IA MUNE NDAHU MAHANG
          </h2>
          <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2] max-w-2xl">
            Rédigez, corrigez, traduisez et analysez vos statistiques réelles. Aucune publication automatique :
            chaque contenu reste un brouillon soumis à votre validation humaine.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-medium border ${
              serviceStatus?.available
                ? 'bg-[#1B4332]/10 text-[#1B4332] dark:text-[#6EE7B7] border-[#1B4332]/25'
                : 'bg-[#A68438]/10 text-[#8B6A24] dark:text-[#E5C97B] border-[#A68438]/30'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                serviceStatus?.available ? 'bg-[#2D6A4F]' : 'bg-[#A68438]'
              }`}
            />
            {serviceStatus?.available
              ? `${serviceStatus.provider.toUpperCase()} · ${serviceStatus.model}`
              : 'Service IA à configurer'}
          </span>
        </div>
      </div>

      {migrationMissing && (
        <div className="flex items-start gap-3 p-4 rounded-xl border border-[#A68438]/40 bg-[#A68438]/10 text-[#5C4033] dark:text-[#F2EFE7] text-xs">
          <AlertTriangle className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">Migration SQL IA en attente</p>
            <p>
              Exécutez <code className="font-mono text-[11px]">supabase/migrations/202612240001_ai_center.sql</code>{' '}
              pour activer la sauvegarde de l’historique, la base documentaire et les journaux d’usage dans Supabase.
            </p>
          </div>
        </div>
      )}

      {/* Onglets */}
      <div className="flex flex-wrap gap-2 border-b border-[#DFDAD0] dark:border-[#2C3F33] pb-3">
        {(
          [
            { id: 'assistant', label: 'Assistant & Rédaction', icon: <Sparkles className="w-4 h-4" /> },
            { id: 'analytics', label: 'Analyse des statistiques', icon: <BarChart3 className="w-4 h-4" /> },
            { id: 'knowledge', label: 'Base de connaissances', icon: <BookOpen className="w-4 h-4" /> },
            { id: 'config', label: 'Configuration & Suivi', icon: <Settings2 className="w-4 h-4" /> },
          ] as Array<{ id: AITab; label: string; icon: React.ReactNode }>
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              activeTab === tab.id
                ? 'bg-[#1B4332] text-[#F8F6F0] border border-[#A68438]/50'
                : 'bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] text-[#5C4033] dark:text-[#D5CFC2] hover:border-[#A68438]'
            }`}
          >
            {tab.icon}
            <span>{tab.label}</span>
          </button>
        ))}
      </div>

      {/* ========================= ONGLET 1 : ASSISTANT & RÉDACTION ========================= */}
      {activeTab === 'assistant' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Colonne historique */}
          <aside className="xl:col-span-3 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-4 space-y-3 h-fit">
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111411] dark:text-[#F8F6F0]">
                <History className="w-3.5 h-3.5 text-[#A68438]" />
                <span>Historique</span>
              </div>
              <button
                type="button"
                onClick={handleNewConversation}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[#1B4332] text-[#F8F6F0] text-[11px] font-medium hover:bg-[#143326] cursor-pointer"
              >
                <MessageSquarePlus className="w-3.5 h-3.5" />
                <span>Nouvelle</span>
              </button>
            </div>

            {loadingHistory ? (
              <div className="py-6 flex justify-center">
                <Loader2 className="w-4 h-4 animate-spin text-[#A68438]" />
              </div>
            ) : conversations.length === 0 ? (
              <p className="text-[11px] text-[#5C4033] dark:text-[#A8A093] py-3">
                Aucune conversation enregistrée pour le moment.
              </p>
            ) : (
              <div className="space-y-1.5 max-h-[340px] overflow-y-auto pr-1">
                {conversations.map((conv) => (
                  <div
                    key={conv.id}
                    className={`flex items-center justify-between gap-2 p-2.5 rounded-lg border text-left transition-colors ${
                      activeConversationId === conv.id
                        ? 'bg-[#1B4332]/10 border-[#1B4332]/40 dark:bg-[#1B4332]/30'
                        : 'border-transparent hover:bg-[#F8F6F0] dark:hover:bg-[#1E261E]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveConversationId(conv.id)}
                      className="flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <p className="text-xs font-medium text-[#111411] dark:text-[#F8F6F0] truncate">
                        {conv.title}
                      </p>
                      <p className="text-[10px] text-[#5C4033] dark:text-[#A8A093]">
                        {formatDateFr(conv.updated_at)}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteConversation(conv.id)}
                      aria-label="Supprimer la conversation"
                      className="p-1 text-[#8B261D]/70 hover:text-[#8B261D] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Sélecteur de publication existante à retravailler */}
            <div className="pt-3 border-t border-[#DFDAD0] dark:border-[#2C3F33] space-y-2">
              <label className="block text-[11px] font-semibold text-[#111411] dark:text-[#F8F6F0]">
                Retravailler une publication (optionnel)
              </label>
              <select
                value={selectedSourceKey}
                onChange={(e) => setSelectedSourceKey(e.target.value)}
                className="w-full rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411] px-2.5 py-2 text-xs text-[#111411] dark:text-[#F8F6F0]"
              >
                <option value="">Aucune sélection (rédaction libre)</option>
                {workspace.media.length > 0 && (
                  <optgroup label="Médiathèque">
                    {workspace.media.slice(0, 40).map((m) => (
                      <option key={m.id} value={`media:${m.id}`}>
                        {m.title} ({m.status})
                      </option>
                    ))}
                  </optgroup>
                )}
                {workspace.contents.length > 0 && (
                  <optgroup label="Publications & Actualités">
                    {workspace.contents.slice(0, 40).map((c) => (
                      <option key={c.id} value={`content:${c.id}`}>
                        {c.title} ({c.status})
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>
          </aside>

          {/* Colonne discussion + suggestions */}
          <div className="xl:col-span-5 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl flex flex-col min-h-[520px] max-h-[700px]">
            {/* Suggestions rapides */}
            <div className="p-3 border-b border-[#DFDAD0] dark:border-[#2C3F33] flex flex-wrap gap-1.5">
              {QUICK_SUGGESTIONS.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  disabled={generating}
                  onClick={() => void handleSendMessage(s.prompt, s.mode)}
                  className="px-2.5 py-1 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411] text-[11px] font-medium text-[#1B4332] dark:text-[#E5C97B] hover:border-[#A68438] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {s.label}
                </button>
              ))}
            </div>

            {/* Fil de discussion */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center px-4 py-10 space-y-2">
                  <div className="w-11 h-11 rounded-full bg-[#1B4332]/10 dark:bg-[#1B4332]/40 flex items-center justify-center">
                    <Sparkles className="w-5 h-5 text-[#A68438]" />
                  </div>
                  <p className="font-serif text-base font-semibold text-[#111411] dark:text-[#F8F6F0]">
                    Comment puis-je vous assister aujourd’hui ?
                  </p>
                  <p className="text-xs text-[#5C4033] dark:text-[#A8A093] max-w-sm">
                    Utilisez une suggestion rapide ci-dessus ou décrivez votre besoin éditorial.
                    Aucune donnée privée ou adresse e-mail n’est envoyée à l’IA.
                  </p>
                </div>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[90%] rounded-xl p-3.5 text-xs leading-relaxed space-y-2 border ${
                        m.role === 'user'
                          ? 'bg-[#1B4332] text-[#F8F6F0] border-[#1B4332]'
                          : 'bg-[#F8F6F0] dark:bg-[#111411] text-[#111411] dark:text-[#F2EFE7] border-[#DFDAD0] dark:border-[#2C3F33]'
                      }`}
                    >
                      <p className="whitespace-pre-wrap">{m.content}</p>
                      {m.role === 'assistant' && (
                        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#DFDAD0]/70 dark:border-[#2C3F33]">
                          <button
                            type="button"
                            onClick={() => void handleCopyText(m.id, m.content)}
                            className="inline-flex items-center gap-1 text-[10px] font-medium text-[#5C4033] dark:text-[#D5CFC2] hover:text-[#1B4332] dark:hover:text-[#E5C97B] cursor-pointer"
                          >
                            {copiedId === m.id ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                            <span>{copiedId === m.id ? 'Copié' : 'Copier'}</span>
                          </button>
                          {(m.suggested_html || m.suggested_title) && (
                            <button
                              type="button"
                              onClick={() => loadProposalIntoPreview(m)}
                              className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#1B4332] dark:text-[#A68438] hover:underline cursor-pointer"
                            >
                              <FileEdit className="w-3 h-3" />
                              <span>Charger dans l’aperçu brouillon</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ))
              )}

              {generating && (
                <div className="flex justify-start">
                  <div className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-[#F8F6F0] dark:bg-[#111411] border border-[#DFDAD0] dark:border-[#2C3F33] text-xs text-[#5C4033] dark:text-[#D5CFC2]">
                    <Loader2 className="w-4 h-4 animate-spin text-[#A68438]" />
                    <span>Génération en cours…</span>
                  </div>
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Champ de saisie */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendMessage();
              }}
              className="p-3 border-t border-[#DFDAD0] dark:border-[#2C3F33] flex items-end gap-2"
            >
              <textarea
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSendMessage();
                  }
                }}
                rows={2}
                placeholder="Demandez une rédaction, correction, traduction, annonce ou synthèse…"
                className="flex-1 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411] px-3 py-2 text-xs text-[#111411] dark:text-[#F8F6F0] resize-none focus:outline-none focus:border-[#A68438]"
              />
              <button
                type="submit"
                disabled={generating || !promptInput.trim()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#1B4332] text-[#F8F6F0] text-xs font-semibold hover:bg-[#143326] disabled:opacity-50 cursor-pointer shrink-0"
              >
                {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                <span>Envoyer</span>
              </button>
            </form>
          </div>

          {/* Colonne Aperçu & Validation (Brouillon obligatoire) */}
          <div className="xl:col-span-4 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-4 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="font-serif text-sm font-semibold text-[#111411] dark:text-[#F8F6F0]">
                  Aperçu & validation humaine
                </h3>
                <p className="text-[11px] text-[#5C4033] dark:text-[#A8A093]">
                  Enregistré exclusivement en <strong>brouillon</strong> (jamais publié d’office).
                </p>
              </div>
              <div className="inline-flex rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] overflow-hidden text-[11px]">
                <button
                  type="button"
                  onClick={() => setDraftPreviewMode('preview')}
                  className={`px-2.5 py-1 cursor-pointer ${
                    draftPreviewMode === 'preview'
                      ? 'bg-[#1B4332] text-[#F8F6F0]'
                      : 'text-[#5C4033] dark:text-[#D5CFC2]'
                  }`}
                >
                  Aperçu
                </button>
                <button
                  type="button"
                  onClick={() => setDraftPreviewMode('edit')}
                  className={`px-2.5 py-1 cursor-pointer ${
                    draftPreviewMode === 'edit'
                      ? 'bg-[#1B4332] text-[#F8F6F0]'
                      : 'text-[#5C4033] dark:text-[#D5CFC2]'
                  }`}
                >
                  Éditer
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                  Titre proposé
                </label>
                <input
                  type="text"
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  placeholder="Titre de la publication…"
                  className="w-full rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411] px-3 py-2 text-xs text-[#111411] dark:text-[#F8F6F0]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                  Catégorie médiathèque
                </label>
                <select
                  value={draftCategory}
                  onChange={(e) => setDraftCategory(e.target.value as MediaCategory)}
                  className="w-full rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411] px-3 py-2 text-xs text-[#111411] dark:text-[#F8F6F0]"
                >
                  {(Object.keys(MEDIA_CATEGORY_LABELS) as MediaCategory[]).map((cat) => (
                    <option key={cat} value={cat}>
                      {MEDIA_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex-1 min-h-[200px] max-h-[340px] overflow-y-auto rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411] p-3">
              {draftPreviewMode === 'edit' ? (
                <textarea
                  value={draftHtml}
                  onChange={(e) => setDraftHtml(e.target.value)}
                  rows={10}
                  placeholder="<p>Contenu structuré compatible avec l’éditeur…</p>"
                  className="w-full h-full bg-transparent text-xs font-mono text-[#111411] dark:text-[#F8F6F0] resize-none focus:outline-none"
                />
              ) : draftHtml.trim() ? (
                <RichTextRenderer html={sanitizeRichTextHtml(draftHtml)} variant="compact" />
              ) : (
                <p className="text-xs text-[#5C4033] dark:text-[#A8A093] italic">
                  Les propositions de rédaction structurée s’afficheront ici pour relecture avant enregistrement.
                </p>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={!draftHtml.trim()}
                onClick={() => void handleCopyText('draft', `${draftTitle}\n\n${draftHtml}`)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] text-xs font-medium text-[#111411] dark:text-[#F8F6F0] hover:border-[#A68438] disabled:opacity-40 cursor-pointer"
              >
                {copiedId === 'draft' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedId === 'draft' ? 'Copié' : 'Copier'}</span>
              </button>

              <button
                type="button"
                disabled={savingDraft || !draftTitle.trim() || !draftHtml.trim()}
                onClick={() => void handleSaveAsDraft('content')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#1B4332] text-[#F8F6F0] text-xs font-semibold hover:bg-[#143326] disabled:opacity-40 cursor-pointer"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                <span>Enregistrer comme brouillon</span>
              </button>

              <button
                type="button"
                disabled={savingDraft || !draftTitle.trim() || !draftHtml.trim()}
                onClick={async () => {
                  await handleSaveAsDraft(selectedSourceInfo.media ? 'media' : 'content');
                  onNavigateToSection(selectedSourceInfo.media ? 'media' : 'contents');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#A68438] text-[#8B6A24] dark:text-[#E5C97B] text-xs font-semibold hover:bg-[#A68438]/10 disabled:opacity-40 cursor-pointer"
              >
                <FileEdit className="w-3.5 h-3.5" />
                <span>Utiliser dans une publication</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ========================= ONGLET 2 : ANALYSE DES STATISTIQUES ========================= */}
      {activeTab === 'analytics' && (
        <div className="space-y-5">
          {/* KPI réels Supabase */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
            {[
              { label: 'Membres inscrits', value: String(workspace.members.length) },
              {
                label: 'Médias publiés',
                value: String(workspace.media.filter((m) => m.status === 'published').length),
              },
              {
                label: 'Événements publiés',
                value: String(workspace.events.filter((e) => e.status === 'published').length),
              },
              {
                label: 'Likes cumulés',
                value: communityStats ? String(communityStats.total_likes) : 'N/D',
              },
              {
                label: 'Commentaires',
                value: communityStats ? String(communityStats.total_comments) : 'N/D',
              },
              {
                label: 'Avis membres (moy.)',
                value:
                  communityStats && communityStats.approved_reviews > 0
                    ? `${communityStats.average_rating.toFixed(1)} / 5`
                    : 'N/D',
              },
              {
                label: 'Avis en attente',
                value: communityStats ? String(communityStats.pending_reviews) : 'N/D',
              },
              {
                label: 'Messages support ouverts',
                value: String(analytics.supportRequests.filter((s) => s.status === 'open').length),
              },
            ].map((kpi) => (
              <div
                key={kpi.label}
                className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-4"
              >
                <p className="text-[11px] text-[#5C4033] dark:text-[#A8A093]">{kpi.label}</p>
                <p className="font-serif text-2xl font-semibold text-[#111411] dark:text-[#F8F6F0] mt-1">
                  {kpi.value}
                </p>
              </div>
            ))}
          </div>

          {/* Graphique de comparaison mensuelle (données réelles) */}
          <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-serif text-base font-semibold text-[#111411] dark:text-[#F8F6F0]">
                  Comparaison mensuelle réelle
                </h3>
                <p className="text-xs text-[#5C4033] dark:text-[#A8A093]">
                  {monthlyComparison.previousMonthLabel} vs {monthlyComparison.currentMonthLabel}
                </p>
              </div>
              <div className="flex items-center gap-4 text-[11px]">
                <span className="inline-flex items-center gap-1.5 text-[#5C4033] dark:text-[#D5CFC2]">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#A68438]/60" />
                  Mois précédent
                </span>
                <span className="inline-flex items-center gap-1.5 text-[#111411] dark:text-[#F8F6F0]">
                  <span className="w-2.5 h-2.5 rounded-sm bg-[#1B4332] dark:bg-[#2D6A4F]" />
                  Mois en cours
                </span>
              </div>
            </div>

            <div className="space-y-3">
              {monthlyComparison.metrics.map((m) => (
                <div key={m.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-[#111411] dark:text-[#F8F6F0]">{m.label}</span>
                    <span className="text-[#5C4033] dark:text-[#D5CFC2]">
                      {m.previous} → <strong className="text-[#1B4332] dark:text-[#6EE7B7]">{m.current}</strong>
                    </span>
                  </div>
                  <div className="space-y-1">
                    <div className="h-2 rounded-full bg-[#F8F6F0] dark:bg-[#111411] overflow-hidden">
                      <div
                        className="h-full bg-[#A68438]/60 rounded-full transition-all"
                        style={{ width: `${Math.round((m.previous / maxMonthlyVal) * 100)}%` }}
                      />
                    </div>
                    <div className="h-2 rounded-full bg-[#F8F6F0] dark:bg-[#111411] overflow-hidden">
                      <div
                        className="h-full bg-[#1B4332] dark:bg-[#2D6A4F] rounded-full transition-all"
                        style={{ width: `${Math.round((m.current / maxMonthlyVal) * 100)}%` }}
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Question en langage naturel sur les statistiques réelles */}
          <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 space-y-4">
            <h3 className="font-serif text-base font-semibold text-[#111411] dark:text-[#F8F6F0]">
              Interroger l’IA sur ces statistiques réelles
            </h3>
            <p className="text-xs text-[#5C4033] dark:text-[#A8A093]">
              Seuls les compteurs agrégés Supabase sont transmis (aucune adresse e-mail, aucun dossier patient).
              Si une donnée n’est pas mesurée (ex. visiteurs uniques), l’assistant le signale explicitement.
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={analyticsPrompt}
                onChange={(e) => setAnalyticsPrompt(e.target.value)}
                placeholder="Ex. Quelles tendances ressortent et quelles publications prioriser ce mois-ci ?"
                className="flex-1 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411] px-3 py-2 text-xs text-[#111411] dark:text-[#F8F6F0]"
              />
              <button
                type="button"
                disabled={analyticsBusy}
                onClick={() => void handleRunAnalytics()}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#1B4332] text-[#F8F6F0] text-xs font-semibold hover:bg-[#143326] disabled:opacity-50 cursor-pointer shrink-0"
              >
                {analyticsBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                <span>Analyser les données</span>
              </button>
            </div>

            {analyticsAnswer && (
              <div className="rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411] p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#A68438]">
                    Synthèse analytique
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyText('analytics', analyticsAnswer)}
                    className="inline-flex items-center gap-1 text-[11px] text-[#5C4033] dark:text-[#D5CFC2] hover:text-[#1B4332] cursor-pointer"
                  >
                    {copiedId === 'analytics' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedId === 'analytics' ? 'Copié' : 'Copier'}</span>
                  </button>
                </div>
                <p className="text-xs leading-relaxed whitespace-pre-wrap text-[#111411] dark:text-[#F2EFE7]">
                  {analyticsAnswer}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================= ONGLET 3 : BASE DE CONNAISSANCES ========================= */}
      {activeTab === 'knowledge' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleSaveKnowledge}
            className="lg:col-span-5 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 space-y-3 h-fit"
          >
            <h3 className="font-serif text-base font-semibold text-[#111411] dark:text-[#F8F6F0]">
              Ajouter une fiche documentaire
            </h3>
            <p className="text-xs text-[#5C4033] dark:text-[#A8A093]">
              Toute information marquée comme <strong>sensible culturellement</strong> est automatiquement exclue
              de la recherche publique.
            </p>

            <div>
              <label className="block text-[11px] font-medium mb-1">Titre</label>
              <input
                type="text"
                required
                value={kbTitle}
                onChange={(e) => setKbTitle(e.target.value)}
                className="w-full rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411] px-3 py-2 text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium mb-1">Catégorie</label>
                <select
                  value={kbCategory}
                  onChange={(e) => setKbCategory(e.target.value as AIKnowledgeCategory)}
                  className="w-full rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411] px-3 py-2 text-xs"
                >
                  {(Object.keys(KNOWLEDGE_CATEGORY_LABELS) as AIKnowledgeCategory[]).map((cat) => (
                    <option key={cat} value={cat}>
                      {KNOWLEDGE_CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium mb-1">Route interne (optionnel)</label>
                <input
                  type="text"
                  value={kbSourceUrl}
                  onChange={(e) => setKbSourceUrl(e.target.value)}
                  placeholder="/temple"
                  className="w-full rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411] px-3 py-2 text-xs"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-medium mb-1">Contenu officiel validé</label>
              <textarea
                required
                rows={4}
                value={kbContent}
                onChange={(e) => setKbContent(e.target.value)}
                className="w-full rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411] px-3 py-2 text-xs"
              />
            </div>

            <div className="space-y-2 text-xs">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={kbIsSensitive}
                  onChange={(e) => {
                    setKbIsSensitive(e.target.checked);
                    if (e.target.checked) setKbIsPublic(false);
                  }}
                />
                <span>Information culturelle sensible (exclue de la recherche publique)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={kbIsSensitive}
                  checked={!kbIsSensitive && kbIsPublic}
                  onChange={(e) => setKbIsPublic(e.target.checked)}
                />
                <span>Accessible à la recherche publique intelligente</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={kbIsValidated}
                  onChange={(e) => setKbIsValidated(e.target.checked)}
                />
                <span>Contenu validé par l’administration / Papa Eli</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={kbSaving || migrationMissing}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#1B4332] text-[#F8F6F0] text-xs font-semibold hover:bg-[#143326] disabled:opacity-50 cursor-pointer"
            >
              {kbSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              <span>Enregistrer la fiche</span>
            </button>
          </form>

          <div className="lg:col-span-7 space-y-3">
            {knowledgeItems.length === 0 ? (
              <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-8 text-center text-xs text-[#5C4033] dark:text-[#A8A093]">
                Aucune fiche documentaire enregistrée.
              </div>
            ) : (
              knowledgeItems.map((item) => (
                <div
                  key={item.id}
                  className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-4 space-y-2"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-[#111411] dark:text-[#F8F6F0]">
                        {item.title}
                      </p>
                      <p className="text-[11px] text-[#A68438] font-medium">
                        {KNOWLEDGE_CATEGORY_LABELS[item.category]}
                        {item.source_url ? ` · ${item.source_url}` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDeleteKnowledge(item.id)}
                      className="p-1.5 text-[#8B261D]/75 hover:text-[#8B261D] cursor-pointer"
                      aria-label="Supprimer cette fiche"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2] leading-relaxed">
                    {item.content}
                  </p>

                  <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#DFDAD0]/70 dark:border-[#2C3F33] text-[11px]">
                    <button
                      type="button"
                      onClick={() => void handleToggleKnowledge(item, { is_validated: !item.is_validated })}
                      className={`px-2.5 py-1 rounded-md border cursor-pointer ${
                        item.is_validated
                          ? 'bg-[#1B4332]/10 border-[#1B4332]/30 text-[#1B4332] dark:text-[#6EE7B7]'
                          : 'border-[#DFDAD0] dark:border-[#2C3F33] text-[#5C4033] dark:text-[#A8A093]'
                      }`}
                    >
                      {item.is_validated ? 'Validée' : 'À valider'}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void handleToggleKnowledge(item, {
                          is_sensitive_cultural: !item.is_sensitive_cultural,
                          is_public: !item.is_sensitive_cultural ? false : item.is_public,
                        })
                      }
                      className={`px-2.5 py-1 rounded-md border cursor-pointer ${
                        item.is_sensitive_cultural
                          ? 'bg-[#8B261D]/10 border-[#8B261D]/30 text-[#8B261D] dark:text-[#FCA5A5]'
                          : 'border-[#DFDAD0] dark:border-[#2C3F33] text-[#5C4033] dark:text-[#A8A093]'
                      }`}
                    >
                      {item.is_sensitive_cultural ? 'Culturelle sensible (privée)' : 'Non sensible'}
                    </button>
                    {!item.is_sensitive_cultural && (
                      <button
                        type="button"
                        onClick={() => void handleToggleKnowledge(item, { is_public: !item.is_public })}
                        className={`px-2.5 py-1 rounded-md border cursor-pointer ${
                          item.is_public
                            ? 'bg-[#A68438]/15 border-[#A68438]/40 text-[#8B6A24] dark:text-[#E5C97B]'
                            : 'border-[#DFDAD0] dark:border-[#2C3F33] text-[#5C4033] dark:text-[#A8A093]'
                        }`}
                      >
                        {item.is_public ? 'Publique' : 'Interne admin'}
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ========================= ONGLET 4 : CONFIGURATION & SUIVI (LECTURE SEULE) ========================= */}
      {activeTab === 'config' && (
        <div className="space-y-5">
          <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-[#1B4332] dark:text-[#6EE7B7] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="font-serif text-base font-semibold text-[#111411] dark:text-[#F8F6F0]">
                  Sécurité & architecture multi-fournisseurs (lecture seule)
                </h3>
                <p className="text-xs text-[#5C4033] dark:text-[#A8A093]">
                  Les clés d’accès aux fournisseurs d’IA (Gemini, OpenAI, Anthropic) sont exclusivement gérées
                  côté serveur (secrets serveur / Supabase Edge Functions) et ne sont jamais affichées ni saisies
                  dans l’interface navigateur.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void refreshStatus()}
              disabled={statusLoading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] text-xs font-medium hover:border-[#A68438] cursor-pointer shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${statusLoading ? 'animate-spin' : ''}`} />
              <span>Actualiser le statut</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-4">
              <p className="text-[11px] text-[#5C4033] dark:text-[#A8A093]">Fournisseur actif</p>
              <p className="font-serif text-lg font-semibold mt-1 uppercase">
                {serviceStatus?.provider ?? '—'}
              </p>
              <p className="text-[11px] text-[#A68438] mt-0.5">{serviceStatus?.model ?? '—'}</p>
            </div>
            <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-4">
              <p className="text-[11px] text-[#5C4033] dark:text-[#A8A093]">Statut du service</p>
              <p className="font-serif text-lg font-semibold mt-1">
                {serviceStatus?.available ? 'Opérationnel' : 'Non configuré'}
              </p>
              <p className="text-[11px] text-[#5C4033] dark:text-[#A8A093] mt-0.5">
                Mode : {serviceStatus?.endpointMode ?? '—'}
              </p>
            </div>
            <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-4">
              <p className="text-[11px] text-[#5C4033] dark:text-[#A8A093]">Requêtes (30 jours)</p>
              <p className="font-serif text-lg font-semibold mt-1">
                {usageSummary ? usageSummary.total_requests : '—'}
              </p>
              <p className="text-[11px] text-[#8B261D] dark:text-[#FCA5A5] mt-0.5">
                Erreurs : {usageSummary?.error_count ?? 0} · Limitées : {usageSummary?.rate_limited_count ?? 0}
              </p>
            </div>
            <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-4">
              <p className="text-[11px] text-[#5C4033] dark:text-[#A8A093]">Consommation estimée (30 j.)</p>
              <p className="font-serif text-lg font-semibold mt-1">
                {usageSummary ? `$${Number(usageSummary.estimated_cost_usd).toFixed(4)}` : '—'}
              </p>
              <p className="text-[11px] text-[#5C4033] dark:text-[#A8A093] mt-0.5">
                {usageSummary
                  ? `${usageSummary.total_prompt_tokens + usageSummary.total_completion_tokens} tokens`
                  : 'Aucune donnée'}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 space-y-2 text-xs">
              <h4 className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                Limites anti-abus (Rate Limiting)
              </h4>
              <p className="text-[#5C4033] dark:text-[#D5CFC2]">
                • Assistant administratif : <strong>{serviceStatus?.adminRateLimitPerMinute ?? 20} requêtes / minute</strong> par administrateur.
              </p>
              <p className="text-[#5C4033] dark:text-[#D5CFC2]">
                • Recherche publique intelligente : <strong>{serviceStatus?.rateLimitPerMinute ?? 15} requêtes / minute</strong> par adresse IP.
              </p>
              <p className="text-[#5C4033] dark:text-[#D5CFC2]">
                • Fournisseurs détectés côté serveur :{' '}
                <strong>
                  {serviceStatus && serviceStatus.configuredProviders.length > 0
                    ? serviceStatus.configuredProviders.join(', ')
                    : 'Aucun'}
                </strong>
              </p>
            </div>

            <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 space-y-2 text-xs">
              <h4 className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                Répartition des requêtes (30 jours)
              </h4>
              {usageSummary && usageSummary.by_feature.length > 0 ? (
                <ul className="space-y-1.5">
                  {usageSummary.by_feature.map((row) => (
                    <li key={row.feature} className="flex items-center justify-between">
                      <span className="text-[#5C4033] dark:text-[#D5CFC2]">{row.feature}</span>
                      <span className="font-semibold text-[#111411] dark:text-[#F8F6F0]">{row.count}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-[#5C4033] dark:text-[#A8A093]">
                  Aucune requête enregistrée sur les 30 derniers jours.
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
