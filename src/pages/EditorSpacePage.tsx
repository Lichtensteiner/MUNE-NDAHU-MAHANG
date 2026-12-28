import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Bell,
  Calendar,
  FileEdit,
  Image as ImageIcon,
  LayoutDashboard,
  MessageCircle,
  MessageSquare,
  Plus,
  RefreshCw,
  Save,
  Search,
  User,
} from 'lucide-react';
import { MediaManagerSection } from '../components/admin/MediaManagerSection';
import { PublicationImageUploader } from '../components/admin/PublicationImageUploader';
import { MessagingWorkspace } from '../components/messaging/MessagingWorkspace';
import { OnlineUsersPanel } from '../components/presence/OnlineUsersPanel';
import { SpaceSwitcher } from '../components/rbac/SpaceSwitcher';
import {
  WorkspaceAlertBanner,
  WorkspaceEmptyState,
  WorkspaceHeroHeader,
  WorkspaceLoadingRows,
  WorkspacePagination,
  WorkspaceSectionCard,
  WorkspaceStatRow,
  WorkspaceStatusText,
} from '../components/workspace/WorkspacePrimitives';
import { WorkspaceShell, type WorkspaceNavItem } from '../components/workspace/WorkspaceShell';
import { useAuth } from '../contexts/AuthContext';
import { fetchEditorWorkspace, saveSiteContent } from '../services/adminService';
import { fetchAdminAllComments } from '../services/communityService';
import { fetchUnreadChatCount } from '../services/messagingService';
import type {
  ContentCategory,
  EditorialValidationStatus,
  MediaItem,
  PostComment,
  SiteContentItem,
  TempleEvent,
} from '../types/domain';
import { formatGabonDateTime } from '../utils/formatters';

type EditorTab =
  | 'dashboard'
  | 'contents'
  | 'events'
  | 'media'
  | 'comments'
  | 'stats'
  | 'messages'
  | 'notifications'
  | 'profile';

const CATEGORY_LABELS: Record<ContentCategory, string> = {
  news: 'Actualité',
  announcement: 'Annonce',
  publication: 'Publication',
  service: 'Service autorisé',
  faq: 'FAQ',
  page_section: 'Section de page',
};

const STATUS_LABELS: Record<EditorialValidationStatus, { label: string; tone: 'success' | 'warning' | 'neutral' | 'danger' }> = {
  published: { label: 'Publié', tone: 'success' },
  validated: { label: 'Validé', tone: 'success' },
  scheduled: { label: 'Programmé', tone: 'neutral' },
  pending_validation: { label: 'En validation', tone: 'warning' },
  draft: { label: 'Brouillon', tone: 'neutral' },
};

const PAGE_SIZE = 8;

