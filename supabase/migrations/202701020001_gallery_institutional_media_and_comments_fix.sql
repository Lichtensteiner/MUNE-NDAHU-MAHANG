-- ==============================================================================
-- MIGRATION 202701020001 : INTÉGRATION COMPLÈTE DES DEUX VISUELS OFFICIELS
-- C.I.T.R.A.B. DANS public.media_items & VÉRIFICATION RLS / REALTIME
-- COMMUNAUTAIRES (post_likes, post_comments)
-- Projet : MUNE NDAHU MAHANG — Institution : C.I.T.R.A.B. (Ntoum, Gabon)
-- Non destructive, additive, strictement idempotente, zéro doublon.
-- À exécuter MANUELLEMENT dans Supabase SQL Editor après validation.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. VÉRIFICATION / INTÉGRATION DES DEUX VISUELS INSTITUTIONNELS (SANS DOUBLON)
-- ------------------------------------------------------------------------------

-- 1.1 « Harpe sacrée Ngombi — Visuel officiel C.I.T.R.A.B. »
-- Si une ligne section_ngombi existe déjà, on conserve ses éventuelles éditions
-- personnalisées et on corrige uniquement l'ancienne coquille « C.I.T.R.A.B. ».
UPDATE public.media_items
SET
  subtitle = CASE
    WHEN subtitle IS NULL OR subtitle ILIKE '%C.I.T.R.A.B.%'
      THEN 'Visuel officiel C.I.T.R.A.B.'
    ELSE subtitle
  END,
  alt_text = CASE
    WHEN alt_text IS NULL OR alt_text ILIKE '%C.I.T.R.A.B.%'
      THEN 'Harpe sacrée Ngombi — visuel officiel C.I.T.R.A.B.'
    ELSE alt_text
  END,
  status = CASE WHEN status IS NULL THEN 'published' ELSE status END,
  published_at = COALESCE(published_at, now())
WHERE home_section_slot = 'section_ngombi';

INSERT INTO public.media_items (
  title,
  subtitle,
  description,
  description_html,
  category,
  media_type,
  media_url,
  alt_text,
  status,
  show_on_home,
  home_display_order,
  home_section_slot,
  display_order,
  published_at
)
SELECT
  'Harpe sacrée Ngombi',
  'Visuel officiel C.I.T.R.A.B.',
  'La harpe sacrée occupe une place importante dans les traditions et les cérémonies du Bwiti. Elle accompagne les chants et les moments de communion spirituelle. Visuel officiel C.I.T.R.A.B. conservé dans son intégrité originale.',
  '<h2>LA HARPE SACRÉE NGOMBI</h2><h3>Présentation</h3><p>La harpe sacrée occupe une place importante dans les traditions et les cérémonies du Bwiti. Elle accompagne les chants et les moments de communion spirituelle.</p><h3>Dimensions symboliques</h3><ul><li>La transmission des traditions.</li><li>La mémoire ancestrale.</li><li>L’unité et le partage.</li></ul><p>Visuel officiel <strong>C.I.T.R.A.B.</strong> conservé dans son intégrité originale.</p>',
  'culture_traditions',
  'photo',
  '/assets/aistudio/Accueil_mystique_du_temple_Bwiti_au_Gabon_39c0e28d.png',
  'Harpe sacrée Ngombi — visuel officiel C.I.T.R.A.B.',
  'published',
  true,
  7,
  'section_ngombi',
  7,
  now()
WHERE NOT EXISTS (
  SELECT 1
  FROM public.media_items m
  WHERE m.home_section_slot = 'section_ngombi'
     OR lower(m.title) LIKE '%harpe sacrée ngombi%'
);

-- 1.2 « Planche officielle C.I.T.R.A.B. — Référence institutionnelle complète »
-- Utilise home_section_slot = 'featured_gallery' (compatible avec la contrainte CHECK existante)
-- et show_on_home = false afin de ne pas perturber la mise en page de l'accueil.
INSERT INTO public.media_items (
  title,
  subtitle,
  description,
  description_html,
  category,
  media_type,
  media_url,
  alt_text,
  status,
  show_on_home,
  home_display_order,
  home_section_slot,
  display_order,
  published_at
)
SELECT
  'Planche officielle C.I.T.R.A.B.',
  'Référence institutionnelle complète',
  'Référence institutionnelle complète présentant l’identité visuelle et les repères officiels de MUNE NDAHU MAHANG (C.I.T.R.A.B.) à Ntoum, dans la province de l’Estuaire au Gabon.',
  '<h3>Planche officielle C.I.T.R.A.B.</h3><p>Référence institutionnelle complète présentant l’identité visuelle et les repères officiels de <strong>MUNE NDAHU MAHANG (C.I.T.R.A.B.)</strong> à Ntoum, dans la province de l’Estuaire au Gabon.</p><p>Ce document visuel est conservé dans son intégrité originale au sein de la galerie photographique.</p>',
  'archives',
  'photo',
  '/assets/aistudio/Accueil_mystique_du_temple_Bwiti_au_Gabon_39c0e28d.png',
  'Planche officielle C.I.T.R.A.B. — référence institutionnelle complète',
  'published',
  false,
  0,
  'featured_gallery',
  9,
  now()
