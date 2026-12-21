-- ==============================================================================
-- MIGRATION 202612250001 : NOTIFICATIONS SERVEUR SIMPLIFIÉES (INSCRIPTIONS & CONNEXIONS)
-- Projet : MUNE NDAHU MAHANG — Institution : C.I.T.R.A.G. (Ntoum, Gabon)
-- Destinataire principal : ludo.consulting3@gmail.com
--
-- 100 % ADDITIVE, IDEMPOTENTE ET NON DESTRUCTIVE.
-- • Conserve les triggers PostgreSQL côté serveur sur auth.users.
-- • Distingue strictement une nouvelle inscription d'une connexion.
-- • Déduplication intégrée (jamais de double e-mail sur refresh token / OAuth).
-- • Aucun mot de passe, jeton d'accès, refresh token ni secret stocké.
-- • Ne bloque JAMAIS une inscription ou une connexion.
-- ==============================================================================

DO $$
BEGIN
  IF to_regclass('public.login_notification_events') IS NULL THEN
    RAISE EXCEPTION 'Exécutez d’abord 202612210001_login_notifications_and_i18n.sql.';
  END IF;
END;
$$;

-- 1. Colonnes minimales ajoutées à public.login_notification_events
ALTER TABLE public.login_notification_events
  ADD COLUMN IF NOT EXISTS event_category text NOT NULL DEFAULT 'login',
  ADD COLUMN IF NOT EXISTS event_source text NOT NULL DEFAULT 'server_verified',
  ADD COLUMN IF NOT EXISTS event_status text NOT NULL DEFAULT 'succeeded';

ALTER TABLE public.login_notification_events
  DROP CONSTRAINT IF EXISTS login_notification_events_event_type_check;
ALTER TABLE public.login_notification_events
  ADD CONSTRAINT login_notification_events_event_type_check
  CHECK (event_type IN (
    'signup_email',
    'signup_google',
    'login_email',
    'login_google',
    'login',
    'signup_login',
    'oauth_login',
    'test_alert'
  ));

ALTER TABLE public.login_notification_events
  DROP CONSTRAINT IF EXISTS login_notification_events_event_category_check;
ALTER TABLE public.login_notification_events
  ADD CONSTRAINT login_notification_events_event_category_check
  CHECK (event_category IN ('signup', 'login', 'test'));

ALTER TABLE public.login_notification_events
  DROP CONSTRAINT IF EXISTS login_notification_events_event_source_check;
ALTER TABLE public.login_notification_events
  ADD CONSTRAINT login_notification_events_event_source_check
  CHECK (event_source IN ('server_trigger', 'server_verified', 'admin_test'));

CREATE INDEX IF NOT EXISTS idx_login_notif_events_category_created
  ON public.login_notification_events (event_category, occurred_at DESC);

UPDATE public.login_notification_events
SET event_category = CASE
  WHEN event_type IN ('signup_email', 'signup_google', 'signup_login') THEN 'signup'
  WHEN event_type = 'test_alert' THEN 'test'
  ELSE 'login'
END
WHERE event_category = 'login'
  AND event_type IN ('signup_email', 'signup_google', 'signup_login', 'test_alert');

-- Verrouillage RLS : lecture administrateur uniquement, aucune écriture client directe
ALTER TABLE public.login_notification_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS login_notification_events_select_admin ON public.login_notification_events;
CREATE POLICY login_notification_events_select_admin
  ON public.login_notification_events
  FOR SELECT
  TO authenticated
  USING (public.has_role(auth.uid(), 'administrator'));

REVOKE INSERT, UPDATE, DELETE ON public.login_notification_events FROM anon, authenticated;
GRANT SELECT ON public.login_notification_events TO authenticated;

-- 2. Paramètres essentiels dans site_settings (activation + destinataire unique)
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
      ('login_alerts_enabled', 'Activer les notifications par e-mail', 'true', 'notifications', 'boolean', false, false),
      ('login_alerts_recipient_email', 'Adresse e-mail destinataire des alertes', 'ludo.consulting3@gmail.com', 'notifications', 'email', false, true)
    ON CONFLICT (key) DO NOTHING;
  ELSE
    INSERT INTO public.site_settings (key, label, value)
    VALUES
      ('login_alerts_enabled', 'Activer les notifications par e-mail'),
      ('login_alerts_recipient_email', 'ludo.consulting3@gmail.com')
    ON CONFLICT (key) DO NOTHING;
  END IF;

  UPDATE public.site_settings
  SET value = 'ludo.consulting3@gmail.com'
  WHERE key = 'login_alerts_recipient_email'
    AND (value IS NULL OR trim(value) = '');
