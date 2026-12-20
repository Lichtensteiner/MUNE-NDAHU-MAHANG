-- ==============================================================================
-- MIGRATION 202612210001 : NOTIFICATIONS DE CONNEXION E-MAIL & MULTILINGUE (5 LANGUES)
-- Projet : MUNE NDAHU MAHANG — Institution : C.I.T.R.A.G. (Ntoum, Gabon)
-- RÈGLE : 100 % ADDITIVE, IDEMPOTENTE ET NON DESTRUCTIVE.
-- Aucun mot de passe, jeton de session ni secret n'est stocké dans ces tables.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. EXTENSION DE LA LANGUE DANS public.user_preferences (fr, en, ja, zh, es)
-- ------------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.user_preferences') IS NOT NULL THEN
    ALTER TABLE public.user_preferences
      DROP CONSTRAINT IF EXISTS user_preferences_language_check;
    ALTER TABLE public.user_preferences
      ADD CONSTRAINT user_preferences_language_check
      CHECK (language IN ('fr', 'en', 'ja', 'zh', 'es'));
  END IF;
END;
$$;

-- ------------------------------------------------------------------------------
-- 2. HISTORIQUE SÉCURISÉ DES ALERTES DE CONNEXION (login_notification_events)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.login_notification_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  user_name text,
  user_email text,
  auth_provider text NOT NULL DEFAULT 'email'
    CHECK (length(trim(auth_provider)) > 0 AND length(auth_provider) <= 40),
  event_type text NOT NULL DEFAULT 'login'
    CHECK (event_type IN ('login', 'signup_login', 'oauth_login', 'test_alert')),
  is_admin_login boolean NOT NULL DEFAULT false,
  dedup_key text NOT NULL UNIQUE
    CHECK (length(trim(dedup_key)) > 0 AND length(dedup_key) <= 180),
  recipient_email text,
  notification_status text NOT NULL DEFAULT 'pending'
    CHECK (notification_status IN ('pending', 'sent', 'skipped', 'failed')),
  provider_name text DEFAULT 'resend',
  provider_message_id text,
  error_detail text CHECK (error_detail IS NULL OR length(error_detail) <= 500),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_login_notif_events_created
  ON public.login_notification_events (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_login_notif_events_user_occurred
  ON public.login_notification_events (user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_login_notif_events_status
  ON public.login_notification_events (notification_status);

ALTER TABLE public.login_notification_events ENABLE ROW LEVEL SECURITY;

-- Lecture réservée exclusivement aux administrateurs (aucun accès membre/patient/éditeur/visiteur)
DROP POLICY IF EXISTS login_notification_events_select_admin ON public.login_notification_events;
CREATE POLICY login_notification_events_select_admin
  ON public.login_notification_events
  FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'administrator'));

-- Aucune insertion/modification/suppression directe depuis le navigateur (réservé à service_role via Edge Function)
REVOKE INSERT, UPDATE, DELETE ON public.login_notification_events FROM anon, authenticated;
GRANT SELECT ON public.login_notification_events TO authenticated;

-- ------------------------------------------------------------------------------
-- 3. PARAMÈTRES ADMINISTRATEUR POUR LES ALERTES DE CONNEXION (site_settings)
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_has_category boolean;
BEGIN
  IF to_regclass('public.site_settings') IS NULL THEN
    RETURN;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'site_settings'
      AND column_name = 'category'
  ) INTO v_has_category;

  IF v_has_category THEN
    INSERT INTO public.site_settings (key, label, value, category, value_type, is_sensitive, requires_confirmation)
    VALUES
      ('login_alerts_enabled', 'Alertes de connexion par e-mail (global)', 'true', 'notifications', 'boolean', false, false),
      ('login_alerts_recipient_email', 'Adresse e-mail administrateur destinataire des alertes', '', 'notifications', 'email', false, true),
      ('login_alerts_new_logins_enabled', 'Alerter pour chaque nouvelle connexion utilisateur', 'true', 'notifications', 'boolean', false, false),
      ('login_alerts_admin_logins_enabled', 'Alerter aussi lors des connexions administrateurs', 'false', 'notifications', 'boolean', false, false),
      ('login_alerts_cooldown_seconds', 'Délai anti-doublon par utilisateur (secondes)', '120', 'notifications', 'number', false, false)
    ON CONFLICT (key) DO NOTHING;
  ELSE
    INSERT INTO public.site_settings (key, label, value)
    VALUES
      ('login_alerts_enabled', 'Alertes de connexion par e-mail (global)', 'true'),
      ('login_alerts_recipient_email', 'Adresse e-mail administrateur destinataire des alertes', ''),
      ('login_alerts_new_logins_enabled', 'Alerter pour chaque nouvelle connexion utilisateur', 'true'),
      ('login_alerts_admin_logins_enabled', 'Alerter aussi lors des connexions administrateurs', 'false'),
      ('login_alerts_cooldown_seconds', 'Délai anti-doublon par utilisateur (secondes)', '120')
    ON CONFLICT (key) DO NOTHING;
  END IF;
