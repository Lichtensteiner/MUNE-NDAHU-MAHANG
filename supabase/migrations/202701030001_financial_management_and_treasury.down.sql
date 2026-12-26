-- ==============================================================================
-- ROLLBACK 202701030001 : GESTION FINANCIÈRE, COTISATIONS & TRÉSORERIE
-- À n'exécuter qu'après sauvegarde explicite si un retour arrière est requis.
-- ==============================================================================

BEGIN;

DROP POLICY IF EXISTS "finance_receipts_select" ON storage.objects;
DROP POLICY IF EXISTS "finance_receipts_insert_admin" ON storage.objects;
DROP POLICY IF EXISTS "finance_receipts_delete_admin" ON storage.objects;

DROP FUNCTION IF EXISTS public.verify_finance_event_contribution(uuid, text, text);
DROP FUNCTION IF EXISTS public.void_finance_event_contribution(uuid, text);
DROP FUNCTION IF EXISTS public.record_finance_event_contribution(text, uuid, uuid, text, integer, date, text, text, text, text, text, boolean, uuid);
DROP FUNCTION IF EXISTS public.correct_finance_expense(uuid, text, text, date, text, text, text);
DROP FUNCTION IF EXISTS public.void_finance_expense(uuid, text);
DROP FUNCTION IF EXISTS public.record_finance_expense(text, text, text, integer, date, text, text, text, uuid);
DROP FUNCTION IF EXISTS public.reopen_finance_month(uuid, text);
DROP FUNCTION IF EXISTS public.close_finance_month(integer, integer, text, jsonb);
DROP FUNCTION IF EXISTS public.correct_finance_dues_payment(uuid, date, text, text, text, text);
DROP FUNCTION IF EXISTS public.verify_finance_dues_payment(uuid, text, text);
DROP FUNCTION IF EXISTS public.void_finance_dues_payment(uuid, text);
DROP FUNCTION IF EXISTS public.record_finance_dues_payment(text, uuid, integer, date, text, text, text, text, text, jsonb, boolean, uuid);
DROP FUNCTION IF EXISTS public.update_finance_external_contributor(uuid, text, text, text, text, boolean, text);
DROP FUNCTION IF EXISTS public.create_finance_external_contributor(text, text, text, text, boolean);
DROP FUNCTION IF EXISTS public._write_finance_audit(uuid, text, text, text, jsonb, jsonb, text);

DROP TABLE IF EXISTS public.finance_audit_logs;
DROP TABLE IF EXISTS public.finance_expenses;
DROP TABLE IF EXISTS public.finance_event_contributions;
DROP TABLE IF EXISTS public.finance_events;
DROP TABLE IF EXISTS public.finance_monthly_closings;
DROP TABLE IF EXISTS public.finance_dues_allocations;
DROP TABLE IF EXISTS public.finance_dues_payments;
DROP TABLE IF EXISTS public.finance_external_contributors;
DROP TABLE IF EXISTS public.finance_settings;

DROP SEQUENCE IF EXISTS public.finance_external_contrib_seq;
DROP SEQUENCE IF EXISTS public.finance_event_contrib_seq;
DROP SEQUENCE IF EXISTS public.finance_expense_ref_seq;
DROP SEQUENCE IF EXISTS public.finance_dues_receipt_seq;

DROP FUNCTION IF EXISTS public.can_read_all_finances(uuid);
DROP FUNCTION IF EXISTS public.is_finance_admin(uuid);

COMMIT;