END;
$$;

-- 3. Appel asynchrone optionnel vers l'Edge Function via pg_net + Vault
--    Si pg_net/Vault ne sont pas configurés, l'événement reste enregistré en base
--    et le relais authentifié côté serveur ou l'administrateur peut l'expédier.
CREATE OR REPLACE FUNCTION public.try_dispatch_auth_notification(p_event_id uuid)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_edge_url text;
  v_secret text;
  v_has_net boolean;
  v_has_vault boolean;
BEGIN
  SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') INTO v_has_net;
  SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'supabase_vault') INTO v_has_vault;
  IF NOT v_has_net OR NOT v_has_vault THEN
    RETURN;
  END IF;

  EXECUTE $q$
    SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'notify_edge_url' LIMIT 1
  $q$ INTO v_edge_url;
  EXECUTE $q$
    SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'auth_notify_webhook_secret' LIMIT 1
  $q$ INTO v_secret;

  IF v_edge_url IS NULL OR trim(v_edge_url) = '' OR v_secret IS NULL OR trim(v_secret) = '' THEN
    RETURN;
  END IF;

  EXECUTE $q$
    SELECT net.http_post(
      url := $1,
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'x-webhook-secret', $2
      ),
      body := jsonb_build_object(
        'action', 'dispatch_event',
        'eventId', $3::text
      ),
      timeout_milliseconds := 5000
    )
  $q$ USING v_edge_url, v_secret, p_event_id;
EXCEPTION WHEN OTHERS THEN
  RETURN;
END;
$$;

REVOKE ALL ON FUNCTION public.try_dispatch_auth_notification(uuid) FROM PUBLIC, anon, authenticated;

