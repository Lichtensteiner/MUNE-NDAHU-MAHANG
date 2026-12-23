import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  CheckCircle2,
  Clock,
  LogIn,
  Pencil,
  Send,
  ShieldCheck,
  Star,
  Trash2,
  XCircle,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { MemberAvatar } from '../MemberAvatar';
import { useAuth } from '../../contexts/AuthContext';
import {
  REVIEW_CONTEXT_LABELS,
  REVIEW_MAX_LENGTH,
  REVIEW_STATUS_LABELS,
  deleteCommunityReview,
  fetchApprovedReviews,
  fetchCommunityReviewSummary,
  fetchMyCommunityReviews,
  sanitizePublicDisplayName,
  upsertCommunityReview,
  validateReviewInput,
} from '../../services/communityService';
import { supabase } from '../../services/supabaseClient';
import type {
  CommunityReview,
  CommunityReviewSummary,
  ReviewContextKey,
} from '../../types/domain';
import { formatGabonDateTime } from '../../utils/formatters';

const CONTEXT_OPTIONS: ReviewContextKey[] = [
  'general_experience',
  'temple_visit',
  'guidance_experience',
];

const StarRow: React.FC<{ value: number; size?: 'sm' | 'md' }> = ({
  value,
  size = 'sm',
}) => {
  const cls = size === 'md' ? 'w-5 h-5' : 'w-3.5 h-3.5';
  return (
    <span className="inline-flex items-center gap-0.5" aria-label={`${value} sur 5`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          className={`${cls} ${
            n <= Math.round(value)
              ? 'fill-[#A68438] text-[#A68438]'
              : 'text-[#C9C2B2]'
          }`}
        />
      ))}
    </span>
  );
};

