-- ==============================================================================
-- MIGRATION 202612180001 : DURCISSEMENT SÉCURITÉ, ESPACES SÉPARÉS, PARAMÈTRES
-- TEMPS RÉEL, HISTORIQUE, GÉOLOCALISATION, NOTIFICATIONS & SUPERVISION RÉELLE
-- Projet : MUNE NDAHU MAHANG — Institution : C.I.T.R.A.G. (Ntoum, Gabon)
-- RÈGLE : 100 % ADDITIVE, IDEMPOTENTE ET NON DESTRUCTIVE.
-- À exécuter dans Supabase → SQL Editor UNIQUEMENT après validation explicite.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. DURCISSEMENT DES FONCTIONS & TRIGGERS EXISTANTS (SANS PERTE DE DONNÉES)
-- ------------------------------------------------------------------------------

-- 1.1 Empêcher l'énumération des rôles d'autres utilisateurs via /rest/v1/rpc/has_role
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN _user_id IS NULL THEN false
    WHEN auth.uid() IS NULL THEN false
    WHEN _user_id <> auth.uid() AND NOT EXISTS (
      SELECT 1 FROM public.user_roles a
      WHERE a.user_id = auth.uid() AND a.role = 'administrator'
    ) THEN false
    ELSE EXISTS (
      SELECT 1
      FROM public.user_roles ur
      WHERE ur.user_id = _user_id
        AND ur.role = _role
    )
  END;
$$;

-- 1.2 Verrouiller email et auth_provider en plus de id et account_status sur profiles
CREATE OR REPLACE FUNCTION public.guard_profile_sensitive_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_admin boolean;
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'Modification de l identifiant interdite.';
  END IF;

  -- Autoriser les triggers internes (ex: handle_user_sign_in quand auth.uid() est null)
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  v_is_admin := EXISTS (
    SELECT 1 FROM public.user_roles ur
    WHERE ur.user_id = auth.uid() AND ur.role = 'administrator'
  );

  IF NEW.account_status IS DISTINCT FROM OLD.account_status AND NOT v_is_admin THEN
    RAISE EXCEPTION 'Seul un administrateur habilité peut modifier account_status.';
  END IF;

  IF NEW.email IS DISTINCT FROM OLD.email AND NOT v_is_admin THEN
    RAISE EXCEPTION 'La modification directe de l adresse e-mail du profil est interdite.';
  END IF;

  IF NEW.auth_provider IS DISTINCT FROM OLD.auth_provider AND NOT v_is_admin THEN
    RAISE EXCEPTION 'La modification du fournisseur d authentification est interdite.';
  END IF;

  RETURN NEW;
END;
$$;

-- 1.3 Empêcher la suppression du dernier administrateur ou l'auto-retrait administrator
CREATE OR REPLACE FUNCTION public.prevent_last_admin_removal()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_remaining_admins integer;
BEGIN
  IF (TG_OP = 'DELETE' AND OLD.role = 'administrator')
     OR (TG_OP = 'UPDATE' AND OLD.role = 'administrator' AND NEW.role IS DISTINCT FROM 'administrator') THEN
    IF auth.uid() IS NOT NULL AND OLD.user_id = auth.uid() THEN
      RAISE EXCEPTION 'Par sécurité, un administrateur ne peut pas retirer son propre rôle administrator.';
    END IF;

    SELECT count(*) INTO v_remaining_admins
    FROM public.user_roles
    WHERE role = 'administrator' AND id <> OLD.id;

    IF v_remaining_admins = 0 THEN
      RAISE EXCEPTION 'Impossible de supprimer le dernier administrateur actif de la plateforme.';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_last_admin_removal ON public.user_roles;
CREATE TRIGGER trg_prevent_last_admin_removal
  BEFORE UPDATE OR DELETE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.prevent_last_admin_removal();

-- 1.4 Supprimer la possibilité d'effacer la piste de consentement APDPVP (user_consents)
ALTER TABLE public.user_consents DROP CONSTRAINT IF EXISTS user_consents_consent_type_check;
ALTER TABLE public.user_consents
  ADD CONSTRAINT user_consents_consent_type_check CHECK (
    consent_type IN (
      'terms_of_use',
      'privacy_policy_apdpvp',
      'patient_sensitive_data',
      'video_consultation',
      'location_share'
    )
  );

DROP POLICY IF EXISTS "user_consents_own_all" ON public.user_consents;
DROP POLICY IF EXISTS "user_consents_select_own" ON public.user_consents;
DROP POLICY IF EXISTS "user_consents_insert_own" ON public.user_consents;
DROP POLICY IF EXISTS "user_consents_update_own" ON public.user_consents;

CREATE POLICY "user_consents_select_own"
  ON public.user_consents FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE POLICY "user_consents_insert_own"
  ON public.user_consents FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "user_consents_update_own"
  ON public.user_consents FOR UPDATE TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 1.5 Restreindre user_activity_logs côté client aux activités non privilégiées
DROP POLICY IF EXISTS "user_activity_logs_insert_own" ON public.user_activity_logs;
CREATE POLICY "user_activity_logs_insert_own"
  ON public.user_activity_logs FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = user_id
    AND activity_type NOT IN ('role_granted', 'role_revoked', 'admin_role_granted', 'admin_role_revoked')
  );

-- ------------------------------------------------------------------------------
-- 2. EXTENSION NON DESTRUCTIVE DES TABLES EXISTANTES
-- ------------------------------------------------------------------------------

