-- Rollback sûr de la migration 202612180001 (sans toucher aux tables 0001/0003)
DROP POLICY IF EXISTS "patient_docs_strict_confidential" ON storage.objects;
DROP POLICY IF EXISTS "member_docs_own_folder" ON storage.objects;
DROP POLICY IF EXISTS "public_media_write_staff" ON storage.objects;
DROP POLICY IF EXISTS "public_media_read_all" ON storage.objects;

DROP TRIGGER IF EXISTS trg_guard_content_editor_publish ON public.site_contents;
DROP FUNCTION IF EXISTS public.guard_content_editor_publish();
DROP TRIGGER IF EXISTS trg_guard_notification_update_columns ON public.notifications;
DROP FUNCTION IF EXISTS public.guard_notification_update_columns();
DROP TRIGGER IF EXISTS trg_guard_appointment_sensitive_columns ON public.appointments;
DROP FUNCTION IF EXISTS public.guard_appointment_sensitive_columns();
DROP TRIGGER IF EXISTS trg_guard_patient_record_columns ON public.patient_records;
DROP FUNCTION IF EXISTS public.guard_patient_record_columns();

ALTER TABLE public.media_items DROP CONSTRAINT IF EXISTS chk_media_items_url_safe;
ALTER TABLE public.site_contents DROP CONSTRAINT IF EXISTS chk_site_contents_image_url_safe;

DROP TRIGGER IF EXISTS trg_prevent_last_admin_removal ON public.user_roles;
DROP FUNCTION IF EXISTS public.prevent_last_admin_removal();
DROP FUNCTION IF EXISTS public.get_admin_platform_metrics();
DROP FUNCTION IF EXISTS public.restore_site_setting_from_history(uuid);
DROP FUNCTION IF EXISTS public.save_site_setting_with_version(text, text, integer, text);

DROP TABLE IF EXISTS public.admin_tasks;
DROP TABLE IF EXISTS public.content_versions;
DROP TABLE IF EXISTS public.private_messages;
DROP TABLE IF EXISTS public.patient_documents;
DROP TABLE IF EXISTS public.patient_records;
DROP TABLE IF EXISTS public.appointments;
DROP TABLE IF EXISTS public.appointment_availability;
DROP TABLE IF EXISTS public.support_requests;
DROP TABLE IF EXISTS public.event_registrations;
DROP TABLE IF EXISTS public.location_shares;
DROP TABLE IF EXISTS public.notifications;
DROP TABLE IF EXISTS public.system_error_logs;
DROP TABLE IF EXISTS public.admin_activity_logs;
DROP TABLE IF EXISTS public.site_settings_history;
