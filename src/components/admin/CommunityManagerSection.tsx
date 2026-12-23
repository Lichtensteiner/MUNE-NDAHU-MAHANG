import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Eye,
  EyeOff,
  Heart,
  MessageCircle,
  RefreshCw,
  Search,
  ShieldCheck,
  Star,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import { MemberAvatar } from '../MemberAvatar';
import {
  COMMENT_STATUS_LABELS,
  REVIEW_CONTEXT_LABELS,
  REVIEW_STATUS_LABELS,
  deleteCommunityReview,
  deletePostComment,
  fetchAdminAllComments,
  fetchAdminAllReviews,
  fetchAdminCommunityStats,
  moderateCommentStatus,
  moderateReviewStatus,
} from '../../services/communityService';
import { supabase } from '../../services/supabaseClient';
import type {
  AdminCommunityStats,
  AdminMemberSummary,
  CommentStatus,
  CommunityReview,
  MediaItem,
  PostComment,
  ReviewStatus,
  SiteContentItem,
} from '../../types/domain';
import { formatGabonDateTime, formatMemberNumber } from '../../utils/formatters';

interface CommunityManagerSectionProps {
  media: MediaItem[];
  contents: SiteContentItem[];
  members?: AdminMemberSummary[];
  canModerate: boolean;
  onFeedback: (fb: { type: 'ok' | 'err'; text: string } | null) => void;
}

type CommunityTab = 'comments' | 'reviews' | 'members' | 'stats';

