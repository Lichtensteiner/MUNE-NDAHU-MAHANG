-- ==============================================================================
-- MIGRATION 202612170002 : CORRECTIF TRIGGER CONNEXION & SYNCHRONISATION PROFILS
-- Résout l'erreur Supabase "500: Database error granting user" lorsqu'un compte
-- existait dans auth.users avant la création des tables ou lors d'une liaison OAuth.
-- Non destructive et idempotente.
-- ==============================================================================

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
    left(trim(coalesce(
      NEW.raw_user_meta_data->>'full_name',
      NEW.raw_user_meta_data->>'name',
      split_part(coalesce(NEW.email, ''), '@', 1)
    )), 120),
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

  v_provider := left(
    coalesce(NULLIF(trim(NEW.raw_app_meta_data->>'provider'), ''), 'email'),
    40
  );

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

CREATE OR REPLACE FUNCTION public.handle_user_sign_in()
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
  IF NEW.last_sign_in_at IS NOT DISTINCT FROM OLD.last_sign_in_at THEN
    RETURN NEW;
  END IF;

  v_full_name := NULLIF(
    left(trim(coalesce(
      NEW.raw_user_meta_data->>'full_name',
      NEW.raw_user_meta_data->>'name',
      split_part(coalesce(NEW.email, ''), '@', 1)
    )), 120),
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

  v_provider := left(
    coalesce(NULLIF(trim(NEW.raw_app_meta_data->>'provider'), ''), 'email'),
    40
  );

  -- Garantit l'existence de la fiche profiles avant l'insertion dans user_roles/preferences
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
    auth_provider = v_provider,
    last_login_at = coalesce(NEW.last_sign_in_at, now()),
    updated_at = now();

  INSERT INTO public.user_roles (user_id, role)
  VALUES (NEW.id, 'member')
  ON CONFLICT (user_id, role) DO NOTHING;

  INSERT INTO public.user_preferences (user_id)
  VALUES (NEW.id)
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.user_activity_logs (user_id, activity_type, description)
  VALUES (
    NEW.id,
    'user_login',
    'Connexion réussie via ' || v_provider || '.'
  );

  RETURN NEW;
END;
$$;

-- Synchronisation immédiate des comptes auth.users déjà existants sans fiche profiles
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
SELECT
  u.id,
  NULLIF(left(trim(coalesce(
    u.raw_user_meta_data->>'full_name',
    u.raw_user_meta_data->>'name',
    split_part(coalesce(u.email, ''), '@', 1)
  )), 120), ''),
  u.email,
  NULLIF(trim(coalesce(u.raw_user_meta_data->>'avatar_url', u.raw_user_meta_data->>'picture', '')), ''),
  left(coalesce(NULLIF(trim(u.raw_app_meta_data->>'provider'), ''), 'email'), 40),
  'active',
  false,
  coalesce(u.created_at, now()),
  now(),
  coalesce(u.last_sign_in_at, now())
FROM auth.users u
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.user_roles (user_id, role)
SELECT p.id, 'member'
FROM public.profiles p
ON CONFLICT (user_id, role) DO NOTHING;

INSERT INTO public.user_preferences (user_id)
SELECT p.id
FROM public.profiles p
ON CONFLICT (user_id) DO NOTHING;