export const CommunityReviewsSection: React.FC = () => {
  const { user, profile } = useAuth();

  const [summary, setSummary] = useState<CommunityReviewSummary>({
    approved_count: 0,
    average_rating: 0,
    distribution: { '5': 0, '4': 0, '3': 0, '2': 0, '1': 0 },
  });
  const [reviews, setReviews] = useState<CommunityReview[]>([]);
  const [totalApproved, setTotalApproved] = useState(0);
  const [myReviews, setMyReviews] = useState<CommunityReview[]>([]);
  const [migrationPending, setMigrationPending] = useState(false);
  const [loading, setLoading] = useState(true);

  const [formOpen, setFormOpen] = useState(false);
  const [contextKey, setContextKey] =
    useState<ReviewContextKey>('general_experience');
  const [rating, setRating] = useState(5);
  const [hoveredRating, setHoveredRating] = useState<number | null>(null);
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [comment, setComment] = useState('');
  const [editingReviewId, setEditingReviewId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    const [sumRes, listRes, mine] = await Promise.all([
      fetchCommunityReviewSummary(),
      fetchApprovedReviews({ limit: 9, offset: 0 }),
      user ? fetchMyCommunityReviews(user.id) : Promise.resolve([]),
    ]);
    setSummary(sumRes.summary);
    setReviews(listRes.items);
    setTotalApproved(listRes.totalCount);
    setMyReviews(mine);
    setMigrationPending(sumRes.migrationPending || listRes.migrationPending);
    setLoading(false);
  }, [user]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (!supabase) return;
    const channel = supabase
      .channel('public-community-reviews')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'community_reviews' },
        () => {
          void loadAll();
        }
      )
      .subscribe();

    return () => {
      void supabase?.removeChannel(channel);
    };
  }, [loadAll]);

  useEffect(() => {
    if (profile?.full_name && !displayNameInput) {
      setDisplayNameInput(sanitizePublicDisplayName(profile.full_name, ''));
    }
  }, [displayNameInput, profile?.full_name]);

  const existingForContext = myReviews.find((r) => r.context_key === contextKey);

  const openEditForm = (rev: CommunityReview) => {
    setEditingReviewId(rev.id);
    setContextKey(rev.context_key);
    setRating(rev.rating);
    setDisplayNameInput(rev.author_display_name);
    setComment(rev.comment);
    setErrorMsg(null);
    setFeedback(null);
    setFormOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setErrorMsg(null);
    setFeedback(null);

    const safeDefaultName = sanitizePublicDisplayName(
      displayNameInput ||
        profile?.full_name ||
        (user.user_metadata?.full_name as string | undefined)
    );

    const check = validateReviewInput({
      rating,
      comment,
      contextKey,
      displayName: displayNameInput || safeDefaultName,
    });
    if (!check.valid) {
      setErrorMsg(check.error ?? 'Avis invalide.');
      return;
    }

    setSubmitting(true);
    try {
      await upsertCommunityReview({
        existingReviewId: editingReviewId ?? existingForContext?.id ?? null,
        userId: user.id,
        contextKey,
        rating: check.rating,
        comment: check.comment,
        displayName: check.displayName,
      });
      setFeedback(
        'Merci ! Votre avis a bien été enregistré et sera affiché publiquement après validation par l’administration.'
      );
      setFormOpen(false);
      setEditingReviewId(null);
      setComment('');
      await loadAll();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Enregistrement impossible.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteOwn = async (id: string) => {
    setErrorMsg(null);
    try {
      await deleteCommunityReview(id);
      setConfirmDeleteId(null);
      setFeedback('Votre avis a été supprimé.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Suppression impossible.');
    }
  };

  const handleLoadMore = async () => {
    const res = await fetchApprovedReviews({
      limit: 6,
      offset: reviews.length,
    });
    setReviews((prev) => {
      const map = new Map(prev.map((r) => [r.id, r]));
      for (const item of res.items) map.set(item.id, item);
      return Array.from(map.values());
    });
    setTotalApproved(res.totalCount);
  };

  const statusBadge = (status: CommunityReview['status']) => {
    if (status === 'approved') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#E8F3EC] text-[#1B4332] text-[10px] font-semibold">
          <CheckCircle2 className="w-3 h-3" /> {REVIEW_STATUS_LABELS[status]}
        </span>
      );
    }
    if (status === 'rejected') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#FDECE9] text-[#7A271A] text-[10px] font-semibold">
          <XCircle className="w-3 h-3" /> {REVIEW_STATUS_LABELS[status]}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#FAF3E0] text-[#7A5B13] text-[10px] font-semibold">
        <Clock className="w-3 h-3" /> {REVIEW_STATUS_LABELS[status]}
      </span>
    );
  };

  return (
    <section
      id="avis-communaute"
      className="space-y-8 scroll-mt-24"
    >
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-xs uppercase tracking-widest text-[#A68438]">
            Témoignages vérifiés
          </p>
          <h2 className="text-3xl font-serif font-semibold text-[#111411]">
            Avis de la communauté
          </h2>
          <p className="text-xs sm:text-sm text-[#5C4033] max-w-2xl leading-relaxed">
            Retours d’expérience partagés par les membres de MUNE NDAHU MAHANG — C.I.T.R.A.B.
            Chaque avis est relu et validé par l’administration avant sa publication.
          </p>
        </div>

        {user ? (
          <button
            type="button"
            onClick={() => {
              setEditingReviewId(null);
              setErrorMsg(null);
              setFeedback(null);
              setFormOpen((v) => !v);
            }}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md hover:bg-[#143326] transition-colors cursor-pointer shrink-0"
          >
            <Star className="w-4 h-4 text-[#A68438]" />
            {formOpen ? 'Fermer le formulaire' : 'Donner mon avis'}
          </button>
        ) : (
          <Link
            to="/connexion"
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md hover:bg-[#143326] transition-colors shrink-0"
          >
            <LogIn className="w-4 h-4 text-[#A68438]" />
            Se connecter pour laisser un avis
          </Link>
        )}
      </div>

      {migrationPending ? (
        <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-xl p-6 text-xs text-[#5C4033]">
          La section des avis sera disponible dès l’activation de la migration SQL
          communautaire dans Supabase.
        </div>
      ) : (
        <>
          {/* Bandeau de moyenne générale */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 bg-[#FFFFFF] border border-[#DFDAD0] rounded-xl p-6">
            <div className="lg:col-span-4 flex flex-col justify-center items-start lg:items-center lg:border-r border-[#EFECE4] lg:pr-6 space-y-2">
              <p className="text-4xl font-serif font-semibold text-[#111411] tabular-nums">
                {summary.approved_count > 0
                  ? summary.average_rating.toFixed(1)
                  : '—'}
                <span className="text-base font-sans font-normal text-[#78655A]">
                  {' '}
                  / 5
                </span>
              </p>
              <StarRow value={summary.average_rating} size="md" />
              <p className="text-xs text-[#5C4033] tabular-nums">
                Basé sur {summary.approved_count}{' '}
                {summary.approved_count <= 1 ? 'avis validé' : 'avis validés'}
              </p>
            </div>

            <div className="lg:col-span-8 flex flex-col justify-center space-y-2">
              {(['5', '4', '3', '2', '1'] as const).map((starKey) => {
                const count = summary.distribution[starKey] ?? 0;
                const pct =
                  summary.approved_count > 0
                    ? Math.round((count / summary.approved_count) * 100)
                    : 0;
                return (
                  <div key={starKey} className="flex items-center gap-3 text-xs">
                    <span className="w-10 inline-flex items-center justify-end gap-1 tabular-nums text-[#5C4033]">
                      {starKey}
                      <Star className="w-3 h-3 fill-[#A68438] text-[#A68438]" aria-hidden="true" />
                    </span>
                    <div className="flex-1 h-2 bg-[#EFECE4] rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#A68438] rounded-full transition-all duration-300"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="w-10 tabular-nums text-[#78655A]">
                      {count}
                    </span>
                  </div>
                );
              })}
              <p className="pt-1 inline-flex items-center gap-1.5 text-[11px] text-[#78655A]">
                <ShieldCheck className="w-3.5 h-3.5 text-[#1B4332]" />
                Un seul avis actif par membre et par contexte · Modération administrative préalable.
              </p>
            </div>
          </div>

          {feedback && (
            <p className="text-xs text-[#1B4332] bg-[#E8F3EC] border border-[#95C5A7] rounded-lg px-4 py-3">
              {feedback}
            </p>
          )}
          {errorMsg && (
            <p className="text-xs text-[#7A271A] bg-[#FDECE9] border border-[#D98278] rounded-lg px-4 py-3">
              {errorMsg}
            </p>
          )}

          {/* Formulaire de soumission / modification d'avis */}
          {formOpen && user && (
            <motion.form
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              onSubmit={(e) => void handleSubmit(e)}
              className="bg-[#FFFFFF] border border-[#A68438]/60 rounded-xl p-6 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-lg font-serif font-semibold text-[#111411]">
                    {editingReviewId || existingForContext
                      ? 'Modifier mon avis'
                      : 'Partager mon expérience'}
                  </h3>
                  <p className="text-xs text-[#78655A]">
                    Votre avis sera soumis à validation avant d’apparaître publiquement.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <label className="space-y-1.5 block">
                  <span className="text-xs font-medium text-[#111411]">
                    Contexte d’évaluation
                  </span>
                  <select
                    value={contextKey}
                    disabled={Boolean(editingReviewId)}
                    onChange={(e) =>
                      setContextKey(e.target.value as ReviewContextKey)
                    }
                    className="w-full px-3 py-2 text-xs rounded-lg border border-[#DFDAD0] bg-[#FFFFFF] text-[#111411] focus:outline-none focus:border-[#1B4332]"
                  >
                    {CONTEXT_OPTIONS.map((key) => (
                      <option key={key} value={key}>
                        {REVIEW_CONTEXT_LABELS[key]}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1.5 block">
                  <span className="text-xs font-medium text-[#111411]">
                    Nom ou pseudonyme affiché
                  </span>
                  <input
                    type="text"
                    value={displayNameInput}
                    onChange={(e) => setDisplayNameInput(e.target.value)}
                    maxLength={80}
                    placeholder="Ex. Jean M."
                    className="w-full px-3 py-2 text-xs rounded-lg border border-[#DFDAD0] bg-[#FFFFFF] text-[#111411] focus:outline-none focus:border-[#1B4332]"
                  />
                </label>
              </div>

              <div className="space-y-1.5">
                <span className="text-xs font-medium text-[#111411] block">
                  Votre note
                </span>
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((n) => {
                    const active = n <= (hoveredRating ?? rating);
                    return (
                      <button
                        key={n}
                        type="button"
                        onMouseEnter={() => setHoveredRating(n)}
                        onMouseLeave={() => setHoveredRating(null)}
                        onClick={() => setRating(n)}
                        aria-label={`${n} étoile${n > 1 ? 's' : ''}`}
                        className="p-1 cursor-pointer transition-transform hover:scale-110"
                      >
                        <Star
                          className={`w-6 h-6 ${
                            active
                              ? 'fill-[#A68438] text-[#A68438]'
                              : 'text-[#C9C2B2]'
                          }`}
                        />
                      </button>
                    );
                  })}
                  <span className="ml-2 text-xs font-medium text-[#5C4033] tabular-nums">
                    {rating} / 5
                  </span>
                </div>
              </div>

              <label className="space-y-1.5 block">
                <span className="text-xs font-medium text-[#111411]">
                  Votre témoignage
                </span>
                <textarea
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  maxLength={REVIEW_MAX_LENGTH}
                  rows={4}
                  placeholder="Décrivez votre expérience dans un esprit respectueux…"
                  className="w-full px-3 py-2 text-xs rounded-lg border border-[#DFDAD0] bg-[#FFFFFF] text-[#111411] focus:outline-none focus:border-[#1B4332]"
                />
                <span className="text-[10px] text-[#78655A] tabular-nums block text-right">
                  {comment.length}/{REVIEW_MAX_LENGTH} caractères
                </span>
              </label>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setFormOpen(false);
                    setEditingReviewId(null);
                  }}
                  className="px-4 py-2 text-xs rounded-md border border-[#DFDAD0] text-[#111411] cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-md bg-[#1B4332] text-[#F8F6F0] hover:bg-[#143326] cursor-pointer disabled:opacity-60"
                >
                  <Send className="w-3.5 h-3.5" />
                  {submitting ? 'Envoi…' : 'Soumettre mon avis'}
                </button>
              </div>
            </motion.form>
          )}

          {/* Avis personnels du membre connecté (y compris en attente / refusés) */}
          {user && myReviews.length > 0 && (
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-[#111411]">
                Mes évaluations soumises
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {myReviews.map((rev) => (
                  <div
                    key={rev.id}
                    className="bg-[#EFECE4]/70 border border-[#DFDAD0] rounded-xl p-4 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-medium text-[#5C4033]">
                        {REVIEW_CONTEXT_LABELS[rev.context_key]}
                      </span>
                      {statusBadge(rev.status)}
                    </div>
                    <StarRow value={rev.rating} />
                    <p className="text-xs text-[#3A2E25] leading-relaxed whitespace-pre-line">
                      {rev.comment}
                    </p>
                    {rev.moderation_note && rev.status === 'rejected' && (
                      <p className="text-[11px] text-[#7A271A]">
                        Note de modération : {rev.moderation_note}
                      </p>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px]">
                      <span className="text-[#78655A] tabular-nums">
                        {formatGabonDateTime(rev.updated_at)}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => openEditForm(rev)}
                          className="inline-flex items-center gap-1 text-[#1B4332] hover:underline cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" /> Modifier
                        </button>
                        {confirmDeleteId === rev.id ? (
                          <>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="text-[#78655A] cursor-pointer"
                            >
                              Annuler
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDeleteOwn(rev.id)}
                              className="text-[#B42318] font-semibold cursor-pointer"
                            >
                              Confirmer
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(rev.id)}
                            className="inline-flex items-center gap-1 text-[#B42318] hover:underline cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" /> Supprimer
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Liste publique des avis validés */}
          {loading ? (
            <p className="text-xs text-[#78655A]">Chargement des avis validés…</p>
          ) : reviews.length === 0 ? (
            <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-xl p-8 text-center space-y-2">
              <p className="text-sm font-serif font-semibold text-[#111411]">
                Aucun avis publié pour le moment
              </p>
              <p className="text-xs text-[#5C4033]">
                Les témoignages des membres apparaîtront ici après validation administrative.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {reviews.map((rev) => (
                <article
                  key={rev.id}
                  className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-xl p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <StarRow value={rev.rating} />
                      <span className="text-[10px] uppercase tracking-wider text-[#A68438]">
                        {REVIEW_CONTEXT_LABELS[rev.context_key]}
                      </span>
                    </div>
                    <p className="text-xs text-[#3A2E25] leading-relaxed whitespace-pre-line">
                      {rev.comment}
                    </p>
                  </div>
                  <div className="flex items-center gap-2.5 pt-3 border-t border-[#EFECE4]">
                    <MemberAvatar
                      src={rev.author_avatar_url}
                      name={rev.author_display_name}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#111411] truncate">
                        {rev.author_display_name}
                      </p>
                      <p className="text-[10px] text-[#78655A] tabular-nums">
                        {formatGabonDateTime(rev.created_at)}
                      </p>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}

          {reviews.length < totalApproved && (
            <div className="flex justify-center">
              <button
                type="button"
                onClick={() => void handleLoadMore()}
                className="px-5 py-2 text-xs font-medium rounded-md border border-[#DFDAD0] bg-[#FFFFFF] text-[#111411] hover:border-[#A68438] cursor-pointer"
              >
                Afficher plus d’avis
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
};
