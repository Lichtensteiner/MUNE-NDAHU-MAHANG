-- ==============================================================================
-- MIGRATION 202701030001 : GESTION FINANCIÈRE, COTISATIONS & TRÉSORERIE
-- Projet : MUNE NDAHU MAHANG — Institution : C.I.T.R.A.B. (Ntoum, Gabon)
--
-- IMPORTANT :
--   • NE PAS EXÉCUTER SANS SAUVEGARDE PRÉALABLE ET VALIDATION EXPLICITE.
--   • Réutilise les tables existantes : public.profiles, public.user_roles,
--     public.temple_events (liaison optionnelle), public.audit_logs (si présente).
--   • Ne modifie aucune donnée, rôle ou politique existante.
--   • Montants stockés exclusivement en nombres entiers de FCFA.
--   • Aucune suppression silencieuse : annulation comptable tracée (status = 'voided').
--   • Sécurité stricte (frontend + RLS + RPC SECURITY DEFINER) :
--       - administrator         : lecture et écriture complètes (via RPC tracées)
--       - spiritual_responsible : lecture seule de tous les rapports et historiques
--       - member                : lecture seule de SES propres cotisations uniquement
--       - patient / editor / autres / anon : aucun accès
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 0. PRÉREQUIS CŒUR STRICT
-- ------------------------------------------------------------------------------
DO $do$
BEGIN
  IF to_regclass('public.profiles') IS NULL THEN
    RAISE EXCEPTION 'Table cœur manquante : public.profiles.';
  END IF;
  IF to_regclass('public.user_roles') IS NULL THEN
    RAISE EXCEPTION 'Table cœur manquante : public.user_roles.';
  END IF;
  IF to_regclass('public.temple_events') IS NULL THEN
    RAISE EXCEPTION 'Table cœur manquante : public.temple_events (exécutez d’abord 202612170003_admin_cms_and_features.sql).';
  END IF;
END
$do$;

-- ------------------------------------------------------------------------------
-- 1. HELPERS D'AUTORISATION FINANCIÈRE (STABLES, SANS RÉCURSION RLS)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_finance_admin(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT _user_id IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.user_roles ur
    WHERE ur.user_id = _user_id
      AND ur.role = 'administrator'
  );
$$;

CREATE OR REPLACE FUNCTION public.can_read_all_finances(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT _user_id IS NOT NULL AND EXISTS (
    SELECT 1
    FROM public.user_roles ur
    WHERE ur.user_id = _user_id
      AND ur.role IN ('administrator', 'spiritual_responsible')
  );
$$;

-- Restreindre l'exécution des helpers SECURITY DEFINER aux seuls comptes authentifiés
REVOKE ALL ON FUNCTION public.is_finance_admin(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.can_read_all_finances(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_finance_admin(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.can_read_all_finances(uuid) TO authenticated;

-- ------------------------------------------------------------------------------
-- 2. SÉQUENCES DE RÉFÉRENCE MONOTONES (sans recul, sans réutilisation)
-- ------------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.finance_dues_receipt_seq START WITH 1 INCREMENT BY 1 NO CYCLE;
CREATE SEQUENCE IF NOT EXISTS public.finance_expense_ref_seq START WITH 1 INCREMENT BY 1 NO CYCLE;
CREATE SEQUENCE IF NOT EXISTS public.finance_event_contrib_seq START WITH 1 INCREMENT BY 1 NO CYCLE;
CREATE SEQUENCE IF NOT EXISTS public.finance_external_contrib_seq START WITH 1 INCREMENT BY 1 NO CYCLE;

-- ------------------------------------------------------------------------------
-- 3. PARAMÈTRES GÉNÉRAUX DES COTISATIONS (table singleton)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.finance_settings (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  monthly_dues_fcfa integer NOT NULL DEFAULT 2000 CHECK (monthly_dues_fcfa > 0),
  payment_window_start_day integer NOT NULL DEFAULT 5 CHECK (payment_window_start_day BETWEEN 1 AND 28),
  payment_deadline_day integer NOT NULL DEFAULT 10 CHECK (payment_deadline_day BETWEEN 1 AND 28),
  airtel_money_number text NOT NULL DEFAULT '077022306',
  moov_money_number text NOT NULL DEFAULT '062641120',
  currency text NOT NULL DEFAULT 'XAF' CHECK (currency = 'XAF'),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_finance_window_order CHECK (payment_window_start_day <= payment_deadline_day)
);

INSERT INTO public.finance_settings (
  id, monthly_dues_fcfa, payment_window_start_day, payment_deadline_day,
  airtel_money_number, moov_money_number
)
VALUES (1, 2000, 5, 10, '077022306', '062641120')
ON CONFLICT (id) DO NOTHING;

-- ------------------------------------------------------------------------------
-- 3b. CONTRIBUTEURS EXTERNES (non inscrits sur la plateforme)
--     • Aucun compte auth.users, aucune ligne public.profiles, aucun rôle.
--     • Suivi financier identique (2 000 FCFA/mois, partiel, multi-mois, retard).
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.finance_external_contributors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  contributor_code text NOT NULL UNIQUE,
  last_name text NOT NULL CHECK (char_length(trim(last_name)) BETWEEN 1 AND 100),
  first_name text NOT NULL CHECK (char_length(trim(first_name)) BETWEEN 1 AND 100),
  full_name_normalized text NOT NULL,
  phone text CHECK (phone IS NULL OR char_length(trim(phone)) <= 40),
  notes text CHECK (notes IS NULL OR char_length(notes) <= 1000),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_finance_ext_contrib_norm
  ON public.finance_external_contributors (full_name_normalized);
CREATE INDEX IF NOT EXISTS idx_finance_ext_contrib_active
  ON public.finance_external_contributors (is_active) WHERE is_active = true;

-- ------------------------------------------------------------------------------
-- 4. VERSEMENTS DE COTISATIONS MENSUELLES (entête + répartition par mois)
--    IMPORTANT : toute opération saisie démarre en 'pending_verification' et
--    ne compte comme reçue dans la trésorerie qu'après validation explicite.
--    Contrainte XOR stricte : un versement concerne SOIT un membre inscrit,
--    SOIT un contributeur externe (jamais les deux, jamais aucun).
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.finance_dues_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  receipt_number text NOT NULL UNIQUE,
  idempotency_key text NOT NULL UNIQUE CHECK (char_length(trim(idempotency_key)) BETWEEN 8 AND 120),
  member_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  external_contributor_id uuid REFERENCES public.finance_external_contributors(id) ON DELETE RESTRICT,
  total_amount_fcfa integer NOT NULL CHECK (total_amount_fcfa > 0),
  payment_date date NOT NULL,
  payment_method text NOT NULL CHECK (payment_method IN ('airtel_money', 'moov_money', 'cash', 'other', 'mobile_money')),
  recipient_number text CHECK (recipient_number IS NULL OR char_length(recipient_number) <= 40),
  transaction_reference text CHECK (transaction_reference IS NULL OR char_length(transaction_reference) <= 120),
  proof_path text CHECK (proof_path IS NULL OR char_length(proof_path) <= 500),
  observation text CHECK (observation IS NULL OR char_length(observation) <= 1000),
  reconciliation_status text NOT NULL DEFAULT 'pending_verification'
    CHECK (reconciliation_status IN ('pending_verification', 'verified', 'rejected')),
  verified_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  verified_at timestamptz,
  reconciliation_note text CHECK (reconciliation_note IS NULL OR char_length(reconciliation_note) <= 1000),
  status text NOT NULL DEFAULT 'recorded' CHECK (status IN ('recorded', 'voided')),
  recorded_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  voided_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  voided_at timestamptz,
  void_reason text CHECK (void_reason IS NULL OR char_length(void_reason) <= 1000),
  recorded_after_closing boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_finance_payment_single_payer CHECK ((member_id IS NOT NULL) <> (external_contributor_id IS NOT NULL))
);

-- Mise à niveau idempotente si une version antérieure existe déjà
ALTER TABLE public.finance_dues_payments ALTER COLUMN member_id DROP NOT NULL;
ALTER TABLE public.finance_dues_payments
  ADD COLUMN IF NOT EXISTS external_contributor_id uuid REFERENCES public.finance_external_contributors(id) ON DELETE RESTRICT;
DO $do$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_finance_payment_single_payer'
  ) THEN
    ALTER TABLE public.finance_dues_payments
      ADD CONSTRAINT chk_finance_payment_single_payer
      CHECK ((member_id IS NOT NULL) <> (external_contributor_id IS NOT NULL));
  END IF;
END $do$;

CREATE INDEX IF NOT EXISTS idx_finance_dues_payments_member
  ON public.finance_dues_payments (member_id, payment_date DESC) WHERE member_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_finance_dues_payments_external
  ON public.finance_dues_payments (external_contributor_id, payment_date DESC) WHERE external_contributor_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_finance_dues_payments_date
  ON public.finance_dues_payments (payment_date DESC) WHERE status = 'recorded';

CREATE TABLE IF NOT EXISTS public.finance_dues_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid NOT NULL REFERENCES public.finance_dues_payments(id) ON DELETE RESTRICT,
  member_id uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  external_contributor_id uuid REFERENCES public.finance_external_contributors(id) ON DELETE RESTRICT,
  period_year integer NOT NULL CHECK (period_year BETWEEN 2020 AND 2100),
  period_month integer NOT NULL CHECK (period_month BETWEEN 1 AND 12),
  amount_fcfa integer NOT NULL CHECK (amount_fcfa > 0),
  is_late boolean NOT NULL DEFAULT false,
  is_post_closing_regularization boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'recorded' CHECK (status IN ('recorded', 'voided')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_finance_allocation_payment_period UNIQUE (payment_id, period_year, period_month),
  CONSTRAINT chk_finance_alloc_single_payer CHECK ((member_id IS NOT NULL) <> (external_contributor_id IS NOT NULL))
);

ALTER TABLE public.finance_dues_allocations ALTER COLUMN member_id DROP NOT NULL;
ALTER TABLE public.finance_dues_allocations
  ADD COLUMN IF NOT EXISTS external_contributor_id uuid REFERENCES public.finance_external_contributors(id) ON DELETE RESTRICT;
DO $do$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_finance_alloc_single_payer'
  ) THEN
    ALTER TABLE public.finance_dues_allocations
      ADD CONSTRAINT chk_finance_alloc_single_payer
      CHECK ((member_id IS NOT NULL) <> (external_contributor_id IS NOT NULL));
  END IF;
END $do$;

CREATE INDEX IF NOT EXISTS idx_finance_dues_allocations_period
  ON public.finance_dues_allocations (period_year, period_month) WHERE status = 'recorded';
CREATE INDEX IF NOT EXISTS idx_finance_dues_allocations_member_period
  ON public.finance_dues_allocations (member_id, period_year, period_month) WHERE status = 'recorded' AND member_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_finance_dues_allocations_external_period
  ON public.finance_dues_allocations (external_contributor_id, period_year, period_month) WHERE status = 'recorded' AND external_contributor_id IS NOT NULL;

-- ------------------------------------------------------------------------------
-- 5. CLÔTURES MENSUELLES (photographie historique conservée)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.finance_monthly_closings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  period_year integer NOT NULL CHECK (period_year BETWEEN 2020 AND 2100),
  period_month integer NOT NULL CHECK (period_month BETWEEN 1 AND 12),
  status text NOT NULL DEFAULT 'closed' CHECK (status IN ('closed', 'reopened')),
  closed_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  closed_at timestamptz NOT NULL DEFAULT now(),
  initial_members_total integer NOT NULL CHECK (initial_members_total >= 0),
  initial_paid_count integer NOT NULL CHECK (initial_paid_count >= 0),
  initial_unpaid_count integer NOT NULL CHECK (initial_unpaid_count >= 0),
  initial_partial_count integer NOT NULL CHECK (initial_partial_count >= 0),
  initial_expected_fcfa integer NOT NULL CHECK (initial_expected_fcfa >= 0),
  initial_collected_fcfa integer NOT NULL CHECK (initial_collected_fcfa >= 0),
  initial_remaining_fcfa integer NOT NULL CHECK (initial_remaining_fcfa >= 0),
  snapshot_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  notes text CHECK (notes IS NULL OR char_length(notes) <= 1000),
  reopened_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  reopened_at timestamptz,
  reopen_reason text CHECK (reopen_reason IS NULL OR char_length(reopen_reason) <= 1000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_finance_closing_period UNIQUE (period_year, period_month)
);

-- ------------------------------------------------------------------------------
-- 6. FINANCEMENT DES ÉVÉNEMENTS & CÉRÉMONIES (séparé des cotisations ordinaires)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.finance_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  temple_event_id uuid REFERENCES public.temple_events(id) ON DELETE SET NULL,
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 2 AND 180),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 4000),
  event_date date NOT NULL,
  budget_fcfa integer NOT NULL DEFAULT 0 CHECK (budget_fcfa >= 0),
  status text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'active', 'closed', 'cancelled')),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_finance_events_date ON public.finance_events (event_date DESC);

