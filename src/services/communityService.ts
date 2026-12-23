import { supabase } from './supabaseClient';
import type {
  AdminCommunityStats,
  CommentStatus,
  CommunityReview,
  CommunityReviewSummary,
  CommunityTargetType,
  CommunityUserNotification,
  PostComment,
  PostEngagementCounts,
  ReviewContextKey,
  ReviewStatus,
} from '../types/domain';

export const COMMENT_MIN_LENGTH = 2;
export const COMMENT_MAX_LENGTH = 2000;
export const REVIEW_MIN_LENGTH = 10;
export const REVIEW_MAX_LENGTH = 1500;

export const REVIEW_CONTEXT_LABELS: Record<ReviewContextKey, string> = {
  general_experience: 'Expérience générale',
  temple_visit: 'Visite et accueil au temple',
  guidance_experience: 'Accompagnement',
};

export const REVIEW_STATUS_LABELS: Record<ReviewStatus, string> = {
  pending: 'En attente de validation',
  approved: 'Publié',
  rejected: 'Refusé',
  hidden: 'Masqué',
};

export const COMMENT_STATUS_LABELS: Record<CommentStatus, string> = {
  visible: 'Visible',
  hidden: 'Masqué',
  deleted: 'Supprimé',
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isValidCommunityUuid(id: string | null | undefined): id is string {
  return typeof id === 'string' && UUID_REGEX.test(id.trim());
}

export function isCommunityMigrationMissing(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code) : '';
  const msg =
    'message' in error
      ? String((error as { message?: unknown }).message).toLowerCase()
      : '';
  return (
    code === 'PGRST205' ||
    code === 'PGRST202' ||
    code === '42P01' ||
    code === '42883' ||
    msg.includes('could not find the table') ||
    msg.includes('could not find the function') ||
    msg.includes('does not exist')
  );
}

/** Nettoie un texte utilisateur pour affichage brut sécurisé sans balises HTML. */
export function sanitizeCommunityText(
  raw: string | null | undefined,
  maxLength = COMMENT_MAX_LENGTH
): string {
  if (!raw) return '';
  return raw
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/<[^>]*>/g, '')
    .trim()
    .slice(0, maxLength);
}

/** Garantit qu'aucune adresse e-mail privée n'est exposée publiquement. */
export function sanitizePublicDisplayName(
  raw: string | null | undefined,
  fallback = 'Membre de la communauté'
): string {
  const cleaned = sanitizeCommunityText(raw, 80).replace(/\s+/g, ' ').trim();
  if (!cleaned || cleaned.includes('@')) return fallback;
  return cleaned;
}

export function validateCommentBody(raw: string): {
  valid: boolean;
  value: string;
  error?: string;
} {
  const value = sanitizeCommunityText(raw, COMMENT_MAX_LENGTH);
  if (value.length < COMMENT_MIN_LENGTH) {
    return {
      valid: false,
      value,
      error: `Votre commentaire doit contenir au moins ${COMMENT_MIN_LENGTH} caractères.`,
    };
  }
  if (value.length > COMMENT_MAX_LENGTH) {
    return {
      valid: false,
      value,
      error: `Votre commentaire ne peut pas dépasser ${COMMENT_MAX_LENGTH} caractères.`,
    };
  }
  return { valid: true, value };
}

export function validateReviewInput(params: {
  rating: number;
  comment: string;
  contextKey: ReviewContextKey;
  displayName?: string | null;
}): {
  valid: boolean;
  rating: number;
  comment: string;
  contextKey: ReviewContextKey;
  displayName: string;
  error?: string;
} {
  const rating = Math.round(Number(params.rating));
  const comment = sanitizeCommunityText(params.comment, REVIEW_MAX_LENGTH);
  const allowedContexts: ReviewContextKey[] = [
    'general_experience',
    'temple_visit',
    'guidance_experience',
  ];
  const contextKey = allowedContexts.includes(params.contextKey)
    ? params.contextKey
    : 'general_experience';
  const displayName = sanitizePublicDisplayName(params.displayName);

  if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
    return {
      valid: false,
      rating: 0,
      comment,
      contextKey,
      displayName,
      error: 'Veuillez sélectionner une note entre 1 et 5 étoiles.',
    };
  }
  if (comment.length < REVIEW_MIN_LENGTH) {
    return {
      valid: false,
      rating,
      comment,
      contextKey,
      displayName,
      error: `Votre avis doit contenir au moins ${REVIEW_MIN_LENGTH} caractères.`,
    };
  }
  if (params.displayName && params.displayName.includes('@')) {
    return {
      valid: false,
      rating,
      comment,
      contextKey,
      displayName,
      error: 'Veuillez utiliser un nom ou pseudonyme (sans adresse e-mail).',
    };
  }
  return { valid: true, rating, comment, contextKey, displayName };
}

