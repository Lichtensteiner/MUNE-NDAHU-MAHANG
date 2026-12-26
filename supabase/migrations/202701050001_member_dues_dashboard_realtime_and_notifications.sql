-- ==============================================================================
-- MUNE NDAHU MAHANG — C.I.T.R.A.B. (Ntoum, Gabon)
-- Migration : 202701050001_member_dues_dashboard_realtime_and_notifications.sql
--
-- OBJECTIF :
--   1. Isolation RLS lecture seule pour que chaque membre connecté puisse consulter
--      SES propres contributions exceptionnelles aux cérémonies (et uniquement le
--      titre/date des événements auxquels il a lui-même contribué).
--   2. Activation de Supabase Realtime sur les tables financières personnelles
--      (sans doublon si déjà publiées).
--   3. Triggers serveur de notification dans public.notifications UNIQUEMENT
--      lorsqu'un versement ou une contribution membre est effectivement validé
--      (status = 'recorded' AND reconciliation_status = 'verified').
--      Aucune notification de paiement confirmé n'est envoyée avant validation.
--
-- IMPORTANT :
--   - Ne pas exécuter automatiquement sans relecture et sauvegarde préalable.
--   - Ne modifie aucune règle de trésorerie ni aucun rôle administratif.
--   - Les contributeurs externes (member_id IS NULL) ne reçoivent ni compte ni
--     espace membre ni notification.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 0. PRÉREQUIS STRICT
-- ------------------------------------------------------------------------------
DO $prereq$
DECLARE
  v_missing text[] := ARRAY[]::text[];
BEGIN
  IF to_regclass('public.finance_dues_payments') IS NULL THEN
    v_missing := array_append(v_missing, 'public.finance_dues_payments (202701030001)');
  END IF;
  IF to_regclass('public.finance_dues_allocations') IS NULL THEN
    v_missing := array_append(v_missing, 'public.finance_dues_allocations (202701030001)');
  END IF;
  IF to_regclass('public.finance_event_contributions') IS NULL THEN
    v_missing := array_append(v_missing, 'public.finance_event_contributions (202701030001)');
  END IF;
  IF to_regclass('public.finance_events') IS NULL THEN
    v_missing := array_append(v_missing, 'public.finance_events (202701030001)');
  END IF;
  IF to_regprocedure('public.can_read_all_finances(uuid)') IS NULL THEN
    v_missing := array_append(v_missing, 'public.can_read_all_finances(uuid) (202701030001)');
  END IF;
  IF to_regclass('public.finance_contributor_references') IS NULL THEN
    v_missing := array_append(v_missing, 'public.finance_contributor_references (202701040001)');
  END IF;
  IF to_regclass('public.notifications') IS NULL THEN
    v_missing := array_append(v_missing, 'public.notifications (202612180001_security_hardening_spaces_settings_geo.sql)');
  END IF;
  IF array_length(v_missing, 1) IS NOT NULL THEN
    RAISE EXCEPTION 'Prérequis manquant(s) : %. Exécutez d’abord 202701030001_financial_management_and_treasury.sql, 202701040001_contributor_references_and_remove_proofs.sql (et 202612180001 si public.notifications manque).',
      array_to_string(v_missing, ', ');
  END IF;
END
$prereq$;

-- ------------------------------------------------------------------------------
-- 1. RLS LECTURE SEULE POUR LES CONTRIBUTIONS D'ÉVÉNEMENTS DU MEMBRE CONNECTÉ
--    Un membre ne voit STRICTEMENT que SES propres contributions (member_id = auth.uid()).
--    Aucune écriture directe n'est accordée aux membres.
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.member_has_event_contribution(
  _event_id uuid,
  _user_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT _event_id IS NOT NULL
    AND _user_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.finance_event_contributions c
      WHERE c.finance_event_id = _event_id
        AND c.member_id = _user_id
    );
$$;

