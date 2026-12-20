-- ==============================================================================
-- MIGRATION 202612200001 : MÉDIATHÈQUE SUPABASE STORAGE COMPLÈTE,
-- MÉTRIQUES ADMINISTRATIVES AGRÉGÉES & PUBLICATION REALTIME
-- Projet : MUNE NDAHU MAHANG — Institution : C.I.T.R.A.G. (Ntoum, Gabon)
-- Sûre, additive, idempotente et strictement non destructive.
-- À exécuter MANUELLEMENT dans Supabase SQL Editor après validation.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. EXTENSION NON DESTRUCTIVE DE public.media_items
-- Conserve toutes les lignes et colonnes existantes.
-- ------------------------------------------------------------------------------
ALTER TABLE public.media_items DROP CONSTRAINT IF EXISTS media_items_media_type_check;
ALTER TABLE public.media_items
  ADD CONSTRAINT media_items_media_type_check
  CHECK (media_type IN ('photo', 'video', 'document'));

ALTER TABLE public.media_items
  ADD COLUMN IF NOT EXISTS description text CHECK (description IS NULL OR length(description) <= 4000),
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'galerie_photo'
    CHECK (category IN (
      'vie_temple',
      'ceremonies_evenements',
      'activites_communautaires',
      'culture_traditions',
      'actualites',
      'galerie_photo',
      'archives'
    )),
  ADD COLUMN IF NOT EXISTS storage_bucket text CHECK (storage_bucket IS NULL OR storage_bucket = 'public-media'),
  ADD COLUMN IF NOT EXISTS storage_path text CHECK (storage_path IS NULL OR (length(storage_path) <= 500 AND storage_path NOT LIKE '%..%')),
  ADD COLUMN IF NOT EXISTS thumbnail_storage_path text CHECK (thumbnail_storage_path IS NULL OR (length(thumbnail_storage_path) <= 500 AND thumbnail_storage_path NOT LIKE '%..%')),
  ADD COLUMN IF NOT EXISTS original_filename text CHECK (original_filename IS NULL OR length(original_filename) <= 260),
  ADD COLUMN IF NOT EXISTS mime_type text CHECK (mime_type IS NULL OR length(mime_type) <= 120),
  ADD COLUMN IF NOT EXISTS file_size_bytes bigint CHECK (file_size_bytes IS NULL OR file_size_bytes >= 0),
  ADD COLUMN IF NOT EXISTS alt_text text CHECK (alt_text IS NULL OR length(alt_text) <= 400),
  ADD COLUMN IF NOT EXISTS published_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_media_items_category_status_created
  ON public.media_items (category, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_media_items_storage_path
  ON public.media_items (storage_bucket, storage_path)
  WHERE storage_path IS NOT NULL;

-- Autoriser aussi les chemins https:// Supabase Storage et /assets/ (sans javascript:/data:)
ALTER TABLE public.media_items DROP CONSTRAINT IF EXISTS chk_media_items_url_safe;
ALTER TABLE public.media_items
  ADD CONSTRAINT chk_media_items_url_safe CHECK (
    media_url !~* '^\s*(javascript|data|vbscript|file):'
    AND (media_url ~* '^https://' OR media_url LIKE '/assets/%')
  );

-- Mettre à jour le bucket public-media existant (ajouter GIF, PDF et limite 50 Mo pour vidéos)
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
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- ------------------------------------------------------------------------------
-- 2. POLITIQUES RLS COMPLÈTES SUR storage.objects POUR public-media
-- Ajoute UPDATE et DELETE (manquants dans 202612180001) afin de permettre
-- le remplacement et la suppression réelle des fichiers par le personnel habilité.
-- Les buckets privés member-docs et patient-docs restent STRICTEMENT inchangés.
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS "public_media_update_staff" ON storage.objects;
CREATE POLICY "public_media_update_staff"
  ON storage.objects FOR UPDATE TO authenticated
  USING (
    bucket_id = 'public-media'
    AND (
      public.has_role(auth.uid(), 'administrator')
      OR public.has_role(auth.uid(), 'responsible')
      OR public.has_role(auth.uid(), 'editor')
    )
  )
  WITH CHECK (
    bucket_id = 'public-media'
    AND (
      public.has_role(auth.uid(), 'administrator')
      OR public.has_role(auth.uid(), 'responsible')
      OR public.has_role(auth.uid(), 'editor')
    )
  );

DROP POLICY IF EXISTS "public_media_delete_staff" ON storage.objects;
CREATE POLICY "public_media_delete_staff"
  ON storage.objects FOR DELETE TO authenticated
  USING (
    bucket_id = 'public-media'
    AND (
      public.has_role(auth.uid(), 'administrator')
      OR public.has_role(auth.uid(), 'responsible')
      OR public.has_role(auth.uid(), 'editor')
    )
  );

-- ------------------------------------------------------------------------------
-- 3. RPC : ESPACE DE STOCKAGE RÉELLEMENT UTILISÉ (public-media uniquement)
-- Ne révèle jamais les fichiers de member-docs ni de patient-docs.
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_public_media_storage_usage()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, storage
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_count bigint := 0;
  v_bytes bigint := 0;
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = v_uid AND role IN ('administrator', 'responsible', 'editor')
  ) THEN
    RAISE EXCEPTION 'Accès réservé aux profils habilités.';
  END IF;

  SELECT
    count(*)::bigint,
    COALESCE(sum((metadata->>'size')::bigint), 0)::bigint
  INTO v_count, v_bytes
  FROM storage.objects
  WHERE bucket_id = 'public-media';

  RETURN jsonb_build_object(
    'bucket', 'public-media',
    'file_count', v_count,
    'total_bytes', v_bytes,
    'max_file_bytes', 52428800,
    'measured_at', now()
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_public_media_storage_usage() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_public_media_storage_usage() TO authenticated;

-- ------------------------------------------------------------------------------
-- 4. EXTENSION DES MÉTRIQUES AGRÉGÉES (ZÉRO DONNÉE CONFIDENTIELLE PATIENT)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_admin_platform_metrics()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.user_roles WHERE user_id = v_uid AND role IN ('administrator', 'responsible')
  ) THEN
    RAISE EXCEPTION 'Accès réservé aux profils habilités.';
  END IF;

  RETURN jsonb_build_object(
    'total_profiles', (SELECT count(*) FROM public.profiles),
    'active_profiles', (SELECT count(*) FROM public.profiles WHERE account_status = 'active'),
    'new_members_30d', (SELECT count(*) FROM public.profiles WHERE created_at >= now() - interval '30 days'),
    'patients_count', (SELECT count(DISTINCT user_id) FROM public.user_roles WHERE role = 'patient'),
    'published_contents', (SELECT count(*) FROM public.site_contents WHERE status = 'published'),
    'pending_contents', (SELECT count(*) FROM public.site_contents WHERE status = 'pending_validation'),
    'published_events', (SELECT count(*) FROM public.temple_events WHERE status = 'published'),
    'events_completed', (SELECT count(*) FROM public.temple_events WHERE status = 'published' AND event_date < now()),
    'media_count', (SELECT count(*) FROM public.media_items),
    'total_event_registrations', (SELECT count(*) FROM public.event_registrations WHERE status = 'registered'),
    'open_support_requests', (SELECT count(*) FROM public.support_requests WHERE status IN ('open', 'in_progress')),
    'contact_pending_count', (SELECT count(*) FROM public.support_requests WHERE category = 'contact' AND status IN ('open', 'in_progress')),
    'assistance_requests_count', (SELECT count(*) FROM public.support_requests WHERE category IN ('assistance', 'patient_access')),
    'appointments_total_count', (SELECT count(*) FROM public.appointments),
    'appointments_pending_count', (SELECT count(*) FROM public.appointments WHERE status = 'pending'),
    'appointments_confirmed_count', (SELECT count(*) FROM public.appointments WHERE status IN ('confirmed', 'paid', 'completed')),
    'unread_notifications_count', (
      SELECT count(*) FROM public.notifications
      WHERE read_at IS NULL
        AND (
          recipient_user_id = v_uid
          OR recipient_role IN (SELECT role FROM public.user_roles WHERE user_id = v_uid)
        )
    ),
    'unresolved_errors_count', (SELECT count(*) FROM public.system_error_logs WHERE resolved = false),
    'open_tasks_count', (SELECT count(*) FROM public.admin_tasks WHERE status <> 'done')
  );
END;
$$;

-- ------------------------------------------------------------------------------
-- 5. PUBLICATION SUPABASE REALTIME COMPLÈTE (FILTRÉE PAR RLS)
-- N'ajoute JAMAIS patient_records, patient_documents ni private_messages généraux.
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'media_items',
    'site_contents',
    'temple_events',
    'event_registrations',
    'support_requests',
    'profiles',
    'notifications',
    'site_settings',
    'appointments',
    'admin_tasks'
  ]
  LOOP
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
      IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = v_tbl
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_tbl);
      END IF;
    END IF;
  END LOOP;
END;
$$;