-- 2.1 user_preferences : support du thème 'auto', densité, animations réduites, confidentialité & version
ALTER TABLE public.user_preferences DROP CONSTRAINT IF EXISTS user_preferences_theme_check;
ALTER TABLE public.user_preferences
  ADD CONSTRAINT user_preferences_theme_check CHECK (theme IN ('ivory', 'dark', 'auto'));

ALTER TABLE public.user_preferences
  ADD COLUMN IF NOT EXISTS display_density text NOT NULL DEFAULT 'comfortable'
    CHECK (display_density IN ('comfortable', 'compact')),
  ADD COLUMN IF NOT EXISTS reduce_animations boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS privacy_flags jsonb NOT NULL DEFAULT '{"show_profile_to_members": false, "allow_location_share": false}'::jsonb,
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;

-- 2.2 site_contents & temple_events : workflow éditorial étendu
ALTER TABLE public.site_contents DROP CONSTRAINT IF EXISTS site_contents_status_check;
ALTER TABLE public.site_contents
  ADD CONSTRAINT site_contents_status_check CHECK (
    status IN ('draft', 'pending_validation', 'validated', 'scheduled', 'published')
  );

ALTER TABLE public.site_contents
  ADD COLUMN IF NOT EXISTS scheduled_at timestamptz,
  ADD COLUMN IF NOT EXISTS archived_at timestamptz,
  ADD COLUMN IF NOT EXISTS requires_spiritual_validation boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS view_count integer NOT NULL DEFAULT 0;

ALTER TABLE public.temple_events
  ADD COLUMN IF NOT EXISTS archived_at timestamptz;

-- 2.3 site_settings : 16 catégories, sensibilité, confirmation & gestion de conflits (version)
ALTER TABLE public.site_settings
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'identity',
  ADD COLUMN IF NOT EXISTS value_type text NOT NULL DEFAULT 'text'
    CHECK (value_type IN ('text', 'textarea', 'url', 'email', 'phone', 'boolean', 'number', 'json', 'color')),
  ADD COLUMN IF NOT EXISTS is_sensitive boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS requires_confirmation boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;

-- Séparer strictement l'écriture sur site_settings : admin = tout (sans DELETE), responsible = éditorial/footer/contact uniquement
DROP POLICY IF EXISTS "site_settings_manage_admin" ON public.site_settings;
DROP POLICY IF EXISTS "site_settings_update_admin_or_scoped_responsible" ON public.site_settings;
DROP POLICY IF EXISTS "site_settings_insert_admin_only" ON public.site_settings;

CREATE POLICY "site_settings_insert_admin_only"
  ON public.site_settings FOR INSERT TO authenticated
  WITH CHECK (public.has_role(auth.uid(), 'administrator'));

CREATE POLICY "site_settings_update_admin_or_scoped_responsible"
  ON public.site_settings FOR UPDATE TO authenticated
  USING (
    public.has_role(auth.uid(), 'administrator')
    OR (
      public.has_role(auth.uid(), 'responsible')
      AND category IN ('identity', 'footer', 'contact', 'social')
      AND is_sensitive = false
    )
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'administrator')
    OR (
      public.has_role(auth.uid(), 'responsible')
      AND category IN ('identity', 'footer', 'contact', 'social')
      AND is_sensitive = false
    )
  );

-- Enrichir site_features
INSERT INTO public.site_features (key, label, description, category, is_enabled)
VALUES
  ('dynamic_footer', 'Footer institutionnel à 6 zones', 'Afficher le pied de page dynamique configurable.', 'appearance', true),
  ('temple_geolocation', 'Carte et itinéraire du temple', 'Afficher la carte et l’itinéraire sur Contact (uniquement si coordonnées validées).', 'geolocation', true),
  ('member_location_share', 'Partage de position volontaire', 'Permettre aux membres/patients de partager temporairement leur position au responsable.', 'geolocation', true),
  ('realtime_notifications', 'Notifications temps réel', 'Activer la réception en direct des notifications ciblées.', 'notifications', true),
  ('maintenance_mode', 'Mode maintenance contrôlé', 'Afficher une bannière ou restreindre les inscriptions publiques en maintenance.', 'maintenance', false)
ON CONFLICT (key) DO NOTHING;

