import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  EyeOff,
  Loader2,
  LogIn,
  MessageCircle,
  MoreVertical,
  Pencil,
  RefreshCw,
  Reply,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { MemberAvatar } from '../MemberAvatar';
import { useAuth } from '../../contexts/AuthContext';
import {
  COMMENT_MAX_LENGTH,
  createPostComment,
  deletePostComment,
  fetchCommentsForTarget,
  groupCommentsIntoThreads,
  isValidCommunityUuid,
  moderateCommentStatus,
  sanitizePublicDisplayName,
  updatePostComment,
  validateCommentBody,
} from '../../services/communityService';
import { supabase } from '../../services/supabaseClient';
import type { CommunityTargetType, PostComment } from '../../types/domain';
import { formatGabonDateTime } from '../../utils/formatters';

interface PostCommentsSectionProps {
  targetType: CommunityTargetType;
  targetId: string;
  onTotalCountChange?: (count: number) => void;
  variant?: 'light' | 'dark';
}

const PAGE_SIZE = 20;
const TEMP_ID_PREFIX = 'optimistic-';

function isOptimisticId(id: string): boolean {
  return id.startsWith(TEMP_ID_PREFIX);
}

function mergeCommentsById(base: PostComment[], incoming: PostComment[]): PostComment[] {
  const map = new Map<string, PostComment>();
  for (const c of base) {
    map.set(c.id, c);
  }
  for (const c of incoming) {
    map.set(c.id, c);
  }
  return Array.from(map.values()).sort(
    (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)
  );
}

