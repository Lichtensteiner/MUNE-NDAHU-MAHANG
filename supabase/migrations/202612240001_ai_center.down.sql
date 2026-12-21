-- ==============================================================================
-- ROLLBACK 202612240001 : CENTRE D'INTELLIGENCE ARTIFICIELLE
-- ==============================================================================
DROP FUNCTION IF EXISTS public.get_ai_usage_summary(integer);
DROP TRIGGER IF EXISTS trg_ai_message_touch_conversation ON public.ai_messages;
DROP FUNCTION IF EXISTS public.trg_ai_message_touch_conversation();

DROP TABLE IF EXISTS public.ai_messages;
DROP TABLE IF EXISTS public.ai_conversations;
DROP TABLE IF EXISTS public.ai_usage_logs;
DROP TABLE IF EXISTS public.ai_knowledge_items;
