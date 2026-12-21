-- ==============================================================================
-- MIGRATION 202612220001 : CENTRALISATION DES IMAGES DE LA PAGE D'ACCUEIL,
-- MISE EN AVANT ACCUEIL, ORDRE D'AFFICHAGE, DESCRIPTIONS ENRICHIES SÉCURISÉES
-- & DURCISSEMENT EXPLICITE DES DROITS RLS MÉDIAS (éditeur sans DELETE)
-- Projet : MUNE NDAHU MAHANG — Institution : C.I.T.R.A.G. (Ntoum, Gabon)
-- Sûre, additive, idempotente et strictement non destructive.
-- À exécuter MANUELLEMENT dans Supabase SQL Editor après validation.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. EXTENSION NON DESTRUCTIVE DE public.media_items
-- Aucune table dupliquée ; toutes les publications existantes sont conservées.
-- ------------------------------------------------------------------------------
ALTER TABLE public.media_items
  ADD COLUMN IF NOT EXISTS description_html text
    CHECK (description_html IS NULL OR length(description_html) <= 24000),
  ADD COLUMN IF NOT EXISTS show_on_home boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS home_display_order integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS home_section_slot text
    CHECK (
      home_section_slot IS NULL OR home_section_slot IN (
        'hero_banner',
        'hero_papa_eli',
        'card_temple',
        'card_tradition',
        'card_activites',
        'card_evenements',
        'section_ngombi',
        'section_mission',
        'featured_gallery'
      )
    );

-- Étendre proprement la limite de la description texte brut (fallback / recherche)
DO $$
DECLARE
  v_constraint record;
BEGIN
  FOR v_constraint IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.media_items'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%description%'
      AND conname NOT LIKE '%description_html%'
  LOOP
    EXECUTE format('ALTER TABLE public.media_items DROP CONSTRAINT %I', v_constraint.conname);
  END LOOP;
END;
$$;

ALTER TABLE public.media_items
  ADD CONSTRAINT chk_media_items_description_length
  CHECK (description IS NULL OR length(description) <= 8000);

-- Autoriser les URLs sécurisées https://, /assets/ et /src/assets/ (jamais javascript:/data:)
ALTER TABLE public.media_items DROP CONSTRAINT IF EXISTS chk_media_items_url_safe;
ALTER TABLE public.media_items
  ADD CONSTRAINT chk_media_items_url_safe CHECK (
    media_url !~* '^\s*(javascript|data|vbscript|file):'
    AND (
      media_url ~* '^https://'
      OR media_url LIKE '/assets/%'
      OR media_url LIKE '/src/assets/%'
    )
  );

-- Index dédiés pour la page d'accueil dynamique et les emplacements centralisés
CREATE INDEX IF NOT EXISTS idx_media_items_home_featured
  ON public.media_items (show_on_home, status, home_display_order, published_at DESC)
  WHERE show_on_home = true;

CREATE INDEX IF NOT EXISTS idx_media_items_home_slot
  ON public.media_items (home_section_slot, status, home_display_order)
  WHERE home_section_slot IS NOT NULL;

-- ------------------------------------------------------------------------------
-- 2. POLITIQUES RLS EXPLICITES SUR public.media_items
-- - administrator : SELECT, INSERT, UPDATE, DELETE
-- - responsible   : SELECT, INSERT, UPDATE, DELETE
-- - editor        : SELECT, INSERT, UPDATE (AUCUN DELETE)
-- - member / patient / visitor : SELECT des éléments publiés uniquement
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "media_items_manage_admin" ON public.media_items;
DROP POLICY IF EXISTS "media_items_select_public_or_admin" ON public.media_items;
DROP POLICY IF EXISTS "media_items_insert_staff" ON public.media_items;
DROP POLICY IF EXISTS "media_items_update_staff" ON public.media_items;
DROP POLICY IF EXISTS "media_items_delete_admin_responsible" ON public.media_items;

CREATE POLICY "media_items_select_public_or_admin"
  ON public.media_items FOR SELECT
  USING (
    (status = 'published' AND (published_at IS NULL OR published_at <= now()))
    OR public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
    OR public.has_role(auth.uid(), 'editor')
  );