export const PostCommentsSection: React.FC<PostCommentsSectionProps> = ({
  targetType,
  targetId,
  onTotalCountChange,
  variant = 'light',
}) => {
  const { user, profile, roles } = useAuth();
  const isModerator =
    roles.includes('administrator') || roles.includes('spiritual_responsible');
  const isDark = variant === 'dark';

  const [comments, setComments] = useState<PostComment[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [migrationPending, setMigrationPending] = useState(false);

  const [newBody, setNewBody] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [replyingToId, setReplyingToId] = useState<string | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [replyBusy, setReplyBusy] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editBody, setEditBody] = useState('');
  const [editBusy, setEditBusy] = useState(false);

  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Refs pour éviter les boucles de rechargement quand le parent fournit un callback en ligne
  // et ignorer les réponses obsolètes / hors ordre.
  const onTotalCountChangeRef = useRef(onTotalCountChange);
  onTotalCountChangeRef.current = onTotalCountChange;

  const requestSeqRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);
  const confirmedLocalIdsRef = useRef<Set<string>>(new Set());
  const feedbackTimerRef = useRef<number | null>(null);
  const sectionRef = useRef<HTMLDivElement | null>(null);

  const displayName = useMemo(
    () =>
      sanitizePublicDisplayName(
        profile?.full_name ||
          (user?.user_metadata?.full_name as string | undefined) ||
          (user?.user_metadata?.name as string | undefined),
        'Membre de la communauté'
      ),
    [profile?.full_name, user?.user_metadata]
  );

  const currentAvatarUrl = useMemo(
    () =>
      profile?.avatar_url ||
      (user?.user_metadata?.avatar_url as string | undefined) ||
      null,
    [profile?.avatar_url, user?.user_metadata]
  );

  const showSuccessFeedback = useCallback((text: string) => {
    setFeedback(text);
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedback(null);
      feedbackTimerRef.current = null;
    }, 4500);
  }, []);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  // Fermer le menu d'actions au clic extérieur ou via Échap
  useEffect(() => {
    if (!openMenuId) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (!sectionRef.current?.contains(event.target as Node)) {
        setOpenMenuId(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenMenuId(null);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenuId]);

  // Notifie le parent uniquement quand la valeur numérique change réellement (jamais dans un setState updater)
  useEffect(() => {
    if (!hasLoadedOnceRef.current) return;
    onTotalCountChangeRef.current?.(totalCount);
  }, [totalCount]);

  // Réinitialise les refs quand la publication ciblée change
  useEffect(() => {
    hasLoadedOnceRef.current = false;
    confirmedLocalIdsRef.current.clear();
    setComments([]);
    setTotalCount(0);
    setFetchError(null);
    setErrorMsg(null);
    setFeedback(null);
    setOpenMenuId(null);
    setConfirmDeleteId(null);
    setEditingId(null);
    setReplyingToId(null);
  }, [targetId, targetType]);

  const loadComments = useCallback(
    async (offset = 0, append = false, background = false) => {
      if (!isValidCommunityUuid(targetId)) {
        setLoading(false);
        return;
      }

      const seq = ++requestSeqRef.current;

      if (append) {
        setLoadingMore(true);
      } else if (background || hasLoadedOnceRef.current) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }

      try {
        const res = await fetchCommentsForTarget(targetType, targetId, {
          limit: PAGE_SIZE,
          offset,
        });

        // Ignore une réponse obsolète si une requête plus récente est partie
        if (seq !== requestSeqRef.current) return;

        setMigrationPending(res.migrationPending);

        if (res.error) {
          // Ne jamais écraser des commentaires déjà affichés en cas d'erreur réseau transitoire
          if (!hasLoadedOnceRef.current) {
            setFetchError(res.error);
          } else if (!background) {
            setErrorMsg(res.error);
          }
          return;
        }

        setFetchError(null);
        hasLoadedOnceRef.current = true;

        setComments((prev) => {
          if (append) {
            return mergeCommentsById(prev, res.items);
          }
          // Conserve les commentaires optimistes en cours d'envoi et ceux tout juste créés localement
          // tant que la lecture serveur / réplication ne les retourne pas encore.
          const serverIds = new Set(res.items.map((item) => item.id));
          const pendingLocal = prev.filter(
            (c) =>
              !serverIds.has(c.id) &&
              (isOptimisticId(c.id) || confirmedLocalIdsRef.current.has(c.id))
          );
          for (const item of res.items) {
            confirmedLocalIdsRef.current.delete(item.id);
          }
          return pendingLocal.length > 0
            ? mergeCommentsById(res.items, pendingLocal)
            : res.items;
        });

        setTotalCount((prevCount) => {
          if (background && res.totalCount === 0 && confirmedLocalIdsRef.current.size > 0) {
            return Math.max(prevCount, confirmedLocalIdsRef.current.size);
          }
          return Math.max(res.totalCount, confirmedLocalIdsRef.current.size);
        });
      } catch (err) {
        if (seq !== requestSeqRef.current) return;
        const msg =
          err instanceof Error
            ? err.message
            : 'Impossible de récupérer les commentaires.';
        if (!hasLoadedOnceRef.current) {
          setFetchError(msg);
        } else if (!background) {
          setErrorMsg(msg);
        }
      } finally {
        if (seq === requestSeqRef.current) {
          setLoading(false);
          setRefreshing(false);
          setLoadingMore(false);
        }
      }
    },
    [targetId, targetType]
  );

  useEffect(() => {
    void loadComments(0, false, false);
  }, [loadComments]);

  // Synchronisation en temps réel en arrière-plan (ne remplace jamais la liste par "Chargement...")
  useEffect(() => {
    if (!supabase || !isValidCommunityUuid(targetId)) return;
    const channel = supabase
      .channel(`post-comments-${targetType}-${targetId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'post_comments',
          filter: `target_id=eq.${targetId}`,
        },
        () => {
          void loadComments(0, false, true);
        }
      )
      .subscribe();

    return () => {
      void supabase?.removeChannel(channel);
    };
  }, [loadComments, targetId, targetType]);

  const threads = useMemo(() => groupCommentsIntoThreads(comments), [comments]);

  const handleSubmitRoot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || submitting) return;
    setErrorMsg(null);
    setFeedback(null);

    const check = validateCommentBody(newBody);
    if (!check.valid) {
      setErrorMsg(check.error ?? 'Commentaire invalide.');
      return;
    }

    const draftText = newBody;
    const nowIso = new Date().toISOString();
    const tempId = `${TEMP_ID_PREFIX}${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const optimisticComment: PostComment = {
      id: tempId,
      user_id: user.id,
      target_type: targetType,
      target_id: targetId,
      parent_comment_id: null,
      author_display_name: displayName,
      author_avatar_url: currentAvatarUrl,
      body: check.value,
      status: 'visible',
      is_edited: false,
      edited_at: null,
      moderated_by: null,
      moderated_at: null,
      moderation_note: null,
      created_at: nowIso,
      updated_at: nowIso,
    };

    // Mise à jour optimiste immédiate
    hasLoadedOnceRef.current = true;
    setFetchError(null);
    setSubmitting(true);
    setNewBody('');
    setComments((prev) => [optimisticComment, ...prev]);
    setTotalCount((n) => n + 1);

    try {
      const created = await createPostComment({
        userId: user.id,
        targetType,
        targetId,
        body: check.value,
        authorDisplayName: displayName,
      });

      confirmedLocalIdsRef.current.add(created.id);
      const enriched: PostComment = {
        ...created,
        author_display_name: created.author_display_name || displayName,
        author_avatar_url: created.author_avatar_url || currentAvatarUrl,
      };

      setComments((prev) => {
        const withoutTemp = prev.filter((c) => c.id !== tempId);
        if (withoutTemp.some((c) => c.id === enriched.id)) {
          return withoutTemp.map((c) => (c.id === enriched.id ? enriched : c));
        }
        return [enriched, ...withoutTemp];
      });
      setTotalCount((n) => Math.max(n, 1));
      showSuccessFeedback('Commentaire publié.');
    } catch (err) {
      // Retour arrière propre en cas d'échec
      setComments((prev) => prev.filter((c) => c.id !== tempId));
      setTotalCount((n) => Math.max(0, n - 1));
      setNewBody(draftText);
      setErrorMsg(
        err instanceof Error ? err.message : 'Publication impossible.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitReply = async (parentCommentId: string) => {
    if (!user || replyBusy || isOptimisticId(parentCommentId)) return;
    setErrorMsg(null);
    setFeedback(null);

    const check = validateCommentBody(replyBody);
    if (!check.valid) {
      setErrorMsg(check.error ?? 'Réponse invalide.');
      return;
    }

    const draftReply = replyBody;
    const nowIso = new Date().toISOString();
    const tempId = `${TEMP_ID_PREFIX}${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const optimisticReply: PostComment = {
      id: tempId,
      user_id: user.id,
      target_type: targetType,
      target_id: targetId,
      parent_comment_id: parentCommentId,
      author_display_name: displayName,
      author_avatar_url: currentAvatarUrl,
      body: check.value,
      status: 'visible',
      is_edited: false,
      edited_at: null,
      moderated_by: null,
      moderated_at: null,
      moderation_note: null,
      created_at: nowIso,
      updated_at: nowIso,
    };

    hasLoadedOnceRef.current = true;
    setReplyBusy(true);
    setReplyBody('');
    setComments((prev) => [...prev, optimisticReply]);
    setTotalCount((n) => n + 1);

    try {
      const created = await createPostComment({
        userId: user.id,
        targetType,
        targetId,
        body: check.value,
        authorDisplayName: displayName,
        parentCommentId,
      });

      confirmedLocalIdsRef.current.add(created.id);
      const enriched: PostComment = {
        ...created,
        author_display_name: created.author_display_name || displayName,
        author_avatar_url: created.author_avatar_url || currentAvatarUrl,
      };

      setComments((prev) => {
        const withoutTemp = prev.filter((c) => c.id !== tempId);
        if (withoutTemp.some((c) => c.id === enriched.id)) {
          return withoutTemp.map((c) => (c.id === enriched.id ? enriched : c));
        }
        return [...withoutTemp, enriched];
      });
      setTotalCount((n) => Math.max(n, 1));
      setReplyingToId(null);
      showSuccessFeedback('Réponse publiée.');
    } catch (err) {
      setComments((prev) => prev.filter((c) => c.id !== tempId));
      setTotalCount((n) => Math.max(0, n - 1));
      setReplyBody(draftReply);
      setErrorMsg(err instanceof Error ? err.message : 'Réponse impossible.');
    } finally {
      setReplyBusy(false);
    }
  };

  const handleSaveEdit = async (commentId: string) => {
    setErrorMsg(null);
    const check = validateCommentBody(editBody);
    if (!check.valid) {
      setErrorMsg(check.error ?? 'Commentaire invalide.');
      return;
    }

    setEditBusy(true);
    try {
      const updated = await updatePostComment(commentId, check.value);
      setComments((prev) =>
        prev.map((c) =>
          c.id === commentId
            ? {
                ...updated,
                author_display_name: updated.author_display_name || c.author_display_name,
                author_avatar_url: updated.author_avatar_url || c.author_avatar_url,
              }
            : c
        )
      );
      setEditingId(null);
      setEditBody('');
      showSuccessFeedback('Commentaire mis à jour.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Modification impossible.');
    } finally {
      setEditBusy(false);
    }
  };

  const handleDelete = async (commentId: string) => {
    setErrorMsg(null);
    setDeletingId(commentId);
    try {
      await deletePostComment(commentId);
      confirmedLocalIdsRef.current.delete(commentId);
      setConfirmDeleteId(null);
      setOpenMenuId(null);
      const removedIds = new Set<string>([commentId]);
      setComments((prev) => {
        for (const c of prev) {
          if (c.parent_comment_id === commentId) {
            removedIds.add(c.id);
            confirmedLocalIdsRef.current.delete(c.id);
          }
        }
        return prev.filter((c) => !removedIds.has(c.id));
      });
      setTotalCount((n) => Math.max(0, n - removedIds.size));
      showSuccessFeedback('Commentaire supprimé.');
      void loadComments(0, false, true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Suppression impossible.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleModeratorHide = async (commentId: string) => {
    setErrorMsg(null);
    try {
      await moderateCommentStatus(commentId, 'hidden', 'Masqué par la modération');
      confirmedLocalIdsRef.current.delete(commentId);
      setOpenMenuId(null);
      setComments((prev) => prev.filter((c) => c.id !== commentId));
      setTotalCount((n) => Math.max(0, n - 1));
      showSuccessFeedback('Commentaire masqué de l’affichage public.');
      void loadComments(0, false, true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Action impossible.');
    }
  };

  const surfaceCls = isDark
    ? 'bg-[#111411]/75 border-[#2C3F33] text-[#F8F6F0]'
    : 'bg-[#F8F6F0] border-[#DFDAD0] text-[#111411]';

  const inputCls = isDark
    ? 'w-full px-3.5 py-2.5 text-xs rounded-xl bg-[#161B16] border border-[#2C3F33] text-[#F8F6F0] placeholder:text-[#A8A093] focus:outline-none focus:border-[#A68438] transition-colors'
    : 'w-full px-3.5 py-2.5 text-xs rounded-xl bg-[#FFFFFF] border border-[#DFDAD0] text-[#111411] placeholder:text-[#78655A] focus:outline-none focus:border-[#1B4332] transition-colors';

  const renderCommentCard = (c: PostComment, isReply = false) => {
    const isPending = isOptimisticId(c.id);
    const isOwner = Boolean(user && c.user_id === user.id);
    const isEditing = editingId === c.id;
    const isConfirmingDelete = confirmDeleteId === c.id;
    const hasActions = !isPending && (isOwner || isModerator);

    return (
      <div
        key={c.id}
        className={`rounded-xl border p-3.5 space-y-2.5 transition-opacity ${surfaceCls} ${
          isReply ? 'ml-6 sm:ml-10 border-l-2 border-l-[#A68438]/70' : ''
        } ${isPending ? 'opacity-80' : ''}`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <MemberAvatar
              src={c.author_avatar_url}
              name={c.author_display_name}
              size="sm"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <p className="text-xs font-semibold truncate">
                  {c.author_display_name}
                </p>
                {isPending && (
                  <span className="inline-flex items-center gap-1 text-[10px] text-[#A68438]">
                    <Loader2 className="w-2.5 h-2.5 animate-spin" />
                    Envoi…
                  </span>
                )}
              </div>
              <p
                className={`text-[11px] tabular-nums ${
                  isDark ? 'text-[#A8A093]' : 'text-[#78655A]'
                }`}
              >
                {formatGabonDateTime(c.created_at)}
                {c.is_edited ? ' · Modifié' : ''}
              </p>
            </div>
          </div>

          {hasActions && !isEditing && (
            <div className="relative shrink-0">
              <button
                type="button"
                aria-label="Actions du commentaire"
                onClick={() =>
                  setOpenMenuId((prev) => (prev === c.id ? null : c.id))
                }
                className={`p-1.5 rounded-md cursor-pointer transition-colors ${
                  isDark ? 'hover:bg-[#1B4332]/40' : 'hover:bg-[#EFECE4]'
                }`}
              >
                <MoreVertical className="w-3.5 h-3.5" />
              </button>

              {openMenuId === c.id && (
                <div
                  className={`absolute right-0 top-full mt-1 w-40 rounded-lg border shadow-lg py-1 z-20 text-xs ${
                    isDark
                      ? 'bg-[#161B16] border-[#2C3F33] text-[#F8F6F0]'
                      : 'bg-[#FFFFFF] border-[#DFDAD0] text-[#111411]'
                  }`}
                >
                  {isOwner && (
                    <button
                      type="button"
                      onClick={() => {
                        setOpenMenuId(null);
                        setEditingId(c.id);
                        setEditBody(c.body);
                      }}
                      className="w-full px-3 py-1.5 flex items-center gap-2 text-left hover:bg-[#1B4332]/15 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5 text-[#A68438]" />
                      Modifier
                    </button>
                  )}
                  {isModerator && !isOwner && (
                    <button
                      type="button"
                      onClick={() => void handleModeratorHide(c.id)}
                      className="w-full px-3 py-1.5 flex items-center gap-2 text-left hover:bg-[#1B4332]/15 cursor-pointer"
                    >
                      <EyeOff className="w-3.5 h-3.5 text-[#A68438]" />
                      Masquer
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setOpenMenuId(null);
                      setConfirmDeleteId(c.id);
                    }}
                    className="w-full px-3 py-1.5 flex items-center gap-2 text-left text-[#B42318] dark:text-[#FCA5A5] hover:bg-[#B42318]/10 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Supprimer
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {isEditing ? (
          <div className="space-y-2">
            <textarea
              value={editBody}
              onChange={(e) => setEditBody(e.target.value)}
              maxLength={COMMENT_MAX_LENGTH}
              rows={3}
              className={inputCls}
            />
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setEditBody('');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded border border-[#DFDAD0] dark:border-[#2C3F33] cursor-pointer"
              >
                <X className="w-3 h-3" /> Annuler
              </button>
              <button
                type="button"
                disabled={editBusy}
                onClick={() => void handleSaveEdit(c.id)}
                className="inline-flex items-center gap-1 px-3 py-1 text-[11px] font-medium rounded bg-[#1B4332] text-[#F8F6F0] cursor-pointer disabled:opacity-60"
              >
                {editBusy ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Check className="w-3 h-3" />
                )}
                Enregistrer
              </button>
            </div>
          </div>
        ) : (
          <p
            className={`text-xs sm:text-[13px] leading-relaxed whitespace-pre-line break-words ${
              isDark ? 'text-[#F2EFE7]' : 'text-[#2E241D]'
            }`}
          >
            {c.body}
          </p>
        )}

        {isConfirmingDelete && (
          <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-[#FDECE9] dark:bg-[#421B17] border border-[#D98278] text-[11px] text-[#7A271A] dark:text-[#FCA5A5]">
            <span>Supprimer définitivement ce commentaire ?</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={deletingId === c.id}
                onClick={() => setConfirmDeleteId(null)}
                className="px-2 py-1 rounded border border-current cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={deletingId === c.id}
                onClick={() => void handleDelete(c.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#B42318] text-white cursor-pointer disabled:opacity-60"
              >
                {deletingId === c.id && <Loader2 className="w-3 h-3 animate-spin" />}
                Supprimer
              </button>
            </div>
          </div>
        )}

        {!isReply && !isEditing && !isPending && (
          <div className="pt-0.5 flex flex-wrap items-center gap-3">
            {user ? (
              <button
                type="button"
                onClick={() => {
                  setReplyingToId((prev) => (prev === c.id ? null : c.id));
                  setReplyBody('');
                }}
                className={`inline-flex items-center gap-1 text-[11px] font-medium cursor-pointer transition-colors ${
                  isDark
                    ? 'text-[#A68438] hover:text-[#F8F6F0]'
                    : 'text-[#1B4332] hover:text-[#A68438]'
                }`}
              >
                <Reply className="w-3.5 h-3.5" />
                Répondre
              </button>
            ) : (
              <Link
                to="/connexion"
                className={`inline-flex items-center gap-1 text-[11px] ${
                  isDark ? 'text-[#A8A093] hover:text-[#A68438]' : 'text-[#78655A] hover:text-[#1B4332]'
                }`}
              >
                <Reply className="w-3 h-3" />
                Connectez-vous pour répondre
              </Link>
            )}
            {isModerator && (
              <span className="inline-flex items-center gap-1 text-[10px] text-[#A68438]">
                <ShieldCheck className="w-3 h-3" /> Modération active
              </span>
            )}
          </div>
        )}

        <AnimatePresence>
          {replyingToId === c.id && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="overflow-hidden pt-2"
            >
              <div className="space-y-2">
                <textarea
                  value={replyBody}
                  onChange={(e) => setReplyBody(e.target.value)}
                  maxLength={COMMENT_MAX_LENGTH}
                  rows={2}
                  placeholder={`Répondre à ${c.author_display_name}…`}
                  className={inputCls}
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setReplyingToId(null);
                      setReplyBody('');
                    }}
                    className="px-2.5 py-1 text-[11px] rounded border border-[#DFDAD0] dark:border-[#2C3F33] cursor-pointer"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    disabled={replyBusy || replyBody.trim().length < 2}
                    onClick={() => void handleSubmitReply(c.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-medium rounded bg-[#1B4332] text-[#F8F6F0] hover:bg-[#143326] cursor-pointer disabled:opacity-60"
                  >
                    {replyBusy ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Send className="w-3 h-3" />
                    )}
                    {replyBusy ? 'Envoi…' : 'Publier'}
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  };

  if (!isValidCommunityUuid(targetId)) return null;

  const displayedTotal = Math.max(totalCount, comments.length);

  return (
    <div
      ref={sectionRef}
      className={`space-y-4 pt-5 border-t ${
        isDark ? 'border-[#2C3F33] text-[#F8F6F0]' : 'border-[#EFECE4] text-[#111411]'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <h4 className="inline-flex items-center gap-2 text-sm font-serif font-semibold">
          <MessageCircle className="w-4 h-4 text-[#A68438]" />
          <span className="tabular-nums">
            Commentaires ({displayedTotal})
          </span>
        </h4>
        {refreshing && !loading && (
          <span
            className={`inline-flex items-center gap-1.5 text-[10px] ${
              isDark ? 'text-[#A8A093]' : 'text-[#78655A]'
            }`}
          >
            <Loader2 className="w-3 h-3 animate-spin" />
            Actualisation…
          </span>
        )}
      </div>

      {migrationPending ? (
        <p className="text-xs text-[#78655A] dark:text-[#C9C2B2]">
          Les commentaires seront actifs dès l’application de la migration SQL
          communautaire dans Supabase.
        </p>
      ) : (
        <>
          {user ? (
            <form onSubmit={(e) => void handleSubmitRoot(e)} className="space-y-2.5">
              <div className="flex items-start gap-2.5">
                <MemberAvatar
                  src={currentAvatarUrl}
                  name={displayName}
                  size="sm"
                />
                <div className="flex-1 space-y-1.5 min-w-0">
                  <textarea
                    value={newBody}
                    onChange={(e) => setNewBody(e.target.value)}
                    maxLength={COMMENT_MAX_LENGTH}
                    rows={2}
                    placeholder="Partagez un message respectueux avec la communauté…"
                    className={inputCls}
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`text-[10px] tabular-nums ${
                        isDark ? 'text-[#A8A093]' : 'text-[#78655A]'
                      }`}
                    >
                      {newBody.length}/{COMMENT_MAX_LENGTH} caractères · Publié sous{' '}
                      <strong>{displayName}</strong>
                    </span>
                    <button
                      type="submit"
                      disabled={submitting || newBody.trim().length < 2}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-lg bg-[#1B4332] text-[#F8F6F0] hover:bg-[#143326] transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {submitting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      {submitting ? 'Publication…' : 'Publier'}
                    </button>
                  </div>
                </div>
              </div>
            </form>
          ) : (
            <div
              className={`rounded-xl border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs ${surfaceCls}`}
            >
              <span>
                Connectez-vous pour publier un commentaire ou répondre aux membres.
              </span>
              <Link
                to="/connexion"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1B4332] text-[#F8F6F0] font-medium hover:bg-[#143326] transition-colors"
              >
                <LogIn className="w-3.5 h-3.5" />
                Se connecter
              </Link>
            </div>
          )}

          {errorMsg && (
            <div className="flex items-start gap-2 text-xs text-[#8B261D] dark:text-[#FCA5A5] bg-[#FDECE9] dark:bg-[#421B17] border border-[#D98278] rounded-lg px-3 py-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}
          {feedback && (
            <div className="flex items-center gap-2 text-xs text-[#1B4332] dark:text-[#6EE7B7] bg-[#E8F3EC] dark:bg-[#143326] border border-[#95C5A7] rounded-lg px-3 py-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{feedback}</span>
            </div>
          )}

          {loading ? (
            <div className="space-y-2.5 py-1" aria-live="polite">
              <p className={`text-xs ${isDark ? 'text-[#A8A093]' : 'text-[#78655A]'}`}>
                Chargement des commentaires…
              </p>
              {[0, 1].map((idx) => (
                <div
                  key={idx}
                  className={`rounded-xl border p-3.5 animate-pulse space-y-2 ${surfaceCls}`}
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-full bg-[#A68438]/20" />
                    <div className="space-y-1.5 flex-1">
                      <div className="h-2.5 w-28 rounded bg-[#A68438]/20" />
                      <div className="h-2 w-20 rounded bg-[#A68438]/15" />
                    </div>
                  </div>
                  <div className="h-2.5 w-4/5 rounded bg-[#A68438]/15" />
                </div>
              ))}
            </div>
          ) : fetchError && threads.length === 0 ? (
            <div
              className={`rounded-xl border p-4 flex flex-wrap items-center justify-between gap-3 text-xs ${
                isDark
                  ? 'bg-[#421B17]/60 border-[#D98278]/60 text-[#FCA5A5]'
                  : 'bg-[#FDECE9] border-[#D98278] text-[#7A271A]'
              }`}
            >
              <div className="flex items-start gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{fetchError}</span>
              </div>
              <button
                type="button"
                onClick={() => void loadComments(0, false, false)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-current font-medium cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Réessayer
              </button>
            </div>
          ) : threads.length === 0 && displayedTotal === 0 ? (
            <p
              className={`text-xs py-3 text-center rounded-xl border border-dashed ${
                isDark
                  ? 'text-[#A8A093] border-[#2C3F33]'
                  : 'text-[#78655A] border-[#DFDAD0]'
              }`}
            >
              Aucun commentaire pour le moment. Soyez le premier à réagir.
            </p>
          ) : (
            <div className="space-y-2.5">
              {threads.map(({ root, replies }) => (
                <div key={root.id} className="space-y-2">
                  {renderCommentCard(root, false)}
                  {replies.map((reply) => renderCommentCard(reply, true))}
                </div>
              ))}
            </div>
          )}

          {comments.length < displayedTotal && !loading && (
            <div className="pt-1 flex justify-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void loadComments(comments.length, true, false)}
                className={`inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium rounded-lg border cursor-pointer disabled:opacity-60 ${
                  isDark
                    ? 'border-[#2C3F33] text-[#F8F6F0] hover:bg-[#1B4332]/40'
                    : 'border-[#DFDAD0] text-[#111411] hover:bg-[#EFECE4]'
                }`}
              >
                {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {loadingMore ? 'Chargement…' : 'Voir plus de commentaires'}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
