-- ==============================================================================
-- ROLLBACK 202612230001 : SYSTÈME COMMUNAUTAIRE
-- Attention : la suppression de ces tables efface les likes, commentaires, avis
-- et notifications communautaires. À exécuter uniquement si vous souhaitez annuler.
-- ==============================================================================
DROP FUNCTION IF EXISTS public.get_admin_community_stats();
DROP FUNCTION IF EXISTS public.get_community_review_summary(text);
DROP FUNCTION IF EXISTS public.get_post_engagement_counts(text, uuid[]);
DROP FUNCTION IF EXISTS public.toggle_post_like(text, uuid);

DROP TABLE IF EXISTS public.user_notifications;
DROP TABLE IF EXISTS public.community_reviews;
DROP TABLE IF EXISTS public.post_comments;
DROP TABLE IF EXISTS public.post_likes;

DROP FUNCTION IF EXISTS public.trg_user_notifications_before_update();
DROP FUNCTION IF EXISTS public.trg_community_reviews_after_write_notify();
DROP FUNCTION IF EXISTS public.trg_community_reviews_before_update();
DROP FUNCTION IF EXISTS public.trg_community_reviews_before_insert();
DROP FUNCTION IF EXISTS public.trg_post_comments_after_insert_notify();
DROP FUNCTION IF EXISTS public.trg_post_comments_before_update();
DROP FUNCTION IF EXISTS public.trg_post_comments_before_insert();
DROP FUNCTION IF EXISTS public.community_target_title(text, uuid);
DROP FUNCTION IF EXISTS public.community_target_is_published(text, uuid);
DROP FUNCTION IF EXISTS public.community_safe_avatar_url(uuid);
DROP FUNCTION IF EXISTS public.community_safe_display_name(uuid, text);
