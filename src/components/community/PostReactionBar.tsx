import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Heart, LogIn, MessageCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../contexts/AuthContext';
import {
  isValidCommunityUuid,
  togglePostLike,
} from '../../services/communityService';
import type { CommunityTargetType, PostEngagementCounts } from '../../types/domain';

interface PostReactionBarProps {
  targetType: CommunityTargetType;
  targetId: string;
  counts?: PostEngagementCounts;
  onCountsChange?: (next: PostEngagementCounts) => void;
  onCommentClick?: () => void;
  variant?: 'light' | 'dark';
  compact?: boolean;
}

export const PostReactionBar: React.FC<PostReactionBarProps> = ({
  targetType,
  targetId,
  counts,
  onCountsChange,
  onCommentClick,
  variant = 'light',
  compact = false,
}) => {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [pulseKey, setPulseKey] = useState(0);
  const [showAuthHint, setShowAuthHint] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const canInteract = isValidCommunityUuid(targetId);
  const likeCount = counts?.like_count ?? 0;
  const commentCount = counts?.comment_count ?? 0;
  const liked = Boolean(counts?.liked_by_me);

  if (!canInteract) return null;

  const isDark = variant === 'dark';

  const handleLikeClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setErrorMsg(null);

    if (!user) {
      setShowAuthHint((prev) => !prev);
      return;
    }

    if (busy) return;
    setBusy(true);
    setPulseKey((k) => k + 1);

    const optimistic: PostEngagementCounts = {
      target_id: targetId,
      like_count: Math.max(0, likeCount + (liked ? -1 : 1)),
      comment_count: commentCount,
      liked_by_me: !liked,
    };
    onCountsChange?.(optimistic);

    try {
      const serverResult = await togglePostLike(targetType, targetId);
      onCountsChange?.({
        target_id: targetId,
        like_count: serverResult.like_count,
        comment_count: commentCount,
        liked_by_me: serverResult.liked,
      });
    } catch (err) {
      onCountsChange?.({
        target_id: targetId,
        like_count: likeCount,
        comment_count: commentCount,
        liked_by_me: liked,
      });
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Impossible de mettre à jour votre réaction.'
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCommentBtn = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (onCommentClick) {
      onCommentClick();
      return;
    }
    if (!user) {
      setShowAuthHint((prev) => !prev);
    }
  };

  const btnBase = compact
    ? 'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer'
    : 'inline-flex items-center gap-2 px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer';

  const inactiveClasses = isDark
    ? 'text-[#F8F6F0]/80 hover:text-[#F8F6F0] hover:bg-[#1B4332]/40 border border-[#2C3F33]'
    : 'text-[#5C4033] hover:text-[#111411] hover:bg-[#EFECE4] border border-[#DFDAD0]';

  const likedClasses = isDark
    ? 'text-[#F8F6F0] bg-[#7A271A]/35 border border-[#C24136]/70'
    : 'text-[#7A271A] bg-[#FDECE9] border border-[#D98278]';

  return (
    <div className="space-y-2" onClick={(e) => e.stopPropagation()}>
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleLikeClick}
          disabled={busy}
          aria-pressed={liked}
          aria-label={liked ? 'Retirer mon J’aime' : 'Aimer cette publication'}
          className={`${btnBase} ${liked ? likedClasses : inactiveClasses} disabled:opacity-60`}
        >
          <motion.span
            key={pulseKey}
            initial={pulseKey > 0 ? { scale: 0.72 } : false}
            animate={{ scale: 1 }}
            transition={{ type: 'spring', stiffness: 460, damping: 18 }}
            className="inline-flex items-center"
          >
            <Heart
              className={`${compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} transition-colors ${
                liked ? 'fill-[#B42318] text-[#B42318]' : ''
              }`}
            />
          </motion.span>
          <span className="tabular-nums">{likeCount}</span>
          {!compact && <span>{liked ? 'Aimé' : 'J’aime'}</span>}
        </button>

        {onCommentClick && (
          <button
            type="button"
            onClick={handleCommentBtn}
            aria-label="Afficher les commentaires"
            className={`${btnBase} ${inactiveClasses}`}
          >
            <MessageCircle
              className={`${compact ? 'w-3.5 h-3.5' : 'w-4 h-4'} text-[#A68438]`}
            />
            <span className="tabular-nums">{commentCount}</span>
            {!compact && (
              <span>
                {commentCount <= 1 ? 'Commentaire' : 'Commentaires'}
              </span>
            )}
          </button>
        )}
      </div>

      {showAuthHint && !user && (
        <div
          className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg text-[11px] border ${
            isDark
              ? 'bg-[#111411] border-[#A68438]/40 text-[#F8F6F0]/90'
              : 'bg-[#F8F6F0] border-[#A68438]/45 text-[#5C4033]'
          }`}
        >
          <span>Connectez-vous pour aimer cette publication.</span>
          <Link
            to="/connexion"
            className="inline-flex items-center gap-1 font-semibold text-[#1B4332] dark:text-[#A68438] hover:underline whitespace-nowrap"
          >
            <LogIn className="w-3 h-3" />
            Se connecter
          </Link>
        </div>
      )}

      {errorMsg && (
        <p className="text-[11px] text-[#8B261D] dark:text-[#FCA5A5]">
          {errorMsg}
        </p>
      )}
    </div>
  );
};