export interface CommentThread {
  root: PostComment;
  replies: PostComment[];
}

/** Regroupe des commentaires plats en fils (commentaire racine + réponses ordonnées). */
export function groupCommentsIntoThreads(comments: PostComment[]): CommentThread[] {
  const roots: PostComment[] = [];
  const repliesByParent = new Map<string, PostComment[]>();
  const knownIds = new Set(comments.map((c) => c.id));

  for (const c of comments) {
    if (c.parent_comment_id && knownIds.has(c.parent_comment_id)) {
      const list = repliesByParent.get(c.parent_comment_id) ?? [];
      list.push(c);
      repliesByParent.set(c.parent_comment_id, list);
    } else {
      roots.push(c);
    }
  }

  return roots.map((root) => ({
    root,
    replies: (repliesByParent.get(root.id) ?? []).sort(
      (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at)
    ),
  }));
}

export function translateCommunityError(error: unknown): string {
  const raw =
    error && typeof error === 'object' && 'message' in error
      ? String((error as { message?: unknown }).message)
      : String(error ?? '');
  const lower = raw.toLowerCase();

  if (lower.includes('auth_required') || lower.includes('jwt') || lower.includes('not authenticated')) {
    return 'Veuillez vous connecter pour interagir avec la communauté.';
  }
  if (lower.includes('patienter')) {
    return 'Veuillez patienter quelques instants avant de publier un autre commentaire.';
  }
  if (lower.includes('déjà d’être publié') || lower.includes('deja')) {
    return 'Ce commentaire vient déjà d’être publié.';
  }
  if (lower.includes('publication_unavailable')) {
    return 'Cette publication n’est plus disponible pour les interactions.';
  }
  if (lower.includes('unique') || lower.includes('duplicate')) {
    return 'Une action identique existe déjà pour votre compte.';
  }
  if (lower.includes('row-level security') || lower.includes('permission denied') || lower.includes('forbidden')) {
    return 'Vous n’avez pas l’autorisation d’effectuer cette action.';
  }
  if (isCommunityMigrationMissing(error)) {
    return 'Le module communautaire nécessite l’exécution de la migration SQL dans Supabase.';
  }
  return raw || 'Une erreur est survenue. Veuillez réessayer.';
}

// -----------------------------------------------------------------------------
// 1. J'AIME (LIKES) & COMPTEURS FIABLES SERVEUR
// -----------------------------------------------------------------------------
export async function fetchPostEngagementCounts(
  targetType: CommunityTargetType,
  targetIds: string[]
): Promise<{
  map: Record<string, PostEngagementCounts>;
  migrationPending: boolean;
}> {
  const validIds = Array.from(new Set(targetIds.filter(isValidCommunityUuid)));
  if (!supabase || validIds.length === 0) {
    return { map: {}, migrationPending: false };
  }

  const { data, error } = await supabase.rpc('get_post_engagement_counts', {
    p_target_type: targetType,
    p_target_ids: validIds,
  });

  if (error) {
    return { map: {}, migrationPending: isCommunityMigrationMissing(error) };
  }

  const map: Record<string, PostEngagementCounts> = {};
  for (const row of (data ?? []) as Array<{
    target_id: string;
    like_count: number | string;
    comment_count: number | string;
    liked_by_me: boolean;
  }>) {
    map[row.target_id] = {
      target_id: row.target_id,
      like_count: Number(row.like_count ?? 0),
      comment_count: Number(row.comment_count ?? 0),
      liked_by_me: Boolean(row.liked_by_me),
    };
  }
  return { map, migrationPending: false };
}