-- Paramètres des 16 catégories (sans aucune coordonnée GPS inventée !)
INSERT INTO public.site_settings (key, label, value, category, value_type, is_sensitive, requires_confirmation)
VALUES
  -- Catégorie 1 : Identité institutionnelle
  ('official_name', 'Nom officiel affiché', 'MUNE NDAHU MAHANG', 'identity', 'text', false, true),
  ('institution_name', 'Institution de tutelle', 'C.I.T.R.A.G.', 'identity', 'text', false, true),
  ('footer_presentation', 'Présentation institutionnelle (Footer Zone 1)', 'Centre Initiatique Traditionnel « Bwiti » sous l’autorité spirituelle de Papa Eli. Accueil sobre, confidentialité et respect de la tradition.', 'identity', 'textarea', false, false),
  -- Catégorie 2 : Logo & éléments graphiques
  ('official_logo_url', 'Logo officiel (URL sécurisée)', '/assets/aistudio/Maquette_C.I.T.R.A.G._en_six__crans_aace4f82.png', 'branding', 'url', false, false),
  -- Catégorie 3 & 4 : Apparence & Couleurs / Typographies
  ('default_theme_mode', 'Thème par défaut pour les visiteurs', 'ivory', 'appearance', 'text', false, false),
  ('accent_color_hex', 'Couleur d’accentuation institutionnelle', '#A68438', 'typography', 'color', false, false),
  ('primary_color_hex', 'Couleur principale (Vert forêt)', '#1B4332', 'typography', 'color', false, false),
  -- Catégorie 5 : Navigation
  ('nav_show_foreign_visitors', 'Afficher le lien Visiteurs de l’étranger', 'true', 'navigation', 'boolean', false, false),
  -- Catégorie 6 : Footer dynamique (6 zones)
  ('footer_copyright', 'Mention de droits (Footer)', '© 2026 MUNE NDAHU MAHANG — Institution C.I.T.R.A.G. Tous droits réservés.', 'footer', 'text', false, false),
  ('footer_legal_notice', 'Résumé conformité & éthique (Footer Zone 5)', 'Aucune promesse de guérison · Les consultations ne remplacent pas un avis médical · Aucune vente ni expédition d’iboga · Loi n°025/2023 (APDPVP Gabon).', 'footer', 'textarea', false, false),
  ('footer_show_scroll_top', 'Afficher le bouton Retour en haut', 'true', 'footer', 'boolean', false, false),
  -- Catégorie 7 : Coordonnées officielles
  ('contact_email', 'Adresse e-mail officielle d’accueil', '', 'contact', 'email', false, false),
  ('contact_phone', 'Téléphone officiel validé', '', 'contact', 'phone', false, false),
  ('contact_hours', 'Horaires d’accueil (Ntoum)', 'Sur rendez-vous confirmé uniquement (Afrique/Libreville UTC+1).', 'contact', 'text', false, false),
  -- Catégorie 8 : Géolocalisation (VIDES PAR DÉFAUT — JAMAIS INVENTÉES)
  ('geo_latitude', 'Latitude officielle du temple (décimale, ex. 0.39...)', '', 'geolocation', 'text', false, true),
  ('geo_longitude', 'Longitude officielle du temple (décimale, ex. 9.76...)', '', 'geolocation', 'text', false, true),
  ('geo_validated', 'Coordonnées GPS validées pour publication publique', 'false', 'geolocation', 'boolean', false, true),
  ('geo_access_instructions', 'Indications pratiques d’accès à Ntoum', 'Zone d’Estuaire – Ntoum, République Gabonaise. Les repères d’arrivée finaux sont confirmés après validation du rendez-vous.', 'geolocation', 'textarea', false, false),
  -- Catégorie 9 : Réseaux sociaux (uniquement si renseignés)
  ('social_facebook_url', 'Lien Facebook officiel', '', 'social', 'url', false, false),
  ('social_youtube_url', 'Lien YouTube officiel', '', 'social', 'url', false, false),
  ('social_instagram_url', 'Lien Instagram officiel', '', 'social', 'url', false, false),
  ('social_whatsapp_url', 'Lien WhatsApp officiel', '', 'social', 'url', false, false),
  -- Catégorie 10 : Notifications
  ('notif_default_retention_days', 'Durée de conservation des notifications (jours)', '90', 'notifications', 'number', false, false),
  -- Catégorie 11 : Référencement SEO
  ('seo_default_title', 'Titre SEO principal', 'MUNE NDAHU MAHANG — C.I.T.R.A.G. · Ntoum, Gabon', 'seo', 'text', false, false),
  ('seo_default_description', 'Meta description SEO globale', 'Plateforme officielle de MUNE NDAHU MAHANG (Institution C.I.T.R.A.G.) à Ntoum, Zone d’Estuaire, République Gabonaise.', 'seo', 'textarea', false, false),
  -- Catégorie 12 : Gestion des modules
  ('modules_notes', 'Note interne d’exploitation des modules', 'Activation centralisée via site_features.', 'modules', 'text', false, false),
  -- Catégorie 13 : Gestion des rôles
  ('roles_patient_min_age', 'Âge minimum légal Espace Patient', '18', 'roles', 'number', true, true),
  -- Catégorie 14 : Sécurité
  ('security_session_notice', 'Rappel politique de sécurité & APDPVP', 'Conformité Loi n°025/2023 : aucune auto-attribution de rôle et cloisonnement strict des dossiers patients.', 'security', 'textarea', true, true),
  -- Catégorie 15 : Maintenance
  ('maintenance_banner_message', 'Message bannière de maintenance', 'Maintenance programmée en cours. Les accès authentifiés restent sécurisés.', 'maintenance', 'text', true, true),
  -- Catégorie 16 : Sauvegardes
  ('backup_last_verified_note', 'Dernière vérification manuelle de sauvegarde', 'Aucune sauvegarde exportée enregistrée pour cette session.', 'backups', 'text', false, false)
ON CONFLICT (key) DO NOTHING;

-- ------------------------------------------------------------------------------
-- 3. NOUVELLES TABLES SÉCURISÉES & JOURNALISATION IMMUABLE
-- ------------------------------------------------------------------------------

-- 3.1 Historique des paramètres (immuable, sans jamais stocker de secrets)
CREATE TABLE IF NOT EXISTS public.site_settings_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  setting_key text NOT NULL,
  old_value text,
  new_value text,
  version integer NOT NULL DEFAULT 1,
  changed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  outcome text NOT NULL DEFAULT 'saved' CHECK (outcome IN ('saved', 'restored', 'rejected')),
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_site_settings_history_key_created
  ON public.site_settings_history (setting_key, created_at DESC);

