-- Rollback migration 202612170003
DROP POLICY IF EXISTS "profiles_admin_update_all" ON public.profiles;
DROP TABLE IF EXISTS public.site_settings;
DROP TABLE IF EXISTS public.site_features;
DROP TABLE IF EXISTS public.media_items;
DROP TABLE IF EXISTS public.temple_events;
DROP TABLE IF EXISTS public.site_contents;