export async function togglePostLike(
  targetType: CommunityTargetType,
  targetId: string
): Promise<{ liked: boolean; like_count: number }> {
  if (!supabase) throw new Error('Connexion Supabase non initialisée.');
  if (!isValidCommunityUuid(targetId)) {
    throw new Error('Cette publication ne peut pas encore recevoir de réaction.');
  }

  const { data, error } = await supabase.rpc('toggle_post_like', {
    p_target_type: targetType,
    p_target_id: targetId,
  });

  if (error) {
    throw new Error(translateCommunityError(error));
  }
  const payload = (data ?? {}) as { liked?: boolean; like_count?: number };
  return {
    liked: Boolean(payload.liked),
    like_count: Number(payload.like_count ?? 0),
  };
}

// -----------------------------------------------------------------------------
// 2. COMMENTAIRES & RÉPONSES
// -----------------------------------------------------------------------------
export async function fetchCommentsForTarget(
  targetType: CommunityTargetType,
  targetId: string,
  options?: { limit?: number; offset?: number }
): Promise<{
  items: PostComment[];
  totalCount: number;
  migrationPending: boolean;
  error: string | null;
}> {
  if (!supabase || !isValidCommunityUuid(targetId)) {
    return { items: [], totalCount: 0, migrationPending: false, error: null };
  }
  const limit = options?.limit ?? 30;
  const offset = options?.offset ?? 0;

  const { data, count, error } = await supabase
    .from('post_comments')
    .select(
      'id, user_id, target_type, target_id, parent_comment_id, author_display_name, author_avatar_url, body, status, is_edited, edited_at, moderated_by, moderated_at, moderation_note, created_at, updated_at',
      { count: 'exact' }
    )
    .eq('target_type', targetType)
    .eq('target_id', targetId)
    .eq('status', 'visible')
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) {
    const missing = isCommunityMigrationMissing(error);
    return {
      items: [],
      totalCount: 0,
      migrationPending: missing,
      error: missing ? null : translateCommunityError(error),
    };
  }

  return {
    items: (data ?? []) as PostComment[],
    totalCount: Number(count ?? (data?.length ?? 0)),
    migrationPending: false,
    error: null,
  };
}

export async function createPostComment(params: {
  userId: string;
  targetType: CommunityTargetType;
  targetId: string;
  body: string;
  authorDisplayName?: string | null;
  parentCommentId?: string | null;
}): Promise<PostComment> {
  if (!supabase) throw new Error('Connexion Supabase non initialisée.');
  if (!isValidCommunityUuid(params.targetId)) {
    throw new Error('Cette publication ne peut pas encore recevoir de commentaire.');
  }

  const check = validateCommentBody(params.body);
  if (!check.valid) throw new Error(check.error);

  const safeName = sanitizePublicDisplayName(params.authorDisplayName);

  const { data, error } = await supabase
    .from('post_comments')
    .insert({
      user_id: params.userId,
      target_type: params.targetType,
      target_id: params.targetId,
      media_item_id: params.targetType === 'media_item' ? params.targetId : null,
      site_content_id: params.targetType === 'site_content' ? params.targetId : null,
      parent_comment_id: params.parentCommentId ?? null,
      author_display_name: safeName,
      body: check.value,
      status: 'visible',
    })
    .select(
      'id, user_id, target_type, target_id, parent_comment_id, author_display_name, author_avatar_url, body, status, is_edited, edited_at, moderated_by, moderated_at, moderation_note, created_at, updated_at'
    )
    .single();

  if (error || !data) {
    throw new Error(translateCommunityError(error));
  }
  return data as PostComment;
}

export async function updatePostComment(
  commentId: string,
  body: string
): Promise<PostComment> {
  if (!supabase) throw new Error('Connexion Supabase non initialisée.');
  const check = validateCommentBody(body);
  if (!check.valid) throw new Error(check.error);

  const { data, error } = await supabase
    .from('post_comments')
    .update({ body: check.value })
    .eq('id', commentId)
    .select(
      'id, user_id, target_type, target_id, parent_comment_id, author_display_name, author_avatar_url, body, status, is_edited, edited_at, moderated_by, moderated_at, moderation_note, created_at, updated_at'
    )
    .single();

  if (error || !data) {
    throw new Error(translateCommunityError(error));
  }
  return data as PostComment;
}

