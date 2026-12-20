-- ==============================================================================
-- ROLLBACK 202612210001 : NOTIFICATIONS DE CONNEXION & MULTILINGUE
-- ATTENTION : à exécuter uniquement si vous souhaitez retirer ces objets.
-- ==============================================================================

DROP TRIGGER IF EXISTS trg_enforce_sensitive_translation_validation ON public.content_translations;
DROP FUNCTION IF EXISTS public.enforce_sensitive_translation_validation();
DROP TABLE IF EXISTS public.content_translations;
DROP TABLE IF EXISTS public.login_notification_events;

DELETE FROM public.site_settings
WHERE key IN (
  'login_alerts_enabled',
  'login_alerts_recipient_email',
  'login_alerts_new_logins_enabled',
  'login_alerts_admin_logins_enabled',
  'login_alerts_cooldown_seconds'
);
