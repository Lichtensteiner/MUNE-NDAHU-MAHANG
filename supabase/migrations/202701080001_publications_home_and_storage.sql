-- ==============================================================================
-- MIGRATION 202701080001 : PUBLICATIONS (CHEMIN STORAGE, VISIBILITÉ ACCUEIL &
-- SÉCURITÉ DES URLS D'IMAGES)
-- Projet : MUNE NDAHU MAHANG — Institution : C.I.T.R.A.B. (Ntoum, Gabon)
-- Sûre, additive, idempotente et strictement non destructive.
-- Réutilise la table existante public.site_contents et le bucket public-media.
-- À exécuter MANUELLEMENT dans Supabase SQL Editor après validation.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. PRÉREQUIS MINIMAL
-- ------------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.site_contents') IS NULL THEN
    RAISE EXCEPTION 'Prérequis manquant : la table public.site_contents est introuvable (exécutez d’abord 202612170003_admin_cms_and_features.sql).';
  END IF;
END;
$$;

-- ------------------------------------------------------------------------------
-- 2. EXTENSION NON DESTRUCTIVE DE public.site_contents
-- - image_storage_path : chemin dans le bucket public-media (aucun binaire en DB)
-- - show_on_home       : contrôle l'affichage sur la page d'accueil & le bandeau
--   (valeur par défaut TRUE pour que les publications existantes restent visibles)
-- ------------------------------------------------------------------------------
ALTER TABLE public.site_contents
  ADD COLUMN IF NOT EXISTS image_storage_path text,
  ADD COLUMN IF NOT EXISTS show_on_home boolean NOT NULL DEFAULT true;

ALTER TABLE public.site_contents
  DROP CONSTRAINT IF EXISTS chk_site_contents_storage_path_safe;
ALTER TABLE public.site_contents
  ADD CONSTRAINT chk_site_contents_storage_path_safe CHECK (
    image_storage_path IS NULL
    OR (
      length(image_storage_path) <= 500
      AND image_storage_path NOT LIKE '%..%'
      AND image_storage_path !~* '^\s*(/|\\)'
    )
  );

-- Sécuriser image_url : autorise NULL, https:// ou /assets/... uniquement
-- (refuse javascript:, data:, vbscript:, file:).
-- Utilise NOT VALID puis VALIDATE CONSTRAINT uniquement si aucune ligne existante
-- n'est non conforme, afin de ne jamais bloquer la migration.
ALTER TABLE public.site_contents
  DROP CONSTRAINT IF EXISTS chk_site_contents_image_url_safe;
ALTER TABLE public.site_contents
  ADD CONSTRAINT chk_site_contents_image_url_safe CHECK (
    image_url IS NULL
    OR (
      length(trim(image_url)) > 0
      AND image_url !~* '^\s*(javascript|data|vbscript|file):'
      AND (image_url ~* '^https://' OR image_url LIKE '/assets/%' OR image_url LIKE '/src/assets/%')
    )
  ) NOT VALID;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.site_contents
    WHERE image_url IS NOT NULL
      AND NOT (
        length(trim(image_url)) > 0
        AND image_url !~* '^\s*(javascript|data|vbscript|file):'
        AND (image_url ~* '^https://' OR image_url LIKE '/assets/%' OR image_url LIKE '/src/assets/%')
      )
  ) THEN
    ALTER TABLE public.site_contents VALIDATE CONSTRAINT chk_site_contents_image_url_safe;
  ELSE
    RAISE NOTICE 'Contrainte chk_site_contents_image_url_safe ajoutée en NOT VALID : des lignes historiques contiennent une URL non standard.';
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_site_contents_home_published
  ON public.site_contents (status, show_on_home, published_at DESC, created_at DESC);

-- ------------------------------------------------------------------------------
-- 3. VÉRIFICATION DU BUCKET EXISTANT public-media (SANS SUPPRIMER LES FICHIERS)
-- Garantit que JPG, JPEG, PNG et WEBP sont autorisés sur le bucket existant.
-- ------------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'public-media',
  'public-media',
  true,
  52428800,
  ARRAY[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'video/mp4',
    'video/webm',
    'application/pdf'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  public = true,
  allowed_mime_types = (
    SELECT ARRAY(
      SELECT DISTINCT m
      FROM unnest(
        COALESCE(storage.buckets.allowed_mime_types, ARRAY[]::text[])
        || ARRAY['image/jpeg', 'image/png', 'image/webp']
      ) AS m
    )
  );

-- ------------------------------------------------------------------------------
-- 4. SYNCHRONISATION SUPABASE REALTIME POUR public.site_contents
-- (Idempotent — ne touche aucune table confidentielle patient/finance)
-- ------------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'site_contents'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.site_contents;
    END IF;
  END IF;
END;
$$;