export async function deletePostComment(commentId: string): Promise<void> {
  if (!supabase) throw new Error('Connexion Supabase non initialisée.');
  const { error } = await supabase
    .from('post_comments')
    .delete()
    .eq('id', commentId);

  if (error) {
    throw new Error(translateCommunityError(error));
  }
}

// -----------------------------------------------------------------------------
// 3. AVIS & ÉVALUATIONS (1-5 ÉTOILES, VALIDATION ADMIN OBLIGATOIRE)
// -----------------------------------------------------------------------------
const EMPTY_REVIEW_SUMMARY: CommunityReviewSummary = {
  approved_count: 0,
  average_rating: 0,
  distribution: { '5': 0, '4': 0, '3': 0, '2': 0, '1': 0 },
};

export async function fetchCommunityReviewSummary(
  contextKey?: ReviewContextKey | null
): Promise<{ summary: CommunityReviewSummary; migrationPending: boolean }> {
  if (!supabase) return { summary: EMPTY_REVIEW_SUMMARY, migrationPending: true };

  const { data, error } = await supabase.rpc('get_community_review_summary', {
    p_context_key: contextKey ?? null,
  });

  if (error) {
    return {
      summary: EMPTY_REVIEW_SUMMARY,
      migrationPending: isCommunityMigrationMissing(error),
    };
  }

  const raw = (data ?? {}) as Partial<CommunityReviewSummary>;
  const dist = (raw.distribution ?? {}) as Record<string, number>;
  return {
    summary: {
      approved_count: Number(raw.approved_count ?? 0),
      average_rating: Number(raw.average_rating ?? 0),
      distribution: {
        '5': Number(dist['5'] ?? 0),
        '4': Number(dist['4'] ?? 0),
        '3': Number(dist['3'] ?? 0),
        '2': Number(dist['2'] ?? 0),
        '1': Number(dist['1'] ?? 0),
      },
    },
    migrationPending: false,
  };
}

export async function fetchApprovedReviews(options?: {
  contextKey?: ReviewContextKey | null;
  limit?: number;
  offset?: number;
}): Promise<{ items: CommunityReview[]; totalCount: number; migrationPending: boolean }> {
  if (!supabase) return { items: [], totalCount: 0, migrationPending: true };

  const limit = options?.limit ?? 12;
  const offset = options?.offset ?? 0;

  let query = supabase
    .from('community_reviews')
    .select(
      'id, user_id, context_key, rating, comment, author_display_name, author_avatar_url, status, moderated_by, moderated_at, moderation_note, created_at, updated_at',
      { count: 'exact' }
    )
    .eq('status', 'approved')
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (options?.contextKey) {
    query = query.eq('context_key', options.contextKey);
  }

  const { data, count, error } = await query;
  if (error) {
    return {
      items: [],
      totalCount: 0,
      migrationPending: isCommunityMigrationMissing(error),
    };
  }

  return {
    items: (data ?? []) as CommunityReview[],
    totalCount: Number(count ?? 0),
    migrationPending: false,
  };
}

export async function fetchMyCommunityReviews(userId: string): Promise<CommunityReview[]> {
  if (!supabase || !userId) return [];
  const { data, error } = await supabase
    .from('community_reviews')
    .select(
      'id, user_id, context_key, rating, comment, author_display_name, author_avatar_url, status, moderated_by, moderated_at, moderation_note, created_at, updated_at'
    )
    .eq('user_id', userId)
    .order('updated_at', { ascending: false });

  if (error || !data) return [];
  return data as CommunityReview[];
}