-- 3.2 Journal d'activité administratif immuable
CREATE TABLE IF NOT EXISTS public.admin_activity_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  action_type text NOT NULL CHECK (length(trim(action_type)) > 0 AND length(action_type) <= 80),
  target_table text,
  target_id text,
  summary text NOT NULL CHECK (length(summary) <= 600),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_activity_logs_created
  ON public.admin_activity_logs (created_at DESC);

-- 3.3 Journal des erreurs techniques réelles (Centre de Supervision)
CREATE TABLE IF NOT EXISTS public.system_error_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  source text NOT NULL CHECK (length(trim(source)) > 0 AND length(source) <= 80),
  severity text NOT NULL DEFAULT 'error' CHECK (severity IN ('info', 'warning', 'error', 'critical')),
  message text NOT NULL CHECK (length(message) <= 600),
  resolved boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_system_error_logs_created
  ON public.system_error_logs (resolved, created_at DESC);

-- 3.4 Notifications ciblées avec protection Realtime anti-fuite
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id uuid REFERENCES public.profiles(id) ON DELETE CASCADE,
  recipient_role text CHECK (
    recipient_role IS NULL OR recipient_role IN ('member', 'patient', 'responsible', 'editor', 'administrator')
  ),
  title text NOT NULL CHECK (length(trim(title)) > 0 AND length(title) <= 160),
  body text NOT NULL CHECK (length(trim(body)) > 0 AND length(body) <= 1200),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal', 'high', 'urgent')),
  action_url text,
  read_at timestamptz,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_notifications_target CHECK (recipient_user_id IS NOT NULL OR recipient_role IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_created
  ON public.notifications (recipient_user_id, read_at, created_at DESC);

-- 3.5 Partage de géolocalisation volontaire, temporaire et révocable (Module 2)
CREATE TABLE IF NOT EXISTS public.location_shares (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  recipient_role text NOT NULL DEFAULT 'responsible' CHECK (recipient_role IN ('responsible')),
  latitude double precision NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude double precision NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  accuracy_meters integer CHECK (accuracy_meters IS NULL OR accuracy_meters >= 0),
  purpose text NOT NULL CHECK (length(trim(purpose)) > 0 AND length(purpose) <= 240),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_location_shares_active
  ON public.location_shares (user_id, expires_at DESC);

-- 3.6 Inscriptions aux événements & Demandes de contact / assistance
CREATE TABLE IF NOT EXISTS public.event_registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL REFERENCES public.temple_events(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'registered' CHECK (status IN ('registered', 'cancelled', 'attended')),
  note text CHECK (note IS NULL OR length(note) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_event_registrations_event_user UNIQUE (event_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.support_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  sender_name text NOT NULL CHECK (length(trim(sender_name)) > 0 AND length(sender_name) <= 120),
  sender_email text NOT NULL CHECK (length(trim(sender_email)) > 3 AND length(sender_email) <= 180),
  subject text NOT NULL DEFAULT 'Demande d information' CHECK (length(trim(subject)) > 0 AND length(subject) <= 180),
  message text NOT NULL CHECK (length(trim(message)) > 0 AND length(message) <= 3000),
  category text NOT NULL DEFAULT 'contact' CHECK (category IN ('contact', 'assistance', 'patient_access')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'answered', 'closed')),
  admin_response text,
  responded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3.7 Espace Patient Confidentiel & Rendez-vous (STRICTEMENT INACCESSIBLE AUX ADMIN TECHNIQUES)
CREATE TABLE IF NOT EXISTS public.appointment_availability (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  responsible_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  mode text NOT NULL DEFAULT 'both' CHECK (mode IN ('in_person', 'remote', 'both')),
  is_booked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_at > start_at)
);

CREATE TABLE IF NOT EXISTS public.appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  responsible_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  availability_id uuid REFERENCES public.appointment_availability(id) ON DELETE SET NULL,
  consultation_mode text NOT NULL CHECK (consultation_mode IN ('in_person', 'remote')),
  preferred_date timestamptz,
  motif_summary text NOT NULL CHECK (length(trim(motif_summary)) > 0 AND length(motif_summary) <= 1500),
  status text NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'accepted', 'postponed', 'refused', 'awaiting_payment', 'paid', 'confirmed', 'completed', 'cancelled')
  ),
  responsible_note text,
  video_room_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.patient_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  is_adult_attested boolean NOT NULL DEFAULT false,
  intake_notes text,
  spiritual_guidance text,
  follow_up_instructions text,
  validated_by_responsible uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.patient_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (length(trim(title)) > 0 AND length(title) <= 180),
  document_type text NOT NULL CHECK (document_type IN ('consigne', 'compte_rendu', 'piece_jointe')),
  storage_path text NOT NULL,
  authorized_for_patient boolean NOT NULL DEFAULT true,
  uploaded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.private_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  sender_role text NOT NULL CHECK (sender_role IN ('patient', 'responsible')),
  body text NOT NULL CHECK (length(trim(body)) > 0 AND length(body) <= 3000),
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3.8 Versions éditoriales & Tâches d'administration (Kanban / Liste)
CREATE TABLE IF NOT EXISTS public.content_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  content_id uuid NOT NULL REFERENCES public.site_contents(id) ON DELETE CASCADE,
  title text NOT NULL,
  body text NOT NULL,
  status text NOT NULL,
  saved_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.admin_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (length(trim(title)) > 0 AND length(title) <= 180),
  description text,
  status text NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'in_progress', 'waiting', 'done')),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
  assigned_to uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  due_at timestamptz,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Triggers updated_at sur nouvelles tables