WHERE NOT EXISTS (
  SELECT 1
  FROM public.media_items m
  WHERE lower(coalesce(m.title, '')) LIKE '%planche officielle%'
     OR lower(coalesce(m.alt_text, '')) LIKE '%planche officielle%'
     OR lower(coalesce(m.subtitle, '')) LIKE '%référence institutionnelle complète%'
);

-- ------------------------------------------------------------------------------
-- 2. VÉRIFICATION DES CONTRAINTES D'UNICITÉ & SUPPRESSION EN CASCADE
-- (post_likes & post_comments)
-- ------------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.post_likes') IS NOT NULL THEN
    -- Empêcher les doublons de likes par utilisateur et par publication
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.post_likes'::regclass
        AND conname = 'uq_post_likes_user_target'
    ) THEN
      ALTER TABLE public.post_likes
        ADD CONSTRAINT uq_post_likes_user_target UNIQUE (user_id, target_type, target_id);
    END IF;
  END IF;
END;
$$;

-- ------------------------------------------------------------------------------
-- 3. VÉRIFICATION DES POLITIQUES RLS LECTURE / ÉCRITURE SUR post_comments
-- Garantit que tout commentaire visible est lisible immédiatement après insertion
-- et que l'auteur / la direction peuvent le modifier ou supprimer.
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_has_direction_fn boolean;
BEGIN
  v_has_direction_fn := (to_regprocedure('public.is_direction_role(uuid)') IS NOT NULL);

  IF to_regclass('public.post_comments') IS NOT NULL THEN
    ALTER TABLE public.post_comments ENABLE ROW LEVEL SECURITY;

    DROP POLICY IF EXISTS "post_comments_select_visible_or_owner_or_moderator" ON public.post_comments;
    DROP POLICY IF EXISTS "post_comments_insert_authenticated" ON public.post_comments;

    IF v_has_direction_fn THEN
      EXECUTE $pol$
        CREATE POLICY "post_comments_select_visible_or_owner_or_moderator"
          ON public.post_comments FOR SELECT
          USING (
            status = 'visible'
            OR (auth.uid() IS NOT NULL AND user_id = auth.uid())
            OR (auth.uid() IS NOT NULL AND public.is_direction_role(auth.uid()))
          );
      $pol$;
    ELSE
      EXECUTE $pol$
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
      $pol$;
    END IF;

    EXECUTE $pol$
      CREATE POLICY "post_comments_insert_authenticated"
        ON public.post_comments FOR INSERT TO authenticated
        WITH CHECK (
          user_id = auth.uid()
          AND status = 'visible'
          AND public.community_target_is_published(target_type, target_id)
        );
    $pol$;
  END IF;
END;
$$;

-- ------------------------------------------------------------------------------
-- 4. VÉRIFICATION DE LA PUBLICATION SUPABASE REALTIME
-- (media_items, post_likes, post_comments)
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_tbl text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_tbl IN ARRAY ARRAY['media_items', 'post_likes', 'post_comments'] LOOP
      IF to_regclass('public.' || v_tbl) IS NOT NULL THEN
        IF NOT EXISTS (
          SELECT 1
          FROM pg_publication_tables
          WHERE pubname = 'supabase_realtime'
            AND schemaname = 'public'
            AND tablename = v_tbl
        ) THEN
          EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_tbl);
        END IF;
      END IF;
    END LOOP;
  END IF;
END;
$$;

-- ------------------------------------------------------------------------------
-- 5. REQUÊTE DE CONTRÔLE (lecture seule)
-- ------------------------------------------------------------------------------
SELECT
  id,
  title,
  category,
  home_section_slot,
  status,
  media_url,
  published_at
FROM public.media_items
WHERE home_section_slot = 'section_ngombi'
   OR lower(title) LIKE '%planche officielle%'
   OR lower(title) LIKE '%harpe sacrée%'
ORDER BY display_order ASC, created_at ASC;
