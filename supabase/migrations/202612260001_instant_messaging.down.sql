-- Rollback for 202612260001_instant_messaging.sql
DROP TRIGGER IF EXISTS on_chat_message_created ON public.messages;
DROP FUNCTION IF EXISTS public.handle_new_chat_message();
DROP FUNCTION IF EXISTS public.request_exceptional_message_access(uuid, uuid, text);
DROP FUNCTION IF EXISTS public.get_messaging_supervision_stats();
DROP FUNCTION IF EXISTS public.soft_delete_own_message(uuid);
DROP FUNCTION IF EXISTS public.mark_conversation_read(uuid);
DROP FUNCTION IF EXISTS public.get_conversation_directory_profiles(uuid[]);
DROP FUNCTION IF EXISTS public.list_messagable_contacts(text);
DROP FUNCTION IF EXISTS public.get_or_create_direct_conversation(uuid);
DROP FUNCTION IF EXISTS public.is_blocked_between(uuid, uuid);
DROP FUNCTION IF EXISTS public.is_conversation_participant(uuid, uuid);

DROP POLICY IF EXISTS "msg_bucket_delete_own" ON storage.objects;
DROP POLICY IF EXISTS "msg_bucket_insert_participant" ON storage.objects;
DROP POLICY IF EXISTS "msg_bucket_select_participant" ON storage.objects;

DROP TABLE IF EXISTS public.message_access_audit_logs;
DROP TABLE IF EXISTS public.message_reports;
DROP TABLE IF EXISTS public.user_blocks;
DROP TABLE IF EXISTS public.conversation_notifications;
DROP TABLE IF EXISTS public.message_read_receipts;
DROP TABLE IF EXISTS public.message_attachments;
DROP TABLE IF EXISTS public.messages;
DROP TABLE IF EXISTS public.conversation_participants;
DROP TABLE IF EXISTS public.conversations;