DROP TRIGGER IF EXISTS trg_event_registrations_updated_at ON public.event_registrations;
CREATE TRIGGER trg_event_registrations_updated_at
  BEFORE UPDATE ON public.event_registrations
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_support_requests_updated_at ON public.support_requests;
CREATE TRIGGER trg_support_requests_updated_at
  BEFORE UPDATE ON public.support_requests
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_appointments_updated_at ON public.appointments;
CREATE TRIGGER trg_appointments_updated_at
  BEFORE UPDATE ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_patient_records_updated_at ON public.patient_records;
CREATE TRIGGER trg_patient_records_updated_at
  BEFORE UPDATE ON public.patient_records
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_admin_tasks_updated_at ON public.admin_tasks;
CREATE TRIGGER trg_admin_tasks_updated_at
  BEFORE UPDATE ON public.admin_tasks
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- ------------------------------------------------------------------------------
-- 3.9 VERROUILLAGES COLONNES & INTÉGRITÉ D'URLS (ANTI-FALSIFICATION)
-- ------------------------------------------------------------------------------

-- Contraintes SQL anti-URLs dangereuses (javascript:, data:, vbscript:)
ALTER TABLE public.site_contents DROP CONSTRAINT IF EXISTS chk_site_contents_image_url_safe;
ALTER TABLE public.site_contents
  ADD CONSTRAINT chk_site_contents_image_url_safe CHECK (
    image_url IS NULL
    OR (
      image_url !~* '^\s*(javascript|data|vbscript|file):'
      AND (image_url ~* '^https://' OR image_url LIKE '/assets/%')
    )
  );

ALTER TABLE public.media_items DROP CONSTRAINT IF EXISTS chk_media_items_url_safe;
ALTER TABLE public.media_items
  ADD CONSTRAINT chk_media_items_url_safe CHECK (
    media_url !~* '^\s*(javascript|data|vbscript|file):'
    AND (media_url ~* '^https://' OR media_url LIKE '/assets/%')
  );

-- Empêcher un patient de falsifier les champs réservés au responsable spirituel
CREATE OR REPLACE FUNCTION public.guard_patient_record_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT public.has_role(auth.uid(), 'responsible') THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.spiritual_guidance IS NOT NULL
         OR NEW.follow_up_instructions IS NOT NULL
         OR NEW.validated_by_responsible IS NOT NULL THEN
        RAISE EXCEPTION 'Seul le responsable habilité peut renseigner l orientation ou la validation du dossier patient.';
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.patient_id IS DISTINCT FROM OLD.patient_id
         OR NEW.spiritual_guidance IS DISTINCT FROM OLD.spiritual_guidance
         OR NEW.follow_up_instructions IS DISTINCT FROM OLD.follow_up_instructions
         OR NEW.validated_by_responsible IS DISTINCT FROM OLD.validated_by_responsible THEN
        RAISE EXCEPTION 'Modification interdite des champs réservés au responsable habilité.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_patient_record_columns ON public.patient_records;
CREATE TRIGGER trg_guard_patient_record_columns
  BEFORE INSERT OR UPDATE ON public.patient_records
  FOR EACH ROW EXECUTE FUNCTION public.guard_patient_record_columns();

-- Empêcher un patient de forcer un rendez-vous à confirmed/paid/completed ou de forger la salle vidéo
CREATE OR REPLACE FUNCTION public.guard_appointment_sensitive_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT public.has_role(auth.uid(), 'responsible') THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.status IS DISTINCT FROM 'pending'
         OR NEW.responsible_id IS NOT NULL
         OR NEW.responsible_note IS NOT NULL
         OR NEW.video_room_code IS NOT NULL THEN
        RAISE EXCEPTION 'Un rendez-vous soumis par un patient doit démarrer en attente sans validation ni lien vidéo.';
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.patient_id IS DISTINCT FROM OLD.patient_id
         OR NEW.responsible_id IS DISTINCT FROM OLD.responsible_id
         OR NEW.responsible_note IS DISTINCT FROM OLD.responsible_note
         OR NEW.video_room_code IS DISTINCT FROM OLD.video_room_code
         OR (NEW.status IS DISTINCT FROM OLD.status AND NEW.status <> 'cancelled') THEN
        RAISE EXCEPTION 'Seul le responsable habilité peut modifier le statut, la note ou le lien vidéo d un rendez-vous.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_appointment_sensitive_columns ON public.appointments;
CREATE TRIGGER trg_guard_appointment_sensitive_columns
  BEFORE INSERT OR UPDATE ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.guard_appointment_sensitive_columns();

-- Empêcher un destinataire de modifier le contenu ou la cible d'une notification (seul read_at est modifiable)
CREATE OR REPLACE FUNCTION public.guard_notification_update_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT (public.has_role(auth.uid(), 'administrator') OR public.has_role(auth.uid(), 'responsible')) THEN
    IF NEW.id IS DISTINCT FROM OLD.id
       OR NEW.recipient_user_id IS DISTINCT FROM OLD.recipient_user_id
       OR NEW.recipient_role IS DISTINCT FROM OLD.recipient_role
       OR NEW.title IS DISTINCT FROM OLD.title
       OR NEW.body IS DISTINCT FROM OLD.body
       OR NEW.priority IS DISTINCT FROM OLD.priority
       OR NEW.action_url IS DISTINCT FROM OLD.action_url
       OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
      RAISE EXCEPTION 'Seul le marquage comme lu (read_at) est autorisé pour le destinataire.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_notification_update_columns ON public.notifications;