export const CommunityManagerSection: React.FC<CommunityManagerSectionProps> = ({
  media,
  contents,
  members = [],
  canModerate,
  onFeedback,
}) => {
  const [activeTab, setActiveTab] = useState<CommunityTab>('comments');
  const [communityMemberSearch, setCommunityMemberSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [migrationPending, setMigrationPending] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [comments, setComments] = useState<PostComment[]>([]);
  const [reviews, setReviews] = useState<CommunityReview[]>([]);
  const [stats, setStats] = useState<AdminCommunityStats>({
    total_likes: 0,
    total_comments: 0,
    visible_comments: 0,
    hidden_comments: 0,
    total_reviews: 0,
    pending_reviews: 0,
    approved_reviews: 0,
    rejected_reviews: 0,
    average_rating: 0,
    top_liked: [],
    top_commented: [],
  });

  // Filtres Commentaires
  const [commentSearch, setCommentSearch] = useState('');
  const [commentPostFilter, setCommentPostFilter] = useState<string>('all');
  const [commentStatusFilter, setCommentStatusFilter] = useState<'all' | CommentStatus>('all');
  const [confirmDeleteCommentId, setConfirmDeleteCommentId] = useState<string | null>(null);

  // Filtres & modération Avis
  const [reviewStatusFilter, setReviewStatusFilter] = useState<'all' | ReviewStatus>('all');
  const [rejectingReviewId, setRejectingReviewId] = useState<string | null>(null);
  const [rejectNote, setRejectNote] = useState('');
  const [confirmDeleteReviewId, setConfirmDeleteReviewId] = useState<string | null>(null);

  const publicationTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of media) map.set(`media_item:${m.id}`, m.title);
    for (const c of contents) map.set(`site_content:${c.id}`, c.title);
    return map;
  }, [contents, media]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    const [cRes, rRes, sRes] = await Promise.all([
      fetchAdminAllComments(),
      fetchAdminAllReviews(),
      fetchAdminCommunityStats(),
    ]);
    setComments(cRes.items);
    setReviews(rRes.items);
    setStats(sRes.stats);
    setMigrationPending(
      cRes.migrationPending || rRes.migrationPending || sRes.migrationPending
    );
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!supabase) return;
    const channel = supabase
      .channel('admin-community-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'post_comments' }, () => {
        void loadAll();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'community_reviews' }, () => {
        void loadAll();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'post_likes' }, () => {
        void loadAll();
      })
      .subscribe();

    return () => {
      void supabase?.removeChannel(channel);
    };
  }, [loadAll]);

  const publicationFilterOptions = useMemo(() => {
    const keys = new Set<string>();
    for (const c of comments) keys.add(`${c.target_type}:${c.target_id}`);
    return Array.from(keys).map((key) => ({
      key,
      label: publicationTitleMap.get(key) ?? 'Publication',
    }));
  }, [comments, publicationTitleMap]);

  const filteredComments = useMemo(() => {
    const q = commentSearch.trim().toLowerCase();
    return comments.filter((c) => {
      if (commentStatusFilter !== 'all' && c.status !== commentStatusFilter) return false;
      if (
        commentPostFilter !== 'all' &&
        `${c.target_type}:${c.target_id}` !== commentPostFilter
      ) {
        return false;
      }
      if (!q) return true;
      const pubTitle = publicationTitleMap.get(`${c.target_type}:${c.target_id}`) ?? '';
      return (
        c.body.toLowerCase().includes(q) ||
        c.author_display_name.toLowerCase().includes(q) ||
        pubTitle.toLowerCase().includes(q)
      );
    });
  }, [commentPostFilter, commentSearch, commentStatusFilter, comments, publicationTitleMap]);

  const filteredReviews = useMemo(() => {
    return reviews.filter((r) =>
      reviewStatusFilter === 'all' ? true : r.status === reviewStatusFilter
    );
  }, [reviewStatusFilter, reviews]);

  const handleToggleCommentStatus = async (c: PostComment) => {
    if (!canModerate) return;
    setBusyId(c.id);
    try {
      const next: CommentStatus = c.status === 'visible' ? 'hidden' : 'visible';
      await moderateCommentStatus(
        c.id,
        next,
        next === 'hidden' ? 'Masqué depuis Gestion de la communauté' : 'Restauré'
      );
      onFeedback({
        type: 'ok',
        text: next === 'hidden' ? 'Commentaire masqué.' : 'Commentaire restauré.',
      });
      await loadAll();
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Action impossible.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteComment = async (id: string) => {
    if (!canModerate) return;
    setBusyId(id);
    try {
      await deletePostComment(id);
      setConfirmDeleteCommentId(null);
      onFeedback({ type: 'ok', text: 'Commentaire supprimé.' });
      await loadAll();
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Suppression impossible.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleReviewStatus = async (
    id: string,
    status: ReviewStatus,
    note?: string | null
  ) => {
    if (!canModerate) return;
    setBusyId(id);
    try {
      await moderateReviewStatus(id, status, note);
      setRejectingReviewId(null);
      setRejectNote('');
      onFeedback({
        type: 'ok',
        text: `Statut de l’avis mis à jour : ${REVIEW_STATUS_LABELS[status]}.`,
      });
      await loadAll();
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Action impossible.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteReview = async (id: string) => {
    if (!canModerate) return;
    setBusyId(id);
    try {
      await deleteCommunityReview(id);
      setConfirmDeleteReviewId(null);
      onFeedback({ type: 'ok', text: 'Avis supprimé.' });
      await loadAll();
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Suppression impossible.',
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-xl font-serif font-semibold inline-flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#A68438]" />
              Gestion de la communauté
            </h2>
            <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2]">
              Modérez les commentaires des publications, validez les avis membres et suivez
              l’engagement réel depuis Supabase.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualiser
          </button>
        </div>

        {/* Sous-sections A / B / C */}
        <div className="flex flex-wrap gap-2 border-b border-[#EFECE4] dark:border-[#253B2F] pb-3">
          {[
            {
              id: 'comments' as CommunityTab,
              label: `Commentaires (${comments.length})`,
              icon: <MessageCircle className="w-4 h-4" />,
            },
            {
              id: 'reviews' as CommunityTab,
              label: `Avis (${reviews.length})${stats.pending_reviews > 0 ? ` · ${stats.pending_reviews} en attente` : ''}`,
              icon: <Star className="w-4 h-4" />,
            },
            {
              id: 'members' as CommunityTab,
              label: `Membres (${members.length})`,
              icon: <Users className="w-4 h-4" />,
            },
            {
              id: 'stats' as CommunityTab,
              label: 'Statistiques',
              icon: <BarChart3 className="w-4 h-4" />,
            },
          ].map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                  active
                    ? 'bg-[#1B4332] text-[#F8F6F0]'
                    : 'bg-[#F8F6F0] dark:bg-[#111411] text-[#5C4033] dark:text-[#D5CFC2] hover:bg-[#EFECE4] dark:hover:bg-[#1E251F]'
                }`}
              >
                {tab.icon}
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {migrationPending && (
          <div className="p-4 rounded-lg bg-[#FAF3E0] dark:bg-[#2F2612] border border-[#A68438]/60 text-xs text-[#5C4033] dark:text-[#F2EFE7]">
            La migration SQL communautaire (<code>202612230001_community_system.sql</code>)
            doit être exécutée dans <strong>Supabase SQL Editor</strong> pour activer la
            modération et les statistiques réelles.
          </div>
        )}

        {/* A. COMMENTAIRES */}
        {activeTab === 'comments' && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[#78655A] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={commentSearch}
                  onChange={(e) => setCommentSearch(e.target.value)}
                  placeholder="Rechercher auteur, message, publication…"
                  className="w-full pl-9 pr-3 py-2 text-xs rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#111411]"
                />
              </div>

              <select
                value={commentPostFilter}
                onChange={(e) => setCommentPostFilter(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#111411]"
              >
                <option value="all">Toutes les publications</option>
                {publicationFilterOptions.map((opt) => (
                  <option key={opt.key} value={opt.key}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <select
                value={commentStatusFilter}
                onChange={(e) =>
                  setCommentStatusFilter(e.target.value as 'all' | CommentStatus)
                }
                className="w-full px-3 py-2 text-xs rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#111411]"
              >
                <option value="all">Tous les statuts</option>
                <option value="visible">Visibles</option>
                <option value="hidden">Masqués</option>
              </select>
            </div>

            {filteredComments.length === 0 ? (
              <p className="text-xs text-[#78655A] py-6 text-center">
                Aucun commentaire ne correspond aux filtres sélectionnés.
              </p>
            ) : (
              <div className="divide-y divide-[#EFECE4] dark:divide-[#253B2F]">
                {filteredComments.map((c) => {
                  const pubTitle =
                    publicationTitleMap.get(`${c.target_type}:${c.target_id}`) ??
                    'Publication';
                  return (
                    <div
                      key={c.id}
                      className="py-4 flex flex-col lg:flex-row lg:items-start justify-between gap-4"
                    >
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <MemberAvatar
                            src={c.author_avatar_url}
                            name={c.author_display_name}
                            size="sm"
                          />
                          <span className="text-xs font-semibold">
                            {c.author_display_name}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                              c.status === 'visible'
                                ? 'bg-[#E8F3EC] text-[#1B4332]'
                                : 'bg-[#FAF3E0] text-[#7A5B13]'
                            }`}
                          >
                            {COMMENT_STATUS_LABELS[c.status]}
                          </span>
                          {c.parent_comment_id && (
                            <span className="text-[10px] text-[#A68438]">Réponse</span>
                          )}
                          <span className="text-[10px] text-[#78655A] tabular-nums">
                            {formatGabonDateTime(c.created_at)}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#A68438] truncate">
                          Sur : {pubTitle}
                        </p>
                        <p className="text-xs text-[#3A2E25] dark:text-[#F2EFE7] whitespace-pre-line break-words">
                          {c.body}
                        </p>
                      </div>

                      {canModerate && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            disabled={busyId === c.id}
                            onClick={() => void handleToggleCommentStatus(c)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] rounded border border-[#DFDAD0] dark:border-[#2C3F33] hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer disabled:opacity-60"
                          >
                            {c.status === 'visible' ? (
                              <>
                                <EyeOff className="w-3.5 h-3.5 text-[#A68438]" /> Masquer
                              </>
                            ) : (
                              <>
                                <Eye className="w-3.5 h-3.5 text-[#1B4332]" /> Restaurer
                              </>
                            )}
                          </button>

                          {confirmDeleteCommentId === c.id ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteCommentId(null)}
                                className="px-2 py-1 text-[11px] rounded border border-[#DFDAD0] cursor-pointer"
                              >
                                Annuler
                              </button>
                              <button
                                type="button"
                                disabled={busyId === c.id}
                                onClick={() => void handleDeleteComment(c.id)}
                                className="px-2 py-1 text-[11px] rounded bg-[#B42318] text-white cursor-pointer"
                              >
                                Confirmer
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteCommentId(c.id)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] rounded border border-[#D98278] text-[#B42318] hover:bg-[#FDECE9] dark:hover:bg-[#421B17] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Supprimer
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* B. AVIS */}
        {activeTab === 'reviews' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#FAF3E0] dark:bg-[#2F2612] border border-[#A68438]/40 font-semibold text-[#111411] dark:text-[#F8F6F0] tabular-nums">
                  <Star className="w-4 h-4 fill-[#A68438] text-[#A68438]" />
                  Moyenne générale : {stats.approved_reviews > 0 ? `${stats.average_rating.toFixed(1)} / 5` : '—'}
                </span>
                <span className="text-[#5C4033] dark:text-[#D5CFC2] tabular-nums">
                  {stats.approved_reviews} publié(s) · {stats.pending_reviews} en attente
                </span>
              </div>

              <select
                value={reviewStatusFilter}
                onChange={(e) =>
                  setReviewStatusFilter(e.target.value as 'all' | ReviewStatus)
                }
                className="px-3 py-2 text-xs rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#111411]"
              >
                <option value="all">Tous les statuts</option>
                <option value="pending">En attente de validation</option>
                <option value="approved">Publiés</option>
                <option value="rejected">Refusés</option>
                <option value="hidden">Masqués</option>
              </select>
            </div>

            {filteredReviews.length === 0 ? (
              <p className="text-xs text-[#78655A] py-6 text-center">
                Aucun avis ne correspond au filtre sélectionné.
              </p>
            ) : (
              <div className="divide-y divide-[#EFECE4] dark:divide-[#253B2F]">
                {filteredReviews.map((rev) => (
                  <div key={rev.id} className="py-4 space-y-3">
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
                      <div className="space-y-1.5 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <MemberAvatar
                            src={rev.author_avatar_url}
                            name={rev.author_display_name}
                            size="sm"
                          />
                          <span className="text-xs font-semibold">
                            {rev.author_display_name}
                          </span>
                          <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#A68438] tabular-nums">
                            {rev.rating} <Star className="w-3.5 h-3.5 fill-[#A68438]" />
                          </span>
                          <span className="text-[10px] text-[#78655A]">
                            {REVIEW_CONTEXT_LABELS[rev.context_key]}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                              rev.status === 'approved'
                                ? 'bg-[#E8F3EC] text-[#1B4332]'
                                : rev.status === 'rejected'
                                  ? 'bg-[#FDECE9] text-[#7A271A]'
                                  : 'bg-[#FAF3E0] text-[#7A5B13]'
                            }`}
                          >
                            {REVIEW_STATUS_LABELS[rev.status]}
                          </span>
                          <span className="text-[10px] text-[#78655A] tabular-nums">
                            {formatGabonDateTime(rev.created_at)}
                          </span>
                        </div>
                        <p className="text-xs text-[#3A2E25] dark:text-[#F2EFE7] whitespace-pre-line break-words">
                          {rev.comment}
                        </p>
                        {rev.moderation_note && (
                          <p className="text-[11px] text-[#78655A] italic">
                            Note de modération : {rev.moderation_note}
                          </p>
                        )}
                      </div>

                      {canModerate && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          {rev.status !== 'approved' && (
                            <button
                              type="button"
                              disabled={busyId === rev.id}
                              onClick={() => void handleReviewStatus(rev.id, 'approved')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-medium rounded bg-[#1B4332] text-[#F8F6F0] hover:bg-[#143326] cursor-pointer disabled:opacity-60"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" /> Approuver
                            </button>
                          )}
                          {rev.status !== 'rejected' && (
                            <button
                              type="button"
                              disabled={busyId === rev.id}
                              onClick={() => {
                                setRejectingReviewId(
                                  rejectingReviewId === rev.id ? null : rev.id
                                );
                                setRejectNote(rev.moderation_note ?? '');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] rounded border border-[#D98278] text-[#7A271A] hover:bg-[#FDECE9] cursor-pointer disabled:opacity-60"
                            >
                              <XCircle className="w-3.5 h-3.5" /> Refuser
                            </button>
                          )}
                          {rev.status !== 'hidden' && (
                            <button
                              type="button"
                              disabled={busyId === rev.id}
                              onClick={() => void handleReviewStatus(rev.id, 'hidden')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] rounded border border-[#DFDAD0] dark:border-[#2C3F33] cursor-pointer disabled:opacity-60"
                            >
                              <EyeOff className="w-3.5 h-3.5" /> Masquer
                            </button>
                          )}
                          {confirmDeleteReviewId === rev.id ? (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteReviewId(null)}
                                className="px-2 py-1 text-[11px] rounded border border-[#DFDAD0] cursor-pointer"
                              >
                                Annuler
                              </button>
                              <button
                                type="button"
                                disabled={busyId === rev.id}
                                onClick={() => void handleDeleteReview(rev.id)}
                                className="px-2 py-1 text-[11px] rounded bg-[#B42318] text-white cursor-pointer"
                              >
                                Confirmer
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteReviewId(rev.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] rounded border border-[#D98278] text-[#B42318] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" /> Supprimer
                            </button>
                          )}
                        </div>
                      )}
                    </div>

                    {rejectingReviewId === rev.id && (
                      <div className="p-3 rounded-lg bg-[#F8F6F0] dark:bg-[#111411] border border-[#D98278]/60 space-y-2">
                        <input
                          type="text"
                          value={rejectNote}
                          onChange={(e) => setRejectNote(e.target.value)}
                          maxLength={500}
                          placeholder="Motif facultatif communiqué au membre…"
                          className="w-full px-3 py-1.5 text-xs rounded border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16]"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setRejectingReviewId(null)}
                            className="px-2.5 py-1 text-[11px] rounded border border-[#DFDAD0] cursor-pointer"
                          >
                            Annuler
                          </button>
                          <button
                            type="button"
                            disabled={busyId === rev.id}
                            onClick={() =>
                              void handleReviewStatus(rev.id, 'rejected', rejectNote)
                            }
                            className="px-3 py-1 text-[11px] font-medium rounded bg-[#B42318] text-white cursor-pointer"
                          >
                            Confirmer le refus
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* C. STATISTIQUES RÉELLES SUPABASE */}
        {activeTab === 'stats' && (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                {
                  label: 'Total des J’aime',
                  value: stats.total_likes,
                  icon: <Heart className="w-4 h-4 text-[#B42318]" />,
                },
                {
                  label: 'Total commentaires',
                  value: stats.total_comments,
                  icon: <MessageCircle className="w-4 h-4 text-[#1B4332]" />,
                },
                {
                  label: 'Total des avis',
                  value: stats.total_reviews,
                  icon: <Star className="w-4 h-4 text-[#A68438]" />,
                },
                {
                  label: 'Avis en attente',
                  value: stats.pending_reviews,
                  icon: <ShieldCheck className="w-4 h-4 text-[#A68438]" />,
                },
              ].map((kpi) => (
                <div
                  key={kpi.label}
                  className="bg-[#F8F6F0] dark:bg-[#111411] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-4 space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-[#5C4033] dark:text-[#D5CFC2]">
                      {kpi.label}
                    </span>
                    {kpi.icon}
                  </div>
                  <p className="text-2xl font-serif font-semibold tabular-nums">
                    {kpi.value}
                  </p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-[#F8F6F0] dark:bg-[#111411] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 space-y-3">
                <h3 className="text-sm font-serif font-semibold inline-flex items-center gap-2">
                  <Heart className="w-4 h-4 text-[#B42318]" />
                  Publications les plus appréciées
                </h3>
                {stats.top_liked.length === 0 ? (
                  <p className="text-xs text-[#78655A]">Aucune donnée pour le moment.</p>
                ) : (
                  <ul className="divide-y divide-[#DFDAD0]/70 dark:divide-[#253B2F] text-xs">
                    {stats.top_liked.map((item) => (
                      <li
                        key={`${item.target_type}:${item.target_id}`}
                        className="py-2.5 flex items-center justify-between gap-3"
                      >
                        <span className="truncate">{item.title}</span>
                        <span className="inline-flex items-center gap-1 font-semibold tabular-nums text-[#B42318] shrink-0">
                          {item.count}
                          <Heart className="w-3.5 h-3.5" aria-hidden="true" />
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="bg-[#F8F6F0] dark:bg-[#111411] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 space-y-3">
                <h3 className="text-sm font-serif font-semibold inline-flex items-center gap-2">
                  <MessageCircle className="w-4 h-4 text-[#1B4332]" />
                  Publications les plus commentées
                </h3>
                {stats.top_commented.length === 0 ? (
                  <p className="text-xs text-[#78655A]">Aucune donnée pour le moment.</p>
                ) : (
                  <ul className="divide-y divide-[#DFDAD0]/70 dark:divide-[#253B2F] text-xs">
                    {stats.top_commented.map((item) => (
                      <li
                        key={`${item.target_type}:${item.target_id}`}
                        className="py-2.5 flex items-center justify-between gap-3"
                      >
                        <span className="truncate">{item.title}</span>
                        <span className="font-semibold tabular-nums text-[#1B4332] dark:text-[#6EE7B7] shrink-0">
                          {item.count} msg.
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}

        {/* D. RÉPERTOIRE NUMÉROTÉ DES MEMBRES */}
        {activeTab === 'members' && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-[#5C4033] dark:text-[#D5CFC2]">
                Numérotation permanente unique attribuée par Supabase (jamais réutilisée après suppression).
              </p>
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#78655A]" />
                <input
                  type="search"
                  value={communityMemberSearch}
                  onChange={(e) => setCommunityMemberSearch(e.target.value)}
                  placeholder="N°, nom, e-mail, rôle…"
                  className="w-full pl-8 pr-3 py-1.5 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                />
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#DFDAD0] dark:border-[#2C3F33] text-[11px] uppercase tracking-wider text-[#78655A] dark:text-[#A8A095]">
                    <th className="py-2 pr-3">Référence</th>
                    <th className="py-2 pr-3">Membre</th>
                    <th className="py-2 pr-3 hidden md:table-cell">Rôles</th>
                    <th className="py-2 pr-3">Statut</th>
                    <th className="py-2 text-right hidden sm:table-cell">Inscription</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE4] dark:divide-[#253B2F]">
                  {members
                    .filter((m) => {
                      const q = communityMemberSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        formatMemberNumber(m.profile.member_number).toLowerCase().includes(q) ||
                        (m.profile.full_name ?? '').toLowerCase().includes(q) ||
                        (m.profile.email ?? '').toLowerCase().includes(q) ||
                        m.roles.some((r) => r.toLowerCase().includes(q))
                      );
                    })
                    .sort((a, b) => (a.profile.member_number ?? 999999) - (b.profile.member_number ?? 999999))
                    .map(({ profile: m, roles: mRoles }) => (
                      <tr key={m.id}>
                        <td className="py-2.5 pr-3 whitespace-nowrap font-mono text-[11px] font-medium text-[#1B4332] dark:text-[#A68438]">
                          {formatMemberNumber(m.member_number)}
                        </td>
                        <td className="py-2.5 pr-3">
                          <div className="flex items-center gap-2.5">
                            <MemberAvatar src={m.avatar_url} name={m.full_name} email={m.email} size="sm" />
                            <div className="min-w-0">
                              <p className="font-semibold text-[#111411] dark:text-[#F8F6F0] truncate">
                                {m.full_name || 'Membre sans nom'}
                              </p>
                              <p className="text-[11px] text-[#78655A] truncate">{m.email}</p>
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 pr-3 hidden md:table-cell">
                          <div className="flex flex-wrap gap-1">
                            {mRoles.map((r) => (
                              <span
                                key={r}
                                className="px-2 py-0.5 rounded-full text-[10px] border border-[#1B4332]/25 bg-[#1B4332]/5 text-[#1B4332] dark:text-[#E8DFC8] dark:border-[#A68438]/30"
                              >
                                {r}
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3 whitespace-nowrap text-[11px]">
                          <span className={m.account_status === 'active' ? 'text-[#1B4332] dark:text-[#6EE7B7]' : 'text-[#A68438]'}>
                            {m.account_status}
                          </span>
                        </td>
                        <td className="py-2.5 text-right hidden sm:table-cell whitespace-nowrap text-[11px] text-[#78655A] tabular-nums">
                          {formatGabonDateTime(m.created_at)}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
