-- ==============================================================================
-- SCRIPT DE RETOUR ARRIÈRE (ROLLBACK) — MIGRATION 202612170001
-- À exécuter uniquement en environnement de développement ou si annulation requise.
-- ==============================================================================

DROP TRIGGER IF EXISTS on_auth_user_signed_in ON auth.users;
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
DROP TRIGGER IF EXISTS trg_guard_profile_sensitive_columns ON public.profiles;
DROP TRIGGER IF EXISTS trg_user_preferences_updated_at ON public.user_preferences;
DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;

DROP FUNCTION IF EXISTS public.handle_user_sign_in();
DROP FUNCTION IF EXISTS public.handle_new_user();
DROP FUNCTION IF EXISTS public.guard_profile_sensitive_columns();
DROP FUNCTION IF EXISTS public.has_role(uuid, text);
DROP FUNCTION IF EXISTS public.touch_updated_at();

DROP TABLE IF EXISTS public.user_consents;
DROP TABLE IF EXISTS public.user_activity_logs;
DROP TABLE IF EXISTS public.user_preferences;
DROP TABLE IF EXISTS public.user_roles;
DROP TABLE IF EXISTS public.profiles;
