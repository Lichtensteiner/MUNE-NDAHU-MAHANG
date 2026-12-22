import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Check,
  EyeOff,
  LogIn,
  MessageCircle,
  MoreVertical,
  Pencil,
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
  const [loadingMore, setLoadingMore] = useState(false);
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

  const loadComments = useCallback(
    async (offset = 0, append = false) => {
      if (!isValidCommunityUuid(targetId)) {
        setLoading(false);
        return;
      }
      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }

      const res = await fetchCommentsForTarget(targetType, targetId, {
        limit: PAGE_SIZE,
        offset,
      });

      setMigrationPending(res.migrationPending);
      setTotalCount(res.totalCount);
      onTotalCountChange?.(res.totalCount);

      setComments((prev) => {
        if (!append) return res.items;
        const map = new Map(prev.map((c) => [c.id, c]));
        for (const item of res.items) {
          map.set(item.id, item);
        }
        return Array.from(map.values()).sort(
          (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)
        );
      });

      setLoading(false);
      setLoadingMore(false);
    },
    [onTotalCountChange, targetId, targetType]
  );

  useEffect(() => {
    void loadComments(0, false);
  }, [loadComments]);

  // Synchronisation en temps réel sur la publication courante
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
          void loadComments(0, false);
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
    if (!user) return;
    setErrorMsg(null);
    setFeedback(null);

    const check = validateCommentBody(newBody);
    if (!check.valid) {
      setErrorMsg(check.error ?? 'Commentaire invalide.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await createPostComment({
        userId: user.id,
        targetType,
        targetId,
        body: check.value,
        authorDisplayName: displayName,
      });
      setComments((prev) =>
        prev.some((c) => c.id === created.id) ? prev : [created, ...prev]
      );
      setTotalCount((n) => {
        const next = n + 1;
        onTotalCountChange?.(next);
        return next;
      });
      setNewBody('');
      setFeedback('Commentaire publié.');
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Publication impossible.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitReply = async (parentCommentId: string) => {
    if (!user) return;
    setErrorMsg(null);
    setFeedback(null);

    const check = validateCommentBody(replyBody);
    if (!check.valid) {
      setErrorMsg(check.error ?? 'Réponse invalide.');
      return;
    }

    setReplyBusy(true);
    try {
      const created = await createPostComment({
        userId: user.id,
        targetType,
        targetId,
        body: check.value,
        authorDisplayName: displayName,
        parentCommentId,
      });
      setComments((prev) =>
        prev.some((c) => c.id === created.id) ? prev : [...prev, created]
      );
      setTotalCount((n) => {
        const next = n + 1;
        onTotalCountChange?.(next);
        return next;
      });
      setReplyBody('');
      setReplyingToId(null);
      setFeedback('Réponse publiée.');
    } catch (err) {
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
        prev.map((c) => (c.id === commentId ? updated : c))
      );
      setEditingId(null);
      setEditBody('');
      setFeedback('Commentaire mis à jour.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Modification impossible.');
    } finally {
      setEditBusy(false);
    }
  };

  const handleDelete = async (commentId: string) => {
    setErrorMsg(null);
    try {
      await deletePostComment(commentId);
      setConfirmDeleteId(null);
      setOpenMenuId(null);
      void loadComments(0, false);
      setFeedback('Commentaire supprimé.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Suppression impossible.');
    }
  };

  const handleModeratorHide = async (commentId: string) => {
    setErrorMsg(null);
    try {
      await moderateCommentStatus(commentId, 'hidden', 'Masqué par la modération');
      setOpenMenuId(null);
      void loadComments(0, false);
      setFeedback('Commentaire masqué de l’affichage public.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Action impossible.');
    }
  };

  const surfaceCls = isDark
    ? 'bg-[#111411]/70 border-[#2C3F33] text-[#F8F6F0]'
    : 'bg-[#F8F6F0] border-[#DFDAD0] text-[#111411]';

  const inputCls = isDark
    ? 'w-full px-3 py-2 text-xs rounded-lg bg-[#161B16] border border-[#2C3F33] text-[#F8F6F0] placeholder:text-[#A8A093] focus:outline-none focus:border-[#A68438]'
    : 'w-full px-3 py-2 text-xs rounded-lg bg-[#FFFFFF] border border-[#DFDAD0] text-[#111411] placeholder:text-[#78655A] focus:outline-none focus:border-[#1B4332]';

  const renderCommentCard = (c: PostComment, isReply = false) => {
    const isOwner = Boolean(user && c.user_id === user.id);
    const isEditing = editingId === c.id;
    const isConfirmingDelete = confirmDeleteId === c.id;
    const hasActions = isOwner || isModerator;

    return (
      <div
        key={c.id}
        className={`rounded-lg border p-3.5 space-y-2 ${surfaceCls} ${
          isReply ? 'ml-6 sm:ml-10 border-l-2 border-l-[#A68438]/70' : ''
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <MemberAvatar
              src={c.author_avatar_url}
              name={c.author_display_name}
              size="sm"
            />
            <div className="min-w-0">
              <p className="text-xs font-semibold truncate">
                {c.author_display_name}
              </p>
              <p
                className={`text-[10px] tabular-nums ${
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
                className={`p-1 rounded-md cursor-pointer ${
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
                <Check className="w-3 h-3" /> Enregistrer
              </button>
            </div>
          </div>
        ) : (
          <p
            className={`text-xs leading-relaxed whitespace-pre-line break-words ${
              isDark ? 'text-[#F2EFE7]' : 'text-[#3A2E25]'
            }`}
          >
            {c.body}
          </p>
        )}

        {isConfirmingDelete && (
          <div className="flex flex-wrap items-center justify-between gap-2 p-2 rounded-md bg-[#FDECE9] dark:bg-[#421B17] border border-[#D98278] text-[11px] text-[#7A271A] dark:text-[#FCA5A5]">
            <span>Supprimer définitivement ce commentaire ?</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="px-2 py-0.5 rounded border border-current cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => void handleDelete(c.id)}
                className="px-2 py-0.5 rounded bg-[#B42318] text-white cursor-pointer"
              >
                Supprimer
              </button>
            </div>
          </div>
        )}

        {!isReply && !isEditing && (
          <div className="pt-0.5 flex items-center gap-3">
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
                    disabled={replyBusy}
                    onClick={() => void handleSubmitReply(c.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-medium rounded bg-[#1B4332] text-[#F8F6F0] hover:bg-[#143326] cursor-pointer disabled:opacity-60"
                  >
                    <Send className="w-3 h-3" />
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

  return (
    <div
      className={`space-y-4 pt-5 border-t ${
        isDark ? 'border-[#2C3F33] text-[#F8F6F0]' : 'border-[#EFECE4] text-[#111411]'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <h4 className="inline-flex items-center gap-2 text-sm font-serif font-semibold">
          <MessageCircle className="w-4 h-4 text-[#A68438]" />
          <span>
            Commentaires ({totalCount})
          </span>
        </h4>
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
                  src={
                    profile?.avatar_url ||
                    (user.user_metadata?.avatar_url as string | undefined) ||
                    null
                  }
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
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-[#1B4332] text-[#F8F6F0] hover:bg-[#143326] transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {submitting ? 'Publication…' : 'Publier'}
                    </button>
                  </div>
                </div>
              </div>
            </form>
          ) : (
            <div
              className={`rounded-lg border px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs ${surfaceCls}`}
            >
              <span>
                Connectez-vous pour publier un commentaire ou répondre aux membres.
              </span>
              <Link
                to="/connexion"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#1B4332] text-[#F8F6F0] font-medium hover:bg-[#143326] transition-colors"
              >
                <LogIn className="w-3.5 h-3.5" />
                Se connecter
              </Link>
            </div>
          )}

          {errorMsg && (
            <p className="text-xs text-[#8B261D] dark:text-[#FCA5A5] bg-[#FDECE9] dark:bg-[#421B17] border border-[#D98278] rounded-md px-3 py-2">
              {errorMsg}
            </p>
          )}
          {feedback && (
            <p className="text-xs text-[#1B4332] dark:text-[#6EE7B7] bg-[#E8F3EC] dark:bg-[#143326] border border-[#95C5A7] rounded-md px-3 py-2">
              {feedback}
            </p>
          )}

          {loading ? (
            <p className="text-xs text-[#78655A] py-2">Chargement des commentaires…</p>
          ) : threads.length === 0 ? (
            <p
              className={`text-xs py-2 ${
                isDark ? 'text-[#A8A093]' : 'text-[#78655A]'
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

          {comments.length < totalCount && (
            <div className="pt-1 flex justify-center">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void loadComments(comments.length, true)}
                className={`px-4 py-1.5 text-xs font-medium rounded-md border cursor-pointer disabled:opacity-60 ${
                  isDark
                    ? 'border-[#2C3F33] text-[#F8F6F0] hover:bg-[#1B4332]/40'
                    : 'border-[#DFDAD0] text-[#111411] hover:bg-[#EFECE4]'
                }`}
              >
                {loadingMore ? 'Chargement…' : 'Voir plus de commentaires'}
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
};
