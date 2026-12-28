-- ==============================================================================
-- ROLLBACK 202701080001 : PUBLICATIONS (CHEMIN STORAGE & VISIBILITÉ ACCUEIL)
-- À n'exécuter qu'après sauvegarde explicite si un retour arrière est requis.
-- Ne supprime aucun fichier dans Storage ni aucune publication existante.
-- ==============================================================================

DROP INDEX IF EXISTS public.idx_site_contents_home_published;

ALTER TABLE public.site_contents
  DROP CONSTRAINT IF EXISTS chk_site_contents_image_url_safe,
  DROP CONSTRAINT IF EXISTS chk_site_contents_storage_path_safe,
  DROP COLUMN IF EXISTS show_on_home,
  DROP COLUMN IF EXISTS image_storage_path;
