-- Rollback non destructif de la migration 202612220001
-- Les publications existantes et leurs données ne sont pas supprimées.

DROP INDEX IF EXISTS public.idx_media_items_home_slot;
DROP INDEX IF EXISTS public.idx_media_items_home_featured;

-- Note : par sécurité, les colonnes description_html, show_on_home,
-- home_display_order et home_section_slot ne sont pas supprimées automatiquement.
-- Les politiques RLS restrictives (éditeur sans DELETE) sont conservées par défaut.
