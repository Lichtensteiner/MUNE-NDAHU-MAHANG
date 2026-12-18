-- ==============================================================================
-- MIGRATION 202612170001 : AUTHENTIFICATION GOOGLE, PROFILS & GESTION DES MEMBRES
-- Projet : MUNE NDAHU MAHANG — Institution : C.I.T.R.A.G. (Ntoum, Gabon)
-- Sûre, non destructive (CREATE IF NOT EXISTS) et compatible avec l'existant.
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ------------------------------------------------------------------------------
-- 1. TABLE profiles
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text,
  email text,
  avatar_url text,
  phone text,
  country text,
  city text,
  account_status text NOT NULL DEFAULT 'active'
    CHECK (account_status IN ('active', 'suspended', 'pending_verification', 'archived')),
  profile_completed boolean NOT NULL DEFAULT false,
  auth_provider text NOT NULL DEFAULT 'email',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles (lower(email));
CREATE INDEX IF NOT EXISTS idx_profiles_status ON public.profiles (account_status);

-- ------------------------------------------------------------------------------
-- 2. TABLE user_roles (RBAC multi-rôles strictement protégé)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (
    role IN ('visitor', 'member', 'patient', 'responsible', 'editor', 'administrator')
  ),
  granted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_user_roles_user_role UNIQUE (user_id, role)
);

CREATE INDEX IF NOT EXISTS idx_user_roles_user_id ON public.user_roles (user_id);
CREATE INDEX IF NOT EXISTS idx_user_roles_role ON public.user_roles (role);

-- ------------------------------------------------------------------------------
-- 3. TABLE user_preferences
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  language text NOT NULL DEFAULT 'fr' CHECK (language IN ('fr', 'en')),
  notification_email boolean NOT NULL DEFAULT true,
  notification_push boolean NOT NULL DEFAULT false,
  theme text NOT NULL DEFAULT 'ivory' CHECK (theme IN ('ivory', 'dark')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_preferences_user_id ON public.user_preferences (user_id);

-- ------------------------------------------------------------------------------
-- 4. TABLE user_activity_logs (sans mots de passe, jetons OAuth ni secrets)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_activity_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  activity_type text NOT NULL CHECK (length(trim(activity_type)) > 0 AND length(activity_type) <= 80),
  description text NOT NULL CHECK (length(description) <= 500),
  ip_address inet,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_user_activity_logs_user_created
  ON public.user_activity_logs (user_id, created_at DESC);

-- ------------------------------------------------------------------------------
-- 5. TABLE user_consents (CGU, confidentialité APDPVP, fonctionnalités sensibles)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.user_consents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  consent_type text NOT NULL CHECK (
    consent_type IN (
      'terms_of_use',
      'privacy_policy_apdpvp',
      'patient_sensitive_data',
      'video_consultation'
    )
  ),
  consent_version text NOT NULL CHECK (length(trim(consent_version)) > 0),
  accepted boolean NOT NULL DEFAULT false,
  accepted_at timestamptz,
  withdrawn_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_user_consents_user_type_ver UNIQUE (user_id, consent_type, consent_version)
);

CREATE INDEX IF NOT EXISTS idx_user_consents_user_id ON public.user_consents (user_id);

-- ------------------------------------------------------------------------------
-- 6. FONCTIONS UTILITAIRES & SÉCURITÉ
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_user_preferences_updated_at ON public.user_preferences;
CREATE TRIGGER trg_user_preferences_updated_at
  BEFORE UPDATE ON public.user_preferences
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Vérification de rôle sans récursion RLS
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    WHERE ur.user_id = _user_id
      AND ur.role = _role
  );
$$;

-- Empêche un membre standard de modifier son account_status lors d'un UPDATE profil
CREATE OR REPLACE FUNCTION public.guard_profile_sensitive_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'Modification de l identifiant interdite.';
  END IF;

  IF NEW.account_status IS DISTINCT FROM OLD.account_status
     AND NOT public.has_role(auth.uid(), 'administrator') THEN
    RAISE EXCEPTION 'Seul un administrateur habilité peut modifier account_status.';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_profile_sensitive_columns ON public.profiles;
CREATE TRIGGER trg_guard_profile_sensitive_columns
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_profile_sensitive_columns();

-- ------------------------------------------------------------------------------
-- 7. TRIGGER DE CRÉATION AUTOMATIQUE DES PROFILS (Google OAuth & Email)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_full_name text;
  v_avatar text;
  v_provider text;