export const EditorSpacePage: React.FC = () => {
  const { user, profile } = useAuth();
  const [tab, setTab] = useState<EditorTab>('dashboard');
  const [loading, setLoading] = useState(true);
  const [contents, setContents] = useState<SiteContentItem[]>([]);
  const [events, setEvents] = useState<TempleEvent[]>([]);
  const [media, setMedia] = useState<MediaItem[]>([]);
  const [comments, setComments] = useState<PostComment[]>([]);
  const [commentsRestricted, setCommentsRestricted] = useState(false);
  const [unreadChat, setUnreadChat] = useState(0);
  const [pendingConversationId, setPendingConversationId] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | EditorialValidationStatus>('all');
  const [contentPage, setContentPage] = useState(1);

  const [category, setCategory] = useState<ContentCategory>('news');
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [body, setBody] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [imageStoragePath, setImageStoragePath] = useState<string | null>(null);
  const [savedStoragePath, setSavedStoragePath] = useState<string | null>(null);
  const [existingPublishedAt, setExistingPublishedAt] = useState<string | null>(null);
  const [imageUploading, setImageUploading] = useState(false);
  const [status, setStatus] = useState<EditorialValidationStatus>('pending_validation');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [ws, unread, commentsRes] = await Promise.all([
        fetchEditorWorkspace(),
        user ? fetchUnreadChatCount(user.id).catch(() => 0) : Promise.resolve(0),
        fetchAdminAllComments()
          .then((r) => ({ ok: true as const, items: r.items ?? [] }))
          .catch(() => ({ ok: false as const, items: [] as PostComment[] })),
      ]);
      setContents(ws.contents);
      setEvents(ws.events);
      setMedia(ws.media);
      setUnreadChat(unread);
      if (commentsRes.ok) {
        setComments(commentsRes.items);
        setCommentsRestricted(false);
      } else {
        setComments([]);
        setCommentsRestricted(true);
      }
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredContents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return contents.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        (item.subtitle ?? '').toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [contents, searchQuery, statusFilter]);

  useEffect(() => {
    setContentPage(1);
  }, [searchQuery, statusFilter]);

  if (!user) return null;

  const totalPages = Math.max(1, Math.ceil(filteredContents.length / PAGE_SIZE));
  const paginatedContents = filteredContents.slice(
    (contentPage - 1) * PAGE_SIZE,
    contentPage * PAGE_SIZE
  );

  const draftsCount = contents.filter((c) => c.status === 'draft').length;
  const pendingCount = contents.filter((c) => c.status === 'pending_validation').length;
  const publishedCount = contents.filter((c) => c.status === 'published').length;

  const categoryBreakdown = (['news', 'publication', 'announcement', 'faq'] as ContentCategory[]).map(
    (cat) => ({
      cat,
      label: CATEGORY_LABELS[cat],
      count: contents.filter((c) => c.category === cat).length,
    })
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (imageUploading) {
      setFeedback({
        tone: 'error',
        text: 'Veuillez patienter jusqu’à la fin du téléversement de l’image.',
      });
      return;
    }
    setFeedback(null);
    setSaving(true);
    try {
      await saveSiteContent(
        user.id,
        {
          category,
          title,
          subtitle,
          body,
          image_url: imageUrl || null,
          image_storage_path: imageStoragePath,
          status,
        },
        editingId ?? undefined,
        {
          existingPublishedAt,
          previousStoragePath: savedStoragePath,
        }
      );
      setEditingId(null);
      setTitle('');
      setSubtitle('');
      setBody('');
      setImageUrl('');
      setImageStoragePath(null);
      setSavedStoragePath(null);
      setExistingPublishedAt(null);
      await load();
      setFeedback({
        tone: 'success',
        text: 'Contenu éditorial enregistré (brouillon ou soumis à la validation de la direction).',
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Erreur d’enregistrement.',
      });
    } finally {
      setSaving(false);
    }
  };

  const tabMeta: Record<EditorTab, { title: string; breadcrumb: string }> = {
    dashboard: { title: 'Studio éditorial', breadcrumb: 'Rédaction' },
    contents: { title: 'Publications & contenus', breadcrumb: 'Rédaction' },
    events: { title: 'Agenda éditorial', breadcrumb: 'Rédaction' },
    media: { title: 'Galerie multimédia', breadcrumb: 'Médias' },
    comments: { title: 'Commentaires lecteurs', breadcrumb: 'Communauté' },
    stats: { title: 'Statistiques éditoriales', breadcrumb: 'Analyse' },
    messages: { title: 'Messages', breadcrumb: 'Échanges' },
    notifications: { title: 'Notifications éditoriales', breadcrumb: 'Échanges' },
    profile: { title: 'Mon profil éditeur', breadcrumb: 'Compte' },
  };

  const navItems: WorkspaceNavItem[] = [
    { id: 'dashboard', label: 'Tableau de bord', icon: <LayoutDashboard className="w-[18px] h-[18px]" />, group: 'Rédaction' },
    { id: 'contents', label: 'Publications', icon: <FileEdit className="w-[18px] h-[18px]" />, group: 'Rédaction', badge: pendingCount || undefined, badgeTone: 'accent' },
    { id: 'events', label: 'Événements', icon: <Calendar className="w-[18px] h-[18px]" />, group: 'Rédaction', badge: events.length || undefined, badgeTone: 'neutral' },
    { id: 'media', label: 'Médiathèque', icon: <ImageIcon className="w-[18px] h-[18px]" />, group: 'Médias & analyse', badge: media.length || undefined, badgeTone: 'neutral' },
    { id: 'comments', label: 'Commentaires', icon: <MessageSquare className="w-[18px] h-[18px]" />, group: 'Médias & analyse', badge: comments.length || undefined, badgeTone: 'neutral' },
    { id: 'stats', label: 'Statistiques', icon: <BarChart3 className="w-[18px] h-[18px]" />, group: 'Médias & analyse' },
    { id: 'messages', label: 'Messages', icon: <MessageCircle className="w-[18px] h-[18px]" />, group: 'Compte', badge: unreadChat },
    { id: 'notifications', label: 'Notifications', icon: <Bell className="w-[18px] h-[18px]" />, group: 'Compte', badge: pendingCount || undefined, badgeTone: 'accent' },
    { id: 'profile', label: 'Mon profil', icon: <User className="w-[18px] h-[18px]" />, group: 'Compte' },
  ];

  return (
    <WorkspaceShell
      spaceId="editor"
      spaceLabel="Espace Éditeur"
      spaceSubtitle="Rédaction & médias"
      pageTitle={tabMeta[tab].title}
      pageBreadcrumb={tabMeta[tab].breadcrumb}
      navItems={navItems}
      navGroups={[
        { id: 'Rédaction', label: 'Rédaction' },
        { id: 'Médias & analyse', label: 'Médias & analyse' },
        { id: 'Compte', label: 'Compte' },
      ]}
      activeId={tab}
      onSelect={(id) => setTab(id as EditorTab)}
      onOpenProfile={() => setTab('profile')}
      headerActions={
        <>
          <div className="sm:hidden">
            <SpaceSwitcher variant="compact" />
          </div>
          <button
            type="button"
            onClick={() => void load()}
            title="Actualiser le studio"
            className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-[var(--ws-border)] text-[var(--ws-text-muted)] hover:text-[var(--ws-text)] hover:bg-[var(--ws-surface-muted)] cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingId(null);
              setTitle('');
              setSubtitle('');
              setBody('');
              setImageUrl('');
              setImageStoragePath(null);
              setSavedStoragePath(null);
              setExistingPublishedAt(null);
              setTab('contents');
            }}
            className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#087E8B] text-[#FFFFFF] hover:bg-[#06636E] transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Nouveau contenu
          </button>
        </>
      }
    >
      {feedback && (
        <WorkspaceAlertBanner
          tone={feedback.tone}
          message={feedback.text}
          onDismiss={() => setFeedback(null)}
        />
      )}

      {tab === 'dashboard' && (
        <div className="space-y-6">
          <WorkspaceHeroHeader
            kicker="MUNE NDAHU MAHANG · Atelier de rédaction"
            title="Rédaction, événements et médiathèque"
            subtitle={`${profile?.full_name || profile?.email || user.email} · Préparez les publications et soumettez-les à la validation de la direction.`}
            actions={
              <button
                type="button"
                onClick={() => setTab('contents')}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg bg-[#087E8B] text-[#FFFFFF] hover:bg-[#06636E] transition-colors cursor-pointer whitespace-nowrap"
              >
                <FileEdit className="w-4 h-4" />
                Ouvrir l’éditeur
              </button>
            }
          />

          <WorkspaceStatRow
            items={[
              {
                label: 'Brouillons',
                value: draftsCount,
                detail: 'En cours de rédaction',
                icon: <FileEdit className="w-4 h-4" />,
                onClick: () => {
                  setStatusFilter('draft');
                  setTab('contents');
                },
              },
              {
                label: 'En validation',
                value: pendingCount,
                detail: 'Soumis à la direction',
                icon: <Bell className="w-4 h-4" />,
                onClick: () => {
                  setStatusFilter('pending_validation');
                  setTab('contents');
                },
              },
              {
                label: 'Publiés',
                value: publishedCount,
                detail: 'Visibles sur le site public',
                icon: <BarChart3 className="w-4 h-4" />,
                onClick: () => {
                  setStatusFilter('published');
                  setTab('contents');
                },
              },
              {
                label: 'Médias',
                value: media.length,
                detail: `${events.length} événement(s) planifié(s)`,
                icon: <ImageIcon className="w-4 h-4" />,
                onClick: () => setTab('media'),
              },
            ]}
          />

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            <WorkspaceSectionCard
              title="Derniers contenus"
              subtitle="Vue rapide de vos publications récentes"
              className="xl:col-span-7"
            >
              {loading ? (
                <WorkspaceLoadingRows rows={4} />
              ) : contents.length === 0 ? (
                <WorkspaceEmptyState
                  icon={<FileEdit className="w-5 h-5" />}
                  title="Aucun contenu rédigé"
                  description="Créez votre première actualité ou publication institutionnelle."
                />
              ) : (
                <div className="divide-y divide-[var(--ws-border)]">
                  {contents.slice(0, 5).map((item) => {
                    const st = STATUS_LABELS[item.status] ?? { label: item.status, tone: 'neutral' as const };
                    return (
                      <div key={item.id} className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[var(--ws-text)] truncate">{item.title}</p>
                          <p className="text-[11px] text-[var(--ws-text-subtle)] tabular-nums mt-0.5">
                            {CATEGORY_LABELS[item.category]} · {formatGabonDateTime(item.updated_at || item.created_at)}
                          </p>
                        </div>
                        <WorkspaceStatusText tone={st.tone} label={st.label} />
                      </div>
                    );
                  })}
                </div>
              )}
            </WorkspaceSectionCard>

            <WorkspaceSectionCard
              title="Répartition éditoriale"
              subtitle="Volume par type de contenu"
              className="xl:col-span-5"
            >
              <div className="space-y-4">
                {categoryBreakdown.map((row) => {
                  const pct = contents.length > 0 ? Math.round((row.count / contents.length) * 100) : 0;
                  return (
                    <div key={row.cat} className="space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-medium text-[var(--ws-text)]">{row.label}</span>
                        <span className="tabular-nums text-[var(--ws-text-subtle)]">
                          {row.count} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-[var(--ws-surface-muted)] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#087E8B] transition-all duration-300"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
              <p className="mt-5 pt-4 border-t border-[var(--ws-border)] text-[11px] text-[var(--ws-text-subtle)] leading-relaxed">
                Votre rôle <strong>Éditeur</strong> est strictement cloisonné : il ne donne accès ni
                aux rôles, ni aux paramètres de sécurité, ni aux dossiers patients.
              </p>
            </WorkspaceSectionCard>
          </div>

          <OnlineUsersPanel
            title="Utilisateurs en ligne"
            onOpenConversation={(conversationId) => {
              setPendingConversationId(conversationId);
              setTab('messages');
            }}
          />
        </div>
      )}

      {tab === 'contents' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          <WorkspaceSectionCard
            title={editingId ? 'Modifier le brouillon' : 'Nouvelle publication'}
            subtitle="Brouillon interne ou soumission à la direction"
            className="xl:col-span-5"
          >
            <form onSubmit={handleSave} className="space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-[var(--ws-text)] mb-1">Catégorie</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as ContentCategory)}
                    className="w-full px-3 py-2 border border-[var(--ws-border)] rounded-lg bg-[var(--ws-bg)] text-[var(--ws-text)] focus:outline-none focus:border-[#087E8B]"
                  >
                    <option value="news">Actualité</option>
                    <option value="announcement">Annonce</option>
                    <option value="publication">Publication</option>
                    <option value="faq">FAQ</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-[var(--ws-text)] mb-1">Statut</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as EditorialValidationStatus)}
                    className="w-full px-3 py-2 border border-[var(--ws-border)] rounded-lg bg-[var(--ws-bg)] text-[var(--ws-text)] focus:outline-none focus:border-[#087E8B]"
                  >
                    <option value="draft">Brouillon</option>
                    <option value="pending_validation">Soumettre à la direction</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-medium text-[var(--ws-text)] mb-1">Titre</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Titre de la publication…"
                  className="w-full px-3.5 py-2.5 border border-[var(--ws-border)] rounded-lg bg-[var(--ws-bg)] text-[var(--ws-text)] focus:outline-none focus:border-[#087E8B]"
                />
              </div>
              <div>
                <label className="block font-medium text-[var(--ws-text)] mb-1">
                  Sous-titre (optionnel)
                </label>
                <input
                  type="text"
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  placeholder="Résumé en une ligne…"
                  className="w-full px-3.5 py-2.5 border border-[var(--ws-border)] rounded-lg bg-[var(--ws-bg)] text-[var(--ws-text)] focus:outline-none focus:border-[#087E8B]"
                />
              </div>
              <div>
                <label className="block font-medium text-[var(--ws-text)] mb-1">Contenu</label>
                <textarea
                  rows={6}
                  required
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  placeholder="Texte complet de votre publication…"
                  className="w-full px-3.5 py-2.5 border border-[var(--ws-border)] rounded-lg bg-[var(--ws-bg)] text-[var(--ws-text)] focus:outline-none focus:border-[#087E8B]"
                />
              </div>
              <PublicationImageUploader
                value={{ imageUrl, storagePath: imageStoragePath }}
                onChange={(next) => {
                  setImageUrl(next.imageUrl);
                  setImageStoragePath(next.storagePath);
                }}
                savedStoragePath={savedStoragePath}
                onUploadingChange={setImageUploading}
                disabled={saving}
                variant="workspace"
              />
              <div className="flex gap-2">
                {editingId && (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(null);
                      setTitle('');
                      setSubtitle('');
                      setBody('');
                      setImageUrl('');
                      setImageStoragePath(null);
                      setSavedStoragePath(null);
                      setExistingPublishedAt(null);
                    }}
                    className="px-4 py-2.5 border border-[var(--ws-border)] rounded-lg text-[var(--ws-text)] hover:bg-[var(--ws-surface-muted)] cursor-pointer"
                  >
                    Annuler
                  </button>
                )}
                <button
                  type="submit"
                  disabled={saving || imageUploading}
                  className="flex-1 inline-flex items-center justify-center gap-2 py-2.5 bg-[#087E8B] text-[#FFFFFF] rounded-lg font-medium hover:bg-[#06636E] transition-colors cursor-pointer disabled:opacity-50"
                >
                  {editingId ? <Save className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                  {imageUploading
                    ? 'Téléversement de l’image…'
                    : saving
                    ? 'Enregistrement…'
                    : 'Enregistrer'}
                </button>
              </div>
            </form>
          </WorkspaceSectionCard>

          <WorkspaceSectionCard
            title={`Contenus (${filteredContents.length})`}
            subtitle="Recherchez et filtrez avant édition"
            className="xl:col-span-7"
            action={
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--ws-text-subtle)]" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Rechercher…"
                    className="pl-8 pr-3 py-1.5 border border-[var(--ws-border)] rounded-lg bg-[var(--ws-bg)] text-[var(--ws-text)] w-40 focus:outline-none focus:border-[#087E8B]"
                  />
                </div>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'all' | EditorialValidationStatus)}
                  className="px-2.5 py-1.5 border border-[var(--ws-border)] rounded-lg bg-[var(--ws-bg)] text-[var(--ws-text)] focus:outline-none focus:border-[#087E8B]"
                >
                  <option value="all">Tous statuts</option>
                  <option value="draft">Brouillons</option>
                  <option value="pending_validation">En validation</option>
                  <option value="published">Publiés</option>
                </select>
              </div>
            }
          >
            {paginatedContents.length === 0 ? (
              <WorkspaceEmptyState
                icon={<FileEdit className="w-5 h-5" />}
                title="Aucun résultat"
                description="Ajustez vos filtres ou créez une nouvelle publication."
              />
            ) : (
              <>
                <div className="divide-y divide-[var(--ws-border)] text-xs">
                  {paginatedContents.map((item) => {
                    const st = STATUS_LABELS[item.status] ?? { label: item.status, tone: 'neutral' as const };
                    return (
                      <div key={item.id} className="py-3.5 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          {item.image_url && (
                            <div className="w-14 h-10 rounded-md overflow-hidden bg-[#111411] shrink-0 border border-[var(--ws-border)]">
                              <img
                                src={item.image_url}
                                alt={item.title}
                                loading="lazy"
                                referrerPolicy="no-referrer"
                                className="w-full h-full object-cover"
                              />
                            </div>
                          )}
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-[var(--ws-text-subtle)]">
                              <span>{CATEGORY_LABELS[item.category]}</span>
                              <span aria-hidden="true">·</span>
                              <WorkspaceStatusText tone={st.tone} label={st.label} />
                            </div>
                            <p className="font-semibold text-sm text-[var(--ws-text)]">{item.title}</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(item.id);
                            setCategory(item.category);
                            setTitle(item.title);
                            setSubtitle(item.subtitle ?? '');
                            setBody(item.body);
                            setImageUrl(item.image_url ?? '');
                            setImageStoragePath(item.image_storage_path ?? null);
                            setSavedStoragePath(item.image_storage_path ?? null);
                            setExistingPublishedAt(item.published_at ?? null);
                            setStatus(item.status === 'published' ? 'pending_validation' : item.status);
                          }}
                          className="px-3 py-1.5 border border-[var(--ws-border)] rounded-lg text-[var(--ws-text)] hover:bg-[var(--ws-surface-muted)] cursor-pointer shrink-0"
                        >
                          Éditer
                        </button>
                      </div>
                    );
                  })}
                </div>
                <WorkspacePagination
                  page={contentPage}
                  totalPages={totalPages}
                  totalItems={filteredContents.length}
                  onPageChange={setContentPage}
                />
              </>
            )}
          </WorkspaceSectionCard>
        </div>
      )}

      {tab === 'events' && (
        <WorkspaceSectionCard
          title={`Événements (${events.length})`}
          subtitle="Dates officielles préparées pour le calendrier public"
        >
          {events.length === 0 ? (
            <WorkspaceEmptyState
              icon={<Calendar className="w-5 h-5" />}
              title="Aucun événement enregistré"
              description="Les événements créés dans la base apparaîtront ici."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--ws-border)] text-[var(--ws-text-subtle)]">
                    <th className="py-2.5 pr-4 font-semibold">Titre</th>
                    <th className="py-2.5 px-3 font-semibold">Date</th>
                    <th className="py-2.5 px-3 font-semibold">Lieu</th>
                    <th className="py-2.5 pl-3 font-semibold text-right">Statut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ws-border)]">
                  {events.map((ev) => (
                    <tr key={ev.id} className="hover:bg-[var(--ws-surface-muted)]/40">
                      <td className="py-3 pr-4 font-medium text-[var(--ws-text)]">{ev.title}</td>
                      <td className="py-3 px-3 tabular-nums text-[var(--ws-text-muted)] whitespace-nowrap">
                        {formatGabonDateTime(ev.event_date)}
                      </td>
                      <td className="py-3 px-3 text-[var(--ws-text-muted)]">{ev.location}</td>
                      <td className="py-3 pl-3 text-right">
                        <WorkspaceStatusText
                          tone={ev.status === 'published' ? 'success' : 'neutral'}
                          label={ev.status}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </WorkspaceSectionCard>
      )}

      {tab === 'media' && (
        <MediaManagerSection
          adminId={user.id}
          media={media}
          canDelete={false}
          onRefresh={load}
          onFeedback={(msg) =>
            setFeedback(
              msg
                ? { tone: msg.type === 'ok' ? 'success' : 'error', text: msg.text }
                : null
            )
          }
        />
      )}

      {tab === 'comments' && (
        <WorkspaceSectionCard
          title="Commentaires communautaires"
          subtitle="Suivi des échanges sous les publications"
        >
          {commentsRestricted ? (
            <WorkspaceEmptyState
              icon={<MessageSquare className="w-5 h-5" />}
              title="Modération réservée à la direction"
              description="Votre profil Éditeur ne dispose pas du droit de modération globale des commentaires. Contactez un responsable pour toute demande de modération."
            />
          ) : comments.length === 0 ? (
            <WorkspaceEmptyState
              icon={<MessageSquare className="w-5 h-5" />}
              title="Aucun commentaire enregistré"
              description="Les commentaires laissés par les membres apparaîtront ici."
            />
          ) : (
            <div className="divide-y divide-[var(--ws-border)] text-xs">
              {comments.slice(0, 20).map((c) => (
                <div key={c.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--ws-text)]">{c.author_display_name}</span>
                    <span className="text-[11px] text-[var(--ws-text-subtle)] tabular-nums">
                      {formatGabonDateTime(c.created_at)}
                    </span>
                  </div>
                  <p className="text-[var(--ws-text-muted)]">{c.body}</p>
                </div>
              ))}
            </div>
          )}
        </WorkspaceSectionCard>
      )}

      {tab === 'stats' && (
        <div className="space-y-6">
          <WorkspaceStatRow
            items={[
              { label: 'Total contenus', value: contents.length, icon: <FileEdit className="w-4 h-4" /> },
              { label: 'Publiés', value: publishedCount, icon: <BarChart3 className="w-4 h-4" /> },
              { label: 'En attente', value: pendingCount, icon: <Bell className="w-4 h-4" /> },
              { label: 'Médias', value: media.length, icon: <ImageIcon className="w-4 h-4" /> },
            ]}
          />
          <WorkspaceSectionCard title="Distribution par rubrique" subtitle="Données réelles de votre base éditoriale">
            <div className="space-y-4">
              {categoryBreakdown.map((row) => {
                const pct = contents.length > 0 ? Math.round((row.count / contents.length) * 100) : 0;
                return (
                  <div key={row.cat} className="space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-[var(--ws-text)]">{row.label}</span>
                      <span className="tabular-nums text-[var(--ws-text-subtle)]">
                        {row.count} élément(s) · {pct}%
                      </span>
                    </div>
                    <div className="h-2.5 rounded-full bg-[var(--ws-surface-muted)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[#087E8B] transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </WorkspaceSectionCard>
        </div>
      )}

      {tab === 'messages' && (
        <MessagingWorkspace
          onUnreadCountChange={setUnreadChat}
          initialConversationId={pendingConversationId}
          onInitialConversationHandled={() => setPendingConversationId(null)}
        />
      )}

      {tab === 'notifications' && (
        <WorkspaceSectionCard title="Notifications éditoriales">
          <p className="text-xs text-[var(--ws-text-muted)]">
            {pendingCount > 0
              ? `${pendingCount} publication(s) en attente de validation par la direction.`
              : 'Aucune notification éditoriale en attente.'}
          </p>
        </WorkspaceSectionCard>
      )}

      {tab === 'profile' && (
        <WorkspaceSectionCard title="Profil Éditeur">
          <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <dt className="text-[var(--ws-text-subtle)]">Nom</dt>
              <dd className="font-medium text-[var(--ws-text)] mt-0.5">{profile?.full_name || '—'}</dd>
            </div>
            <div>
              <dt className="text-[var(--ws-text-subtle)]">E-mail</dt>
              <dd className="font-medium text-[var(--ws-text)] mt-0.5">{profile?.email || user.email}</dd>
            </div>
            <div>
              <dt className="text-[var(--ws-text-subtle)]">Statut</dt>
              <dd className="mt-0.5">
                <WorkspaceStatusText tone="success" label={profile?.account_status || 'active'} />
              </dd>
            </div>
          </dl>
        </WorkspaceSectionCard>
      )}
    </WorkspaceShell>
  );
};