REVOKE ALL ON FUNCTION public.member_has_event_contribution(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.member_has_event_contribution(uuid, uuid) TO authenticated;

DROP POLICY IF EXISTS "finance_event_contributions_select" ON public.finance_event_contributions;
CREATE POLICY "finance_event_contributions_select"
  ON public.finance_event_contributions FOR SELECT TO authenticated
  USING (
    public.can_read_all_finances(auth.uid())
    OR (
      member_id = auth.uid()
      AND EXISTS (
        SELECT 1 FROM public.user_roles ur
        WHERE ur.user_id = auth.uid() AND ur.role = 'member'
      )
    )
  );

DROP POLICY IF EXISTS "finance_events_select" ON public.finance_events;
CREATE POLICY "finance_events_select"
  ON public.finance_events FOR SELECT TO authenticated
  USING (
    public.can_read_all_finances(auth.uid())
    OR (
      public.member_has_event_contribution(id, auth.uid())
      AND EXISTS (
        SELECT 1 FROM public.user_roles ur
        WHERE ur.user_id = auth.uid() AND ur.role = 'member'
      )
    )
  );

-- S'assurer que les privilèges d'écriture restent strictement révoqués
REVOKE INSERT, UPDATE, DELETE ON public.finance_event_contributions FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------------------
-- 2. PUBLICATION SUPABASE REALTIME (idempotente, filtrée par RLS côté serveur)
-- ------------------------------------------------------------------------------
DO $realtime$
DECLARE
  v_table text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    FOREACH v_table IN ARRAY ARRAY[
      'finance_dues_payments',
      'finance_dues_allocations',
      'finance_event_contributions',
      'finance_contributor_references'
    ]
    LOOP
      IF NOT EXISTS (
        SELECT 1
        FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = v_table
      ) THEN
        EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
      END IF;
    END LOOP;
  END IF;
END
$realtime$;

-- ------------------------------------------------------------------------------
-- 3. NOTIFICATIONS AUTOMATIQUES STRICTEMENT APRÈS VALIDATION EFFECTIVE
--    - Déclenchées côté serveur dans public.notifications.
--    - Jamais déclenchées pour 'pending_verification' ou 'rejected'.
--    - Jamais déclenchées pour les contributeurs externes (member_id IS NULL).
--    - Constraint trigger DEFERRABLE INITIALLY DEFERRED sur INSERT pour lire
--      les lignes finance_dues_allocations créées dans la même transaction.
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._format_french_month_name(_month integer)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE _month
    WHEN 1 THEN 'Janvier'
    WHEN 2 THEN 'Février'
    WHEN 3 THEN 'Mars'
    WHEN 4 THEN 'Avril'
    WHEN 5 THEN 'Mai'
    WHEN 6 THEN 'Juin'
    WHEN 7 THEN 'Juillet'
    WHEN 8 THEN 'Août'
    WHEN 9 THEN 'Septembre'
    WHEN 10 THEN 'Octobre'
    WHEN 11 THEN 'Novembre'
    WHEN 12 THEN 'Décembre'
    ELSE _month::text
  END;
$$;

CREATE OR REPLACE FUNCTION public._format_fcfa_space(_amount integer)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT replace(to_char(COALESCE(_amount, 0), 'FM999,999,999,990'), ',', ' ') || ' FCFA';
$$;

CREATE OR REPLACE FUNCTION public._notify_verified_dues_payment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_row public.finance_dues_payments%ROWTYPE;
  v_periods text;
  v_amount_label text;
BEGIN
  SELECT * INTO v_row
  FROM public.finance_dues_payments
  WHERE id = NEW.id;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  -- Règle stricte : membre inscrit, actif ('recorded') et explicitement validé ('verified')
  IF v_row.member_id IS NULL
     OR v_row.status <> 'recorded'
     OR v_row.reconciliation_status <> 'verified' THEN
    RETURN NULL;
  END IF;

  -- Sur UPDATE, notifier uniquement lors de la transition vers 'verified'
  IF TG_OP = 'UPDATE' AND OLD.reconciliation_status = 'verified' THEN
    RETURN NULL;
  END IF;

  SELECT string_agg(
    public._format_french_month_name(a.period_month) || ' ' || a.period_year::text,
    ', '
    ORDER BY a.period_year ASC, a.period_month ASC
  )
  INTO v_periods
  FROM public.finance_dues_allocations a
  WHERE a.payment_id = v_row.id
    AND a.status = 'recorded';

  v_amount_label := public._format_fcfa_space(v_row.total_amount_fcfa);

  INSERT INTO public.notifications (
    recipient_user_id,
    title,
    body,
    priority,
    action_url,
    created_by
  )
  VALUES (
    v_row.member_id,
    'Cotisation validée — ' || v_amount_label,
    'Votre versement de ' || v_amount_label
      || ' (reçu ' || v_row.receipt_number || ')'
      || CASE WHEN v_periods IS NOT NULL AND char_length(v_periods) > 0
              THEN ' pour ' || v_periods
              ELSE ''
         END
      || ' a été validé par l’administration.',
    'normal',
    '/espace-membre?tab=cotisations',
    COALESCE(v_row.verified_by, v_row.recorded_by)
  );

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public._notify_verified_dues_payment() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_notify_verified_dues_payment_insert ON public.finance_dues_payments;
CREATE CONSTRAINT TRIGGER trg_notify_verified_dues_payment_insert
  AFTER INSERT ON public.finance_dues_payments
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW
  EXECUTE FUNCTION public._notify_verified_dues_payment();

DROP TRIGGER IF EXISTS trg_notify_verified_dues_payment_update ON public.finance_dues_payments;
CREATE TRIGGER trg_notify_verified_dues_payment_update
  AFTER UPDATE OF reconciliation_status ON public.finance_dues_payments
  FOR EACH ROW
  WHEN (OLD.reconciliation_status IS DISTINCT FROM 'verified' AND NEW.reconciliation_status = 'verified')
  EXECUTE FUNCTION public._notify_verified_dues_payment();

CREATE OR REPLACE FUNCTION public._notify_verified_event_contribution()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event_title text;
  v_amount_label text;
BEGIN
  IF NEW.member_id IS NULL
     OR NEW.status <> 'recorded'
     OR NEW.reconciliation_status <> 'verified' THEN
    RETURN NULL;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD.reconciliation_status = 'verified' THEN
    RETURN NULL;
  END IF;

  SELECT e.title INTO v_event_title
  FROM public.finance_events e
  WHERE e.id = NEW.finance_event_id;

  v_amount_label := public._format_fcfa_space(NEW.amount_fcfa);

  INSERT INTO public.notifications (
    recipient_user_id,
    title,
    body,
    priority,
    action_url,
    created_by
  )
  VALUES (
    NEW.member_id,
    'Contribution validée — ' || v_amount_label,
    'Votre contribution exceptionnelle de ' || v_amount_label
      || ' (réf. ' || NEW.reference_number || ')'
      || CASE WHEN v_event_title IS NOT NULL
              THEN ' pour « ' || v_event_title || ' »'
              ELSE ''
         END
      || ' a été validée par l’administration.',
    'normal',
    '/espace-membre?tab=cotisations',
    COALESCE(NEW.verified_by, NEW.recorded_by)
  );

  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public._notify_verified_event_contribution() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_notify_verified_event_contrib_insert ON public.finance_event_contributions;
CREATE TRIGGER trg_notify_verified_event_contrib_insert
  AFTER INSERT ON public.finance_event_contributions
  FOR EACH ROW
  WHEN (NEW.reconciliation_status = 'verified' AND NEW.status = 'recorded' AND NEW.member_id IS NOT NULL)
  EXECUTE FUNCTION public._notify_verified_event_contribution();

DROP TRIGGER IF EXISTS trg_notify_verified_event_contrib_update ON public.finance_event_contributions;
CREATE TRIGGER trg_notify_verified_event_contrib_update
  AFTER UPDATE OF reconciliation_status ON public.finance_event_contributions
  FOR EACH ROW
  WHEN (OLD.reconciliation_status IS DISTINCT FROM 'verified' AND NEW.reconciliation_status = 'verified')
  EXECUTE FUNCTION public._notify_verified_event_contribution();

COMMIT;
