-- ==============================================================================
-- MIGRATION 202612170003 : CONSOLE D'ADMINISTRATION COMPLÈTE (CMS, ÉVÉNEMENTS,
-- MÉDIATHÈQUE, FONCTIONNALITÉS DU SITE & PARAMÈTRES OFFICIELS)
-- Projet : MUNE NDAHU MAHANG — Institution : C.I.T.R.A.G. (Ntoum, Gabon)
-- Sûre, non destructive et protégée par Row Level Security (RLS).
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. TABLE site_contents (Actualités, Annonces, Publications, Services, FAQ)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.site_contents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (length(trim(slug)) > 0 AND length(slug) <= 140),
  category text NOT NULL CHECK (
    category IN ('news', 'announcement', 'publication', 'service', 'faq', 'page_section')
  ),
  title text NOT NULL CHECK (length(trim(title)) > 0 AND length(title) <= 180),
  subtitle text CHECK (subtitle IS NULL OR length(subtitle) <= 300),
  body text NOT NULL CHECK (length(trim(body)) > 0 AND length(body) <= 8000),
  image_url text,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending_validation', 'published')),
  display_order integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_site_contents_cat_status
  ON public.site_contents (category, status, display_order);

DROP TRIGGER IF EXISTS trg_site_contents_updated_at ON public.site_contents;
CREATE TRIGGER trg_site_contents_updated_at
  BEFORE UPDATE ON public.site_contents
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ------------------------------------------------------------------------------
-- 2. TABLE temple_events (Calendrier & Événements du temple)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.temple_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (length(trim(title)) > 0 AND length(title) <= 180),
  description text NOT NULL CHECK (length(trim(description)) > 0 AND length(description) <= 4000),
  event_date timestamptz NOT NULL,
  location text NOT NULL DEFAULT 'MUNE NDAHU MAHANG (C.I.T.R.A.G.) — Ntoum, Estuaire',
  capacity integer CHECK (capacity IS NULL OR capacity > 0),
  registration_open boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending_validation', 'published', 'cancelled')),
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_temple_events_status_date
  ON public.temple_events (status, event_date);

DROP TRIGGER IF EXISTS trg_temple_events_updated_at ON public.temple_events;
CREATE TRIGGER trg_temple_events_updated_at
  BEFORE UPDATE ON public.temple_events
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ------------------------------------------------------------------------------
-- 3. TABLE media_items (Galerie photographique et vidéos autorisées)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.media_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (length(trim(title)) > 0 AND length(title) <= 160),
  subtitle text CHECK (subtitle IS NULL OR length(subtitle) <= 280),
  media_type text NOT NULL CHECK (media_type IN ('photo', 'video')),
  media_url text NOT NULL CHECK (length(trim(media_url)) > 0),
  thumbnail_url text,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending_validation', 'published')),
  display_order integer NOT NULL DEFAULT 0,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_media_items_type_status
  ON public.media_items (media_type, status, display_order);

