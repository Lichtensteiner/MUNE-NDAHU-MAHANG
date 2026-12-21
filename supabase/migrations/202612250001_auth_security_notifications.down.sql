-- Rollback non destructif de la migration 202612250001
DROP TRIGGER IF EXISTS on_auth_user_z_login_notify ON auth.users;
DROP TRIGGER IF EXISTS on_auth_user_z_signup_notify ON auth.users;
DROP FUNCTION IF EXISTS public.handle_auth_login_notify();
DROP FUNCTION IF EXISTS public.handle_auth_signup_notify();
DROP FUNCTION IF EXISTS public.record_server_auth_event(uuid, text, text, text, text, timestamptz);
DROP FUNCTION IF EXISTS public.try_dispatch_auth_notification(uuid);
DROP FUNCTION IF EXISTS public.get_auth_notification_stats(integer);