CREATE TABLE IF NOT EXISTS public.finance_event_contributions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_number text NOT NULL UNIQUE,
  idempotency_key text NOT NULL UNIQUE CHECK (char_length(trim(idempotency_key)) BETWEEN 8 AND 120),
  finance_event_id uuid NOT NULL REFERENCES public.finance_events(id) ON DELETE RESTRICT,
  member_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  external_contributor_id uuid REFERENCES public.finance_external_contributors(id) ON DELETE RESTRICT,
  contributor_name text NOT NULL CHECK (char_length(trim(contributor_name)) BETWEEN 2 AND 160),
  amount_fcfa integer NOT NULL CHECK (amount_fcfa > 0),
  contribution_date date NOT NULL,
  payment_method text NOT NULL CHECK (payment_method IN ('airtel_money', 'moov_money', 'cash', 'other', 'mobile_money')),
  recipient_number text CHECK (recipient_number IS NULL OR char_length(recipient_number) <= 40),
  transaction_reference text CHECK (transaction_reference IS NULL OR char_length(transaction_reference) <= 120),
  proof_path text CHECK (proof_path IS NULL OR char_length(proof_path) <= 500),
  observation text CHECK (observation IS NULL OR char_length(observation) <= 1000),
  reconciliation_status text NOT NULL DEFAULT 'pending_verification'
    CHECK (reconciliation_status IN ('pending_verification', 'verified', 'rejected')),
  verified_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  verified_at timestamptz,
  reconciliation_note text CHECK (reconciliation_note IS NULL OR char_length(reconciliation_note) <= 1000),
  status text NOT NULL DEFAULT 'recorded' CHECK (status IN ('recorded', 'voided')),
  recorded_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  voided_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  voided_at timestamptz,
  void_reason text CHECK (void_reason IS NULL OR char_length(void_reason) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_finance_event_contrib_payer CHECK (NOT (member_id IS NOT NULL AND external_contributor_id IS NOT NULL))
);

ALTER TABLE public.finance_event_contributions
  ADD COLUMN IF NOT EXISTS external_contributor_id uuid REFERENCES public.finance_external_contributors(id) ON DELETE RESTRICT;
DO $do$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_finance_event_contrib_payer'
  ) THEN
    ALTER TABLE public.finance_event_contributions
      ADD CONSTRAINT chk_finance_event_contrib_payer
      CHECK (NOT (member_id IS NOT NULL AND external_contributor_id IS NOT NULL));
  END IF;
END $do$;

CREATE INDEX IF NOT EXISTS idx_finance_event_contributions_event
  ON public.finance_event_contributions (finance_event_id, contribution_date DESC);
CREATE INDEX IF NOT EXISTS idx_finance_event_contrib_external
  ON public.finance_event_contributions (external_contributor_id) WHERE external_contributor_id IS NOT NULL;