CREATE POLICY "media_items_insert_staff"
  ON public.media_items FOR INSERT TO authenticated
  WITH CHECK (
    public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
    OR public.has_role(auth.uid(), 'editor')
  );

CREATE POLICY "media_items_update_staff"
  ON public.media_items FOR UPDATE TO authenticated
  USING (
    public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
    OR public.has_role(auth.uid(), 'editor')
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
    OR public.has_role(auth.uid(), 'editor')
  );

CREATE POLICY "media_items_delete_admin_responsible"
  ON public.media_items FOR DELETE TO authenticated
  USING (
    public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  );

-- Harmonisation stricte de la politique DELETE Storage sur le bucket public-media
DROP POLICY IF EXISTS "public_media_delete_staff" ON storage.objects;
DROP POLICY IF EXISTS "public_media_delete_admin_responsible" ON storage.objects;
CREATE POLICY "public_media_delete_admin_responsible"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'public-media'
    AND (
      public.has_role(auth.uid(), 'administrator')
      OR public.has_role(auth.uid(), 'responsible')
    )
  );

-- ------------------------------------------------------------------------------
-- 3. CENTRALISATION INITIALE (IDEMPOTENTE) DES IMAGES ÉDITORIALES DE L'ACCUEIL
-- N'insère chaque visuel que si aucun enregistrement ne porte déjà ce slot.
-- Aucune image existante ni aucune publication n'est supprimée ou écrasée.
-- ------------------------------------------------------------------------------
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
  v.title,
  v.subtitle,
  v.description,
  v.description_html,
  v.category,
  'photo',
  v.media_url,
  v.alt_text,
  'published',
  v.show_on_home,
  v.home_display_order,
  v.home_section_slot,
  v.display_order,
  now()