BEGIN
  v_full_name := NULLIF(
    trim(coalesce(
      NEW.raw_user_meta_data->>'full_name',
      NEW.raw_user_meta_data->>'name',
      split_part(coalesce(NEW.email, ''), '@', 1)
    )),
    ''
  );

  v_avatar := NULLIF(
    trim(coalesce(
      NEW.raw_user_meta_data->>'avatar_url',
      NEW.raw_user_meta_data->>'picture',
      ''
    )),
    ''
  );

  v_provider := coalesce(NEW.raw_app_meta_data->>'provider', 'email');

  INSERT INTO public.profiles (
    id,
    full_name,
    email,
    avatar_url,
    auth_provider,
    account_status,
    profile_completed,
    created_at,
    updated_at,
    last_login_at
  )
  VALUES (
    NEW.id,
    v_full_name,
    NEW.email,
    v_avatar,
    v_provider,
    'active',
    false,
    coalesce(NEW.created_at, now()),
    now(),
    coalesce(NEW.last_sign_in_at, now())
  )
  ON CONFLICT (id) DO UPDATE SET
    email = coalesce(EXCLUDED.email, public.profiles.email),
    full_name = coalesce(public.profiles.full_name, EXCLUDED.full_name),
    avatar_url = coalesce(EXCLUDED.avatar_url, public.profiles.avatar_url),
    auth_provider = coalesce(EXCLUDED.auth_provider, public.profiles.auth_provider),
    last_login_at = now(),
    updated_at = now();

  -- Attribution exclusive du rôle de base 'member' (jamais patient/responsible/editor/administrator)
  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'member')
  ON CONFLICT (user_id, role) DO NOTHING;

  INSERT INTO public.user_preferences (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.user_activity_logs (user_id, activity_type, description)
  VALUES (
    NEW.id,
    'account_registered',
    'Inscription initiale via ' || v_provider || '.'
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- Mise à jour sécurisée lors des connexions répétées (sans doublon)
CREATE OR REPLACE FUNCTION public.handle_user_sign_in()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_avatar text;
  v_provider text;
BEGIN
  IF NEW.last_sign_in_at IS NOT DISTINCT FROM OLD.last_sign_in_at THEN
    RETURN NEW;
  END IF;

  v_avatar := NULLIF(
    trim(coalesce(
      NEW.raw_user_meta_data->>'avatar_url',
      NEW.raw_user_meta_data->>'picture',
      ''
    )),
    ''
  );
  v_provider := coalesce(NEW.raw_app_meta_data->>'provider', 'email');

  UPDATE public.profiles
  SET
    last_login_at = NEW.last_sign_in_at,
    avatar_url = coalesce(v_avatar, avatar_url),
    auth_provider = v_provider,
    updated_at = now()
  WHERE id = NEW.id;

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'member')
  ON CONFLICT (user_id, role) DO NOTHING;

  INSERT INTO public.user_activity_logs (user_id, activity_type, description)
  VALUES (
    NEW.id,
    'user_login',
    'Connexion réussie via ' || v_provider || '.'
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_signed_in ON auth.users;
CREATE TRIGGER on_auth_user_signed_in
  AFTER UPDATE OF last_sign_in_at ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_user_sign_in();

-- ------------------------------------------------------------------------------
-- 8. ROW LEVEL SECURITY (RLS) COMPLÈTE
-- ------------------------------------------------------------------------------
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_consents ENABLE ROW LEVEL SECURITY;

-- profiles
DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_own_or_admin"
  ON public.profiles FOR SELECT
  TO authenticated
  USING (
    auth.uid() = id
    OR public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  );

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- user_roles (aucune auto-attribution ou élévation de privilèges)
DROP POLICY IF EXISTS "user_roles_select_own_or_admin" ON public.user_roles;
CREATE POLICY "user_roles_select_own_or_admin"
  ON public.user_roles FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id
    OR public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  );

DROP POLICY IF EXISTS "user_roles_manage_admin_only" ON public.user_roles;
CREATE POLICY "user_roles_manage_admin_only"
  ON public.user_roles FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'administrator'))
  WITH CHECK (public.has_role(auth.uid(), 'administrator'));

-- user_preferences
DROP POLICY IF EXISTS "user_preferences_own_all" ON public.user_preferences;
CREATE POLICY "user_preferences_own_all"
  ON public.user_preferences FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- user_activity_logs (lecture propre ou admin, ajout propre uniquement, jamais de suppression)
DROP POLICY IF EXISTS "user_activity_logs_select_own_or_admin" ON public.user_activity_logs;
CREATE POLICY "user_activity_logs_select_own_or_admin"
  ON public.user_activity_logs FOR SELECT
  TO authenticated
  USING (
    auth.uid() = user_id
    OR public.has_role(auth.uid(), 'administrator')
  );

DROP POLICY IF EXISTS "user_activity_logs_insert_own" ON public.user_activity_logs;
CREATE POLICY "user_activity_logs_insert_own"
  ON public.user_activity_logs FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);

-- user_consents
DROP POLICY IF EXISTS "user_consents_own_all" ON public.user_consents;
CREATE POLICY "user_consents_own_all"
  ON public.user_consents FOR ALL
  TO authenticated
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