-- ------------------------------------------------------------------------------
-- 7. DÉPENSES INSTITUTIONNELLES & DE CÉRÉMONIES
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.finance_expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_number text NOT NULL UNIQUE,
  idempotency_key text NOT NULL UNIQUE CHECK (char_length(trim(idempotency_key)) BETWEEN 8 AND 120),
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 2 AND 180),
  category text NOT NULL CHECK (
    category IN (
      'temple_ceremony',
      'traditional_event',
      'activity_organization',
      'supplies',
      'travel',
      'other'
    )
  ),
  amount_fcfa integer NOT NULL CHECK (amount_fcfa > 0),
  expense_date date NOT NULL,
  beneficiary text CHECK (beneficiary IS NULL OR char_length(beneficiary) <= 180),
  description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  receipt_path text CHECK (receipt_path IS NULL OR char_length(receipt_path) <= 500),
  finance_event_id uuid REFERENCES public.finance_events(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'recorded' CHECK (status IN ('recorded', 'voided')),
  recorded_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  voided_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  voided_at timestamptz,
  void_reason text CHECK (void_reason IS NULL OR char_length(void_reason) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_finance_expenses_date
  ON public.finance_expenses (expense_date DESC) WHERE status = 'recorded';
CREATE INDEX IF NOT EXISTS idx_finance_expenses_event
  ON public.finance_expenses (finance_event_id) WHERE finance_event_id IS NOT NULL AND status = 'recorded';

-- ------------------------------------------------------------------------------
-- 8. JOURNAL IMMUABLE DE TRAÇABILITÉ FINANCIÈRE
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.finance_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  operation_type text NOT NULL CHECK (char_length(trim(operation_type)) BETWEEN 2 AND 100),
  entity_type text NOT NULL CHECK (char_length(trim(entity_type)) BETWEEN 2 AND 60),
  entity_id text NOT NULL,
  previous_value jsonb,
  new_value jsonb,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_finance_audit_logs_created
  ON public.finance_audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_finance_audit_logs_entity
  ON public.finance_audit_logs (entity_type, entity_id);

-- ------------------------------------------------------------------------------
-- 9. TRIGGERS updated_at
-- ------------------------------------------------------------------------------
DO $do$
BEGIN
  IF to_regprocedure('public.touch_updated_at()') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_finance_dues_payments_updated ON public.finance_dues_payments;
    CREATE TRIGGER trg_finance_dues_payments_updated
      BEFORE UPDATE ON public.finance_dues_payments
      FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

    DROP TRIGGER IF EXISTS trg_finance_events_updated ON public.finance_events;
    CREATE TRIGGER trg_finance_events_updated
      BEFORE UPDATE ON public.finance_events
      FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

    DROP TRIGGER IF EXISTS trg_finance_event_contrib_updated ON public.finance_event_contributions;
    CREATE TRIGGER trg_finance_event_contrib_updated
      BEFORE UPDATE ON public.finance_event_contributions
      FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

    DROP TRIGGER IF EXISTS trg_finance_expenses_updated ON public.finance_expenses;
    CREATE TRIGGER trg_finance_expenses_updated
      BEFORE UPDATE ON public.finance_expenses
      FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

    DROP TRIGGER IF EXISTS trg_finance_closings_updated ON public.finance_monthly_closings;
    CREATE TRIGGER trg_finance_closings_updated
      BEFORE UPDATE ON public.finance_monthly_closings
      FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

    DROP TRIGGER IF EXISTS trg_finance_external_contributors_updated ON public.finance_external_contributors;
    CREATE TRIGGER trg_finance_external_contributors_updated
      BEFORE UPDATE ON public.finance_external_contributors
      FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
  END IF;
END
$do$;

-- ------------------------------------------------------------------------------
-- 10. HELPER INTERNE D'AUDIT FINANCIER (non exposable en direct au client)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._write_finance_audit(
  _actor_id uuid,
  _operation_type text,
  _entity_type text,
  _entity_id text,
  _previous_value jsonb,
  _new_value jsonb,
  _reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.finance_audit_logs (
    actor_id, operation_type, entity_type, entity_id,
    previous_value, new_value, reason
  )
  VALUES (
    _actor_id, _operation_type, _entity_type, _entity_id,
    _previous_value, _new_value, _reason
  );

  IF to_regclass('public.audit_logs') IS NOT NULL THEN
    INSERT INTO public.audit_logs (
      actor_id, actor_roles, action, resource_type, resource_id,
      previous_value, new_value, justification, is_exceptional
    )
    VALUES (
      _actor_id,
      ARRAY['administrator']::text[],
      _operation_type,
      _entity_type,
      _entity_id,
      _previous_value,
      _new_value,
      _reason,
      false
    );
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public._write_finance_audit(uuid, text, text, text, jsonb, jsonb, text) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------------------
-- 10b. RPC : CRÉER / CORRIGER UN CONTRIBUTEUR EXTERNE (avec contrôle doublon)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_finance_external_contributor(
  _last_name text,
  _first_name text,
  _phone text DEFAULT NULL,
  _notes text DEFAULT NULL,
  _confirm_distinct boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_last text := trim(COALESCE(_last_name, ''));
  v_first text := trim(COALESCE(_first_name, ''));
  v_norm text;
  v_norm_rev text;
  v_dup_count integer := 0;
  v_code text;
  v_id uuid;
BEGIN
  IF v_actor IS NULL OR NOT public.is_finance_admin(v_actor) THEN
    RAISE EXCEPTION 'Accès refusé : seul un administrateur peut créer un contributeur externe.' USING ERRCODE = '42501';
  END IF;

  IF char_length(v_last) < 1 OR char_length(v_first) < 1 THEN
    RAISE EXCEPTION 'Le nom et le prénom du contributeur externe sont obligatoires.';
  END IF;

  v_norm := lower(regexp_replace(v_first || ' ' || v_last, '\s+', ' ', 'g'));
  v_norm_rev := lower(regexp_replace(v_last || ' ' || v_first, '\s+', ' ', 'g'));

  SELECT COUNT(*)::integer INTO v_dup_count
  FROM public.finance_external_contributors
  WHERE full_name_normalized = v_norm
     OR full_name_normalized = v_norm_rev;

  IF v_dup_count > 0 AND NOT COALESCE(_confirm_distinct, false) THEN
    RAISE EXCEPTION 'Doublon potentiel détecté : % contributeur(s) externe(s) portent déjà un nom similaire. Confirmez explicitement qu’il s’agit d’une personne distincte.', v_dup_count;
  END IF;

  v_code := 'EXT-' || to_char(now() AT TIME ZONE 'Africa/Libreville', 'YYYY') || '-' ||
            lpad(nextval('public.finance_external_contrib_seq')::text, 5, '0');

  INSERT INTO public.finance_external_contributors (
    contributor_code, last_name, first_name, full_name_normalized,
    phone, notes, is_active, created_by
  )
  VALUES (
    v_code, v_last, v_first, v_norm,
    NULLIF(trim(COALESCE(_phone, '')), ''),
    NULLIF(trim(COALESCE(_notes, '')), ''),
    true, v_actor
  )
  RETURNING id INTO v_id;

  PERFORM public._write_finance_audit(
    v_actor, 'finance_external_contributor_created', 'finance_external_contributors', v_id::text,
    NULL,
    jsonb_build_object(
      'contributor_code', v_code,
      'last_name', v_last,
      'first_name', v_first,
      'phone', NULLIF(trim(COALESCE(_phone, '')), ''),
      'confirmed_distinct_despite_match', (v_dup_count > 0)
    ),
    CASE WHEN v_dup_count > 0 THEN 'Création confirmée distincte malgré homonymie détectée' ELSE NULL END
  );

  RETURN jsonb_build_object('id', v_id, 'contributor_code', v_code);
END;
$$;

CREATE OR REPLACE FUNCTION public.update_finance_external_contributor(
  _id uuid,
  _last_name text,
  _first_name text,
  _phone text,
  _notes text,
  _is_active boolean,
  _reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_old record;
  v_last text := trim(COALESCE(_last_name, ''));
  v_first text := trim(COALESCE(_first_name, ''));
  v_norm text;
BEGIN
  IF v_actor IS NULL OR NOT public.is_finance_admin(v_actor) THEN
    RAISE EXCEPTION 'Accès refusé : seul un administrateur peut modifier un contributeur externe.' USING ERRCODE = '42501';
  END IF;
  IF _reason IS NULL OR char_length(trim(_reason)) < 10 THEN
    RAISE EXCEPTION 'Un motif détaillé (au moins 10 caractères) est obligatoire.';
  END IF;
  IF char_length(v_last) < 1 OR char_length(v_first) < 1 THEN
    RAISE EXCEPTION 'Le nom et le prénom sont obligatoires.';
  END IF;

  SELECT * INTO v_old FROM public.finance_external_contributors WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Contributeur externe introuvable.'; END IF;

  v_norm := lower(regexp_replace(v_first || ' ' || v_last, '\s+', ' ', 'g'));

  UPDATE public.finance_external_contributors
  SET last_name = v_last,
      first_name = v_first,
      full_name_normalized = v_norm,
      phone = NULLIF(trim(COALESCE(_phone, '')), ''),
      notes = NULLIF(trim(COALESCE(_notes, '')), ''),
      is_active = COALESCE(_is_active, true),
      updated_by = v_actor
  WHERE id = _id;

  PERFORM public._write_finance_audit(
    v_actor, 'finance_external_contributor_updated', 'finance_external_contributors', _id::text,
    to_jsonb(v_old),
    jsonb_build_object(
      'last_name', v_last,
      'first_name', v_first,
      'phone', NULLIF(trim(COALESCE(_phone, '')), ''),
      'notes', NULLIF(trim(COALESCE(_notes, '')), ''),
      'is_active', COALESCE(_is_active, true)
    ),
    trim(_reason)
  );
END;
$$;

-- ------------------------------------------------------------------------------
-- 11. RPC ATOMIQUE : ENREGISTRER UN VERSEMENT DE COTISATION (SINGLE / PARTIAL / MULTI-MOIS)
--     Compatible membre inscrit (_member_id) OU contributeur externe (_external_contributor_id).
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_finance_dues_payment(
  _idempotency_key text,
  _member_id uuid,
  _total_amount_fcfa integer,
  _payment_date date,
  _payment_method text,
  _recipient_number text,
  _transaction_reference text,
  _proof_path text,
  _observation text,
  _allocations jsonb,
  _mark_verified boolean DEFAULT false,
  _external_contributor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_existing record;
  v_idemp_clean text;
  v_payer_key text;
  v_seen_periods text[] := ARRAY[]::text[];
  v_period_key text;
  v_dues_amount integer;
  v_deadline_day integer;
  v_receipt text;
  v_payment_id uuid;
  v_alloc jsonb;
  v_sum_alloc integer := 0;
  v_year integer;
  v_month integer;
  v_amt integer;
  v_existing_paid integer;
  v_is_late boolean;
  v_is_closed boolean;
  v_any_post_closing boolean := false;
  v_deadline_date date;
BEGIN
  IF v_actor IS NULL OR NOT public.is_finance_admin(v_actor) THEN
    RAISE EXCEPTION 'Accès refusé : seul un administrateur peut enregistrer un versement.' USING ERRCODE = '42501';
  END IF;

  IF _idempotency_key IS NULL OR char_length(trim(_idempotency_key)) < 8 THEN
    RAISE EXCEPTION 'Clé d’idempotence invalide.';
  END IF;

  v_idemp_clean := trim(_idempotency_key);

  -- Sérialiser les appels simultanés portant la même clé d'idempotence afin de
  -- retourner proprement duplicate=true sans gaspiller de numéro de reçu.
  PERFORM pg_advisory_xact_lock(hashtextextended('finance_dues_idemp:' || v_idemp_clean, 0));

  -- Idempotence : évite tout doublon sur double-clic ou erreur réseau
  SELECT * INTO v_existing
  FROM public.finance_dues_payments
  WHERE idempotency_key = v_idemp_clean;

  IF FOUND THEN
    RETURN jsonb_build_object(
      'id', v_existing.id,
      'receipt_number', v_existing.receipt_number,
      'duplicate', true
    );
  END IF;

  -- Contrainte XOR stricte : un seul type de payeur
  IF (_member_id IS NULL) = (_external_contributor_id IS NULL) THEN
    RAISE EXCEPTION 'Indiquez soit un membre inscrit, soit un contributeur externe (pas les deux).';
  END IF;

  IF _member_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _member_id) THEN
      RAISE EXCEPTION 'Membre inscrit introuvable.';
    END IF;
    v_payer_key := 'member:' || _member_id::text;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.finance_external_contributors WHERE id = _external_contributor_id) THEN
      RAISE EXCEPTION 'Contributeur externe introuvable.';
    END IF;
    v_payer_key := 'external:' || _external_contributor_id::text;
  END IF;

  IF _payment_date IS NULL THEN
    RAISE EXCEPTION 'La date du versement est obligatoire.';
  END IF;

  IF _total_amount_fcfa IS NULL OR _total_amount_fcfa <= 0 THEN
    RAISE EXCEPTION 'Le montant versé doit être strictement positif (entier FCFA).';
  END IF;

  IF _payment_method NOT IN ('airtel_money', 'moov_money', 'cash', 'other', 'mobile_money') THEN
    RAISE EXCEPTION 'Mode de paiement invalide.';
  END IF;

  IF _allocations IS NULL OR jsonb_typeof(_allocations) <> 'array' OR jsonb_array_length(_allocations) = 0 THEN
    RAISE EXCEPTION 'Veuillez sélectionner au moins une période mensuelle.';
  END IF;

  SELECT monthly_dues_fcfa, payment_deadline_day
    INTO v_dues_amount, v_deadline_day
  FROM public.finance_settings WHERE id = 1;

  v_dues_amount := COALESCE(v_dues_amount, 2000);
  v_deadline_day := COALESCE(v_deadline_day, 10);

  -- Vérification préalable en ordre déterministe (année, mois) :
  --   1) Interdit toute période dupliquée dans le tableau _allocations.
  --   2) Pose un verrou transactionnel par (contributeur, année, mois) afin
  --      d'empêcher deux paiements simultanés de dépasser le plafond de 2 000 FCFA
  --      et d'éviter tout interblocage (deadlock) sur les paiements multi-mois.
  FOR v_alloc IN
    SELECT elem
    FROM jsonb_array_elements(_allocations) AS elem
    ORDER BY (elem->>'period_year')::integer ASC, (elem->>'period_month')::integer ASC
  LOOP
    v_year := (v_alloc->>'period_year')::integer;
    v_month := (v_alloc->>'period_month')::integer;
    v_amt := (v_alloc->>'amount_fcfa')::integer;

    IF v_year IS NULL OR v_month IS NULL OR v_year < 2020 OR v_year > 2100 OR v_month < 1 OR v_month > 12 THEN
      RAISE EXCEPTION 'Période invalide : %-%', v_year, v_month;
    END IF;
    IF v_amt IS NULL OR v_amt <= 0 THEN
      RAISE EXCEPTION 'Montant réparti invalide pour %-%', v_year, v_month;
    END IF;

    v_period_key := v_year::text || '-' || lpad(v_month::text, 2, '0');
    IF v_period_key = ANY(v_seen_periods) THEN
      RAISE EXCEPTION 'La période %/% apparaît plusieurs fois dans les allocations.',
        lpad(v_month::text, 2, '0'), v_year;
    END IF;
    v_seen_periods := array_append(v_seen_periods, v_period_key);

    -- Verrou consultatif transactionnel par (contributeur, période)
    PERFORM pg_advisory_xact_lock(
      hashtextextended('finance_dues_cap:' || v_payer_key || ':' || v_period_key, 0)
    );

    SELECT COALESCE(SUM(a.amount_fcfa), 0) INTO v_existing_paid
    FROM public.finance_dues_allocations a
    JOIN public.finance_dues_payments p ON p.id = a.payment_id
    WHERE (
      (_member_id IS NOT NULL AND a.member_id = _member_id)
      OR (_external_contributor_id IS NOT NULL AND a.external_contributor_id = _external_contributor_id)
    )
      AND a.period_year = v_year
      AND a.period_month = v_month
      AND a.status = 'recorded'
      AND p.status = 'recorded'
      AND p.reconciliation_status <> 'rejected';

    IF v_existing_paid + v_amt > v_dues_amount THEN
      RAISE EXCEPTION 'La répartition dépasse la cotisation mensuelle de % FCFA pour %/% (déjà versé : % FCFA).',
        v_dues_amount, lpad(v_month::text, 2, '0'), v_year, v_existing_paid;
    END IF;

    v_sum_alloc := v_sum_alloc + v_amt;
  END LOOP;

  IF v_sum_alloc <> _total_amount_fcfa THEN
    RAISE EXCEPTION 'La somme répartie (% FCFA) doit correspondre exactement au montant versé (% FCFA).',
      v_sum_alloc, _total_amount_fcfa;
  END IF;

  v_receipt := 'COT-' || to_char(_payment_date, 'YYYY') || '-' ||
               lpad(nextval('public.finance_dues_receipt_seq')::text, 5, '0');

  INSERT INTO public.finance_dues_payments (
    receipt_number, idempotency_key, member_id, external_contributor_id, total_amount_fcfa,
    payment_date, payment_method, recipient_number, transaction_reference,
    proof_path, observation, reconciliation_status, verified_by, verified_at,
    status, recorded_by
  )
  VALUES (
    v_receipt, v_idemp_clean, _member_id, _external_contributor_id, _total_amount_fcfa,
    _payment_date, _payment_method,
    NULLIF(trim(COALESCE(_recipient_number, '')), ''),
    NULLIF(trim(COALESCE(_transaction_reference, '')), ''),
    NULLIF(trim(COALESCE(_proof_path, '')), ''),
    NULLIF(trim(COALESCE(_observation, '')), ''),
    CASE WHEN COALESCE(_mark_verified, false) THEN 'verified' ELSE 'pending_verification' END,
    CASE WHEN COALESCE(_mark_verified, false) THEN v_actor ELSE NULL END,
    CASE WHEN COALESCE(_mark_verified, false) THEN now() ELSE NULL END,
    'recorded', v_actor
  )
  RETURNING id INTO v_payment_id;

  FOR v_alloc IN
    SELECT elem
    FROM jsonb_array_elements(_allocations) AS elem
    ORDER BY (elem->>'period_year')::integer ASC, (elem->>'period_month')::integer ASC
  LOOP
    v_year := (v_alloc->>'period_year')::integer;
    v_month := (v_alloc->>'period_month')::integer;
    v_amt := (v_alloc->>'amount_fcfa')::integer;
    v_deadline_date := make_date(v_year, v_month, v_deadline_day);
    v_is_late := (_payment_date > v_deadline_date);

    SELECT EXISTS (
      SELECT 1 FROM public.finance_monthly_closings c
      WHERE c.period_year = v_year AND c.period_month = v_month AND c.status = 'closed'
    ) INTO v_is_closed;

    IF v_is_closed THEN
      v_any_post_closing := true;
    END IF;

    INSERT INTO public.finance_dues_allocations (
      payment_id, member_id, external_contributor_id, period_year, period_month,
      amount_fcfa, is_late, is_post_closing_regularization, status
    )
    VALUES (
      v_payment_id, _member_id, _external_contributor_id, v_year, v_month,
      v_amt, v_is_late, v_is_closed, 'recorded'
    );
  END LOOP;

  IF v_any_post_closing THEN
    UPDATE public.finance_dues_payments
    SET recorded_after_closing = true
    WHERE id = v_payment_id;
  END IF;

  PERFORM public._write_finance_audit(
    v_actor,
    CASE WHEN v_any_post_closing THEN 'finance_dues_post_closing_payment' ELSE 'finance_dues_payment_recorded' END,
    'finance_dues_payments',
    v_payment_id::text,
    NULL,
    jsonb_build_object(
      'receipt_number', v_receipt,
      'member_id', _member_id,
      'external_contributor_id', _external_contributor_id,
      'total_amount_fcfa', _total_amount_fcfa,
      'payment_date', _payment_date,
      'payment_method', _payment_method,
      'allocations', _allocations,
      'recorded_after_closing', v_any_post_closing
    ),
    NULLIF(trim(COALESCE(_observation, '')), '')
  );

  RETURN jsonb_build_object(
    'id', v_payment_id,
    'receipt_number', v_receipt,
    'recorded_after_closing', v_any_post_closing,
    'duplicate', false
  );
END;
$$;

-- ------------------------------------------------------------------------------
-- 12. RPC : ANNULATION COMPTABLE TRACÉE / CORRECTION D'UN VERSEMENT
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.void_finance_dues_payment(
  _payment_id uuid,
  _reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_row record;
BEGIN
  IF v_actor IS NULL OR NOT public.is_finance_admin(v_actor) THEN
    RAISE EXCEPTION 'Accès refusé : seul un administrateur peut annuler un versement.' USING ERRCODE = '42501';
  END IF;
  IF _reason IS NULL OR char_length(trim(_reason)) < 10 THEN
    RAISE EXCEPTION 'Un motif détaillé (au moins 10 caractères) est obligatoire.';
  END IF;

  SELECT * INTO v_row FROM public.finance_dues_payments WHERE id = _payment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Versement introuvable.'; END IF;
  IF v_row.status = 'voided' THEN RAISE EXCEPTION 'Ce versement est déjà annulé.'; END IF;

  UPDATE public.finance_dues_payments
  SET status = 'voided', voided_by = v_actor, voided_at = now(), void_reason = trim(_reason)
  WHERE id = _payment_id;

  UPDATE public.finance_dues_allocations
  SET status = 'voided'
  WHERE payment_id = _payment_id;

  PERFORM public._write_finance_audit(
    v_actor, 'finance_dues_payment_voided', 'finance_dues_payments', _payment_id::text,
    to_jsonb(v_row),
    jsonb_build_object('status', 'voided', 'void_reason', trim(_reason)),
    trim(_reason)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.correct_finance_dues_payment(
  _payment_id uuid,
  _payment_date date,
  _payment_method text,
  _transaction_reference text,
  _observation text,
  _reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_old record;
  v_deadline_day integer;
BEGIN
  IF v_actor IS NULL OR NOT public.is_finance_admin(v_actor) THEN
    RAISE EXCEPTION 'Accès refusé : seul un administrateur peut corriger un versement.' USING ERRCODE = '42501';
  END IF;
  IF _reason IS NULL OR char_length(trim(_reason)) < 10 THEN
    RAISE EXCEPTION 'Un motif détaillé (au moins 10 caractères) est obligatoire.';
  END IF;
  IF _payment_method NOT IN ('airtel_money', 'moov_money', 'cash', 'other', 'mobile_money') THEN
    RAISE EXCEPTION 'Mode de paiement invalide.';
  END IF;

  SELECT * INTO v_old FROM public.finance_dues_payments WHERE id = _payment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Versement introuvable.'; END IF;
  IF v_old.status = 'voided' THEN RAISE EXCEPTION 'Impossible de modifier un versement annulé.'; END IF;

  SELECT COALESCE(payment_deadline_day, 10) INTO v_deadline_day FROM public.finance_settings WHERE id = 1;

  UPDATE public.finance_dues_payments
  SET payment_date = _payment_date,
      payment_method = _payment_method,
      transaction_reference = NULLIF(trim(COALESCE(_transaction_reference, '')), ''),
      observation = NULLIF(trim(COALESCE(_observation, '')), '')
  WHERE id = _payment_id;

  UPDATE public.finance_dues_allocations
  SET is_late = (_payment_date > make_date(period_year, period_month, COALESCE(v_deadline_day, 10)))
  WHERE payment_id = _payment_id;

  PERFORM public._write_finance_audit(
    v_actor, 'finance_dues_payment_corrected', 'finance_dues_payments', _payment_id::text,
    to_jsonb(v_old),
    jsonb_build_object(
      'payment_date', _payment_date,
      'payment_method', _payment_method,
      'transaction_reference', _transaction_reference,
      'observation', _observation
    ),
    trim(_reason)
  );
END;
$$;

-- ------------------------------------------------------------------------------
-- 13. RPC : CLÔTURE MENSUELLE & RÉOUVERTURE AUDITÉE
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.close_finance_month(
  _period_year integer,
  _period_month integer,
  _notes text,
  _snapshot_json jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_existing record;
  v_has_existing boolean := false;
  v_id uuid;
  v_members_total integer;
  v_paid_count integer := 0;
  v_partial_count integer := 0;
  v_unpaid_count integer := 0;
  v_dues_amount integer;
  v_expected integer;
  v_collected integer;
  v_remaining integer;
  v_today_gabon date := (now() AT TIME ZONE 'Africa/Libreville')::date;
  v_deadline_day integer;
BEGIN
  IF v_actor IS NULL OR NOT public.is_finance_admin(v_actor) THEN
    RAISE EXCEPTION 'Accès refusé : seul un administrateur peut clôturer une période.' USING ERRCODE = '42501';
  END IF;
  IF _period_year < 2020 OR _period_year > 2100 OR _period_month < 1 OR _period_month > 12 THEN
    RAISE EXCEPTION 'Période invalide.';
  END IF;

  SELECT monthly_dues_fcfa, payment_deadline_day INTO v_dues_amount, v_deadline_day
  FROM public.finance_settings WHERE id = 1;
  v_dues_amount := COALESCE(v_dues_amount, 2000);
  v_deadline_day := COALESCE(v_deadline_day, 10);

  IF v_today_gabon <= make_date(_period_year, _period_month, v_deadline_day) THEN
    RAISE EXCEPTION 'La clôture mensuelle est autorisée uniquement après le % du mois concerné.', v_deadline_day;
  END IF;

  -- Verrou transactionnel par période pour empêcher deux clôtures simultanées
  PERFORM pg_advisory_xact_lock(
    hashtextextended('finance_closing:' || _period_year::text || ':' || _period_month::text, 0)
  );

  SELECT * INTO v_existing
  FROM public.finance_monthly_closings
  WHERE period_year = _period_year AND period_month = _period_month
  FOR UPDATE;

  -- Sauvegarder immédiatement FOUND avant les SELECT agrégés suivants
  v_has_existing := FOUND;

  IF v_has_existing AND v_existing.status = 'closed' THEN
    RAISE EXCEPTION 'Cette période est déjà clôturée.';
  END IF;

  WITH active_payers AS (
    SELECT p.id AS member_id, NULL::uuid AS external_contributor_id
    FROM public.profiles p
    WHERE p.account_status <> 'archived'
    UNION ALL
    SELECT NULL::uuid AS member_id, e.id AS external_contributor_id
    FROM public.finance_external_contributors e
    WHERE e.is_active = true
  ),
  member_totals AS (
    SELECT
      ap.member_id,
      ap.external_contributor_id,
      COALESCE(SUM(a.amount_fcfa), 0)::integer AS paid
    FROM active_payers ap
    LEFT JOIN public.finance_dues_allocations a
      ON (
        (ap.member_id IS NOT NULL AND a.member_id = ap.member_id)
        OR (ap.external_contributor_id IS NOT NULL AND a.external_contributor_id = ap.external_contributor_id)
      )
      AND a.period_year = _period_year
      AND a.period_month = _period_month
      AND a.status = 'recorded'
      AND EXISTS (
        SELECT 1 FROM public.finance_dues_payments p
        WHERE p.id = a.payment_id
          AND p.status = 'recorded'
          AND p.reconciliation_status = 'verified'
      )
    GROUP BY ap.member_id, ap.external_contributor_id
  )
  SELECT
    COUNT(*)::integer,
    COUNT(*) FILTER (WHERE paid >= v_dues_amount)::integer,
    COUNT(*) FILTER (WHERE paid > 0 AND paid < v_dues_amount)::integer,
    COUNT(*) FILTER (WHERE paid = 0)::integer,
    COALESCE(SUM(paid), 0)::integer
  INTO v_members_total, v_paid_count, v_partial_count, v_unpaid_count, v_collected
  FROM member_totals;

  v_expected := v_members_total * v_dues_amount;
  v_remaining := GREATEST(0, v_expected - v_collected);

  IF v_has_existing THEN
    UPDATE public.finance_monthly_closings
    SET status = 'closed',
        closed_by = v_actor,
        closed_at = now(),
        notes = NULLIF(trim(COALESCE(_notes, '')), ''),
        snapshot_json = COALESCE(_snapshot_json, snapshot_json)
    WHERE id = v_existing.id
    RETURNING id INTO v_id;

    PERFORM public._write_finance_audit(
      v_actor, 'finance_month_reclosed', 'finance_monthly_closings', v_id::text,
      to_jsonb(v_existing),
      jsonb_build_object('status', 'closed', 'notes', _notes),
      NULLIF(trim(COALESCE(_notes, '')), '')
    );
  ELSE
    INSERT INTO public.finance_monthly_closings (
      period_year, period_month, status, closed_by, closed_at,
      initial_members_total, initial_paid_count, initial_unpaid_count, initial_partial_count,
      initial_expected_fcfa, initial_collected_fcfa, initial_remaining_fcfa,
      snapshot_json, notes
    )
    VALUES (
      _period_year, _period_month, 'closed', v_actor, now(),
      v_members_total, v_paid_count, v_unpaid_count, v_partial_count,
      v_expected, v_collected, v_remaining,
      COALESCE(_snapshot_json, '{}'::jsonb),
      NULLIF(trim(COALESCE(_notes, '')), '')
    )
    RETURNING id INTO v_id;

    PERFORM public._write_finance_audit(
      v_actor, 'finance_month_closed', 'finance_monthly_closings', v_id::text,
      NULL,
      jsonb_build_object(
        'period_year', _period_year, 'period_month', _period_month,
        'initial_expected_fcfa', v_expected,
        'initial_collected_fcfa', v_collected,
        'initial_remaining_fcfa', v_remaining
      ),
      NULLIF(trim(COALESCE(_notes, '')), '')
    );
  END IF;

  RETURN jsonb_build_object('id', v_id, 'status', 'closed');
END;
$$;

CREATE OR REPLACE FUNCTION public.reopen_finance_month(
  _closing_id uuid,
  _reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_old record;
BEGIN
  IF v_actor IS NULL OR NOT public.is_finance_admin(v_actor) THEN
    RAISE EXCEPTION 'Accès refusé : seul un administrateur peut rouvrir une clôture.' USING ERRCODE = '42501';
  END IF;
  IF _reason IS NULL OR char_length(trim(_reason)) < 10 THEN
    RAISE EXCEPTION 'Un motif détaillé (au moins 10 caractères) est obligatoire.';
  END IF;

  SELECT * INTO v_old FROM public.finance_monthly_closings WHERE id = _closing_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Clôture introuvable.'; END IF;

  UPDATE public.finance_monthly_closings
  SET status = 'reopened', reopened_by = v_actor, reopened_at = now(), reopen_reason = trim(_reason)
  WHERE id = _closing_id;

  PERFORM public._write_finance_audit(
    v_actor, 'finance_month_reopened', 'finance_monthly_closings', _closing_id::text,
    to_jsonb(v_old),
    jsonb_build_object('status', 'reopened', 'reopen_reason', trim(_reason)),
    trim(_reason)
  );
END;
$$;

-- ------------------------------------------------------------------------------
-- 14. RPC : DÉPENSES & ÉVÉNEMENTS (AVEC TRAÇABILITÉ ET ANNULATION NON DESTRUCTIVE)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.record_finance_expense(
  _idempotency_key text,
  _title text,
  _category text,
  _amount_fcfa integer,
  _expense_date date,
  _beneficiary text,
  _description text,
  _receipt_path text,
  _finance_event_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_existing record;
  v_ref text;
  v_id uuid;
BEGIN
  IF v_actor IS NULL OR NOT public.is_finance_admin(v_actor) THEN
    RAISE EXCEPTION 'Accès refusé : seul un administrateur peut enregistrer une dépense.' USING ERRCODE = '42501';
  END IF;
  IF _amount_fcfa IS NULL OR _amount_fcfa <= 0 THEN
    RAISE EXCEPTION 'Le montant de la dépense doit être strictement positif.';
  END IF;

  SELECT * INTO v_existing FROM public.finance_expenses WHERE idempotency_key = trim(_idempotency_key);
  IF FOUND THEN
    RETURN jsonb_build_object('id', v_existing.id, 'reference_number', v_existing.reference_number, 'duplicate', true);
  END IF;

  v_ref := 'DEP-' || to_char(_expense_date, 'YYYY') || '-' ||
           lpad(nextval('public.finance_expense_ref_seq')::text, 5, '0');

  INSERT INTO public.finance_expenses (
    reference_number, idempotency_key, title, category, amount_fcfa,
    expense_date, beneficiary, description, receipt_path, finance_event_id,
    status, recorded_by
  )
  VALUES (
    v_ref, trim(_idempotency_key), trim(_title), _category, _amount_fcfa,
    _expense_date, NULLIF(trim(COALESCE(_beneficiary, '')), ''),
    trim(COALESCE(_description, '')), NULLIF(trim(COALESCE(_receipt_path, '')), ''),
    _finance_event_id, 'recorded', v_actor
  )
  RETURNING id INTO v_id;

  PERFORM public._write_finance_audit(
    v_actor, 'finance_expense_recorded', 'finance_expenses', v_id::text,
    NULL,
    jsonb_build_object('reference_number', v_ref, 'title', _title, 'category', _category, 'amount_fcfa', _amount_fcfa, 'expense_date', _expense_date, 'finance_event_id', _finance_event_id),
    NULLIF(trim(COALESCE(_description, '')), '')
  );

  RETURN jsonb_build_object('id', v_id, 'reference_number', v_ref, 'duplicate', false);
END;
$$;

CREATE OR REPLACE FUNCTION public.void_finance_expense(
  _expense_id uuid,
  _reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_old record;
BEGIN
  IF v_actor IS NULL OR NOT public.is_finance_admin(v_actor) THEN
    RAISE EXCEPTION 'Accès refusé : seul un administrateur peut annuler une dépense.' USING ERRCODE = '42501';
  END IF;
  IF _reason IS NULL OR char_length(trim(_reason)) < 10 THEN
    RAISE EXCEPTION 'Un motif détaillé (au moins 10 caractères) est obligatoire.';
  END IF;

  SELECT * INTO v_old FROM public.finance_expenses WHERE id = _expense_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dépense introuvable.'; END IF;
  IF v_old.status = 'voided' THEN RAISE EXCEPTION 'Cette dépense est déjà annulée.'; END IF;

  UPDATE public.finance_expenses
  SET status = 'voided', voided_by = v_actor, voided_at = now(), void_reason = trim(_reason)
  WHERE id = _expense_id;

  PERFORM public._write_finance_audit(
    v_actor, 'finance_expense_voided', 'finance_expenses', _expense_id::text,
    to_jsonb(v_old),
    jsonb_build_object('status', 'voided', 'void_reason', trim(_reason)),
    trim(_reason)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.record_finance_event_contribution(
  _idempotency_key text,
  _finance_event_id uuid,
  _member_id uuid,
  _contributor_name text,
  _amount_fcfa integer,
  _contribution_date date,
  _payment_method text,
  _recipient_number text,
  _transaction_reference text,
  _proof_path text,
  _observation text,
  _mark_verified boolean DEFAULT false,
  _external_contributor_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_existing record;
  v_ref text;
  v_id uuid;
BEGIN
  IF v_actor IS NULL OR NOT public.is_finance_admin(v_actor) THEN
    RAISE EXCEPTION 'Accès refusé : seul un administrateur peut enregistrer une contribution.' USING ERRCODE = '42501';
  END IF;
  IF _amount_fcfa IS NULL OR _amount_fcfa <= 0 THEN
    RAISE EXCEPTION 'Le montant doit être strictement positif.';
  END IF;
  IF _payment_method NOT IN ('airtel_money', 'moov_money', 'cash', 'other', 'mobile_money') THEN
    RAISE EXCEPTION 'Mode de paiement invalide.';
  END IF;
  IF _member_id IS NOT NULL AND _external_contributor_id IS NOT NULL THEN
    RAISE EXCEPTION 'Une contribution ne peut être liée simultanément à un membre inscrit et à un contributeur externe.';
  END IF;
  IF _external_contributor_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.finance_external_contributors WHERE id = _external_contributor_id
  ) THEN
    RAISE EXCEPTION 'Contributeur externe introuvable.';
  END IF;

  SELECT * INTO v_existing FROM public.finance_event_contributions WHERE idempotency_key = trim(_idempotency_key);
  IF FOUND THEN
    RETURN jsonb_build_object('id', v_existing.id, 'reference_number', v_existing.reference_number, 'duplicate', true);
  END IF;

  v_ref := 'EVT-' || to_char(_contribution_date, 'YYYY') || '-' ||
           lpad(nextval('public.finance_event_contrib_seq')::text, 5, '0');

  INSERT INTO public.finance_event_contributions (
    reference_number, idempotency_key, finance_event_id, member_id, external_contributor_id,
    contributor_name, amount_fcfa, contribution_date, payment_method,
    recipient_number, transaction_reference, proof_path, observation,
    reconciliation_status, verified_by, verified_at, status, recorded_by
  )
  VALUES (
    v_ref, trim(_idempotency_key), _finance_event_id, _member_id, _external_contributor_id,
    trim(_contributor_name), _amount_fcfa, _contribution_date, _payment_method,
    NULLIF(trim(COALESCE(_recipient_number, '')), ''),
    NULLIF(trim(COALESCE(_transaction_reference, '')), ''),
    NULLIF(trim(COALESCE(_proof_path, '')), ''),
    NULLIF(trim(COALESCE(_observation, '')), ''),
    CASE WHEN COALESCE(_mark_verified, false) THEN 'verified' ELSE 'pending_verification' END,
    CASE WHEN COALESCE(_mark_verified, false) THEN v_actor ELSE NULL END,
    CASE WHEN COALESCE(_mark_verified, false) THEN now() ELSE NULL END,
    'recorded', v_actor
  )
  RETURNING id INTO v_id;

  PERFORM public._write_finance_audit(
    v_actor, 'finance_event_contribution_recorded', 'finance_event_contributions', v_id::text,
    NULL,
    jsonb_build_object(
      'reference_number', v_ref,
      'finance_event_id', _finance_event_id,
      'member_id', _member_id,
      'external_contributor_id', _external_contributor_id,
      'contributor_name', _contributor_name,
      'amount_fcfa', _amount_fcfa,
      'payment_method', _payment_method,
      'recipient_number', _recipient_number,
      'reconciliation_status', CASE WHEN COALESCE(_mark_verified, false) THEN 'verified' ELSE 'pending_verification' END
    ),
    NULLIF(trim(COALESCE(_observation, '')), '')
  );

  RETURN jsonb_build_object('id', v_id, 'reference_number', v_ref, 'duplicate', false);
END;
$$;

-- RPC de rapprochement manuel et validation explicite (cotisations)
CREATE OR REPLACE FUNCTION public.verify_finance_dues_payment(
  _payment_id uuid,
  _decision text,
  _note text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_old record;
BEGIN
  IF v_actor IS NULL OR NOT public.is_finance_admin(v_actor) THEN
    RAISE EXCEPTION 'Accès refusé : seul un administrateur peut valider une opération.' USING ERRCODE = '42501';
  END IF;
  IF _decision NOT IN ('verified', 'rejected') THEN
    RAISE EXCEPTION 'Décision de rapprochement invalide.';
  END IF;
  IF _decision = 'rejected' AND (_note IS NULL OR char_length(trim(_note)) < 10) THEN
    RAISE EXCEPTION 'Un motif détaillé (au moins 10 caractères) est obligatoire pour rejeter une opération.';
  END IF;

  SELECT * INTO v_old FROM public.finance_dues_payments WHERE id = _payment_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Versement introuvable.'; END IF;
  IF v_old.status = 'voided' THEN RAISE EXCEPTION 'Impossible de valider un versement annulé.'; END IF;

  UPDATE public.finance_dues_payments
  SET reconciliation_status = _decision,
      verified_by = v_actor,
      verified_at = now(),
      reconciliation_note = NULLIF(trim(COALESCE(_note, '')), '')
  WHERE id = _payment_id;

  PERFORM public._write_finance_audit(
    v_actor,
    CASE WHEN _decision = 'verified' THEN 'finance_dues_payment_verified' ELSE 'finance_dues_payment_rejected' END,
    'finance_dues_payments', _payment_id::text,
    to_jsonb(v_old),
    jsonb_build_object('reconciliation_status', _decision, 'reconciliation_note', _note),
    NULLIF(trim(COALESCE(_note, '')), '')
  );
END;
$$;

-- RPC de rapprochement manuel et validation explicite (contributions d'événements)
CREATE OR REPLACE FUNCTION public.verify_finance_event_contribution(
  _contribution_id uuid,
  _decision text,
  _note text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_old record;
BEGIN
  IF v_actor IS NULL OR NOT public.is_finance_admin(v_actor) THEN
    RAISE EXCEPTION 'Accès refusé : seul un administrateur peut valider une contribution.' USING ERRCODE = '42501';
  END IF;
  IF _decision NOT IN ('verified', 'rejected') THEN
    RAISE EXCEPTION 'Décision de rapprochement invalide.';
  END IF;
  IF _decision = 'rejected' AND (_note IS NULL OR char_length(trim(_note)) < 10) THEN
    RAISE EXCEPTION 'Un motif détaillé (au moins 10 caractères) est obligatoire pour rejeter une contribution.';
  END IF;

  SELECT * INTO v_old FROM public.finance_event_contributions WHERE id = _contribution_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Contribution introuvable.'; END IF;
  IF v_old.status = 'voided' THEN RAISE EXCEPTION 'Impossible de valider une contribution annulée.'; END IF;

  UPDATE public.finance_event_contributions
  SET reconciliation_status = _decision,
      verified_by = v_actor,
      verified_at = now(),
      reconciliation_note = NULLIF(trim(COALESCE(_note, '')), '')
  WHERE id = _contribution_id;

  PERFORM public._write_finance_audit(
    v_actor,
    CASE WHEN _decision = 'verified' THEN 'finance_event_contrib_verified' ELSE 'finance_event_contrib_rejected' END,
    'finance_event_contributions', _contribution_id::text,
    to_jsonb(v_old),
    jsonb_build_object('reconciliation_status', _decision, 'reconciliation_note', _note),
    NULLIF(trim(COALESCE(_note, '')), '')
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.correct_finance_expense(
  _expense_id uuid,
  _title text,
  _category text,
  _expense_date date,
  _beneficiary text,
  _description text,
  _reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_old record;
BEGIN
  IF v_actor IS NULL OR NOT public.is_finance_admin(v_actor) THEN
    RAISE EXCEPTION 'Accès refusé : seul un administrateur peut modifier une dépense.' USING ERRCODE = '42501';
  END IF;
  IF _reason IS NULL OR char_length(trim(_reason)) < 10 THEN
    RAISE EXCEPTION 'Un motif détaillé (au moins 10 caractères) est obligatoire.';
  END IF;

  SELECT * INTO v_old FROM public.finance_expenses WHERE id = _expense_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Dépense introuvable.'; END IF;
  IF v_old.status = 'voided' THEN RAISE EXCEPTION 'Impossible de modifier une dépense annulée.'; END IF;

  UPDATE public.finance_expenses
  SET title = trim(_title),
      category = _category,
      expense_date = _expense_date,
      beneficiary = NULLIF(trim(COALESCE(_beneficiary, '')), ''),
      description = trim(COALESCE(_description, ''))
  WHERE id = _expense_id;

  PERFORM public._write_finance_audit(
    v_actor, 'finance_expense_corrected', 'finance_expenses', _expense_id::text,
    to_jsonb(v_old),
    jsonb_build_object('title', trim(_title), 'category', _category, 'expense_date', _expense_date, 'beneficiary', _beneficiary, 'description', _description),
    trim(_reason)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.void_finance_event_contribution(
  _contribution_id uuid,
  _reason text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_old record;
BEGIN
  IF v_actor IS NULL OR NOT public.is_finance_admin(v_actor) THEN
    RAISE EXCEPTION 'Accès refusé : seul un administrateur peut annuler une contribution.' USING ERRCODE = '42501';
  END IF;
  IF _reason IS NULL OR char_length(trim(_reason)) < 10 THEN
    RAISE EXCEPTION 'Un motif détaillé (au moins 10 caractères) est obligatoire.';
  END IF;

  SELECT * INTO v_old FROM public.finance_event_contributions WHERE id = _contribution_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Contribution introuvable.'; END IF;
  IF v_old.status = 'voided' THEN RAISE EXCEPTION 'Cette contribution est déjà annulée.'; END IF;

  UPDATE public.finance_event_contributions
  SET status = 'voided', voided_by = v_actor, voided_at = now(), void_reason = trim(_reason)
  WHERE id = _contribution_id;

  PERFORM public._write_finance_audit(
    v_actor, 'finance_event_contribution_voided', 'finance_event_contributions', _contribution_id::text,
    to_jsonb(v_old),
    jsonb_build_object('status', 'voided', 'void_reason', trim(_reason)),
    trim(_reason)
  );
END;
$$;

-- Verrouiller les appels RPC aux seuls comptes authentifiés
REVOKE ALL ON FUNCTION public.create_finance_external_contributor(text, text, text, text, boolean) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_finance_external_contributor(uuid, text, text, text, text, boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_finance_dues_payment(text, uuid, integer, date, text, text, text, text, text, jsonb, boolean, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.verify_finance_dues_payment(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.void_finance_dues_payment(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.correct_finance_dues_payment(uuid, date, text, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.close_finance_month(integer, integer, text, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.reopen_finance_month(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_finance_expense(text, text, text, integer, date, text, text, text, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.correct_finance_expense(uuid, text, text, date, text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.void_finance_expense(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.record_finance_event_contribution(text, uuid, uuid, text, integer, date, text, text, text, text, text, boolean, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.verify_finance_event_contribution(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.void_finance_event_contribution(uuid, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_finance_external_contributor(text, text, text, text, boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_finance_external_contributor(uuid, text, text, text, text, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_finance_dues_payment(text, uuid, integer, date, text, text, text, text, text, jsonb, boolean, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.verify_finance_dues_payment(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.void_finance_dues_payment(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.correct_finance_dues_payment(uuid, date, text, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.close_finance_month(integer, integer, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.reopen_finance_month(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_finance_expense(text, text, text, integer, date, text, text, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.correct_finance_expense(uuid, text, text, date, text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.void_finance_expense(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.record_finance_event_contribution(text, uuid, uuid, text, integer, date, text, text, text, text, text, boolean, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.verify_finance_event_contribution(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.void_finance_event_contribution(uuid, text) TO authenticated;

-- ------------------------------------------------------------------------------
-- 15. ROW LEVEL SECURITY (RLS) STRICTE
--     - administrator         : lecture + gestion via RLS/RPC
--     - spiritual_responsible : LECTURE SEULE globale
--     - member                : LECTURE SEULE de SES propres cotisations (jamais les externes)
--     - patient / editor / anon : AUCUN ACCÈS
-- ------------------------------------------------------------------------------
ALTER TABLE public.finance_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_external_contributors ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_dues_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_dues_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_monthly_closings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_event_contributions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.finance_audit_logs ENABLE ROW LEVEL SECURITY;

-- finance_external_contributors (strictement admin et responsable spirituel en lecture ; écriture via RPC admin)
DROP POLICY IF EXISTS "finance_external_contributors_select" ON public.finance_external_contributors;
CREATE POLICY "finance_external_contributors_select"
  ON public.finance_external_contributors FOR SELECT TO authenticated
  USING (public.can_read_all_finances(auth.uid()));
REVOKE INSERT, UPDATE, DELETE ON public.finance_external_contributors FROM PUBLIC, anon, authenticated;

-- finance_settings (lecture pour admin, responsable et membres pour connaître le tarif de 2 000 FCFA)
DROP POLICY IF EXISTS "finance_settings_select_auth" ON public.finance_settings;
CREATE POLICY "finance_settings_select_auth"
  ON public.finance_settings FOR SELECT TO authenticated
  USING (
    public.can_read_all_finances(auth.uid())
    OR EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = auth.uid() AND ur.role = 'member')
  );
REVOKE INSERT, UPDATE, DELETE ON public.finance_settings FROM PUBLIC, anon, authenticated;

-- finance_dues_payments
DROP POLICY IF EXISTS "finance_dues_payments_select" ON public.finance_dues_payments;
CREATE POLICY "finance_dues_payments_select"
  ON public.finance_dues_payments FOR SELECT TO authenticated
  USING (
    public.can_read_all_finances(auth.uid())
    OR (member_id = auth.uid() AND EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = auth.uid() AND ur.role = 'member'))
  );
REVOKE INSERT, UPDATE, DELETE ON public.finance_dues_payments FROM PUBLIC, anon, authenticated;

-- finance_dues_allocations
DROP POLICY IF EXISTS "finance_dues_allocations_select" ON public.finance_dues_allocations;
CREATE POLICY "finance_dues_allocations_select"
  ON public.finance_dues_allocations FOR SELECT TO authenticated
  USING (
    public.can_read_all_finances(auth.uid())
    OR (member_id = auth.uid() AND EXISTS (SELECT 1 FROM public.user_roles ur WHERE ur.user_id = auth.uid() AND ur.role = 'member'))
  );
REVOKE INSERT, UPDATE, DELETE ON public.finance_dues_allocations FROM PUBLIC, anon, authenticated;

-- finance_monthly_closings
DROP POLICY IF EXISTS "finance_monthly_closings_select" ON public.finance_monthly_closings;
CREATE POLICY "finance_monthly_closings_select"
  ON public.finance_monthly_closings FOR SELECT TO authenticated
  USING (public.can_read_all_finances(auth.uid()));
REVOKE INSERT, UPDATE, DELETE ON public.finance_monthly_closings FROM PUBLIC, anon, authenticated;

-- finance_events (lecture admin & responsable spirituel ; création/mise à jour admin uniquement ;
-- aucune suppression physique côté client afin de préserver l'historique ; audit complet par trigger)
DROP POLICY IF EXISTS "finance_events_select" ON public.finance_events;
CREATE POLICY "finance_events_select"
  ON public.finance_events FOR SELECT TO authenticated
  USING (public.can_read_all_finances(auth.uid()));

DROP POLICY IF EXISTS "finance_events_manage_admin" ON public.finance_events;
DROP POLICY IF EXISTS "finance_events_insert_admin" ON public.finance_events;
CREATE POLICY "finance_events_insert_admin"
  ON public.finance_events FOR INSERT TO authenticated
  WITH CHECK (public.is_finance_admin(auth.uid()));

DROP POLICY IF EXISTS "finance_events_update_admin" ON public.finance_events;
CREATE POLICY "finance_events_update_admin"
  ON public.finance_events FOR UPDATE TO authenticated
  USING (public.is_finance_admin(auth.uid()))
  WITH CHECK (public.is_finance_admin(auth.uid()));

REVOKE DELETE ON public.finance_events FROM PUBLIC, anon, authenticated;

-- Trigger de journalisation fiable sur finance_events (INSERT / UPDATE / DELETE)
-- Sans doublon : aucune RPC ni appel frontend ne journalise déjà cette table, et
-- les UPDATE sans changement métier (hors updated_at) sont ignorés.
CREATE OR REPLACE FUNCTION public.trg_fn_audit_finance_events()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    v_actor := COALESCE(auth.uid(), NEW.created_by);
    PERFORM public._write_finance_audit(
      v_actor, 'finance_event_created', 'finance_events', NEW.id::text,
      NULL, to_jsonb(NEW), NULL
    );
    RETURN NEW;
  ELSIF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(OLD) - 'updated_at') IS NOT DISTINCT FROM (to_jsonb(NEW) - 'updated_at') THEN
      RETURN NEW;
    END IF;
    v_actor := COALESCE(auth.uid(), NEW.updated_by, NEW.created_by);
    PERFORM public._write_finance_audit(
      v_actor,
      CASE WHEN NEW.status = 'cancelled' AND OLD.status <> 'cancelled'
           THEN 'finance_event_cancelled'
           ELSE 'finance_event_updated'
      END,
      'finance_events', NEW.id::text,
      to_jsonb(OLD), to_jsonb(NEW), NULL
    );
    RETURN NEW;
  ELSIF TG_OP = 'DELETE' THEN
    v_actor := COALESCE(auth.uid(), OLD.updated_by, OLD.created_by);
    PERFORM public._write_finance_audit(
      v_actor, 'finance_event_deleted', 'finance_events', OLD.id::text,
      to_jsonb(OLD), NULL, 'Suppression SQL privilégiée journalisée'
    );
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.trg_fn_audit_finance_events() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_audit_finance_events ON public.finance_events;
CREATE TRIGGER trg_audit_finance_events
  AFTER INSERT OR UPDATE OR DELETE ON public.finance_events
  FOR EACH ROW EXECUTE FUNCTION public.trg_fn_audit_finance_events();

-- finance_event_contributions
DROP POLICY IF EXISTS "finance_event_contributions_select" ON public.finance_event_contributions;
CREATE POLICY "finance_event_contributions_select"
  ON public.finance_event_contributions FOR SELECT TO authenticated
  USING (public.can_read_all_finances(auth.uid()));
REVOKE INSERT, UPDATE, DELETE ON public.finance_event_contributions FROM PUBLIC, anon, authenticated;

-- finance_expenses
DROP POLICY IF EXISTS "finance_expenses_select" ON public.finance_expenses;
CREATE POLICY "finance_expenses_select"
  ON public.finance_expenses FOR SELECT TO authenticated
  USING (public.can_read_all_finances(auth.uid()));
REVOKE INSERT, UPDATE, DELETE ON public.finance_expenses FROM PUBLIC, anon, authenticated;

-- finance_audit_logs (immuable)
DROP POLICY IF EXISTS "finance_audit_logs_select" ON public.finance_audit_logs;
CREATE POLICY "finance_audit_logs_select"
  ON public.finance_audit_logs FOR SELECT TO authenticated
  USING (public.can_read_all_finances(auth.uid()));
REVOKE INSERT, UPDATE, DELETE ON public.finance_audit_logs FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------------------
-- 16. STORAGE PRIVÉ (JUSTIFICATIFS RETIRÉS DU FRONTEND)
--     • La fonctionnalité de capture / justificatif a été retirée du frontend :
--       le bucket privé 'finance-receipts' n'est plus référencé dans src/.
--     • Par conséquent, cette migration NE CRÉE PLUS ce bucket inutilement et
--       NE SUPPRIME AUCUN bucket ni fichier déjà existant sur un projet ancien.
--     • Si un usage de justificatifs était réintroduit ultérieurement, protéger
--       systématiquement la création par : IF to_regclass('storage.buckets') IS NOT NULL.
-- ------------------------------------------------------------------------------

COMMIT;