CREATE TRIGGER trg_guard_notification_update_columns
  BEFORE UPDATE ON public.notifications
  FOR EACH ROW EXECUTE FUNCTION public.guard_notification_update_columns();

-- Empêcher un éditeur (editor) de publier directement sans validation administrateur/responsable
CREATE OR REPLACE FUNCTION public.guard_content_editor_publish()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT (public.has_role(auth.uid(), 'administrator') OR public.has_role(auth.uid(), 'responsible')) THEN
    IF NEW.status NOT IN ('draft', 'pending_validation') THEN
      RAISE EXCEPTION 'Un éditeur ne peut enregistrer que des brouillons ou soumettre pour validation.';
    END IF;
    IF NEW.published_at IS NOT NULL THEN
      NEW.published_at := NULL;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_content_editor_publish ON public.site_contents;
CREATE TRIGGER trg_guard_content_editor_publish
  BEFORE INSERT OR UPDATE ON public.site_contents
  FOR EACH ROW EXECUTE FUNCTION public.guard_content_editor_publish();

-- ------------------------------------------------------------------------------
-- 4. FONCTIONS ATOMIQUES : CONFLITS SAUVEGARDE AUTO, RESTAURATION & MÉTRIQUES RÉELLES
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.save_site_setting_with_version(
  _key text,
  _value text,
  _expected_version integer,
  _note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_admin boolean;
  v_is_responsible boolean;
  v_row public.site_settings%ROWTYPE;
  v_old_value text;
  v_clean_value text;
  v_logged_old text;
  v_logged_new text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;

  v_is_admin := EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = v_uid AND role = 'administrator');
  v_is_responsible := EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = v_uid AND role = 'responsible');

  SELECT * INTO v_row FROM public.site_settings WHERE key = _key FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Paramètre introuvable (%).', _key;
  END IF;

  IF NOT v_is_admin THEN
    IF NOT (v_is_responsible AND v_row.category IN ('identity', 'footer', 'contact', 'social') AND v_row.is_sensitive = false) THEN
      RAISE EXCEPTION 'Autorisation insuffisante pour modifier le paramètre %.', _key;
    END IF;
  END IF;

  IF v_row.version <> _expected_version THEN
    RETURN jsonb_build_object(
      'conflict', true,
      'current_version', v_row.version,
      'current_value', v_row.value,
      'updated_at', v_row.updated_at
    );
  END IF;

  v_old_value := v_row.value;
  v_clean_value := left(coalesce(trim(_value), ''), 4000);

  UPDATE public.site_settings
  SET
    value = v_clean_value,
    version = v_row.version + 1,
    updated_by = v_uid,
    updated_at = now()
  WHERE key = _key
  RETURNING * INTO v_row;

  -- Jamais stocker de valeurs secrètes en clair dans l'historique
  IF v_row.is_sensitive THEN
    v_logged_old := '[CONFIDENTIEL_MASQUÉ]';
    v_logged_new := '[CONFIDENTIEL_MASQUÉ]';
  ELSE
    v_logged_old := v_old_value;
    v_logged_new := v_clean_value;
  END IF;

  INSERT INTO public.site_settings_history (setting_key, old_value, new_value, version, changed_by, outcome, note)
  VALUES (_key, v_logged_old, v_logged_new, v_row.version, v_uid, 'saved', left(coalesce(_note, 'Sauvegarde automatique'), 240));

  INSERT INTO public.admin_activity_logs (actor_id, action_type, target_table, target_id, summary)
  VALUES (v_uid, 'setting_saved', 'site_settings', _key, 'Modification paramètre ' || _key || ' (v' || v_row.version || ').');

  RETURN jsonb_build_object(
    'conflict', false,
    'setting', to_jsonb(v_row)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.restore_site_setting_from_history(_history_id uuid)
RETURNS public.site_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_hist public.site_settings_history%ROWTYPE;
  v_setting public.site_settings%ROWTYPE;
  v_old_value text;
BEGIN
  IF v_uid IS NULL OR NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = v_uid AND role = 'administrator') THEN
    RAISE EXCEPTION 'Seul un administrateur peut restaurer une version antérieure.';
  END IF;

  SELECT * INTO v_hist FROM public.site_settings_history WHERE id = _history_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Version historique introuvable.';
  END IF;

  SELECT * INTO v_setting FROM public.site_settings WHERE key = v_hist.setting_key FOR UPDATE;
  IF v_setting.is_sensitive THEN
    RAISE EXCEPTION 'Restauration automatique désactivée pour les paramètres sensibles masqués.';
  END IF;

  v_old_value := v_setting.value;

  UPDATE public.site_settings
  SET
    value = coalesce(v_hist.new_value, ''),
    version = v_setting.version + 1,
    updated_by = v_uid,
    updated_at = now()
  WHERE key = v_hist.setting_key
  RETURNING * INTO v_setting;

  INSERT INTO public.site_settings_history (setting_key, old_value, new_value, version, changed_by, outcome, note)
  VALUES (v_hist.setting_key, v_old_value, v_hist.new_value, v_setting.version, v_uid, 'restored', 'Restauration depuis version v' || v_hist.version);

  INSERT INTO public.admin_activity_logs (actor_id, action_type, target_table, target_id, summary)
  VALUES (v_uid, 'setting_restored', 'site_settings', v_hist.setting_key, 'Restauration du paramètre ' || v_hist.setting_key || ' vers v' || v_hist.version);

  RETURN v_setting;
