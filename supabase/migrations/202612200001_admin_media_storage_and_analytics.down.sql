-- ==============================================================================
-- ROLLBACK 202612200001 (Sûr — ne supprime aucune ligne ni bucket existant)
-- ==============================================================================

DROP FUNCTION IF EXISTS public.get_public_media_storage_usage();
DROP POLICY IF EXISTS "public_media_delete_staff" ON storage.objects;
DROP POLICY IF EXISTS "public_media_update_staff" ON storage.objects;
DROP INDEX IF EXISTS public.idx_media_items_storage_path;
DROP INDEX IF EXISTS public.idx_media_items_category_status_created;

-- Note : les colonnes ajoutées sur media_items ne sont pas supprimées par sécurité
-- afin d'éviter toute perte de métadonnées déjà enregistrées.