export async function upsertCommunityReview(params: {
  existingReviewId?: string | null;
  userId: string;
  contextKey: ReviewContextKey;
  rating: number;
  comment: string;
  displayName?: string | null;
}): Promise<CommunityReview> {
  if (!supabase) throw new Error('Connexion Supabase non initialisée.');
  const check = validateReviewInput({
    rating: params.rating,
    comment: params.comment,
    contextKey: params.contextKey,
    displayName: params.displayName,
  });
  if (!check.valid) throw new Error(check.error);

  if (params.existingReviewId) {
    const { data, error } = await supabase
      .from('community_reviews')
      .update({
        rating: check.rating,
        comment: check.comment,
        author_display_name: check.displayName,
        status: 'pending',
      })
      .eq('id', params.existingReviewId)
      .select(
        'id, user_id, context_key, rating, comment, author_display_name, author_avatar_url, status, moderated_by, moderated_at, moderation_note, created_at, updated_at'
      )
      .single();

    if (error || !data) throw new Error(translateCommunityError(error));
    return data as CommunityReview;
  }

  const { data, error } = await supabase
    .from('community_reviews')
    .insert({
      user_id: params.userId,
      context_key: check.contextKey,
      rating: check.rating,
      comment: check.comment,
      author_display_name: check.displayName,
      status: 'pending',
    })
    .select(
      'id, user_id, context_key, rating, comment, author_display_name, author_avatar_url, status, moderated_by, moderated_at, moderation_note, created_at, updated_at'
    )
    .single();

  if (error || !data) throw new Error(translateCommunityError(error));
  return data as CommunityReview;
}

export async function deleteCommunityReview(reviewId: string): Promise<void> {
  if (!supabase) throw new Error('Connexion Supabase non initialisée.');
  const { error } = await supabase
    .from('community_reviews')
    .delete()
    .eq('id', reviewId);

  if (error) throw new Error(translateCommunityError(error));
}

// -----------------------------------------------------------------------------
// 4. ADMINISTRATION & MODÉRATION COMMUNAUTAIRE
// -----------------------------------------------------------------------------
export async function fetchAdminAllComments(): Promise<{
  items: PostComment[];
  migrationPending: boolean;
}> {
  if (!supabase) return { items: [], migrationPending: true };
  const { data, error } = await supabase
    .from('post_comments')
    .select(
      'id, user_id, target_type, target_id, parent_comment_id, author_display_name, author_avatar_url, body, status, is_edited, edited_at, moderated_by, moderated_at, moderation_note, created_at, updated_at'
    )
    .order('created_at', { ascending: false })
    .limit(250);

  if (error) {
    return { items: [], migrationPending: isCommunityMigrationMissing(error) };
  }
  return { items: (data ?? []) as PostComment[], migrationPending: false };
}

export async function moderateCommentStatus(
  commentId: string,
  status: CommentStatus,
  moderationNote?: string | null
): Promise<void> {
  if (!supabase) throw new Error('Connexion Supabase non initialisée.');
  const { error } = await supabase
    .from('post_comments')
    .update({
      status,
      moderation_note: moderationNote ? sanitizeCommunityText(moderationNote, 500) : null,
    })
    .eq('id', commentId);

  if (error) throw new Error(translateCommunityError(error));
}

export async function fetchAdminAllReviews(): Promise<{
  items: CommunityReview[];
  migrationPending: boolean;
}> {
  if (!supabase) return { items: [], migrationPending: true };
  const { data, error } = await supabase
    .from('community_reviews')
    .select(
      'id, user_id, context_key, rating, comment, author_display_name, author_avatar_url, status, moderated_by, moderated_at, moderation_note, created_at, updated_at'
    )
    .order('created_at', { ascending: false })
    .limit(250);

  if (error) {
    return { items: [], migrationPending: isCommunityMigrationMissing(error) };
  }
  return { items: (data ?? []) as CommunityReview[], migrationPending: false };
}

export async function moderateReviewStatus(
  reviewId: string,
  status: ReviewStatus,
  moderationNote?: string | null
): Promise<void> {
  if (!supabase) throw new Error('Connexion Supabase non initialisée.');
  const { error } = await supabase
    .from('community_reviews')
    .update({
      status,
      moderation_note: moderationNote ? sanitizeCommunityText(moderationNote, 500) : null,
    })
    .eq('id', reviewId);

  if (error) throw new Error(translateCommunityError(error));
}