END;
$$;

-- Métriques agrégées 100 % réelles pour l'administration SANS exposer aucune donnée confidentielle patient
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
    'published_contents', (SELECT count(*) FROM public.site_contents WHERE status = 'published'),
    'pending_contents', (SELECT count(*) FROM public.site_contents WHERE status = 'pending_validation'),
    'published_events', (SELECT count(*) FROM public.temple_events WHERE status = 'published'),
    'total_event_registrations', (SELECT count(*) FROM public.event_registrations WHERE status = 'registered'),
    'open_support_requests', (SELECT count(*) FROM public.support_requests WHERE status IN ('open', 'in_progress')),
    'appointments_pending_count', (SELECT count(*) FROM public.appointments WHERE status = 'pending'),
    'appointments_confirmed_count', (SELECT count(*) FROM public.appointments WHERE status IN ('confirmed', 'paid', 'completed')),
    'unresolved_errors_count', (SELECT count(*) FROM public.system_error_logs WHERE resolved = false),
    'open_tasks_count', (SELECT count(*) FROM public.admin_tasks WHERE status <> 'done')
  );
END;
$$;

-- ------------------------------------------------------------------------------
-- 5. ROW LEVEL SECURITY (RLS) STRICTE SUR TOUTES LES NOUVELLES TABLES
-- ------------------------------------------------------------------------------
ALTER TABLE public.site_settings_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.system_error_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.location_shares ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_registrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointment_availability ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.private_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.content_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_tasks ENABLE ROW LEVEL SECURITY;

-- Historique & Audit (lecture admin/responsible, aucune suppression ni altération directe)
CREATE POLICY "site_settings_history_select_admin"
  ON public.site_settings_history FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'administrator') OR public.has_role(auth.uid(), 'responsible'));

CREATE POLICY "admin_activity_logs_select_admin"
  ON public.admin_activity_logs FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'administrator') OR public.has_role(auth.uid(), 'responsible'));

CREATE POLICY "admin_activity_logs_insert_privileged"
  ON public.admin_activity_logs FOR INSERT TO authenticated
  WITH CHECK (
    actor_id = auth.uid()
    AND (public.has_role(auth.uid(), 'administrator') OR public.has_role(auth.uid(), 'responsible') OR public.has_role(auth.uid(), 'editor'))
  );

-- system_error_logs
CREATE POLICY "system_error_logs_select_admin"
  ON public.system_error_logs FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'administrator'));

CREATE POLICY "system_error_logs_insert_authenticated"
  ON public.system_error_logs FOR INSERT TO authenticated
  WITH CHECK (user_id IS NULL OR user_id = auth.uid());

CREATE POLICY "system_error_logs_update_admin"
  ON public.system_error_logs FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'administrator'))
  WITH CHECK (public.has_role(auth.uid(), 'administrator'));

-- notifications (protection anti-fuite Realtime et REST)
CREATE POLICY "notifications_select_recipient_only"
  ON public.notifications FOR SELECT TO authenticated
  USING (
    recipient_user_id = auth.uid()
    OR (
      recipient_user_id IS NULL
      AND recipient_role IS NOT NULL
      AND public.has_role(auth.uid(), recipient_role)
    )
  );

CREATE POLICY "notifications_update_read_own"
  ON public.notifications FOR UPDATE TO authenticated
  USING (recipient_user_id = auth.uid())
  WITH CHECK (recipient_user_id = auth.uid());

CREATE POLICY "notifications_insert_privileged"
  ON public.notifications FOR INSERT TO authenticated
  WITH CHECK (
    public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  );

-- location_shares (volontaire, visible, limité dans le temps, révocable)
CREATE POLICY "location_shares_select_owner_or_active_responsible"
  ON public.location_shares FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR (
      recipient_role = 'responsible'
      AND public.has_role(auth.uid(), 'responsible')
      AND revoked_at IS NULL
      AND expires_at > now()
    )
  );

CREATE POLICY "location_shares_insert_own"
  ON public.location_shares FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND expires_at > now());

CREATE POLICY "location_shares_update_own"
  ON public.location_shares FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- event_registrations
CREATE POLICY "event_registrations_select_own_or_admin"
  ON public.event_registrations FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  );

CREATE POLICY "event_registrations_insert_own"
  ON public.event_registrations FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "event_registrations_update_own_or_admin"
  ON public.event_registrations FOR UPDATE TO authenticated
  USING (
    user_id = auth.uid()
    OR public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  );

-- support_requests (contact public autorisé à l'insertion + suivi propre/admin)
CREATE POLICY "support_requests_insert_public"
  ON public.support_requests FOR INSERT TO anon, authenticated
  WITH CHECK (user_id IS NULL OR user_id = auth.uid());

CREATE POLICY "support_requests_select_own_or_admin"
  ON public.support_requests FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    OR public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  );

CREATE POLICY "support_requests_update_admin"
  ON public.support_requests FOR UPDATE TO authenticated
  USING (public.has_role(auth.uid(), 'administrator') OR public.has_role(auth.uid(), 'responsible'))
  WITH CHECK (public.has_role(auth.uid(), 'administrator') OR public.has_role(auth.uid(), 'responsible'));

-- appointment_availability
CREATE POLICY "availability_select_authenticated"
  ON public.appointment_availability FOR SELECT TO authenticated
  USING (true);