DROP TRIGGER IF EXISTS trg_media_items_updated_at ON public.media_items;
CREATE TRIGGER trg_media_items_updated_at
  BEFORE UPDATE ON public.media_items
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ------------------------------------------------------------------------------
-- 4. TABLE site_features (Activation / désactivation des fonctionnalités du site)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.site_features (
  key text PRIMARY KEY CHECK (length(trim(key)) > 0 AND length(key) <= 80),
  label text NOT NULL CHECK (length(trim(label)) > 0 AND length(label) <= 140),
  description text NOT NULL DEFAULT '',
  category text NOT NULL DEFAULT 'module',
  is_enabled boolean NOT NULL DEFAULT true,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_site_features_updated_at ON public.site_features;
CREATE TRIGGER trg_site_features_updated_at
  BEFORE UPDATE ON public.site_features
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

INSERT INTO public.site_features (key, label, description, category, is_enabled)
VALUES
  ('public_news', 'Actualités et annonces publiques', 'Afficher les actualités et annonces publiées sur le site public.', 'editorial', true),
  ('public_publications', 'Publications et textes validés', 'Afficher la rubrique Publications dans la Médiathèque.', 'editorial', true),
  ('public_events', 'Calendrier et événements', 'Afficher les événements programmés sur le site et dans l’espace membre.', 'events', true),
  ('public_gallery', 'Galerie photographique', 'Afficher les photographies autorisées dans la galerie publique.', 'media', true),
  ('public_videos', 'Médiathèque vidéo', 'Afficher les séquences vidéo autorisées par le responsable spirituel.', 'media', true),
  ('member_registration', 'Inscriptions nouveaux membres', 'Autoriser l’ouverture de nouveaux comptes membres.', 'auth', true),
  ('consultation_requests', 'Demandes de consultation (18+)', 'Afficher l’orientation vers les consultations en présentiel ou à distance.', 'consultations', true),
  ('contact_form', 'Formulaire de contact public', 'Permettre l’envoi de demandes d’information depuis la page Contact.', 'contact', true)
ON CONFLICT (key) DO NOTHING;

-- ------------------------------------------------------------------------------
-- 5. TABLE site_settings (Coordonnées et mentions institutionnelles éditables)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.site_settings (
  key text PRIMARY KEY CHECK (length(trim(key)) > 0 AND length(key) <= 80),
  label text NOT NULL CHECK (length(trim(label)) > 0 AND length(label) <= 140),
  value text NOT NULL DEFAULT '',
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_site_settings_updated_at ON public.site_settings;
CREATE TRIGGER trg_site_settings_updated_at
  BEFORE UPDATE ON public.site_settings
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

INSERT INTO public.site_settings (key, label, value)
VALUES
  ('temple_slogan', 'Devise officielle affichée sur l’accueil', '« Une voie spirituelle, un chemin d’harmonie au cœur du Gabon »'),
  ('temple_location', 'Localisation officielle du sanctuaire', 'Zone d’Estuaire – Ntoum, République Gabonaise. L’itinéraire précis est transmis après confirmation de rendez-vous.'),
  ('official_phone_notice', 'Mention téléphone et relais à l’étranger', 'Numéros officiels et contacts relais en attente de validation écrite par Papa Eli.'),
  ('editorial_charter_notice', 'Mention charte de validation Papa Eli', 'Tous les textes traditionnels, tarifs et calendriers sont publiés uniquement après validation de Papa Eli.')
ON CONFLICT (key) DO NOTHING;

-- ------------------------------------------------------------------------------
-- 6. ROW LEVEL SECURITY (RLS) STRICTE
-- Lecture publique limitée aux éléments publiés ; ajout/modification/suppression
-- réservés exclusivement aux rôles habilités (administrator / responsible / editor).
-- ------------------------------------------------------------------------------
ALTER TABLE public.site_contents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.temple_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.media_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_features ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.site_settings ENABLE ROW LEVEL SECURITY;

-- site_contents
DROP POLICY IF EXISTS "site_contents_select_public_or_admin" ON public.site_contents;
CREATE POLICY "site_contents_select_public_or_admin"
  ON public.site_contents FOR SELECT
  USING (
    status = 'published'
    OR public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
    OR public.has_role(auth.uid(), 'editor')
  );

DROP POLICY IF EXISTS "site_contents_manage_admin" ON public.site_contents;
CREATE POLICY "site_contents_manage_admin"
  ON public.site_contents FOR ALL
  TO authenticated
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

-- temple_events
DROP POLICY IF EXISTS "temple_events_select_public_or_admin" ON public.temple_events;
CREATE POLICY "temple_events_select_public_or_admin"
  ON public.temple_events FOR SELECT
  USING (
    status = 'published'
    OR public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  );

DROP POLICY IF EXISTS "temple_events_manage_admin" ON public.temple_events;
CREATE POLICY "temple_events_manage_admin"
  ON public.temple_events FOR ALL
  TO authenticated
  USING (
    public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  );

-- media_items
DROP POLICY IF EXISTS "media_items_select_public_or_admin" ON public.media_items;
CREATE POLICY "media_items_select_public_or_admin"
  ON public.media_items FOR SELECT
  USING (
    status = 'published'
    OR public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
    OR public.has_role(auth.uid(), 'editor')
  );

DROP POLICY IF EXISTS "media_items_manage_admin" ON public.media_items;
CREATE POLICY "media_items_manage_admin"
  ON public.media_items FOR ALL
  TO authenticated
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

-- site_features (lecture publique, gestion exclusive administrator)
DROP POLICY IF EXISTS "site_features_select_all" ON public.site_features;
CREATE POLICY "site_features_select_all"
  ON public.site_features FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "site_features_manage_admin_only" ON public.site_features;
CREATE POLICY "site_features_manage_admin_only"
  ON public.site_features FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'administrator'))
  WITH CHECK (public.has_role(auth.uid(), 'administrator'));

-- site_settings (lecture publique, gestion administrator ou responsible)
DROP POLICY IF EXISTS "site_settings_select_all" ON public.site_settings;
CREATE POLICY "site_settings_select_all"
  ON public.site_settings FOR SELECT
  USING (true);

DROP POLICY IF EXISTS "site_settings_manage_admin" ON public.site_settings;
CREATE POLICY "site_settings_manage_admin"
  ON public.site_settings FOR ALL
  TO authenticated
  USING (
    public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  );

-- Autoriser aussi l'administrateur à mettre à jour account_status des membres
DROP POLICY IF EXISTS "profiles_admin_update_all" ON public.profiles;
CREATE POLICY "profiles_admin_update_all"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (public.has_role(auth.uid(), 'administrator'))
  WITH CHECK (public.has_role(auth.uid(), 'administrator'));
