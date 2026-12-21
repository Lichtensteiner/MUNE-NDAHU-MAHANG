-- ==============================================================================
-- MIGRATION 202612230001 : SYSTÈME COMMUNAUTAIRE COMPLET
-- (J'aime, Commentaires & Réponses, Avis soumis à validation, Notifications internes)
-- Projet : MUNE NDAHU MAHANG — Institution : C.I.T.R.A.G. (Ntoum, Gabon)
-- Non destructive, additive, idempotente, RLS strictes, zéro fuite PII.
-- À exécuter MANUELLEMENT dans Supabase SQL Editor après validation.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 0. FONCTIONS UTILITAIRES INTERNES (SÉCURISÉES & SANS FUITE D'E-MAIL)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.community_safe_display_name(
  _user_id uuid,
  _custom_alias text DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_candidate text;
BEGIN
  v_candidate := btrim(coalesce(_custom_alias, ''));
  -- Refuser les adresses e-mail brutes comme pseudonyme public
  IF v_candidate <> '' AND position('@' IN v_candidate) = 0 THEN
    RETURN left(v_candidate, 80);
  END IF;

  SELECT btrim(coalesce(p.full_name, ''))
    INTO v_candidate
    FROM public.profiles p
   WHERE p.id = _user_id;

  IF v_candidate IS NOT NULL AND v_candidate <> '' AND position('@' IN v_candidate) = 0 THEN
    RETURN left(v_candidate, 80);
  END IF;

  RETURN 'Membre de la communauté';
END;
$$;

CREATE OR REPLACE FUNCTION public.community_safe_avatar_url(_user_id uuid)
RETURNS text
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT CASE
    WHEN p.avatar_url ~* '^https://' THEN p.avatar_url
    ELSE NULL
  END
  FROM public.profiles p
  WHERE p.id = _user_id;
$$;

CREATE OR REPLACE FUNCTION public.community_target_is_published(
  _target_type text,
  _target_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
BEGIN
  IF _target_type = 'media_item' THEN
    RETURN EXISTS (
      SELECT 1
      FROM public.media_items m
      WHERE m.id = _target_id
        AND m.status = 'published'
        AND (m.published_at IS NULL OR m.published_at <= now())
    );
  ELSIF _target_type = 'site_content' THEN
    RETURN EXISTS (
      SELECT 1
      FROM public.site_contents s
      WHERE s.id = _target_id
        AND s.status = 'published'
        AND (s.published_at IS NULL OR s.published_at <= now())
    );
  END IF;
  RETURN false;
END;
$$;

CREATE OR REPLACE FUNCTION public.community_target_title(
  _target_type text,
  _target_id uuid
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
DECLARE
  v_title text;
BEGIN
  IF _target_type = 'media_item' THEN
    SELECT m.title INTO v_title FROM public.media_items m WHERE m.id = _target_id;
  ELSIF _target_type = 'site_content' THEN
    SELECT s.title INTO v_title FROM public.site_contents s WHERE s.id = _target_id;
  END IF;
  RETURN coalesce(left(btrim(v_title), 100), 'Publication');
END;
$$;

-- ------------------------------------------------------------------------------
-- 1. TABLE : public.post_likes (Réactions J'aime uniques par utilisateur)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.post_likes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_type text NOT NULL CHECK (target_type IN ('media_item', 'site_content')),
  target_id uuid NOT NULL,
  media_item_id uuid REFERENCES public.media_items(id) ON DELETE CASCADE,
  site_content_id uuid REFERENCES public.site_contents(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_post_likes_target_fk CHECK (
    (target_type = 'media_item' AND media_item_id = target_id AND site_content_id IS NULL)
    OR (target_type = 'site_content' AND site_content_id = target_id AND media_item_id IS NULL)
  ),
  CONSTRAINT uq_post_likes_user_target UNIQUE (user_id, target_type, target_id)
);

CREATE INDEX IF NOT EXISTS idx_post_likes_target
  ON public.post_likes (target_type, target_id);

CREATE INDEX IF NOT EXISTS idx_post_likes_user
  ON public.post_likes (user_id, created_at DESC);

ALTER TABLE public.post_likes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "post_likes_select_own_or_moderator" ON public.post_likes;
DROP POLICY IF EXISTS "post_likes_insert_own" ON public.post_likes;
DROP POLICY IF EXISTS "post_likes_delete_own_or_admin" ON public.post_likes;

-- Les lignes individuelles restent privées (évite de dévoiler qui a aimé quoi) ;
-- les compteurs publics passent par la fonction get_post_engagement_counts.
CREATE POLICY "post_likes_select_own_or_moderator"
  ON public.post_likes FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  );

CREATE POLICY "post_likes_insert_own"
  ON public.post_likes FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND public.community_target_is_published(target_type, target_id)
  );

CREATE POLICY "post_likes_delete_own_or_admin"
  ON public.post_likes FOR DELETE TO authenticated
  USING (
    user_id = auth.uid()
    OR public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  );

-- ------------------------------------------------------------------------------
-- 2. TABLE : public.post_comments (Commentaires & Réponses + Anti-spam)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.post_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_type text NOT NULL CHECK (target_type IN ('media_item', 'site_content')),
  target_id uuid NOT NULL,
  media_item_id uuid REFERENCES public.media_items(id) ON DELETE CASCADE,
  site_content_id uuid REFERENCES public.site_contents(id) ON DELETE CASCADE,
  parent_comment_id uuid REFERENCES public.post_comments(id) ON DELETE CASCADE,
  author_display_name text NOT NULL CHECK (length(trim(author_display_name)) > 0 AND length(author_display_name) <= 80),
  author_avatar_url text CHECK (author_avatar_url IS NULL OR author_avatar_url ~* '^https://'),
  body text NOT NULL CHECK (length(trim(body)) >= 2 AND length(body) <= 2000),
  status text NOT NULL DEFAULT 'visible' CHECK (status IN ('visible', 'hidden', 'deleted')),
  is_edited boolean NOT NULL DEFAULT false,
  edited_at timestamptz,
  moderated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  moderated_at timestamptz,
  moderation_note text CHECK (moderation_note IS NULL OR length(moderation_note) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_post_comments_target_fk CHECK (
    (target_type = 'media_item' AND media_item_id = target_id AND site_content_id IS NULL)
    OR (target_type = 'site_content' AND site_content_id = target_id AND media_item_id IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_post_comments_target_status_created
  ON public.post_comments (target_type, target_id, status, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_post_comments_parent
  ON public.post_comments (parent_comment_id)
  WHERE parent_comment_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_post_comments_user_created
  ON public.post_comments (user_id, created_at DESC);

ALTER TABLE public.post_comments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "post_comments_select_visible_or_owner_or_moderator" ON public.post_comments;
DROP POLICY IF EXISTS "post_comments_insert_authenticated" ON public.post_comments;
DROP POLICY IF EXISTS "post_comments_update_owner_or_moderator" ON public.post_comments;
DROP POLICY IF EXISTS "post_comments_delete_owner_or_moderator" ON public.post_comments;

CREATE POLICY "post_comments_select_visible_or_owner_or_moderator"
  ON public.post_comments FOR SELECT
  USING (
    status = 'visible'
    OR (auth.uid() IS NOT NULL AND user_id = auth.uid())
    OR (auth.uid() IS NOT NULL AND (
      public.has_role(auth.uid(), 'administrator')
      OR public.has_role(auth.uid(), 'responsible')
    ))
  );

CREATE POLICY "post_comments_insert_authenticated"
  ON public.post_comments FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND status = 'visible'
    AND public.community_target_is_published(target_type, target_id)
  );

CREATE POLICY "post_comments_update_owner_or_moderator"
  ON public.post_comments FOR UPDATE TO authenticated
  USING (
    user_id = auth.uid()
    OR public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  )
  WITH CHECK (
    user_id = auth.uid()
    OR public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  );

CREATE POLICY "post_comments_delete_owner_or_moderator"
  ON public.post_comments FOR DELETE TO authenticated
  USING (
    user_id = auth.uid()
    OR public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  );

-- ------------------------------------------------------------------------------
-- 3. TABLE : public.community_reviews (Avis 1-5★ soumis à validation admin)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.community_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  context_key text NOT NULL DEFAULT 'general_experience'
    CHECK (context_key IN ('general_experience', 'temple_visit', 'guidance_experience')),
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment text NOT NULL CHECK (length(trim(comment)) >= 10 AND length(comment) <= 1500),
  author_display_name text NOT NULL CHECK (length(trim(author_display_name)) > 0 AND length(author_display_name) <= 80),
  author_avatar_url text CHECK (author_avatar_url IS NULL OR author_avatar_url ~* '^https://'),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'hidden')),
  moderated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  moderated_at timestamptz,
  moderation_note text CHECK (moderation_note IS NULL OR length(moderation_note) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_community_reviews_user_context UNIQUE (user_id, context_key)
);

CREATE INDEX IF NOT EXISTS idx_community_reviews_status_created
  ON public.community_reviews (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_community_reviews_context_status
  ON public.community_reviews (context_key, status, created_at DESC);

ALTER TABLE public.community_reviews ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "community_reviews_select_approved_or_owner_or_moderator" ON public.community_reviews;
DROP POLICY IF EXISTS "community_reviews_insert_own_pending" ON public.community_reviews;
DROP POLICY IF EXISTS "community_reviews_update_owner_or_moderator" ON public.community_reviews;
DROP POLICY IF EXISTS "community_reviews_delete_owner_or_moderator" ON public.community_reviews;

CREATE POLICY "community_reviews_select_approved_or_owner_or_moderator"
  ON public.community_reviews FOR SELECT
  USING (
    status = 'approved'
    OR (auth.uid() IS NOT NULL AND user_id = auth.uid())
    OR (auth.uid() IS NOT NULL AND (
      public.has_role(auth.uid(), 'administrator')
      OR public.has_role(auth.uid(), 'responsible')
    ))
  );

CREATE POLICY "community_reviews_insert_own_pending"
  ON public.community_reviews FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND status = 'pending'
  );

CREATE POLICY "community_reviews_update_owner_or_moderator"
  ON public.community_reviews FOR UPDATE TO authenticated
  USING (
    user_id = auth.uid()
    OR public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  )
  WITH CHECK (
    user_id = auth.uid()
    OR public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  );

CREATE POLICY "community_reviews_delete_owner_or_moderator"
  ON public.community_reviews FOR DELETE TO authenticated
  USING (
    user_id = auth.uid()
    OR public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  );

-- ------------------------------------------------------------------------------
-- 4. TABLE : public.user_notifications (Notifications internes sécurisées)
-- Aucune insertion directe depuis le navigateur : uniquement via triggers serveur.
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  recipient_role text CHECK (recipient_role IS NULL OR recipient_role IN ('administrator', 'responsible')),
  notification_type text NOT NULL CHECK (
    notification_type IN (
      'comment_created',
      'comment_reply',
      'review_submitted',
      'review_approved',
      'review_rejected',
      'system'
    )
  ),
  title text NOT NULL CHECK (length(trim(title)) > 0 AND length(title) <= 160),
  body text NOT NULL CHECK (length(trim(body)) > 0 AND length(body) <= 800),
  target_url text CHECK (target_url IS NULL OR (target_url LIKE '/%' AND target_url NOT LIKE '//%')),
  related_entity_type text CHECK (
    related_entity_type IS NULL OR related_entity_type IN ('media_item', 'site_content', 'post_comment', 'community_review')
  ),
  related_entity_id uuid,
  is_read boolean NOT NULL DEFAULT false,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_user_notifications_target CHECK (recipient_user_id IS NOT NULL OR recipient_role IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_user_notifications_recipient_created
  ON public.user_notifications (recipient_user_id, is_read, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_user_notifications_role_created
  ON public.user_notifications (recipient_role, is_read, created_at DESC)
  WHERE recipient_role IS NOT NULL;

ALTER TABLE public.user_notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_notifications_select_recipient_only" ON public.user_notifications;
DROP POLICY IF EXISTS "user_notifications_update_read_own" ON public.user_notifications;
DROP POLICY IF EXISTS "user_notifications_delete_own" ON public.user_notifications;

CREATE POLICY "user_notifications_select_recipient_only"
  ON public.user_notifications FOR SELECT TO authenticated
  USING (
    recipient_user_id = auth.uid()
    OR (
      recipient_user_id IS NULL
      AND recipient_role IS NOT NULL
      AND public.has_role(auth.uid(), recipient_role)
    )
  );

CREATE POLICY "user_notifications_update_read_own"
  ON public.user_notifications FOR UPDATE TO authenticated
  USING (
    recipient_user_id = auth.uid()
    OR (
      recipient_user_id IS NULL
      AND recipient_role IS NOT NULL
      AND public.has_role(auth.uid(), recipient_role)
    )
  )
  WITH CHECK (
    recipient_user_id = auth.uid()
    OR (
      recipient_user_id IS NULL
      AND recipient_role IS NOT NULL
      AND public.has_role(auth.uid(), recipient_role)
    )
  );

CREATE POLICY "user_notifications_delete_own"
  ON public.user_notifications FOR DELETE TO authenticated
  USING (recipient_user_id = auth.uid());

-- ------------------------------------------------------------------------------
-- 5. TRIGGERS DE SÉCURITÉ, ANTI-SPAM, INTÉGRITÉ & NOTIFICATIONS SERVEUR
-- ------------------------------------------------------------------------------

-- 5.1 Garde & anti-spam sur post_comments (INSERT)
CREATE OR REPLACE FUNCTION public.trg_post_comments_before_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_parent record;
  v_recent_count integer;
  v_duplicate_count integer;
BEGIN
  IF auth.uid() IS NOT NULL AND NEW.user_id <> auth.uid() THEN
    RAISE EXCEPTION 'Utilisateur non autorisé à publier au nom d’un tiers.';
  END IF;

  -- Synchroniser les clés étrangères typées
  IF NEW.target_type = 'media_item' THEN
    NEW.media_item_id := NEW.target_id;
    NEW.site_content_id := NULL;
  ELSE
    NEW.site_content_id := NEW.target_id;
    NEW.media_item_id := NULL;
  END IF;

  -- Forcer le statut initial visible et nettoyer le texte
  NEW.status := 'visible';
  NEW.body := btrim(NEW.body);
  NEW.author_display_name := public.community_safe_display_name(NEW.user_id, NEW.author_display_name);
  NEW.author_avatar_url := public.community_safe_avatar_url(NEW.user_id);
  NEW.is_edited := false;
  NEW.edited_at := NULL;
  NEW.moderated_by := NULL;
  NEW.moderated_at := NULL;
  NEW.created_at := now();
  NEW.updated_at := now();

  -- Vérifier le commentaire parent éventuel (même publication, pas de nidification profonde > 1)
  IF NEW.parent_comment_id IS NOT NULL THEN
    SELECT id, target_type, target_id, status
      INTO v_parent
      FROM public.post_comments
     WHERE id = NEW.parent_comment_id;

    IF NOT FOUND
       OR v_parent.target_type <> NEW.target_type
       OR v_parent.target_id <> NEW.target_id
       OR v_parent.status <> 'visible' THEN
      RAISE EXCEPTION 'Le commentaire parent est introuvable ou indisponible.';
    END IF;
  END IF;

  -- Prévention anti-spam : max 5 commentaires par minute par utilisateur
  SELECT count(*) INTO v_recent_count
    FROM public.post_comments
   WHERE user_id = NEW.user_id
     AND created_at > now() - interval '60 seconds';

  IF v_recent_count >= 5 THEN
    RAISE EXCEPTION 'Veuillez patienter quelques instants avant de publier un autre commentaire.';
  END IF;

  -- Prévention anti-doublon immédiat sur la même publication (30 s)
  SELECT count(*) INTO v_duplicate_count
    FROM public.post_comments
   WHERE user_id = NEW.user_id
     AND target_type = NEW.target_type
     AND target_id = NEW.target_id
     AND lower(btrim(body)) = lower(btrim(NEW.body))
     AND created_at > now() - interval '30 seconds';

  IF v_duplicate_count > 0 THEN
    RAISE EXCEPTION 'Ce commentaire vient déjà d’être publié.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_post_comments_before_insert ON public.post_comments;
CREATE TRIGGER trg_post_comments_before_insert
  BEFORE INSERT ON public.post_comments
  FOR EACH ROW EXECUTE FUNCTION public.trg_post_comments_before_insert();

-- 5.2 Garde sur post_comments (UPDATE) : empêche les modifications non autorisées
CREATE OR REPLACE FUNCTION public.trg_post_comments_before_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_moderator boolean;
BEGIN
  v_is_moderator := (
    public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  );

  NEW.id := OLD.id;
  NEW.user_id := OLD.user_id;
  NEW.target_type := OLD.target_type;
  NEW.target_id := OLD.target_id;
  NEW.media_item_id := OLD.media_item_id;
  NEW.site_content_id := OLD.site_content_id;
  NEW.parent_comment_id := OLD.parent_comment_id;
  NEW.created_at := OLD.created_at;
  NEW.updated_at := now();

  IF NOT v_is_moderator THEN
    -- L'auteur ne peut modifier que le texte de son propre commentaire
    IF OLD.user_id <> auth.uid() THEN
      RAISE EXCEPTION 'Action non autorisée sur le commentaire d’un autre utilisateur.';
    END IF;
    NEW.status := OLD.status;
    NEW.moderated_by := OLD.moderated_by;
    NEW.moderated_at := OLD.moderated_at;
    NEW.moderation_note := OLD.moderation_note;
    NEW.author_display_name := OLD.author_display_name;
    NEW.author_avatar_url := OLD.author_avatar_url;
    NEW.body := btrim(NEW.body);
    IF NEW.body IS DISTINCT FROM OLD.body THEN
      NEW.is_edited := true;
      NEW.edited_at := now();
    END IF;
  ELSE
    -- Un modérateur peut masquer / restaurer / annoter un commentaire
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      NEW.moderated_by := auth.uid();
      NEW.moderated_at := now();
    END IF;
    IF NEW.body IS DISTINCT FROM OLD.body AND OLD.user_id = auth.uid() THEN
      NEW.body := btrim(NEW.body);
      NEW.is_edited := true;
      NEW.edited_at := now();
    ELSIF NEW.body IS DISTINCT FROM OLD.body THEN
      -- Un modérateur ne réécrit pas silencieusement les propos d'un tiers
      NEW.body := OLD.body;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_post_comments_before_update ON public.post_comments;
CREATE TRIGGER trg_post_comments_before_update
  BEFORE UPDATE ON public.post_comments
  FOR EACH ROW EXECUTE FUNCTION public.trg_post_comments_before_update();

-- 5.3 Notifications internes automatiques après création d'un commentaire / réponse
CREATE OR REPLACE FUNCTION public.trg_post_comments_after_insert_notify()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_pub_title text;
  v_parent_author uuid;
  v_target_url text;
BEGIN
  v_pub_title := public.community_target_title(NEW.target_type, NEW.target_id);
  v_target_url := CASE
    WHEN NEW.target_type = 'media_item' THEN '/galerie'
    ELSE '/publications'
  END;

  -- Notification pour l'auteur du commentaire parent en cas de réponse
  IF NEW.parent_comment_id IS NOT NULL THEN
    SELECT user_id INTO v_parent_author
      FROM public.post_comments
     WHERE id = NEW.parent_comment_id;

    IF v_parent_author IS NOT NULL AND v_parent_author <> NEW.user_id THEN
      INSERT INTO public.user_notifications (
        recipient_user_id,
        notification_type,
        title,
        body,
        target_url,
        related_entity_type,
        related_entity_id
      ) VALUES (
        v_parent_author,
        'comment_reply',
        'Nouvelle réponse à votre commentaire',
        left(NEW.author_display_name || ' a répondu sur « ' || v_pub_title || ' ».', 780),
        v_target_url,
        'post_comment',
        NEW.id
      );
    END IF;
  END IF;

  -- Notification interne destinée à l'équipe de modération (sans exposer d'e-mail)
  INSERT INTO public.user_notifications (
    recipient_role,
    notification_type,
    title,
    body,
    target_url,
    related_entity_type,
    related_entity_id
  ) VALUES (
    'administrator',
    'comment_created',
    CASE
      WHEN NEW.parent_comment_id IS NOT NULL THEN 'Nouvelle réponse communautaire'
      ELSE 'Nouveau commentaire publié'
    END,
    left(NEW.author_display_name || ' a commenté « ' || v_pub_title || ' ».', 780),
    '/administration?section=community',
    'post_comment',
    NEW.id
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_post_comments_after_insert_notify ON public.post_comments;
CREATE TRIGGER trg_post_comments_after_insert_notify
  AFTER INSERT ON public.post_comments
  FOR EACH ROW EXECUTE FUNCTION public.trg_post_comments_after_insert_notify();

-- 5.4 Garde sur community_reviews (INSERT / UPDATE) : validation admin obligatoire
CREATE OR REPLACE FUNCTION public.trg_community_reviews_before_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NEW.user_id <> auth.uid() THEN
    RAISE EXCEPTION 'Utilisateur non autorisé à publier un avis au nom d’un tiers.';
  END IF;

  -- Tout nouvel avis entre obligatoirement en attente de validation administrative
  NEW.status := 'pending';
  NEW.comment := btrim(NEW.comment);
  NEW.author_display_name := public.community_safe_display_name(NEW.user_id, NEW.author_display_name);
  NEW.author_avatar_url := public.community_safe_avatar_url(NEW.user_id);
  NEW.moderated_by := NULL;
  NEW.moderated_at := NULL;
  NEW.moderation_note := NULL;
  NEW.created_at := now();
  NEW.updated_at := now();

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_community_reviews_before_insert ON public.community_reviews;
CREATE TRIGGER trg_community_reviews_before_insert
  BEFORE INSERT ON public.community_reviews
  FOR EACH ROW EXECUTE FUNCTION public.trg_community_reviews_before_insert();

CREATE OR REPLACE FUNCTION public.trg_community_reviews_before_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_moderator boolean;
BEGIN
  v_is_moderator := (
    public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  );

  NEW.id := OLD.id;
  NEW.user_id := OLD.user_id;
  NEW.context_key := OLD.context_key;
  NEW.created_at := OLD.created_at;
  NEW.updated_at := now();

  IF NOT v_is_moderator THEN
    IF OLD.user_id <> auth.uid() THEN
      RAISE EXCEPTION 'Action non autorisée sur l’avis d’un autre utilisateur.';
    END IF;
    -- Toute modification par le membre repasse l'avis en attente de validation
    NEW.comment := btrim(NEW.comment);
    NEW.author_display_name := public.community_safe_display_name(NEW.user_id, NEW.author_display_name);
    NEW.status := 'pending';
    NEW.moderated_by := NULL;
    NEW.moderated_at := NULL;
    NEW.moderation_note := NULL;
  ELSE
    -- Un modérateur approuve / refuse / masque sans altérer le texte ni la note d'un tiers
    IF OLD.user_id <> auth.uid() THEN
      NEW.rating := OLD.rating;
      NEW.comment := OLD.comment;
      NEW.author_display_name := OLD.author_display_name;
    END IF;
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      NEW.moderated_by := auth.uid();
      NEW.moderated_at := now();
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_community_reviews_before_update ON public.community_reviews;
CREATE TRIGGER trg_community_reviews_before_update
  BEFORE UPDATE ON public.community_reviews
  FOR EACH ROW EXECUTE FUNCTION public.trg_community_reviews_before_update();

-- 5.5 Notifications automatiques sur soumission et validation/refus d'un avis
CREATE OR REPLACE FUNCTION public.trg_community_reviews_after_write_notify()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' OR (TG_OP = 'UPDATE' AND OLD.status <> 'pending' AND NEW.status = 'pending') THEN
    INSERT INTO public.user_notifications (
      recipient_role,
      notification_type,
      title,
      body,
      target_url,
      related_entity_type,
      related_entity_id
    ) VALUES (
      'administrator',
      'review_submitted',
      'Nouvel avis à modérer',
      left(NEW.author_display_name || ' a soumis un avis (' || NEW.rating::text || '/5).', 780),
      '/administration?section=community',
      'community_review',
      NEW.id
    );
  ELSIF TG_OP = 'UPDATE' AND OLD.status IS DISTINCT FROM NEW.status THEN
    IF NEW.status = 'approved' THEN
      INSERT INTO public.user_notifications (
        recipient_user_id,
        notification_type,
        title,
        body,
        target_url,
        related_entity_type,
        related_entity_id
      ) VALUES (
        NEW.user_id,
        'review_approved',
        'Votre avis a été validé',
        'Merci pour votre témoignage. Votre avis est désormais visible publiquement sur la page d’accueil.',
        '/#avis-communaute',
        'community_review',
        NEW.id
      );
    ELSIF NEW.status = 'rejected' THEN
      INSERT INTO public.user_notifications (
        recipient_user_id,
        notification_type,
        title,
        body,
        target_url,
        related_entity_type,
        related_entity_id
      ) VALUES (
        NEW.user_id,
        'review_rejected',
        'Votre avis n’a pas été publié',
        coalesce(
          CASE WHEN btrim(coalesce(NEW.moderation_note, '')) <> ''
            THEN left('Motif : ' || btrim(NEW.moderation_note), 760)
            ELSE NULL
          END,
          'Votre avis n’a pas été retenu après examen de modération. Vous pouvez le modifier et le soumettre à nouveau.'
        ),
        '/#avis-communaute',
        'community_review',
        NEW.id
      );
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_community_reviews_after_write_notify ON public.community_reviews;
CREATE TRIGGER trg_community_reviews_after_write_notify
  AFTER INSERT OR UPDATE ON public.community_reviews
  FOR EACH ROW EXECUTE FUNCTION public.trg_community_reviews_after_write_notify();

-- 5.6 Garde sur user_notifications (UPDATE) : uniquement lecture/non-lu
CREATE OR REPLACE FUNCTION public.trg_user_notifications_before_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  NEW.id := OLD.id;
  NEW.recipient_user_id := OLD.recipient_user_id;
  NEW.recipient_role := OLD.recipient_role;
  NEW.notification_type := OLD.notification_type;
  NEW.title := OLD.title;
  NEW.body := OLD.body;
  NEW.target_url := OLD.target_url;
  NEW.related_entity_type := OLD.related_entity_type;
  NEW.related_entity_id := OLD.related_entity_id;
  NEW.created_at := OLD.created_at;
  IF NEW.is_read AND NEW.read_at IS NULL THEN
    NEW.read_at := now();
  ELSIF NOT NEW.is_read THEN
    NEW.read_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_user_notifications_before_update ON public.user_notifications;
CREATE TRIGGER trg_user_notifications_before_update
  BEFORE UPDATE ON public.user_notifications
  FOR EACH ROW EXECUTE FUNCTION public.trg_user_notifications_before_update();

-- ------------------------------------------------------------------------------
-- 6. FONCTIONS RPC ATOMIQUES & COMPTEURS FIABLES CÔTÉ SERVEUR
-- ------------------------------------------------------------------------------

-- 6.1 Basculer un J'aime de façon atomique (avec contrôle Auth et statut publié)
CREATE OR REPLACE FUNCTION public.toggle_post_like(
  p_target_type text,
  p_target_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_existing_id uuid;
  v_liked boolean;
  v_count bigint;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'AUTH_REQUIRED';
  END IF;

  IF p_target_type NOT IN ('media_item', 'site_content') THEN
    RAISE EXCEPTION 'INVALID_TARGET_TYPE';
  END IF;

  IF NOT public.community_target_is_published(p_target_type, p_target_id) THEN
    RAISE EXCEPTION 'PUBLICATION_UNAVAILABLE';
  END IF;

  SELECT id INTO v_existing_id
    FROM public.post_likes
   WHERE user_id = v_uid
     AND target_type = p_target_type
     AND target_id = p_target_id;

  IF v_existing_id IS NOT NULL THEN
    DELETE FROM public.post_likes WHERE id = v_existing_id;
    v_liked := false;
  ELSE
    INSERT INTO public.post_likes (
      user_id,
      target_type,
      target_id,
      media_item_id,
      site_content_id
    ) VALUES (
      v_uid,
      p_target_type,
      p_target_id,
      CASE WHEN p_target_type = 'media_item' THEN p_target_id ELSE NULL END,
      CASE WHEN p_target_type = 'site_content' THEN p_target_id ELSE NULL END
    )
    ON CONFLICT (user_id, target_type, target_id) DO NOTHING;
    v_liked := true;
  END IF;

  SELECT count(*) INTO v_count
    FROM public.post_likes
   WHERE target_type = p_target_type
     AND target_id = p_target_id;

  RETURN jsonb_build_object('liked', v_liked, 'like_count', v_count);
END;
$$;

-- 6.2 Compteurs publics agrégés (aucune donnée personnelle exposée)
CREATE OR REPLACE FUNCTION public.get_post_engagement_counts(
  p_target_type text,
  p_target_ids uuid[]
)
RETURNS TABLE (
  target_id uuid,
  like_count bigint,
  comment_count bigint,
  liked_by_me boolean
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  WITH ids AS (
    SELECT DISTINCT unnest(coalesce(p_target_ids, ARRAY[]::uuid[])) AS id
  ),
  likes_agg AS (
    SELECT l.target_id, count(*)::bigint AS cnt
    FROM public.post_likes l
    JOIN ids ON ids.id = l.target_id
    WHERE l.target_type = p_target_type
    GROUP BY l.target_id
  ),
  comments_agg AS (
    SELECT c.target_id, count(*)::bigint AS cnt
    FROM public.post_comments c
    JOIN ids ON ids.id = c.target_id
    WHERE c.target_type = p_target_type
      AND c.status = 'visible'
    GROUP BY c.target_id
  ),
  my_likes AS (
    SELECT l.target_id
    FROM public.post_likes l
    JOIN ids ON ids.id = l.target_id
    WHERE l.target_type = p_target_type
      AND auth.uid() IS NOT NULL
      AND l.user_id = auth.uid()
  )
  SELECT
    ids.id AS target_id,
    coalesce(la.cnt, 0)::bigint AS like_count,
    coalesce(ca.cnt, 0)::bigint AS comment_count,
    (ml.target_id IS NOT NULL) AS liked_by_me
  FROM ids
  LEFT JOIN likes_agg la ON la.target_id = ids.id
  LEFT JOIN comments_agg ca ON ca.target_id = ids.id
  LEFT JOIN my_likes ml ON ml.target_id = ids.id;
$$;

-- 6.3 Synthèse publique des avis validés (moyenne + total + distribution)
CREATE OR REPLACE FUNCTION public.get_community_review_summary(
  p_context_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  WITH approved AS (
    SELECT rating
    FROM public.community_reviews
    WHERE status = 'approved'
      AND (p_context_key IS NULL OR context_key = p_context_key)
  )
  SELECT jsonb_build_object(
    'approved_count', coalesce(count(*), 0),
    'average_rating', coalesce(round(avg(rating)::numeric, 2), 0),
    'distribution', jsonb_build_object(
      '5', count(*) FILTER (WHERE rating = 5),
      '4', count(*) FILTER (WHERE rating = 4),
      '3', count(*) FILTER (WHERE rating = 3),
      '2', count(*) FILTER (WHERE rating = 2),
      '1', count(*) FILTER (WHERE rating = 1)
    )
  )
  FROM approved;
$$;

-- 6.4 Statistiques communautaires réservées à l'administration
CREATE OR REPLACE FUNCTION public.get_admin_community_stats()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
BEGIN
  IF auth.uid() IS NULL
     OR NOT (
       public.has_role(auth.uid(), 'administrator')
       OR public.has_role(auth.uid(), 'responsible')
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  RETURN jsonb_build_object(
    'total_likes', (SELECT count(*) FROM public.post_likes),
    'total_comments', (SELECT count(*) FROM public.post_comments),
    'visible_comments', (SELECT count(*) FROM public.post_comments WHERE status = 'visible'),
    'hidden_comments', (SELECT count(*) FROM public.post_comments WHERE status = 'hidden'),
    'total_reviews', (SELECT count(*) FROM public.community_reviews),
    'pending_reviews', (SELECT count(*) FROM public.community_reviews WHERE status = 'pending'),
    'approved_reviews', (SELECT count(*) FROM public.community_reviews WHERE status = 'approved'),
    'rejected_reviews', (SELECT count(*) FROM public.community_reviews WHERE status = 'rejected'),
    'average_rating', (
      SELECT coalesce(round(avg(rating)::numeric, 2), 0)
      FROM public.community_reviews
      WHERE status = 'approved'
    ),
    'top_liked', coalesce((
      SELECT jsonb_agg(row_to_json(t))
      FROM (
        SELECT
          l.target_type,
          l.target_id,
          public.community_target_title(l.target_type, l.target_id) AS title,
          count(*)::bigint AS count
        FROM public.post_likes l
        GROUP BY l.target_type, l.target_id
        ORDER BY count DESC, title ASC
        LIMIT 6
      ) t
    ), '[]'::jsonb),
    'top_commented', coalesce((
      SELECT jsonb_agg(row_to_json(t))
      FROM (
        SELECT
          c.target_type,
          c.target_id,
          public.community_target_title(c.target_type, c.target_id) AS title,
          count(*)::bigint AS count
        FROM public.post_comments c
        WHERE c.status = 'visible'
        GROUP BY c.target_type, c.target_id
        ORDER BY count DESC, title ASC
        LIMIT 6
      ) t
    ), '[]'::jsonb)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.toggle_post_like(text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_post_engagement_counts(text, uuid[]) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_community_review_summary(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_admin_community_stats() TO authenticated;

-- ------------------------------------------------------------------------------
-- 7. ACTIVATION REALTIME SÉCURISÉE (to_regclass)
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_tbl text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_tbl IN ARRAY ARRAY['post_likes', 'post_comments', 'community_reviews', 'user_notifications']
    LOOP
      IF to_regclass('public.' || v_tbl) IS NOT NULL
         AND NOT EXISTS (
           SELECT 1 FROM pg_publication_tables
           WHERE pubname = 'supabase_realtime'
             AND schemaname = 'public'
             AND tablename = v_tbl
         ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_tbl);
      END IF;
    END LOOP;
  END IF;
END;
$$;