FROM (
  VALUES
    (
      'Paysage naturel de l’Estuaire à l’aube',
      'Bannière principale de la page d’accueil',
      'Bannière institutionnelle de MUNE NDAHU MAHANG (C.I.T.R.A.G.) à Ntoum, dans la province de l’Estuaire au Gabon.',
      '<h3>Bannière d’accueil</h3><p>Paysage naturel de l’Estuaire à l’aube accompagnant la présentation officielle de <strong>MUNE NDAHU MAHANG (C.I.T.R.A.G.)</strong>.</p>',
      'vie_temple',
      '/src/assets/images/gabon_river_mist_hero_1797519133130.jpg',
      'Paysage naturel gabonais à l’aube dans l’Estuaire',
      true,
      1,
      'hero_banner',
      1
    ),
    (
      'Photographie officielle avec Papa Eli',
      'Visuel principal de présentation',
      'Photographie officielle du responsable spirituel Papa Eli au sein de MUNE NDAHU MAHANG — C.I.T.R.A.G.',
      '<h3>Papa Eli</h3><p>Photographie officielle conservée dans son intégrité d’origine pour l’accueil et la page dédiée à <strong>Papa Eli</strong>.</p>',
      'culture_traditions',
      '/assets/aistudio/Accueil_mystique_du_temple_Bwiti_au_Gabon_39c0e28d.png',
      'Photographie officielle avec Papa Eli',
      true,
      2,
      'hero_papa_eli',
      2
    ),
    (
      'Le Temple à Ntoum',
      'Architecture d’accueil et cadre naturel au cœur de l’Estuaire.',
      'Présentation du sanctuaire MUNE NDAHU MAHANG situé à Ntoum (Zone d’Estuaire, République Gabonaise).',
      '<h3>Le Temple à Ntoum</h3><p>Architecture d’accueil et cadre naturel au cœur de l’Estuaire.</p><p>Ce visuel illustre la carte découverte dédiée au sanctuaire sur la page d’accueil.</p>',
      'vie_temple',
      '/src/assets/images/ntoum_sanctuary_pavilion_1797515991533.jpg',
      'Pavillon architectural en bois entouré de forêt à Ntoum',
      true,
      3,
      'card_temple',
      3
    ),
    (
      'Histoire & Tradition',
      'Transmission culturelle et repères publics validés.',
      'Transmission culturelle encadrée dans le respect intégral de la tradition Bwiti Fang, sans divulgation de secrets initiatiques.',
      '<h3>Histoire &amp; Tradition</h3><p>Transmission culturelle et repères publics validés sous l’autorité de <strong>Papa Eli</strong>.</p>',
      'culture_traditions',
      '/src/assets/images/culture_transmission_editorial_1797519133530.jpg',
      'Table de travail en bois sombre et ouvrages d’archives',
      true,
      4,
      'card_tradition',
      4
    ),
    (
      'Activités & Services',
      'Rencontres ouvertes et modalités d’accompagnement.',
      'Rencontres communautaires, journées d’accueil et programmes ouverts organisés à Ntoum selon le calendrier validé.',
      '<h3>Activités &amp; Services</h3><p>Rencontres ouvertes et modalités d’accompagnement du sanctuaire.</p>',
      'activites_communautaires',
      '/src/assets/images/community_gathering_pavilion_1797519134167.jpg',
      'Pavillon ouvert en bois naturel pour l’accueil des rencontres',
      true,
      5,
      'card_activites',
      5
    ),
    (
      'Événements & Annonces',
      'Calendrier officiel et actualités du sanctuaire.',
      'Calendrier officiel des rencontres ouvertes, annonces institutionnelles et actualités du sanctuaire.',
      '<h3>Événements &amp; Annonces</h3><p>Calendrier officiel et actualités publiés après validation du responsable.</p>',
      'ceremonies_evenements',
      '/src/assets/images/ntoum_calendar_events_banner_1797519134086.jpg',
      'Cour en pierre et bois du temple en fin d’après-midi',
      true,
      6,
      'card_evenements',
      6
    ),
    (
      'Harpe sacrée Ngombi',
      'Patrimoine visuel officiel C.I.T.R.A.G. conservé dans son intégrité originale.',
      'La harpe sacrée occupe une place importante dans les traditions et les cérémonies du Bwiti. Elle accompagne les chants et les moments de communion spirituelle.',
      '<h2>LA HARPE SACRÉE</h2><h3>Présentation</h3><p>La harpe sacrée occupe une place importante dans les traditions et les cérémonies du Bwiti.</p><h3>Signification spirituelle</h3><p>Elle accompagne les chants et les moments de communion spirituelle.</p><p>Ses principales dimensions symboliques :</p><ul><li>La transmission des traditions.</li><li>La mémoire ancestrale.</li><li>L’unité et le partage.</li></ul>',
      'culture_traditions',
      '/assets/aistudio/Accueil_mystique_du_temple_Bwiti_au_Gabon_39c0e28d.png',
      'Harpe sacrée Ngombi — visuel officiel C.I.T.R.A.G.',
      true,
      7,
      'section_ngombi',
      7
    ),
    (
      'Notre mission et nos valeurs',
      'Cour ombragée et botanique naturelle du temple.',
      'Unité, partage et respect strict des personnes au sein de MUNE NDAHU MAHANG (C.I.T.R.A.G.).',
      '<h3>Notre mission et nos valeurs</h3><p>Unité, partage, confidentialité et respect strict des personnes dans un cadre transparent conforme à la législation gabonaise (Loi n°025/2023).</p>',
      'vie_temple',
      '/src/assets/images/estuaire_courtyard_nature_1797515992935.jpg',
      'Cour ombragée et botanique naturelle du temple',
      true,
      8,
      'section_mission',
      8
    )
) AS v(
  title,
  subtitle,
  description,
  description_html,
  category,
  media_url,
  alt_text,
  show_on_home,
  home_display_order,
  home_section_slot,
  display_order
)
WHERE NOT EXISTS (
  SELECT 1
  FROM public.media_items m
  WHERE m.home_section_slot = v.home_section_slot
);

-- ------------------------------------------------------------------------------
-- 4. VÉRIFICATION REALTIME SÉCURISÉE (to_regclass)
-- ------------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND to_regclass('public.media_items') IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'media_items'
    ) THEN
      EXECUTE 'ALTER PUBLICATION supabase_realtime ADD TABLE public.media_items';
    END IF;
  END IF;
END;
$$;
