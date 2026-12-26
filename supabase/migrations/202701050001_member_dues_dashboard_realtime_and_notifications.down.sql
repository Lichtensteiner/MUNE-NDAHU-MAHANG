-- Rollback de 202701050001_member_dues_dashboard_realtime_and_notifications.sql
BEGIN;

DROP TRIGGER IF EXISTS trg_notify_verified_event_contrib_update ON public.finance_event_contributions;
DROP TRIGGER IF EXISTS trg_notify_verified_event_contrib_insert ON public.finance_event_contributions;
DROP FUNCTION IF EXISTS public._notify_verified_event_contribution();

DROP TRIGGER IF EXISTS trg_notify_verified_dues_payment_update ON public.finance_dues_payments;
DROP TRIGGER IF EXISTS trg_notify_verified_dues_payment_insert ON public.finance_dues_payments;
DROP FUNCTION IF EXISTS public._notify_verified_dues_payment();

DROP FUNCTION IF EXISTS public._format_fcfa_space(integer);
DROP FUNCTION IF EXISTS public._format_french_month_name(integer);

DROP POLICY IF EXISTS "finance_events_select" ON public.finance_events;
CREATE POLICY "finance_events_select"
  ON public.finance_events FOR SELECT TO authenticated
  USING (public.can_read_all_finances(auth.uid()));

DROP POLICY IF EXISTS "finance_event_contributions_select" ON public.finance_event_contributions;
CREATE POLICY "finance_event_contributions_select"
  ON public.finance_event_contributions FOR SELECT TO authenticated
  USING (public.can_read_all_finances(auth.uid()));

DROP FUNCTION IF EXISTS public.member_has_event_contribution(uuid, uuid);

COMMIT;