END;
$$;

-- ------------------------------------------------------------------------------
-- 4. TABLE DES TRADUCTIONS DYNAMIQUES (content_translations) AVEC VALIDATION HUMAINE
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.content_translations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type text NOT NULL CHECK (entity_type IN ('site_content', 'temple_event', 'media_item')),
  entity_id uuid NOT NULL,
  language text NOT NULL CHECK (language IN ('fr', 'en', 'ja', 'zh', 'es')),
  title text CHECK (title IS NULL OR length(title) <= 240),
  subtitle text CHECK (subtitle IS NULL OR length(subtitle) <= 500),
  body text CHECK (body IS NULL OR length(body) <= 20000),
  is_sensitive boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending_validation', 'validated', 'published')),
  translated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  validated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  validated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_content_translations_entity_lang UNIQUE (entity_type, entity_id, language)
);

CREATE INDEX IF NOT EXISTS idx_content_translations_lookup
  ON public.content_translations (entity_type, language, status);
CREATE INDEX IF NOT EXISTS idx_content_translations_entity
  ON public.content_translations (entity_type, entity_id);

DROP TRIGGER IF EXISTS trg_content_translations_updated_at ON public.content_translations;
CREATE TRIGGER trg_content_translations_updated_at
  BEFORE UPDATE ON public.content_translations
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Validation humaine obligatoire pour la publication des contenus spirituels sensibles
CREATE OR REPLACE FUNCTION public.enforce_sensitive_translation_validation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'published' AND NEW.is_sensitive THEN
    IF NEW.validated_by IS NULL OR NEW.validated_at IS NULL THEN
      RAISE EXCEPTION 'Une validation humaine (validated_by, validated_at) est obligatoire avant de publier une traduction spirituelle sensible.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_sensitive_translation_validation ON public.content_translations;
CREATE TRIGGER trg_enforce_sensitive_translation_validation
  BEFORE INSERT OR UPDATE ON public.content_translations
  FOR EACH ROW EXECUTE FUNCTION public.enforce_sensitive_translation_validation();

ALTER TABLE public.content_translations ENABLE ROW LEVEL SECURITY;

-- Lecture publique uniquement pour les traductions publiées
DROP POLICY IF EXISTS content_translations_select_public ON public.content_translations;
CREATE POLICY content_translations_select_public
  ON public.content_translations
  FOR SELECT
  TO anon, authenticated
  USING (status = 'published');

-- Lecture complète réservée à l'équipe éditoriale et d'administration
DROP POLICY IF EXISTS content_translations_select_staff ON public.content_translations;
CREATE POLICY content_translations_select_staff
  ON public.content_translations
  FOR SELECT
  TO authenticated
  USING (
    public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
    OR public.has_role(auth.uid(), 'editor')
  );

-- Création/mise à jour par editor, responsible ou administrator
DROP POLICY IF EXISTS content_translations_insert_staff ON public.content_translations;
CREATE POLICY content_translations_insert_staff
  ON public.content_translations
  FOR INSERT
  TO authenticated
  WITH CHECK (
    (
      public.has_role(auth.uid(), 'administrator')
      OR public.has_role(auth.uid(), 'responsible')
    )
    OR (
      public.has_role(auth.uid(), 'editor')
      AND status IN ('draft', 'pending_validation')
    )
  );

DROP POLICY IF EXISTS content_translations_update_staff ON public.content_translations;
CREATE POLICY content_translations_update_staff
  ON public.content_translations
  FOR UPDATE
  TO authenticated
  USING (
    public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
    OR public.has_role(auth.uid(), 'editor')
  )
  WITH CHECK (
    (
      public.has_role(auth.uid(), 'administrator')
      OR public.has_role(auth.uid(), 'responsible')
    )
    OR (
      public.has_role(auth.uid(), 'editor')
      AND status IN ('draft', 'pending_validation')
    )
  );

-- Suppression réservée à administrator et responsible (jamais editor)
DROP POLICY IF EXISTS content_translations_delete_admin ON public.content_translations;
CREATE POLICY content_translations_delete_admin
  ON public.content_translations
  FOR DELETE
  TO authenticated
  USING (
    public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  );