-- 4. Enregistrement serveur fiable et dédupliqué
CREATE OR REPLACE FUNCTION public.record_server_auth_event(
  p_user_id uuid,
  p_email text,
  p_full_name text,
  p_provider text,
  p_category text,
  p_event_at timestamptz
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_provider text;
  v_is_google boolean;
  v_event_type text;
  v_dedup_key text;
  v_global_enabled boolean := true;
  v_recipient text := 'ludo.consulting3@gmail.com';
  v_skip_reason text := NULL;
  v_recent_exists boolean := false;
  v_inserted_id uuid;
  v_bucket bigint;
BEGIN
  IF p_user_id IS NULL THEN
    RETURN;
  END IF;

  v_provider := lower(left(coalesce(NULLIF(trim(p_provider), ''), 'email'), 40));
  v_is_google := (v_provider = 'google');

  IF p_category = 'signup' THEN
    v_event_type := CASE WHEN v_is_google THEN 'signup_google' ELSE 'signup_email' END;
    v_dedup_key := 'srv:signup:' || p_user_id::text;
  ELSE
    v_event_type := CASE WHEN v_is_google THEN 'login_google' ELSE 'login_email' END;
    v_bucket := floor(extract(epoch FROM coalesce(p_event_at, now())))::bigint;
    v_dedup_key := 'srv:login:' || p_user_id::text || ':' || v_bucket::text;
  END IF;

  IF to_regclass('public.site_settings') IS NOT NULL THEN
    SELECT coalesce((SELECT lower(trim(value)) = 'true' FROM public.site_settings WHERE key = 'login_alerts_enabled'), true)
      INTO v_global_enabled;
    SELECT coalesce(
      (SELECT NULLIF(trim(value), '') FROM public.site_settings WHERE key = 'login_alerts_recipient_email'),
      'ludo.consulting3@gmail.com'
    ) INTO v_recipient;
  END IF;

  IF NOT v_global_enabled THEN
    v_skip_reason := 'Notifications désactivées dans l’administration.';
  ELSIF v_recipient !~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' THEN
    v_skip_reason := 'Adresse destinataire invalide.';
  END IF;

  -- Évite les doublons lors de callbacks OAuth ou événements répétés (fenêtre 120 s)
  IF v_skip_reason IS NULL AND p_category = 'login' THEN
    SELECT EXISTS (
      SELECT 1 FROM public.login_notification_events
      WHERE user_id = p_user_id
        AND event_category IN ('signup', 'login')
        AND notification_status IN ('pending', 'sent')
        AND occurred_at >= (coalesce(p_event_at, now()) - interval '120 seconds')
    ) INTO v_recent_exists;

    IF v_recent_exists THEN
      RETURN;
    END IF;
  END IF;

  INSERT INTO public.login_notification_events (
    user_id,
    user_name,
    user_email,
    auth_provider,
    event_type,
    event_category,
    event_source,
    event_status,
    is_admin_login,
    dedup_key,
    recipient_email,
    notification_status,
    provider_name,
    error_detail,
    occurred_at
  )
  VALUES (
    p_user_id,
    NULLIF(left(trim(coalesce(p_full_name, '')), 120), ''),
    NULLIF(left(trim(coalesce(p_email, '')), 254), ''),
    v_provider,
    v_event_type,
    p_category,
    'server_trigger',
    'succeeded',
    false,
    v_dedup_key,
    CASE WHEN v_recipient ~ '^[^\s@]+@[^\s@]+\.[^\s@]{2,}$' THEN v_recipient ELSE NULL END,
    CASE WHEN v_skip_reason IS NULL THEN 'pending' ELSE 'skipped' END,
    'resend',
    v_skip_reason,
    coalesce(p_event_at, now())
  )
  ON CONFLICT (dedup_key) DO NOTHING
  RETURNING id INTO v_inserted_id;

  IF v_inserted_id IS NOT NULL AND v_skip_reason IS NULL THEN
    PERFORM public.try_dispatch_auth_notification(v_inserted_id);
  END IF;
EXCEPTION WHEN OTHERS THEN
  RETURN;
END;
$$;

REVOKE ALL ON FUNCTION public.record_server_auth_event(uuid, text, text, text, text, timestamptz)
  FROM PUBLIC, anon, authenticated;

-- 5. Triggers PostgreSQL côté serveur sur auth.users
CREATE OR REPLACE FUNCTION public.handle_auth_signup_notify()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  PERFORM public.record_server_auth_event(
    NEW.id,
    NEW.email,
    coalesce(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name'),
    coalesce(NULLIF(trim(NEW.raw_app_meta_data->>'provider'), ''), 'email'),
    'signup',
    coalesce(NEW.created_at, now())
  );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_auth_login_notify()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_seconds_since_signup numeric;
BEGIN
  -- Ignore tout refresh de token ou mise à jour sans nouvelle connexion réelle
  IF NEW.last_sign_in_at IS NOT DISTINCT FROM OLD.last_sign_in_at OR NEW.last_sign_in_at IS NULL THEN
    RETURN NEW;
  END IF;

  -- Une connexion dans les 90 s suivant la création est déjà couverte par l'alerte d'inscription
  v_seconds_since_signup := extract(epoch FROM (NEW.last_sign_in_at - NEW.created_at));
  IF v_seconds_since_signup IS NOT NULL AND v_seconds_since_signup >= -5 AND v_seconds_since_signup <= 90 THEN
    RETURN NEW;
  END IF;

  PERFORM public.record_server_auth_event(
    NEW.id,
    NEW.email,
    coalesce(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name'),
    coalesce(NULLIF(trim(NEW.raw_app_meta_data->>'provider'), ''), 'email'),
    'login',
    NEW.last_sign_in_at
  );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_z_signup_notify ON auth.users;
CREATE TRIGGER on_auth_user_z_signup_notify
  AFTER INSERT ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_auth_signup_notify();

DROP TRIGGER IF EXISTS on_auth_user_z_login_notify ON auth.users;
CREATE TRIGGER on_auth_user_z_login_notify
  AFTER UPDATE OF last_sign_in_at ON auth.users
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_auth_login_notify();

-- 6. Compteurs simples réservés à l'administrateur
CREATE OR REPLACE FUNCTION public.get_auth_notification_stats(p_days integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_signups bigint := 0;
  v_logins bigint := 0;
BEGIN
  IF NOT public.has_role(auth.uid(), 'administrator') THEN
    RAISE EXCEPTION 'Accès réservé aux administrateurs.' USING ERRCODE = '42501';
  END IF;

  SELECT
    count(*) FILTER (WHERE event_category = 'signup'),
    count(*) FILTER (WHERE event_category = 'login')
  INTO v_signups, v_logins
  FROM public.login_notification_events
  WHERE event_category IN ('signup', 'login');

  RETURN jsonb_build_object(
    'total_signups', v_signups,
    'total_logins', v_logins
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_auth_notification_stats(integer) TO authenticated;