const EMPTY_ADMIN_STATS: AdminCommunityStats = {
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
};

export async function fetchAdminCommunityStats(): Promise<{
  stats: AdminCommunityStats;
  migrationPending: boolean;
}> {
  if (!supabase) return { stats: EMPTY_ADMIN_STATS, migrationPending: true };
  const { data, error } = await supabase.rpc('get_admin_community_stats');

  if (error) {
    return {
      stats: EMPTY_ADMIN_STATS,
      migrationPending: isCommunityMigrationMissing(error),
    };
  }

  const raw = (data ?? {}) as Partial<AdminCommunityStats>;
  return {
    stats: {
      total_likes: Number(raw.total_likes ?? 0),
      total_comments: Number(raw.total_comments ?? 0),
      visible_comments: Number(raw.visible_comments ?? 0),
      hidden_comments: Number(raw.hidden_comments ?? 0),
      total_reviews: Number(raw.total_reviews ?? 0),
      pending_reviews: Number(raw.pending_reviews ?? 0),
      approved_reviews: Number(raw.approved_reviews ?? 0),
      rejected_reviews: Number(raw.rejected_reviews ?? 0),
      average_rating: Number(raw.average_rating ?? 0),
      top_liked: Array.isArray(raw.top_liked) ? raw.top_liked : [],
      top_commented: Array.isArray(raw.top_commented) ? raw.top_commented : [],
    },
    migrationPending: false,
  };
}

// -----------------------------------------------------------------------------
// 5. NOTIFICATIONS INTERNES COMMUNAUTAIRES (user_notifications)
// -----------------------------------------------------------------------------
export async function fetchMyCommunityNotifications(limit = 40): Promise<{
  items: CommunityUserNotification[];
  migrationPending: boolean;
}> {
  if (!supabase) return { items: [], migrationPending: true };

  const primaryRes = await supabase
    .from('user_notifications')
    .select(
      'id, notification_number, recipient_user_id, recipient_role, notification_type, title, body, target_url, related_entity_type, related_entity_id, is_read, read_at, created_at'
    )
    .order('created_at', { ascending: false })
    .limit(limit);

  if (primaryRes.error) {
    const msg = String(primaryRes.error.message ?? '').toLowerCase();
    const code = String((primaryRes.error as { code?: unknown }).code ?? '');
    if (code === '42703' || code === 'PGRST204' || msg.includes('column')) {
      const fallbackRes = await supabase
        .from('user_notifications')
        .select(
          'id, recipient_user_id, recipient_role, notification_type, title, body, target_url, related_entity_type, related_entity_id, is_read, read_at, created_at'
        )
        .order('created_at', { ascending: false })
        .limit(limit);
      if (fallbackRes.error) {
        return { items: [], migrationPending: isCommunityMigrationMissing(fallbackRes.error) };
      }
      return {
        items: (fallbackRes.data ?? []) as CommunityUserNotification[],
        migrationPending: false,
      };
    }
    return { items: [], migrationPending: isCommunityMigrationMissing(primaryRes.error) };
  }
  return {
    items: (primaryRes.data ?? []) as CommunityUserNotification[],
    migrationPending: false,
  };
}

export async function fetchUnreadCommunityNotificationsCount(): Promise<number> {
  if (!supabase) return 0;
  try {
    const { count, error } = await supabase
      .from('user_notifications')
      .select('id', { count: 'exact', head: true })
      .eq('is_read', false);
    if (error) return 0;
    return count ?? 0;
  } catch {
    return 0;
  }
}

export async function markCommunityNotificationRead(id: string): Promise<void> {
  if (!supabase) return;
  await supabase
    .from('user_notifications')
    .update({ is_read: true, read_at: new Date().toISOString() })
    .eq('id', id);
}

export async function markAllCommunityNotificationsRead(ids: string[]): Promise<void> {
  if (!supabase || ids.length === 0) return;
  await supabase
    .from('user_notifications')
    .update({ is_read: true, read_at: new Date().toISOString() })
    .in('id', ids);
}

export async function deleteCommunityNotification(id: string): Promise<void> {
  if (!supabase) return;
  await supabase.from('user_notifications').delete().eq('id', id);
}
