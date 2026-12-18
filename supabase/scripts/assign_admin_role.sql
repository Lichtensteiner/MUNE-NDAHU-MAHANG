-- ==============================================================================
-- ATTRIBUTION DU RÔLE ADMINISTRATEUR — MUNE NDAHU MAHANG (C.I.T.R.A.G.)
-- Exécuter ce script dans Supabase → SQL Editor APRÈS avoir créé le compte
-- ludo.consulting3@gmail.com via Authentication → Users → Add user
-- (avec un mot de passe robuste défini directement dans Supabase Dashboard,
-- ou après première connexion Google / e-mail).
-- ==============================================================================

DO $$
DECLARE
  v_admin_email CONSTANT text := 'ludo.consulting3@gmail.com';
  v_user_id uuid;
BEGIN
  SELECT id
  INTO v_user_id
  FROM auth.users
  WHERE lower(email) = lower(v_admin_email)
  LIMIT 1;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION
      'Compte % introuvable dans auth.users. Créez d''abord cet utilisateur dans Supabase → Authentication → Users → Add user (ou via /inscription), puis relancez ce script.',
      v_admin_email;
  END IF;

  INSERT INTO public.profiles (id, email, full_name, account_status, auth_provider)
  VALUES (v_user_id, v_admin_email, 'Administrateur Ludo Consulting', 'active', 'email')
  ON CONFLICT (id) DO UPDATE SET
    email = EXCLUDED.email,
    account_status = 'active',
    updated_at = now();

  INSERT INTO public.user_roles (user_id, role, granted_by)
  VALUES (v_user_id, 'member', v_user_id),
         (v_user_id, 'administrator', v_user_id)
  ON CONFLICT (user_id, role) DO NOTHING;

  INSERT INTO public.user_preferences (user_id)
  VALUES (v_user_id)
  ON CONFLICT (user_id) DO NOTHING;

  INSERT INTO public.user_activity_logs (user_id, activity_type, description)
  VALUES (
    v_user_id,
    'role_granted',
    'Attribution officielle du rôle administrator via script SQL Supabase.'
  );
END;
$$;