CREATE POLICY "availability_manage_responsible"
  ON public.appointment_availability FOR ALL TO authenticated
  USING (public.has_role(auth.uid(), 'responsible'))
  WITH CHECK (public.has_role(auth.uid(), 'responsible'));

-- SÉPARATION STRICTE PATIENT vs ADMINISTRATEUR TECHNIQUE :
-- Aucune politique ci-dessous n'autorise 'administrator' sur patient_records, patient_documents, private_messages ou appointments !
CREATE POLICY "appointments_select_patient_or_responsible"
  ON public.appointments FOR SELECT TO authenticated
  USING (
    (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
    OR public.has_role(auth.uid(), 'responsible')
  );

CREATE POLICY "appointments_insert_patient"
  ON public.appointments FOR INSERT TO authenticated
  WITH CHECK (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'));

CREATE POLICY "appointments_update_patient_or_responsible"
  ON public.appointments FOR UPDATE TO authenticated
  USING (
    (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
    OR public.has_role(auth.uid(), 'responsible')
  )
  WITH CHECK (
    (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
    OR public.has_role(auth.uid(), 'responsible')
  );

CREATE POLICY "patient_records_select_owner_or_responsible"
  ON public.patient_records FOR SELECT TO authenticated
  USING (
    (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
    OR public.has_role(auth.uid(), 'responsible')
  );

CREATE POLICY "patient_records_upsert_owner_or_responsible"
  ON public.patient_records FOR ALL TO authenticated
  USING (
    (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
    OR public.has_role(auth.uid(), 'responsible')
  )
  WITH CHECK (
    (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
    OR public.has_role(auth.uid(), 'responsible')
  );

CREATE POLICY "patient_documents_select_owner_or_responsible"
  ON public.patient_documents FOR SELECT TO authenticated
  USING (
    (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient') AND authorized_for_patient = true)
    OR public.has_role(auth.uid(), 'responsible')
  );

CREATE POLICY "patient_documents_insert_owner_or_responsible"
  ON public.patient_documents FOR INSERT TO authenticated
  WITH CHECK (
    (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
    OR public.has_role(auth.uid(), 'responsible')
  );

CREATE POLICY "private_messages_select_owner_or_responsible"
  ON public.private_messages FOR SELECT TO authenticated
  USING (
    (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
    OR public.has_role(auth.uid(), 'responsible')
  );

CREATE POLICY "private_messages_insert_owner_or_responsible"
  ON public.private_messages FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND (
      (sender_role = 'patient' AND patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
      OR (sender_role = 'responsible' AND public.has_role(auth.uid(), 'responsible'))
    )
  );

-- content_versions & admin_tasks
CREATE POLICY "content_versions_select_editorial"
  ON public.content_versions FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
    OR public.has_role(auth.uid(), 'editor')
  );

CREATE POLICY "content_versions_insert_editorial"
  ON public.content_versions FOR INSERT TO authenticated
  WITH CHECK (
    public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
    OR public.has_role(auth.uid(), 'editor')
  );

CREATE POLICY "admin_tasks_manage_staff"
  ON public.admin_tasks FOR ALL TO authenticated
  USING (
    public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  );

-- ------------------------------------------------------------------------------
-- 6. PUBLICATION SUPABASE REALTIME SÉCURISÉE (FILTRÉE PAR RLS STRICTE)
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY['notifications', 'site_settings', 'location_shares', 'appointments', 'private_messages', 'admin_tasks']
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

-- ------------------------------------------------------------------------------
-- 7. BUCKETS SUPABASE STORAGE & RLS SUR storage.objects
-- ------------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  (
    'public-media',
    'public-media',
    true,
    15728640,
    ARRAY['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm']
  ),
  (
    'member-docs',
    'member-docs',
    false,
    10485760,
    ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
  ),
  (
    'patient-docs',
    'patient-docs',
    false,
    10485760,
    ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
  )
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "public_media_read_all" ON storage.objects;
CREATE POLICY "public_media_read_all"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'public-media');

DROP POLICY IF EXISTS "public_media_write_staff" ON storage.objects;
CREATE POLICY "public_media_write_staff"
  ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'public-media'
    AND (
      public.has_role(auth.uid(), 'administrator')
      OR public.has_role(auth.uid(), 'responsible')
      OR public.has_role(auth.uid(), 'editor')
    )
  );

DROP POLICY IF EXISTS "member_docs_own_folder" ON storage.objects;
CREATE POLICY "member_docs_own_folder"
  ON storage.objects FOR ALL TO authenticated
  USING (
    bucket_id = 'member-docs'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'member-docs'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- patient-docs : strictement isolé au patient propriétaire ou au responsible (jamais administrator)
DROP POLICY IF EXISTS "patient_docs_strict_confidential" ON storage.objects;
CREATE POLICY "patient_docs_strict_confidential"
  ON storage.objects FOR ALL TO authenticated
  USING (
    bucket_id = 'patient-docs'
    AND (
      ((storage.foldername(name))[1] = auth.uid()::text AND public.has_role(auth.uid(), 'patient'))
      OR public.has_role(auth.uid(), 'responsible')
    )
  )
  WITH CHECK (
    bucket_id = 'patient-docs'
    AND (
      ((storage.foldername(name))[1] = auth.uid()::text AND public.has_role(auth.uid(), 'patient'))
      OR public.has_role(auth.uid(), 'responsible')
    )
  );
