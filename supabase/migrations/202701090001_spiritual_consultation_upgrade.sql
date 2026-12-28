-- ==============================================================================
-- MIGRATION 202701090001 : AMÉLIORATION DU MODULE DE CONSULTATION SPIRITUELLE
-- Plateforme : MUNE NDAHU MAHANG — Institution : C.I.T.R.A.B. (Ntoum, Gabon)
--
-- IMPORTANT : À EXÉCUTER MANUELLEMENT DANS SUPABASE → SQL EDITOR APRÈS SAUVEGARDE.
--             Prérequis : 202612280001, 202612290001 et 202612300001.
--
-- GARANTIES (100 % ADDITIF, IDEMPOTENT, NON DESTRUCTIF) :
--   • Transaction atomique unique (BEGIN; ... COMMIT;).
--   • Aucune table existante supprimée, aucune donnée de consultation effacée.
--   • Ne modifie PAS le module financier institutionnel.
--   • Retire 'awaiting_payment' et 'paid' du flux de consultation uniquement si
--     aucune ligne historique ne porte ces statuts (zéro perte de données).
--   • Isole strictement les observations privées du Nima dans une table dédiée
--     public.consultation_private_notes : NI le consultant NI administrator
--     n'y ont accès automatiquement.
--   • Ajoute les verrous transactionnels anti-chevauchement / anti-doublon
--     (pg_advisory_xact_lock) et le fuseau horaire Africa/Libreville.
--   • Toutes les fonctions RPC SECURITY DEFINER fixent search_path = public,
--     révoquent PUBLIC/anon et journalisent les actions importantes.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 0. VÉRIFICATION DES PRÉREQUIS
-- ------------------------------------------------------------------------------
DO $do$
BEGIN
  IF to_regclass('public.profiles') IS NULL THEN
    RAISE EXCEPTION 'Prérequis manquant : public.profiles absente.';
  END IF;
  IF to_regclass('public.user_roles') IS NULL THEN
    RAISE EXCEPTION 'Prérequis manquant : public.user_roles absente.';
  END IF;
  IF to_regclass('public.appointments') IS NULL THEN
    RAISE EXCEPTION 'Prérequis manquant : public.appointments absente. Exécutez d''abord 202612280001.';
  END IF;
  IF to_regclass('public.appointment_availability') IS NULL THEN
    RAISE EXCEPTION 'Prérequis manquant : public.appointment_availability absente. Exécutez d''abord 202612280001.';
  END IF;
  IF to_regclass('public.patient_accompaniment_requests') IS NULL THEN
    RAISE EXCEPTION 'Prérequis manquant : public.patient_accompaniment_requests absente. Exécutez d''abord 202612290001.';
  END IF;
  IF to_regclass('public.patient_request_history') IS NULL THEN
    RAISE EXCEPTION 'Prérequis manquant : public.patient_request_history absente. Exécutez d''abord 202612290001.';
  END IF;
  IF to_regprocedure('public.has_role(uuid,text)') IS NULL THEN
    RAISE EXCEPTION 'Prérequis manquant : public.has_role(uuid, text) absente.';
  END IF;
  IF to_regprocedure('public.touch_updated_at()') IS NULL THEN
    EXECUTE $fn$
      CREATE FUNCTION public.touch_updated_at()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $body$
      BEGIN
        NEW.updated_at := now();
        RETURN NEW;
      END;
      $body$;
    $fn$;
  END IF;
END;
$do$;

-- ------------------------------------------------------------------------------
-- 0b. HELPER INTERNE : VÉRIFICATION DIRECTION SPIRITUELLE (SANS administrator)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_nima_or_spiritual_staff(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $body$
  SELECT CASE
    WHEN _user_id IS NULL THEN false
    ELSE (
      public.has_role(_user_id, 'spiritual_responsible')
      OR public.has_role(_user_id, 'responsible')
    )
  END;
$body$;

REVOKE ALL ON FUNCTION public.is_nima_or_spiritual_staff(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_nima_or_spiritual_staff(uuid) TO authenticated;

-- ------------------------------------------------------------------------------
-- 0c. HELPER AUDIT INTERNE (TOLÈRES ABSENCE DE audit_logs)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._log_consultation_audit(
  _actor_id uuid,
  _target_user_id uuid,
  _action text,
  _resource_type text,
  _resource_id uuid,
  _details jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $body$
BEGIN
  IF to_regclass('public.audit_logs') IS NOT NULL THEN
    INSERT INTO public.audit_logs (
      actor_id, target_user_id, action, resource_type, resource_id, new_value, is_exceptional
    ) VALUES (
      _actor_id, _target_user_id, left(_action, 100), left(_resource_type, 80),
      _resource_id, COALESCE(_details, '{}'::jsonb), false
    );
  END IF;
EXCEPTION WHEN OTHERS THEN
  -- L'audit ne doit jamais bloquer une opération critique déjà validée si le schéma diffère
  NULL;
END;
$body$;

REVOKE ALL ON FUNCTION public._log_consultation_audit(uuid, uuid, text, text, uuid, jsonb) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------------------
-- 1. TABLE : public.consultation_categories (CATÉGORIES ADMINISTRABLES)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.consultation_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE
    CHECK (slug ~ '^[a-z0-9_]{3,64}$'),
  label text NOT NULL
    CHECK (length(trim(label)) >= 3 AND length(label) <= 120),
  description text
    CHECK (description IS NULL OR length(description) <= 600),
  default_duration_minutes integer NOT NULL DEFAULT 45
    CHECK (default_duration_minutes BETWEEN 15 AND 180),
  supports_video boolean NOT NULL DEFAULT true,
  supports_audio boolean NOT NULL DEFAULT true,
  supports_whatsapp boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true,
  display_order integer NOT NULL DEFAULT 100,
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS trg_consultation_categories_touch_updated_at ON public.consultation_categories;
CREATE TRIGGER trg_consultation_categories_touch_updated_at
  BEFORE UPDATE ON public.consultation_categories
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.consultation_categories ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.consultation_categories FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.consultation_categories FROM authenticated;
GRANT SELECT ON public.consultation_categories TO authenticated;

DROP POLICY IF EXISTS "consultation_categories_select" ON public.consultation_categories;
CREATE POLICY "consultation_categories_select"
  ON public.consultation_categories FOR SELECT TO authenticated
  USING (
    is_active = true
    OR public.is_nima_or_spiritual_staff(auth.uid())
    OR public.has_role(auth.uid(), 'administrator')
  );

-- Insertion idempotente des 6 catégories officielles
INSERT INTO public.consultation_categories (
  slug, label, description, default_duration_minutes, supports_video, supports_audio, supports_whatsapp, is_active, display_order
) VALUES
  (
    'consultation_spirituelle',
    'Consultation spirituelle',
    'Entretien d’écoute, de discernement et de guidance dans le respect des traditions du temple.',
    45, true, true, true, true, 10
  ),
  (
    'consultation_divinatoire',
    'Consultation divinatoire traditionnelle',
    'Consultation traditionnelle proposée uniquement lorsqu’elle est adaptée au format à distance.',
    60, true, false, true, true, 20
  ),
  (
    'orientation_spirituelle',
    'Orientation spirituelle',
    'Aide à la clarification de votre démarche personnelle et des étapes de votre parcours.',
    45, true, true, true, true, 30
  ),
  (
    'interpretation_reves',
    'Interprétation traditionnelle des rêves',
    'Lecture symbolique et traditionnelle de vos songes dans la discrétion.',
    30, true, true, true, true, 40
  ),
  (
    'accompagnement_personnel',
    'Accompagnement personnel',
    'Suivi régulier et écoute confidentielle adaptés à votre situation.',
    45, true, true, true, true, 50
  ),
  (
    'autre_demande',
    'Autre demande',
    'Demande particulière précisée librement dans votre description.',
    45, true, true, true, true, 60
  )
ON CONFLICT (slug) DO NOTHING;

-- ------------------------------------------------------------------------------
-- 2. EXTENSION ADDITIVE DE public.patient_accompaniment_requests
-- ------------------------------------------------------------------------------
ALTER TABLE public.patient_accompaniment_requests
  ADD COLUMN IF NOT EXISTS category_id uuid REFERENCES public.consultation_categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS category_label text,
  ADD COLUMN IF NOT EXISTS whatsapp_phone text,
  ADD COLUMN IF NOT EXISTS is_bwiti_initiated boolean,
  ADD COLUMN IF NOT EXISTS knows_traditional_branch text,
  ADD COLUMN IF NOT EXISTS traditional_branch text,
  ADD COLUMN IF NOT EXISTS consulted_nima_before boolean,
  ADD COLUMN IF NOT EXISTS request_description text,
  ADD COLUMN IF NOT EXISTS privacy_consent_at timestamptz,
  ADD COLUMN IF NOT EXISTS reschedule_reason text,
  ADD COLUMN IF NOT EXISTS cancellation_reason text,
  ADD COLUMN IF NOT EXISTS cancelled_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_par_category
  ON public.patient_accompaniment_requests (category_id)
  WHERE category_id IS NOT NULL;

DO $do$
DECLARE
  v_con record;
BEGIN
  -- Contraintes length & enum additives
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.patient_accompaniment_requests'::regclass
      AND conname = 'chk_par_knows_traditional_branch'
  ) THEN
    ALTER TABLE public.patient_accompaniment_requests
      ADD CONSTRAINT chk_par_knows_traditional_branch CHECK (
        knows_traditional_branch IS NULL OR knows_traditional_branch IN ('yes', 'no', 'unknown')
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.patient_accompaniment_requests'::regclass
      AND conname = 'chk_par_traditional_fields_len'
  ) THEN
    ALTER TABLE public.patient_accompaniment_requests
      ADD CONSTRAINT chk_par_traditional_fields_len CHECK (
        (traditional_branch IS NULL OR length(traditional_branch) <= 160)
        AND (whatsapp_phone IS NULL OR length(whatsapp_phone) <= 40)
        AND (category_label IS NULL OR length(category_label) <= 120)
        AND (request_description IS NULL OR length(request_description) <= 3000)
        AND (reschedule_reason IS NULL OR length(reschedule_reason) <= 1000)
        AND (cancellation_reason IS NULL OR length(cancellation_reason) <= 1000)
      );
  END IF;

  -- Élargir preferred_mode pour vidéo / audio / whatsapp / présentiel / à distance
  FOR v_con IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.patient_accompaniment_requests'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ~* '\mpreferred_mode\M'
  LOOP
    EXECUTE format('ALTER TABLE public.patient_accompaniment_requests DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;

  ALTER TABLE public.patient_accompaniment_requests
    ADD CONSTRAINT chk_par_preferred_mode_v2 CHECK (
      preferred_mode IN ('video', 'audio', 'whatsapp', 'remote', 'in_person', 'undecided')
    );

  -- Élargir status pour supporter les 12 statuts requis + statuts historiques préservés
  FOR v_con IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.patient_accompaniment_requests'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ~* '\mstatus\M'
      AND pg_get_constraintdef(c.oid) NOT LIKE '%knows_traditional_branch%'
  LOOP
    EXECUTE format('ALTER TABLE public.patient_accompaniment_requests DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;

  ALTER TABLE public.patient_accompaniment_requests
    ADD CONSTRAINT chk_par_status_v2 CHECK (
      status IN (
        'new_request',
        'awaiting_review',
        'admin_review',
        'awaiting_spiritual_decision',
        'additional_info_requested',
        'awaiting_consultant_reply',
        'accepted',
        'refused',
        'appointment_proposed',
        'appointment_confirmed',
        'rescheduled',
        'consultation_in_progress',
        'accompaniment_in_progress',
        'consultation_completed',
        'cancelled',
        'closed'
      )
    );
END;
$do$;

-- ------------------------------------------------------------------------------
-- 3. EXTENSION ADDITIVE DE public.appointments (MODES VIDEO/AUDIO/WHATSAPP + MOTIFS)
--    Retire 'awaiting_payment' et 'paid' uniquement si aucune ligne existante.
-- ------------------------------------------------------------------------------
ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS duration_minutes integer NOT NULL DEFAULT 45,
  ADD COLUMN IF NOT EXISTS whatsapp_phone text,
  ADD COLUMN IF NOT EXISTS category_id uuid REFERENCES public.consultation_categories(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS reschedule_requested_at timestamptz,
  ADD COLUMN IF NOT EXISTS reschedule_note text,
  ADD COLUMN IF NOT EXISTS cancelled_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS cancellation_reason text;

CREATE INDEX IF NOT EXISTS idx_appointments_responsible_date
  ON public.appointments (responsible_id, preferred_date)
  WHERE preferred_date IS NOT NULL;

DO $do$
DECLARE
  v_con record;
  v_has_legacy_payment boolean := false;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.appointments'::regclass
      AND conname = 'chk_appointments_duration_minutes'
  ) THEN
    ALTER TABLE public.appointments
      ADD CONSTRAINT chk_appointments_duration_minutes CHECK (duration_minutes BETWEEN 15 AND 180);
  END IF;

  -- Élargir consultation_mode
  FOR v_con IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.appointments'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ~* '\mconsultation_mode\M'
  LOOP
    EXECUTE format('ALTER TABLE public.appointments DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;

  ALTER TABLE public.appointments
    ADD CONSTRAINT chk_appointments_consultation_mode_v2 CHECK (
      consultation_mode IN ('video', 'audio', 'whatsapp', 'remote', 'in_person')
    );

  -- Retirer awaiting_payment / paid du CHECK uniquement si aucune ligne historique
  SELECT EXISTS (
    SELECT 1 FROM public.appointments WHERE status IN ('awaiting_payment', 'paid')
  ) INTO v_has_legacy_payment;

  IF NOT v_has_legacy_payment THEN
    FOR v_con IN
      SELECT c.conname
      FROM pg_constraint c
      WHERE c.conrelid = 'public.appointments'::regclass
        AND c.contype = 'c'
        AND c.conname = 'chk_appointments_status_workflow'
    LOOP
      EXECUTE format('ALTER TABLE public.appointments DROP CONSTRAINT IF EXISTS %I', v_con.conname);
    END LOOP;

    ALTER TABLE public.appointments
      ADD CONSTRAINT chk_appointments_status_workflow CHECK (
        status IN (
          'pending',
          'accepted',
          'postponed',
          'refused',
          'confirmed',
          'awaiting_consultation',
          'in_progress',
          'completed',
          'cancelled',
          'no_show'
        )
      ) NOT VALID;

    IF NOT EXISTS (
      SELECT 1 FROM public.appointments
      WHERE status NOT IN (
        'pending','accepted','postponed','refused','confirmed',
        'awaiting_consultation','in_progress','completed','cancelled','no_show'
      )
    ) THEN
      ALTER TABLE public.appointments VALIDATE CONSTRAINT chk_appointments_status_workflow;
    END IF;
  END IF;
END;
$do$;

-- ------------------------------------------------------------------------------
-- 4. TABLE CONFIDENTIELLE : public.consultation_private_notes
--    Observations privées du Nima.
--    RÈGLE ABSOLUE :
--      • Le consultant NE PEUT JAMAIS les lire ni les modifier.
--      • Un administrateur technique NE PEUT PAS les lire automatiquement.
--      • Seuls spiritual_responsible / responsible (ou l'accompagnant assigné
--        avec consentement explicite) y ont accès.
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.consultation_private_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.patient_accompaniment_requests(id) ON DELETE CASCADE,
  appointment_id uuid REFERENCES public.appointments(id) ON DELETE SET NULL,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  body text NOT NULL
    CHECK (length(trim(body)) >= 2 AND length(body) <= 3000),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cpn_request_created
  ON public.consultation_private_notes (request_id, created_at DESC);

ALTER TABLE public.consultation_private_notes ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.consultation_private_notes FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.consultation_private_notes FROM authenticated;
GRANT SELECT ON public.consultation_private_notes TO authenticated;

DROP POLICY IF EXISTS "cpn_select_spiritual_only" ON public.consultation_private_notes;
CREATE POLICY "cpn_select_spiritual_only"
  ON public.consultation_private_notes FOR SELECT TO authenticated
  USING (
    public.is_nima_or_spiritual_staff(auth.uid())
    OR EXISTS (
      SELECT 1
      FROM public.patient_accompaniment_requests r
      WHERE r.id = request_id
        AND r.assigned_companion_id = auth.uid()
        AND r.companion_consented_by_patient = true
    )
  );

-- Durcir patient_request_history : masquer visibility='staff_only' aux administrateurs
-- lorsque l'action provient de la direction spirituelle.
DROP POLICY IF EXISTS "prh_select_visible_only" ON public.patient_request_history;
CREATE POLICY "prh_select_visible_only"
  ON public.patient_request_history FOR SELECT TO authenticated
  USING (
    (
      visibility = 'all'
      AND EXISTS (
        SELECT 1
        FROM public.patient_accompaniment_requests r
        WHERE r.id = request_id
          AND r.patient_id = auth.uid()
          AND public.has_role(auth.uid(), 'patient')
      )
    )
    OR public.is_nima_or_spiritual_staff(auth.uid())
    OR (
      public.has_role(auth.uid(), 'administrator')
      AND (visibility = 'all' OR actor_space <> 'spiritual_direction')
    )
    OR EXISTS (
      SELECT 1
      FROM public.patient_accompaniment_requests r
      WHERE r.id = request_id
        AND r.assigned_companion_id = auth.uid()
        AND r.companion_consented_by_patient = true
    )
  );

-- ------------------------------------------------------------------------------
-- 5. TABLES DE DISPONIBILITÉS DU NIMA (Africa/Libreville)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.nima_availability_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  responsible_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  timezone text NOT NULL DEFAULT 'Africa/Libreville'
    CHECK (timezone = 'Africa/Libreville'),
  working_days integer[] NOT NULL DEFAULT ARRAY[1, 2, 3, 4, 5],
  day_start_time time NOT NULL DEFAULT '09:00',
  day_end_time time NOT NULL DEFAULT '17:00',
  default_duration_minutes integer NOT NULL DEFAULT 45
    CHECK (default_duration_minutes BETWEEN 15 AND 180),
  buffer_minutes integer NOT NULL DEFAULT 15
    CHECK (buffer_minutes BETWEEN 0 AND 120),
  max_consultations_per_day integer NOT NULL DEFAULT 6
    CHECK (max_consultations_per_day BETWEEN 1 AND 24),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (day_end_time > day_start_time)
);

DROP TRIGGER IF EXISTS trg_nima_availability_settings_touch ON public.nima_availability_settings;
CREATE TRIGGER trg_nima_availability_settings_touch
  BEFORE UPDATE ON public.nima_availability_settings
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.nima_availability_settings ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.nima_availability_settings FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.nima_availability_settings FROM authenticated;
GRANT SELECT ON public.nima_availability_settings TO authenticated;

DROP POLICY IF EXISTS "nima_avail_settings_select" ON public.nima_availability_settings;
CREATE POLICY "nima_avail_settings_select"
  ON public.nima_availability_settings FOR SELECT TO authenticated
  USING (true);

CREATE TABLE IF NOT EXISTS public.nima_blocked_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  responsible_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  reason text
    CHECK (reason IS NULL OR length(reason) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_at > start_at)
);

CREATE INDEX IF NOT EXISTS idx_nima_blocked_periods_window
  ON public.nima_blocked_periods (responsible_id, start_at, end_at);

ALTER TABLE public.nima_blocked_periods ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.nima_blocked_periods FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.nima_blocked_periods FROM authenticated;
GRANT SELECT ON public.nima_blocked_periods TO authenticated;

DROP POLICY IF EXISTS "nima_blocked_periods_select" ON public.nima_blocked_periods;
CREATE POLICY "nima_blocked_periods_select"
  ON public.nima_blocked_periods FOR SELECT TO authenticated
  USING (true);

-- ------------------------------------------------------------------------------
-- 6. MISE À JOUR COMPATIBLE DE appointment_reminders (MODES video/audio/whatsapp)
-- ------------------------------------------------------------------------------
DO $do$
DECLARE
  v_con record;
BEGIN
  IF to_regclass('public.appointment_reminders') IS NULL THEN
    RETURN;
  END IF;

  FOR v_con IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.appointment_reminders'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ~* '\mconsultation_mode\M'
  LOOP
    EXECUTE format('ALTER TABLE public.appointment_reminders DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;

  ALTER TABLE public.appointment_reminders
    ADD CONSTRAINT chk_appointment_reminders_mode_v2 CHECK (
      consultation_mode IN ('video', 'audio', 'whatsapp', 'remote', 'in_person')
    );
END;
$do$;

-- Élargir notification_type sur user_notifications si présente
DO $do$
DECLARE
  v_con record;
BEGIN
  IF to_regclass('public.user_notifications') IS NULL THEN
    RETURN;
  END IF;

  FOR v_con IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.user_notifications'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ~* '\mnotification_type\M'
  LOOP
    EXECUTE format('ALTER TABLE public.user_notifications DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;

  ALTER TABLE public.user_notifications
    ADD CONSTRAINT user_notifications_notification_type_check CHECK (
      notification_type IN (
        'comment_created','comment_reply','review_submitted','review_approved','review_rejected',
        'patient_request_submitted','patient_request_forwarded','patient_request_updated',
        'patient_info_requested','patient_reply_submitted',
        'appointment_proposed','appointment_confirmed','appointment_declined',
        'appointment_rescheduled','appointment_cancelled','appointment_reminder',
        'consultation_scheduled','consultation_updated','system'
      )
    ) NOT VALID;
END;
$do$;

-- ------------------------------------------------------------------------------
-- 7. HELPER ANTI-CHEVAUCHEMENT / PLAFOND QUOTIDIEN / PÉRIODES BLOQUÉES
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._assert_nima_slot_available(
  _responsible_id uuid,
  _start_at timestamptz,
  _duration_minutes integer DEFAULT 45,
  _exclude_appointment_id uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $body$
DECLARE
  v_dur integer := LEAST(GREATEST(COALESCE(_duration_minutes, 45), 15), 180);
  v_end_at timestamptz := _start_at + make_interval(mins => v_dur);
  v_day_key text;
  v_dow integer;
  v_local_start time;
  v_local_end time;
  v_settings public.nima_availability_settings;
  v_conflict_count integer := 0;
  v_blocked_count integer := 0;
  v_day_count integer := 0;
BEGIN
  IF _start_at IS NULL THEN
    RAISE EXCEPTION 'Veuillez sélectionner une date et une heure valides.';
  END IF;

  -- Verrou transactionnel déterministe par responsable et journée Africa/Libreville
  v_day_key := to_char(_start_at AT TIME ZONE 'Africa/Libreville', 'YYYY-MM-DD');
  PERFORM pg_advisory_xact_lock(hashtext('nima_slot:' || COALESCE(_responsible_id::text, 'global') || ':' || v_day_key));

  -- 1. Vérifier les périodes bloquées
  SELECT count(*) INTO v_blocked_count
  FROM public.nima_blocked_periods bp
  WHERE (_responsible_id IS NULL OR bp.responsible_id = _responsible_id)
    AND tstzrange(bp.start_at, bp.end_at, '[)') && tstzrange(_start_at, v_end_at, '[)');
  IF v_blocked_count > 0 THEN
    RAISE EXCEPTION 'Ce créneau tombe dans une période bloquée de l’agenda du Nima.';
  END IF;

  -- 2. Vérifier le chevauchement avec un autre rendez-vous actif
  SELECT count(*) INTO v_conflict_count
  FROM public.appointments a
  WHERE (_exclude_appointment_id IS NULL OR a.id <> _exclude_appointment_id)
    AND (_responsible_id IS NULL OR a.responsible_id = _responsible_id)
    AND a.preferred_date IS NOT NULL
    AND a.status NOT IN ('cancelled', 'refused', 'no_show', 'completed')
    AND COALESCE(a.consultation_status, a.status) NOT IN ('cancelled', 'no_show', 'completed')
    AND tstzrange(
      a.preferred_date,
      a.preferred_date + make_interval(mins => LEAST(GREATEST(COALESCE(a.duration_minutes, 45), 15), 180)),
      '[)'
    ) && tstzrange(_start_at, v_end_at, '[)');
  IF v_conflict_count > 0 THEN
    RAISE EXCEPTION 'Un rendez-vous existe déjà sur cette plage horaire (heure de Libreville).';
  END IF;

  -- 3. Vérifier les règles de disponibilité configurées si présentes
  SELECT * INTO v_settings
  FROM public.nima_availability_settings
  WHERE responsible_id = _responsible_id;

  IF FOUND THEN
    v_dow := EXTRACT(ISODOW FROM (_start_at AT TIME ZONE 'Africa/Libreville'))::integer;
    IF NOT (v_dow = ANY(v_settings.working_days)) THEN
      RAISE EXCEPTION 'Le jour sélectionné ne fait pas partie des jours de consultation configurés.';
    END IF;

    v_local_start := (_start_at AT TIME ZONE 'Africa/Libreville')::time;
    v_local_end := (v_end_at AT TIME ZONE 'Africa/Libreville')::time;
    IF v_local_start < v_settings.day_start_time OR v_local_end > v_settings.day_end_time THEN
      RAISE EXCEPTION 'Ce créneau est en dehors des horaires de consultation (% – % Africa/Libreville).',
        to_char(v_settings.day_start_time, 'HH24:MI'),
        to_char(v_settings.day_end_time, 'HH24:MI');
    END IF;

    SELECT count(*) INTO v_day_count
    FROM public.appointments a
    WHERE (_exclude_appointment_id IS NULL OR a.id <> _exclude_appointment_id)
      AND a.responsible_id = _responsible_id
      AND a.preferred_date IS NOT NULL
      AND to_char(a.preferred_date AT TIME ZONE 'Africa/Libreville', 'YYYY-MM-DD') = v_day_key
      AND a.status NOT IN ('cancelled', 'refused', 'no_show');
    IF v_day_count >= v_settings.max_consultations_per_day THEN
      RAISE EXCEPTION 'Le nombre maximal de consultations par jour (%) est atteint pour le %.',
        v_settings.max_consultations_per_day, v_day_key;
    END IF;
  END IF;
END;
$body$;

REVOKE ALL ON FUNCTION public._assert_nima_slot_available(uuid, timestamptz, integer, uuid) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------------------
-- 8. MISE À JOUR : sync_reminders_for_appointment (MODES video/audio/whatsapp)
-- ------------------------------------------------------------------------------
DO $do$
BEGIN
  IF to_regclass('public.appointment_reminders') IS NULL THEN
    RETURN;
  END IF;

  EXECUTE $fn$
    CREATE OR REPLACE FUNCTION public.sync_reminders_for_appointment(_appointment_id uuid)
    RETURNS integer
    LANGUAGE plpgsql
    SECURITY DEFINER
    SET search_path = public
    AS $body$
    DECLARE
      v_appt public.appointments;
      v_effective_status text;
      v_is_confirmed boolean;
      v_offsets integer[] := ARRAY[1440, 60, 15];
      v_offset integer;
      v_sched_for timestamptz;
      v_epoch text;
      v_type_label text;
      v_patient_url text;
      v_dir_url text;
      v_dedup text;
      v_inserted integer := 0;
      v_rc integer;
      v_mode text;
    BEGIN
      SELECT * INTO v_appt
      FROM public.appointments
      WHERE id = _appointment_id;
      IF NOT FOUND THEN
        RETURN 0;
      END IF;

      v_effective_status := COALESCE(v_appt.consultation_status, v_appt.status);
      v_is_confirmed := (
        v_appt.status = 'confirmed'
        AND v_effective_status NOT IN ('completed', 'cancelled', 'no_show', 'refused', 'postponed')
        AND v_appt.preferred_date IS NOT NULL
      );

      IF NOT v_is_confirmed OR v_appt.preferred_date <= now() THEN
        UPDATE public.appointment_reminders
        SET status = 'cancelled',
            channel_email_status = CASE WHEN channel_email_status = 'pending' THEN 'skipped' ELSE channel_email_status END,
            cancelled_at = COALESCE(cancelled_at, now()),
            cancel_reason = CASE
              WHEN v_effective_status IN ('completed', 'no_show', 'cancelled', 'refused', 'postponed') THEN v_effective_status
              WHEN v_appt.preferred_date IS NULL THEN 'date_removed'
              WHEN v_appt.preferred_date <= now() THEN 'past_appointment'
              ELSE 'status_' || v_appt.status
            END
        WHERE appointment_id = v_appt.id
          AND status = 'pending';
        RETURN 0;
      END IF;

      UPDATE public.appointment_reminders
      SET status = 'cancelled',
          channel_email_status = CASE WHEN channel_email_status = 'pending' THEN 'skipped' ELSE channel_email_status END,
          cancelled_at = now(),
          cancel_reason = 'rescheduled'
      WHERE appointment_id = v_appt.id
        AND status = 'pending'
        AND (
          appointment_scheduled_for <> v_appt.preferred_date
          OR consultation_mode <> v_appt.consultation_mode
        );

      v_mode := CASE
        WHEN v_appt.consultation_mode IN ('video', 'audio', 'whatsapp', 'remote', 'in_person')
          THEN v_appt.consultation_mode
        ELSE 'remote'
      END;

      v_type_label := CASE v_mode
        WHEN 'video' THEN 'Consultation spirituelle (visioconférence)'
        WHEN 'audio' THEN 'Consultation spirituelle (appel audio)'
        WHEN 'whatsapp' THEN 'Consultation spirituelle (WhatsApp)'
        WHEN 'remote' THEN 'Consultation spirituelle à distance'
        ELSE 'Consultation spirituelle en présentiel'
      END;

      v_patient_url := CASE
        WHEN v_mode IN ('video', 'audio', 'remote') THEN '/espace-patient?tab=consultations&appointment=' || v_appt.id::text
        ELSE '/espace-patient?tab=rdv'
      END;

      v_dir_url := CASE
        WHEN v_mode IN ('video', 'audio', 'remote') THEN '/espace-direction-spirituelle?tab=consultations&appointment=' || v_appt.id::text
        ELSE '/espace-direction-spirituelle?tab=agenda'
      END;

      v_epoch := extract(epoch FROM v_appt.preferred_date)::bigint::text;

      FOREACH v_offset IN ARRAY v_offsets LOOP
        v_sched_for := v_appt.preferred_date - make_interval(mins => v_offset);
        IF v_sched_for > (now() - interval '2 minutes') THEN
          v_dedup := 'appt:' || v_appt.id::text || ':role:patient:off:' || v_offset::text || ':at:' || v_epoch;
          INSERT INTO public.appointment_reminders (
            appointment_id, recipient_user_id, recipient_role,
            reminder_offset_minutes, appointment_scheduled_for, scheduled_for,
            consultation_mode, consultation_type_label, target_url, dedup_key
          ) VALUES (
            v_appt.id, v_appt.patient_id, 'patient',
            v_offset, v_appt.preferred_date, v_sched_for,
            v_mode, v_type_label, v_patient_url, v_dedup
          )
          ON CONFLICT (dedup_key) DO NOTHING;
          GET DIAGNOSTICS v_rc = ROW_COUNT;
          v_inserted := v_inserted + v_rc;

          IF v_appt.responsible_id IS NOT NULL THEN
            v_dedup := 'appt:' || v_appt.id::text || ':role:spiritual_responsible:off:' || v_offset::text || ':at:' || v_epoch;
            INSERT INTO public.appointment_reminders (
              appointment_id, recipient_user_id, recipient_role,
              reminder_offset_minutes, appointment_scheduled_for, scheduled_for,
              consultation_mode, consultation_type_label, target_url, dedup_key
            ) VALUES (
              v_appt.id, v_appt.responsible_id, 'spiritual_responsible',
              v_offset, v_appt.preferred_date, v_sched_for,
              v_mode, v_type_label, v_dir_url, v_dedup
            )
            ON CONFLICT (dedup_key) DO NOTHING;
            GET DIAGNOSTICS v_rc = ROW_COUNT;
            v_inserted := v_inserted + v_rc;
          END IF;
        END IF;
      END LOOP;

      RETURN v_inserted;
    END;
    $body$;
  $fn$;

  REVOKE ALL ON FUNCTION public.sync_reminders_for_appointment(uuid) FROM PUBLIC, anon, authenticated;
END;
$do$;

-- ------------------------------------------------------------------------------
-- 9. RPC : SOUMISSION ENRICHIE D'UNE DEMANDE DE CONSULTATION
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_consultation_request_v2(
  _contact_full_name text,
  _contact_phone text DEFAULT NULL,
  _contact_email text DEFAULT NULL,
  _contact_city text DEFAULT NULL,
  _contact_country text DEFAULT NULL,
  _preferred_mode text DEFAULT 'video',
  _category_id uuid DEFAULT NULL,
  _general_subject text DEFAULT '',
  _request_description text DEFAULT NULL,
  _is_bwiti_initiated boolean DEFAULT NULL,
  _knows_traditional_branch text DEFAULT 'unknown',
  _traditional_branch text DEFAULT NULL,
  _consulted_nima_before boolean DEFAULT NULL,
  _privacy_consent boolean DEFAULT false
)
RETURNS public.patient_accompaniment_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $body$
DECLARE
  v_uid uuid := auth.uid();
  v_ref text;
  v_cat record;
  v_req public.patient_accompaniment_requests;
  v_mode text;
  v_knows text;
  v_branch text := NULLIF(trim(COALESCE(_traditional_branch, '')), '');
  v_subject text := trim(COALESCE(_general_subject, ''));
  v_desc text := NULLIF(trim(COALESCE(_request_description, '')), '');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;
  IF NOT COALESCE(_privacy_consent, false) THEN
    RAISE EXCEPTION 'Vous devez accepter les règles de confidentialité pour envoyer votre demande.';
  END IF;
  IF length(trim(COALESCE(_contact_full_name, ''))) < 2 THEN
    RAISE EXCEPTION 'Veuillez indiquer votre nom et prénom.';
  END IF;
  IF length(v_subject) < 5 THEN
    RAISE EXCEPTION 'Veuillez préciser l’objet de votre consultation (5 caractères minimum).';
  END IF;

  v_mode := CASE
    WHEN _preferred_mode IN ('video', 'audio', 'whatsapp', 'remote', 'in_person', 'undecided')
      THEN _preferred_mode
    ELSE 'video'
  END;

  v_knows := CASE
    WHEN _knows_traditional_branch IN ('yes', 'no', 'unknown') THEN _knows_traditional_branch
    ELSE 'unknown'
  END;

  IF _category_id IS NOT NULL THEN
    SELECT id, label INTO v_cat
    FROM public.consultation_categories
    WHERE id = _category_id AND is_active = true;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Catégorie de consultation invalide ou inactive.';
    END IF;
  END IF;

  -- Assurer que le compte dispose du rôle patient sans retirer ses autres rôles
  IF NOT public.has_role(v_uid, 'patient') THEN
    INSERT INTO public.user_roles (user_id, role, granted_by)
    VALUES (v_uid, 'patient', v_uid)
    ON CONFLICT DO NOTHING;
  END IF;

  v_ref := 'MNM-' || to_char(now() AT TIME ZONE 'Africa/Libreville', 'YYYY') || '-'
    || lpad(nextval('public.patient_request_ref_seq')::text, 4, '0');

  INSERT INTO public.patient_accompaniment_requests (
    reference_code, patient_id, contact_full_name, contact_phone, whatsapp_phone,
    contact_email, contact_city, contact_country, preferred_mode,
    category_id, category_label, general_subject, request_description,
    is_bwiti_initiated, knows_traditional_branch, traditional_branch,
    consulted_nima_before, privacy_consent_at, status
  ) VALUES (
    v_ref, v_uid, left(trim(_contact_full_name), 140),
    NULLIF(left(trim(COALESCE(_contact_phone, '')), 40), ''),
    NULLIF(left(trim(COALESCE(_contact_phone, '')), 40), ''),
    NULLIF(left(lower(trim(COALESCE(_contact_email, ''))), 180), ''),
    NULLIF(left(trim(COALESCE(_contact_city, '')), 100), ''),
    NULLIF(left(trim(COALESCE(_contact_country, '')), 100), ''),
    v_mode,
    v_cat.id, v_cat.label,
    left(v_subject, 1000),
    CASE WHEN v_desc IS NOT NULL THEN left(v_desc, 3000) ELSE NULL END,
    _is_bwiti_initiated, v_knows,
    CASE WHEN v_knows = 'yes' THEN left(v_branch, 160) ELSE NULL END,
    _consulted_nima_before,
    now(),
    'new_request'
  )
  RETURNING * INTO v_req;

  INSERT INTO public.patient_request_history (
    request_id, actor_id, actor_space, previous_status, new_status,
    action_type, visibility, public_message
  ) VALUES (
    v_req.id, v_uid, 'patient', NULL, 'new_request',
    'submitted', 'all', 'Nouvelle demande de consultation enregistrée (' || v_req.reference_code || ').'
  );

  -- Notification au Nima / direction spirituelle (sans contenu confidentiel)
  PERFORM public._insert_workflow_notification(
    NULL, 'spiritual_responsible', 'patient_request_submitted',
    'Nouvelle demande de consultation (' || v_req.reference_code || ')',
    'Une nouvelle demande est en attente d’examen dans votre espace Direction spirituelle.',
    '/espace-direction-spirituelle?tab=accompagnement', 'patient_request', v_req.id
  );

  -- Accusé de réception au consultant
  PERFORM public._insert_workflow_notification(
    v_uid, NULL, 'patient_request_updated',
    'Demande reçue (' || v_req.reference_code || ')',
    'Votre demande de consultation a bien été enregistrée. Elle sera examinée par le Nima.',
    '/espace-patient?tab=demandes', 'patient_request', v_req.id
  );

  PERFORM public._log_consultation_audit(
    v_uid, v_uid, 'consultation_request_submitted', 'patient_accompaniment_requests', v_req.id,
    jsonb_build_object('reference_code', v_req.reference_code, 'mode', v_req.preferred_mode)
  );

  RETURN v_req;
END;
$body$;

REVOKE ALL ON FUNCTION public.submit_consultation_request_v2(text, text, text, text, text, text, uuid, text, text, boolean, text, text, boolean, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_consultation_request_v2(text, text, text, text, text, text, uuid, text, text, boolean, text, text, boolean, boolean) TO authenticated;

-- ------------------------------------------------------------------------------
-- 10. RPC : DÉCISION DU NIMA (AVEC ANTI-CHEVAUCHEMENT, REPORT, ANNULATION, MODES)
--     Strictement réservé à spiritual_responsible / responsible (PAS administrator).
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.spiritual_decide_patient_request(
  _request_id uuid,
  _action text,
  _message text DEFAULT NULL,
  _proposed_date timestamptz DEFAULT NULL,
  _consultation_mode text DEFAULT 'video',
  _companion_id uuid DEFAULT NULL,
  _companion_consented boolean DEFAULT false
)
RETURNS public.patient_accompaniment_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $body$
DECLARE
  v_uid uuid := auth.uid();
  v_req public.patient_accompaniment_requests;
  v_prev text;
  v_new_status text;
  v_clean_msg text := NULLIF(trim(COALESCE(_message, '')), '');
  v_appt_id uuid;
  v_room_code text;
  v_room_token text;
  v_notif_title text;
  v_notif_body text;
  v_notif_type text := 'patient_request_updated';
  v_mode text := CASE
    WHEN _consultation_mode IN ('video', 'audio', 'whatsapp', 'remote', 'in_person') THEN _consultation_mode
    ELSE 'video'
  END;
  v_is_webrtc boolean := (v_mode IN ('video', 'audio', 'remote'));
  v_dur integer := 45;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;
  IF NOT public.is_nima_or_spiritual_staff(v_uid) THEN
    RAISE EXCEPTION 'Action réservée au Nima et à la direction spirituelle.';
  END IF;

  SELECT * INTO v_req FROM public.patient_accompaniment_requests WHERE id = _request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Demande introuvable.';
  END IF;
  v_prev := v_req.status;

  IF v_req.category_id IS NOT NULL THEN
    SELECT COALESCE(default_duration_minutes, 45) INTO v_dur
    FROM public.consultation_categories WHERE id = v_req.category_id;
  END IF;

  IF _action = 'mark_review' THEN
    v_new_status := 'awaiting_review';
    UPDATE public.patient_accompaniment_requests
    SET status = v_new_status,
        spiritual_decision_by = v_uid,
        spiritual_decision_at = now()
    WHERE id = _request_id RETURNING * INTO v_req;
    v_notif_title := 'Examen en cours (' || v_req.reference_code || ')';
    v_notif_body := 'Votre demande est actuellement en cours d’examen par le Nima.';

  ELSIF _action = 'accept' THEN
    v_new_status := 'accepted';
    UPDATE public.patient_accompaniment_requests
    SET status = v_new_status,
        spiritual_decision_by = v_uid,
        spiritual_decision_at = now(),
        spiritual_motif = COALESCE(v_clean_msg, spiritual_motif)
    WHERE id = _request_id RETURNING * INTO v_req;
    v_notif_title := 'Demande acceptée (' || v_req.reference_code || ')';
    v_notif_body := 'Le Nima a accepté votre demande. Une proposition de créneau pourra vous être transmise.';

  ELSIF _action = 'refuse' THEN
    IF v_clean_msg IS NULL THEN
      RAISE EXCEPTION 'Veuillez indiquer un motif respectueux pour le refus.';
    END IF;
    v_new_status := 'refused';
    UPDATE public.patient_accompaniment_requests
    SET status = v_new_status,
        spiritual_decision_by = v_uid,
        spiritual_decision_at = now(),
        spiritual_motif = v_clean_msg
    WHERE id = _request_id RETURNING * INTO v_req;
    v_notif_title := 'Décision concernant votre demande (' || v_req.reference_code || ')';
    v_notif_body := 'Une décision a été enregistrée pour votre demande. Consultez votre espace personnel.';

  ELSIF _action = 'request_info' THEN
    IF v_clean_msg IS NULL THEN
      RAISE EXCEPTION 'Veuillez préciser les informations complémentaires souhaitées.';
    END IF;
    v_new_status := 'additional_info_requested';
    UPDATE public.patient_accompaniment_requests
    SET status = v_new_status,
        info_request_origin = 'spiritual_direction',
        info_request_message = v_clean_msg,
        spiritual_decision_by = v_uid,
        spiritual_decision_at = now()
    WHERE id = _request_id RETURNING * INTO v_req;
    v_notif_type := 'patient_info_requested';
    v_notif_title := 'Informations demandées (' || v_req.reference_code || ')';
    v_notif_body := 'Des précisions sont demandées concernant votre demande de consultation.';

  ELSIF _action = 'propose_appointment' THEN
    IF _proposed_date IS NULL THEN
      RAISE EXCEPTION 'Veuillez indiquer la date et l’heure du rendez-vous proposé.';
    END IF;

    PERFORM public._assert_nima_slot_available(v_uid, _proposed_date, v_dur, NULL);

    v_new_status := 'appointment_proposed';
    v_room_code := CASE
      WHEN v_is_webrtc THEN 'MNM-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))
      ELSE NULL
    END;
    v_room_token := CASE
      WHEN v_is_webrtc THEN replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
      ELSE NULL
    END;

    INSERT INTO public.appointments (
      patient_id, responsible_id, consultation_mode, preferred_date, duration_minutes,
      whatsapp_phone, category_id, motif_summary, status, consultation_status, responsible_note,
      video_room_code, video_room_token, linked_request_id, proposed_by
    ) VALUES (
      v_req.patient_id, v_uid, v_mode, _proposed_date, v_dur,
      CASE WHEN v_mode = 'whatsapp' THEN v_req.whatsapp_phone ELSE NULL END,
      v_req.category_id,
      'Consultation liée à la demande ' || v_req.reference_code,
      'pending', 'awaiting_confirmation', v_clean_msg,
      v_room_code, v_room_token, v_req.id, v_uid
    )
    RETURNING id INTO v_appt_id;

    UPDATE public.patient_accompaniment_requests
    SET status = v_new_status,
        linked_appointment_id = v_appt_id,
        spiritual_decision_by = v_uid,
        spiritual_decision_at = now()
    WHERE id = _request_id RETURNING * INTO v_req;

    v_notif_type := 'appointment_proposed';
    v_notif_title := 'Rendez-vous proposé (' || v_req.reference_code || ')';
    v_notif_body := 'Un créneau de consultation vous est proposé. Confirmez ou demandez un autre horaire depuis votre espace.';

  ELSIF _action = 'reschedule' THEN
    IF _proposed_date IS NULL THEN
      RAISE EXCEPTION 'Veuillez indiquer la nouvelle date proposée.';
    END IF;
    PERFORM public._assert_nima_slot_available(v_uid, _proposed_date, v_dur, v_req.linked_appointment_id);

    IF v_req.linked_appointment_id IS NOT NULL THEN
      UPDATE public.appointments
      SET preferred_date = _proposed_date,
          consultation_mode = v_mode,
          status = 'postponed',
          consultation_status = 'awaiting_confirmation',
          responsible_note = COALESCE(v_clean_msg, responsible_note)
      WHERE id = v_req.linked_appointment_id;
    END IF;

    v_new_status := 'rescheduled';
    UPDATE public.patient_accompaniment_requests
    SET status = v_new_status,
        reschedule_reason = v_clean_msg,
        spiritual_decision_by = v_uid,
        spiritual_decision_at = now()
    WHERE id = _request_id RETURNING * INTO v_req;

    v_notif_type := 'appointment_rescheduled';
    v_notif_title := 'Rendez-vous reporté (' || v_req.reference_code || ')';
    v_notif_body := 'Un nouveau créneau vous a été proposé pour votre consultation.';

  ELSIF _action = 'cancel' THEN
    IF v_clean_msg IS NULL THEN
      RAISE EXCEPTION 'Veuillez indiquer le motif d’annulation.';
    END IF;
    IF v_req.linked_appointment_id IS NOT NULL THEN
      UPDATE public.appointments
      SET status = 'cancelled',
          consultation_status = 'cancelled',
          cancelled_by = v_uid,
          cancellation_reason = v_clean_msg,
          responsible_note = v_clean_msg
      WHERE id = v_req.linked_appointment_id;
    END IF;

    v_new_status := 'cancelled';
    UPDATE public.patient_accompaniment_requests
    SET status = v_new_status,
        cancelled_by = v_uid,
        cancelled_at = now(),
        cancellation_reason = v_clean_msg,
        spiritual_decision_by = v_uid,
        spiritual_decision_at = now()
    WHERE id = _request_id RETURNING * INTO v_req;

    v_notif_type := 'appointment_cancelled';
    v_notif_title := 'Consultation annulée (' || v_req.reference_code || ')';
    v_notif_body := 'Votre rendez-vous a été annulé. Consultez votre espace pour connaître le motif.';

  ELSIF _action = 'assign_companion' THEN
    IF _companion_id IS NULL THEN
      RAISE EXCEPTION 'Veuillez sélectionner un accompagnant.';
    END IF;
    v_new_status := v_req.status;
    UPDATE public.patient_accompaniment_requests
    SET assigned_companion_id = _companion_id,
        companion_consented_by_patient = COALESCE(_companion_consented, false),
        spiritual_decision_by = v_uid,
        spiritual_decision_at = now()
    WHERE id = _request_id RETURNING * INTO v_req;
    v_notif_title := 'Accompagnement mis à jour (' || v_req.reference_code || ')';
    v_notif_body := 'Un accompagnant a été désigné pour votre suivi.';

  ELSIF _action = 'start_accompaniment' THEN
    v_new_status := 'consultation_in_progress';
    UPDATE public.patient_accompaniment_requests
    SET status = v_new_status,
        spiritual_decision_by = v_uid,
        spiritual_decision_at = now(),
        spiritual_motif = COALESCE(v_clean_msg, spiritual_motif)
    WHERE id = _request_id RETURNING * INTO v_req;
    v_notif_title := 'Consultation en cours (' || v_req.reference_code || ')';
    v_notif_body := 'Votre consultation spirituelle a débuté.';

  ELSIF _action = 'complete' OR _action = 'close' THEN
    v_new_status := CASE WHEN _action = 'complete' THEN 'consultation_completed' ELSE 'closed' END;
    IF v_req.linked_appointment_id IS NOT NULL AND _action = 'complete' THEN
      UPDATE public.appointments
      SET status = 'completed',
          consultation_status = 'completed',
          consultation_ended_at = COALESCE(consultation_ended_at, now())
      WHERE id = v_req.linked_appointment_id;
    END IF;
    UPDATE public.patient_accompaniment_requests
    SET status = v_new_status,
        closed_at = COALESCE(closed_at, now()),
        spiritual_decision_by = v_uid,
        spiritual_decision_at = now(),
        spiritual_motif = COALESCE(v_clean_msg, spiritual_motif)
    WHERE id = _request_id RETURNING * INTO v_req;
    v_notif_title := 'Consultation terminée (' || v_req.reference_code || ')';
    v_notif_body := 'Votre demande a été marquée comme terminée. L’historique reste consultable dans votre espace.';

  ELSE
    RAISE EXCEPTION 'Action spirituelle non reconnue : %', _action;
  END IF;

  INSERT INTO public.patient_request_history (
    request_id, actor_id, actor_space, previous_status, new_status,
    action_type, visibility, public_message
  ) VALUES (
    v_req.id, v_uid, 'spiritual_direction', v_prev, v_new_status,
    _action, 'all',
    COALESCE(v_clean_msg, 'Mise à jour enregistrée par le Nima.')
  );

  PERFORM public._insert_workflow_notification(
    v_req.patient_id, NULL, v_notif_type, v_notif_title, v_notif_body,
    '/espace-patient?tab=demandes', 'patient_request', v_req.id
  );

  PERFORM public._log_consultation_audit(
    v_uid, v_req.patient_id, 'consultation_' || _action, 'patient_accompaniment_requests', v_req.id,
    jsonb_build_object('reference_code', v_req.reference_code, 'previous_status', v_prev, 'new_status', v_new_status)
  );

  RETURN v_req;
END;
$body$;

REVOKE ALL ON FUNCTION public.spiritual_decide_patient_request(uuid, text, text, timestamptz, text, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.spiritual_decide_patient_request(uuid, text, text, timestamptz, text, uuid, boolean) TO authenticated;

-- ------------------------------------------------------------------------------
-- 11. RPC : ACTIONS DU CONSULTANT (DEMANDE DE REPORT / ANNULATION)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.consultant_appointment_action(
  _appointment_id uuid,
  _action text,
  _reason text
)
RETURNS public.appointments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $body$
DECLARE
  v_uid uuid := auth.uid();
  v_appt public.appointments;
  v_req public.patient_accompaniment_requests;
  v_clean_reason text := trim(COALESCE(_reason, ''));
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;
  IF _action NOT IN ('request_reschedule', 'cancel') THEN
    RAISE EXCEPTION 'Action non reconnue.';
  END IF;
  IF length(v_clean_reason) < 3 THEN
    RAISE EXCEPTION 'Veuillez préciser brièvement votre motif.';
  END IF;

  SELECT * INTO v_appt
  FROM public.appointments
  WHERE id = _appointment_id AND patient_id = v_uid
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Rendez-vous introuvable ou non autorisé.';
  END IF;

  IF _action = 'request_reschedule' THEN
    UPDATE public.appointments
    SET status = 'postponed',
        consultation_status = 'awaiting_confirmation',
        reschedule_requested_at = now(),
        reschedule_note = left(v_clean_reason, 1000)
    WHERE id = _appointment_id RETURNING * INTO v_appt;

    IF v_appt.linked_request_id IS NOT NULL THEN
      SELECT * INTO v_req FROM public.patient_accompaniment_requests
      WHERE id = v_appt.linked_request_id FOR UPDATE;
      IF FOUND THEN
        UPDATE public.patient_accompaniment_requests
        SET status = 'rescheduled', reschedule_reason = left(v_clean_reason, 1000)
        WHERE id = v_req.id;
        INSERT INTO public.patient_request_history (
          request_id, actor_id, actor_space, previous_status, new_status,
          action_type, visibility, public_message
        ) VALUES (
          v_req.id, v_uid, 'patient', v_req.status, 'rescheduled',
          'reschedule_requested', 'all', 'Demande de report : ' || left(v_clean_reason, 1000)
        );
      END IF;
    END IF;

    PERFORM public._insert_workflow_notification(
      v_appt.responsible_id,
      CASE WHEN v_appt.responsible_id IS NULL THEN 'spiritual_responsible' ELSE NULL END,
      'appointment_rescheduled',
      'Demande de report reçue',
      'Un consultant souhaite convenir d’un autre créneau horaire.',
      '/espace-direction-spirituelle?tab=consultations', 'appointment', v_appt.id
    );
  ELSE
    UPDATE public.appointments
    SET status = 'cancelled',
        consultation_status = 'cancelled',
        cancelled_by = v_uid,
        cancellation_reason = left(v_clean_reason, 1000)
    WHERE id = _appointment_id RETURNING * INTO v_appt;

    IF v_appt.availability_id IS NOT NULL THEN
      UPDATE public.appointment_availability SET is_booked = false WHERE id = v_appt.availability_id;
    END IF;

    IF v_appt.linked_request_id IS NOT NULL THEN
      SELECT * INTO v_req FROM public.patient_accompaniment_requests
      WHERE id = v_appt.linked_request_id FOR UPDATE;
      IF FOUND THEN
        UPDATE public.patient_accompaniment_requests
        SET status = 'cancelled', cancelled_by = v_uid, cancelled_at = now(), cancellation_reason = left(v_clean_reason, 1000)
        WHERE id = v_req.id;
        INSERT INTO public.patient_request_history (
          request_id, actor_id, actor_space, previous_status, new_status,
          action_type, visibility, public_message
        ) VALUES (
          v_req.id, v_uid, 'patient', v_req.status, 'cancelled',
          'consultant_cancelled', 'all', 'Annulé par le consultant : ' || left(v_clean_reason, 1000)
        );
      END IF;
    END IF;

    PERFORM public._insert_workflow_notification(
      v_appt.responsible_id,
      CASE WHEN v_appt.responsible_id IS NULL THEN 'spiritual_responsible' ELSE NULL END,
      'appointment_cancelled',
      'Rendez-vous annulé par le consultant',
      'Un rendez-vous confirmé ou proposé a été annulé.',
      '/espace-direction-spirituelle?tab=consultations', 'appointment', v_appt.id
    );
  END IF;

  PERFORM public._log_consultation_audit(
    v_uid, v_appt.patient_id, 'appointment_' || _action, 'appointments', v_appt.id,
    jsonb_build_object('action', _action)
  );

  RETURN v_appt;
END;
$body$;

REVOKE ALL ON FUNCTION public.consultant_appointment_action(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.consultant_appointment_action(uuid, text, text) TO authenticated;

-- ------------------------------------------------------------------------------
-- 12. RPC : OBSERVATIONS PRIVÉES DU NIMA (ZÉRO ACCÈS CONSULTANT / ADMINISTRATEUR)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.add_consultation_private_note(
  _request_id uuid,
  _body text,
  _appointment_id uuid DEFAULT NULL
)
RETURNS public.consultation_private_notes
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $body$
DECLARE
  v_uid uuid := auth.uid();
  v_clean text := trim(COALESCE(_body, ''));
  v_note public.consultation_private_notes;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;
  IF NOT (
    public.is_nima_or_spiritual_staff(v_uid)
    OR EXISTS (
      SELECT 1 FROM public.patient_accompaniment_requests r
      WHERE r.id = _request_id
        AND r.assigned_companion_id = v_uid
        AND r.companion_consented_by_patient = true
    )
  ) THEN
    RAISE EXCEPTION 'Accès refusé : les observations privées sont strictement réservées au Nima.';
  END IF;
  IF length(v_clean) < 2 THEN
    RAISE EXCEPTION 'Votre observation ne peut pas être vide.';
  END IF;

  INSERT INTO public.consultation_private_notes (request_id, appointment_id, author_id, body)
  VALUES (_request_id, _appointment_id, v_uid, left(v_clean, 3000))
  RETURNING * INTO v_note;

  PERFORM public._log_consultation_audit(
    v_uid, NULL, 'private_note_added', 'consultation_private_notes', v_note.id,
    jsonb_build_object('request_id', _request_id)
  );

  RETURN v_note;
END;
$body$;

REVOKE ALL ON FUNCTION public.add_consultation_private_note(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_consultation_private_note(uuid, text, uuid) TO authenticated;

-- ------------------------------------------------------------------------------
-- 13. RPC : GESTION DES PARAMÈTRES & PÉRIODES BLOQUÉES DU NIMA
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.save_nima_availability_settings(
  _working_days integer[],
  _day_start_time time,
  _day_end_time time,
  _default_duration_minutes integer,
  _buffer_minutes integer,
  _max_consultations_per_day integer
)
RETURNS public.nima_availability_settings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $body$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.nima_availability_settings;
BEGIN
  IF v_uid IS NULL OR NOT public.is_nima_or_spiritual_staff(v_uid) THEN
    RAISE EXCEPTION 'Réservé au Nima et à la direction spirituelle.';
  END IF;
  IF _day_end_time <= _day_start_time THEN
    RAISE EXCEPTION 'L’heure de fin doit être postérieure à l’heure de début.';
  END IF;

  INSERT INTO public.nima_availability_settings (
    responsible_id, timezone, working_days, day_start_time, day_end_time,
    default_duration_minutes, buffer_minutes, max_consultations_per_day
  ) VALUES (
    v_uid, 'Africa/Libreville',
    COALESCE(_working_days, ARRAY[1,2,3,4,5]),
    _day_start_time, _day_end_time,
    LEAST(GREATEST(COALESCE(_default_duration_minutes, 45), 15), 180),
    LEAST(GREATEST(COALESCE(_buffer_minutes, 15), 0), 120),
    LEAST(GREATEST(COALESCE(_max_consultations_per_day, 6), 1), 24)
  )
  ON CONFLICT (responsible_id) DO UPDATE SET
    working_days = EXCLUDED.working_days,
    day_start_time = EXCLUDED.day_start_time,
    day_end_time = EXCLUDED.day_end_time,
    default_duration_minutes = EXCLUDED.default_duration_minutes,
    buffer_minutes = EXCLUDED.buffer_minutes,
    max_consultations_per_day = EXCLUDED.max_consultations_per_day,
    updated_at = now()
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$body$;

REVOKE ALL ON FUNCTION public.save_nima_availability_settings(integer[], time, time, integer, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_nima_availability_settings(integer[], time, time, integer, integer, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.manage_nima_blocked_period(
  _action text,
  _start_at timestamptz DEFAULT NULL,
  _end_at timestamptz DEFAULT NULL,
  _reason text DEFAULT NULL,
  _period_id uuid DEFAULT NULL
)
RETURNS public.nima_blocked_periods
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $body$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.nima_blocked_periods;
BEGIN
  IF v_uid IS NULL OR NOT public.is_nima_or_spiritual_staff(v_uid) THEN
    RAISE EXCEPTION 'Réservé au Nima et à la direction spirituelle.';
  END IF;

  IF _action = 'create' THEN
    IF _start_at IS NULL OR _end_at IS NULL OR _end_at <= _start_at THEN
      RAISE EXCEPTION 'Plage bloquée invalide.';
    END IF;
    INSERT INTO public.nima_blocked_periods (responsible_id, start_at, end_at, reason)
    VALUES (v_uid, _start_at, _end_at, NULLIF(left(trim(COALESCE(_reason, '')), 300), ''))
    RETURNING * INTO v_row;
    RETURN v_row;
  ELSIF _action = 'delete' THEN
    DELETE FROM public.nima_blocked_periods
    WHERE id = _period_id AND responsible_id = v_uid
    RETURNING * INTO v_row;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Période bloquée introuvable.';
    END IF;
    RETURN v_row;
  ELSE
    RAISE EXCEPTION 'Action non reconnue.';
  END IF;
END;
$body$;

REVOKE ALL ON FUNCTION public.manage_nima_blocked_period(text, timestamptz, timestamptz, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manage_nima_blocked_period(text, timestamptz, timestamptz, text, uuid) TO authenticated;

-- ------------------------------------------------------------------------------
-- 14. RPC : GESTION DES CATÉGORIES DE CONSULTATION (SANS MODIFICATION DE CODE)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.upsert_consultation_category(
  _id uuid DEFAULT NULL,
  _slug text DEFAULT NULL,
  _label text DEFAULT NULL,
  _description text DEFAULT NULL,
  _default_duration_minutes integer DEFAULT 45,
  _supports_video boolean DEFAULT true,
  _supports_audio boolean DEFAULT true,
  _supports_whatsapp boolean DEFAULT true,
  _is_active boolean DEFAULT true,
  _display_order integer DEFAULT 100
)
RETURNS public.consultation_categories
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $body$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.consultation_categories;
  v_slug text := lower(regexp_replace(trim(COALESCE(_slug, '')), '[^a-z0-9_]+', '_', 'g'));
BEGIN
  IF v_uid IS NULL OR NOT (
    public.is_nima_or_spiritual_staff(v_uid)
    OR public.has_role(v_uid, 'administrator')
  ) THEN
    RAISE EXCEPTION 'Réservé à la direction spirituelle.';
  END IF;

  IF _id IS NOT NULL THEN
    UPDATE public.consultation_categories
    SET label = COALESCE(NULLIF(trim(_label), ''), label),
        description = CASE WHEN _description IS NULL THEN description ELSE NULLIF(trim(_description), '') END,
        default_duration_minutes = LEAST(GREATEST(COALESCE(_default_duration_minutes, default_duration_minutes), 15), 180),
        supports_video = COALESCE(_supports_video, supports_video),
        supports_audio = COALESCE(_supports_audio, supports_audio),
        supports_whatsapp = COALESCE(_supports_whatsapp, supports_whatsapp),
        is_active = COALESCE(_is_active, is_active),
        display_order = COALESCE(_display_order, display_order),
        updated_by = v_uid
    WHERE id = _id
    RETURNING * INTO v_row;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Catégorie introuvable.';
    END IF;
    RETURN v_row;
  END IF;

  IF length(v_slug) < 3 OR length(trim(COALESCE(_label, ''))) < 3 THEN
    RAISE EXCEPTION 'Identifiant et libellé requis (3 caractères min.).';
  END IF;

  INSERT INTO public.consultation_categories (
    slug, label, description, default_duration_minutes,
    supports_video, supports_audio, supports_whatsapp, is_active, display_order, updated_by
  ) VALUES (
    left(v_slug, 64), left(trim(_label), 120),
    NULLIF(left(trim(COALESCE(_description, '')), 600), ''),
    LEAST(GREATEST(COALESCE(_default_duration_minutes, 45), 15), 180),
    COALESCE(_supports_video, true), COALESCE(_supports_audio, true), COALESCE(_supports_whatsapp, true),
    COALESCE(_is_active, true), COALESCE(_display_order, 100), v_uid
  )
  RETURNING * INTO v_row;
  RETURN v_row;
END;
$body$;

REVOKE ALL ON FUNCTION public.upsert_consultation_category(uuid, text, text, text, integer, boolean, boolean, boolean, boolean, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_consultation_category(uuid, text, text, text, integer, boolean, boolean, boolean, boolean, integer) TO authenticated;

-- ------------------------------------------------------------------------------
-- 15. MISE À JOUR : verify_video_room_access (SUPPORTE video, audio, remote)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.verify_video_room_access(_appointment_id uuid)
RETURNS TABLE (
  appointment_id uuid,
  room_token text,
  room_code text,
  participant_role text,
  consultation_status text,
  preferred_date timestamptz,
  peer_label text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $body$
DECLARE
  v_uid uuid := auth.uid();
  v_appt public.appointments;
  v_is_patient boolean := false;
  v_is_responsible boolean := false;
  v_peer_label text := 'Correspondant';
  v_token text;
  v_code text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentification requise pour rejoindre la salle privée.';
  END IF;

  SELECT * INTO v_appt FROM public.appointments WHERE id = _appointment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Consultation introuvable.';
  END IF;
  IF v_appt.consultation_mode NOT IN ('remote', 'video', 'audio') THEN
    RAISE EXCEPTION 'Ce rendez-vous n’utilise pas la salle audio/vidéo intégrée.';
  END IF;
  IF v_appt.status IN ('cancelled', 'refused', 'no_show') THEN
    RAISE EXCEPTION 'Cette consultation n’est plus accessible.';
  END IF;

  v_is_patient := (v_appt.patient_id = v_uid AND public.has_role(v_uid, 'patient'));
  v_is_responsible := (
    (v_appt.responsible_id = v_uid AND public.is_nima_or_spiritual_staff(v_uid))
    OR public.has_authorized_patient_access(v_uid, v_appt.patient_id, 'appointments')
    OR (v_appt.responsible_id IS NULL AND public.is_nima_or_spiritual_staff(v_uid))
  );

  IF NOT v_is_patient AND NOT v_is_responsible THEN
    RAISE EXCEPTION 'Accès refusé : vous n’êtes pas un participant autorisé à cette consultation privée.';
  END IF;

  v_token := COALESCE(v_appt.video_room_token, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''));
  v_code := COALESCE(v_appt.video_room_code, 'MNM-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)));

  IF v_appt.video_room_token IS NULL OR v_appt.video_room_code IS NULL THEN
    UPDATE public.appointments
    SET video_room_token = v_token, video_room_code = v_code
    WHERE id = v_appt.id;
  END IF;

  IF v_is_patient THEN
    SELECT COALESCE(p.full_name, 'Direction spirituelle') INTO v_peer_label
    FROM public.profiles p WHERE p.id = v_appt.responsible_id;
  ELSE
    SELECT COALESCE(p.full_name, 'Consultant') INTO v_peer_label
    FROM public.profiles p WHERE p.id = v_appt.patient_id;
  END IF;

  RETURN QUERY SELECT
    v_appt.id,
    v_token,
    v_code,
    CASE WHEN v_is_patient THEN 'patient' ELSE 'spiritual_responsible' END,
    COALESCE(v_appt.consultation_status, v_appt.status),
    v_appt.preferred_date,
    COALESCE(v_peer_label, 'Correspondant');
END;
$body$;

REVOKE ALL ON FUNCTION public.verify_video_room_access(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.verify_video_room_access(uuid) TO authenticated;

-- ------------------------------------------------------------------------------
-- 16. MISE À JOUR : list_managed_online_consultations (TOUS MODES À DISTANCE)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.list_managed_online_consultations()
RETURNS TABLE (
  id uuid,
  patient_id uuid,
  patient_name text,
  responsible_id uuid,
  availability_id uuid,
  consultation_mode text,
  preferred_date timestamptz,
  status text,
  consultation_status text,
  responsible_note text,
  video_room_code text,
  linked_request_id uuid,
  linked_reference_code text,
  patient_confirmed_at timestamptz,
  consultation_started_at timestamptz,
  consultation_ended_at timestamptz,
  outcome_note text,
  created_at timestamptz,
  updated_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $body$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;
  IF NOT public.is_nima_or_spiritual_staff(v_uid) THEN
    RAISE EXCEPTION 'Accès réservé au Nima et à la direction spirituelle.';
  END IF;

  RETURN QUERY
  SELECT
    a.id,
    a.patient_id,
    COALESCE(p.full_name, 'Consultant') AS patient_name,
    a.responsible_id,
    a.availability_id,
    a.consultation_mode,
    a.preferred_date,
    a.status,
    COALESCE(a.consultation_status,
      CASE a.status
        WHEN 'confirmed' THEN 'confirmed'
        WHEN 'awaiting_consultation' THEN 'awaiting_consultation'
        WHEN 'in_progress' THEN 'in_progress'
        WHEN 'completed' THEN 'completed'
        WHEN 'cancelled' THEN 'cancelled'
        WHEN 'refused' THEN 'cancelled'
        WHEN 'no_show' THEN 'no_show'
        ELSE 'awaiting_confirmation'
      END
    ) AS consultation_status,
    a.responsible_note,
    a.video_room_code,
    a.linked_request_id,
    r.reference_code AS linked_reference_code,
    a.patient_confirmed_at,
    a.consultation_started_at,
    a.consultation_ended_at,
    a.outcome_note,
    a.created_at,
    a.updated_at
  FROM public.appointments a
  LEFT JOIN public.profiles p ON p.id = a.patient_id
  LEFT JOIN public.patient_accompaniment_requests r ON r.id = a.linked_request_id
  WHERE a.consultation_mode IN ('remote', 'video', 'audio', 'whatsapp')
  ORDER BY COALESCE(a.preferred_date, a.created_at) DESC
  LIMIT 150;
END;
$body$;

REVOKE ALL ON FUNCTION public.list_managed_online_consultations() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_managed_online_consultations() TO authenticated;

-- ------------------------------------------------------------------------------
-- 17. MISE À JOUR : manage_online_consultation (NIMA UNIQUEMENT + ANTI-CONFLIT)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.manage_online_consultation(
  _appointment_id uuid,
  _action text,
  _note text DEFAULT NULL,
  _new_date timestamptz DEFAULT NULL
)
RETURNS public.appointments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $body$
DECLARE
  v_uid uuid := auth.uid();
  v_appt public.appointments;
  v_clean_note text := NULLIF(trim(COALESCE(_note, '')), '');
  v_notif_title text;
  v_notif_body text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;
  IF NOT public.is_nima_or_spiritual_staff(v_uid) THEN
    RAISE EXCEPTION 'Action réservée au Nima et à la direction spirituelle.';
  END IF;

  SELECT * INTO v_appt FROM public.appointments WHERE id = _appointment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Consultation introuvable.';
  END IF;

  IF _action = 'confirm' THEN
    UPDATE public.appointments
    SET responsible_id = COALESCE(responsible_id, v_uid),
        status = 'confirmed',
        consultation_status = 'confirmed',
        video_room_code = CASE
          WHEN consultation_mode IN ('remote', 'video', 'audio')
            THEN COALESCE(video_room_code, 'MNM-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)))
          ELSE video_room_code
        END,
        video_room_token = CASE
          WHEN consultation_mode IN ('remote', 'video', 'audio')
            THEN COALESCE(video_room_token, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
          ELSE video_room_token
        END,
        responsible_note = COALESCE(v_clean_note, responsible_note)
    WHERE id = _appointment_id RETURNING * INTO v_appt;
    v_notif_title := 'Consultation confirmée';
    v_notif_body := 'Votre consultation est confirmée. Les rappels automatiques sont programmés (24 h, 1 h, 15 min).';

  ELSIF _action = 'ready' THEN
    UPDATE public.appointments
    SET responsible_id = COALESCE(responsible_id, v_uid),
        status = 'awaiting_consultation',
        consultation_status = 'awaiting_consultation',
        video_room_code = COALESCE(video_room_code, 'MNM-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))),
        video_room_token = COALESCE(video_room_token, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
    WHERE id = _appointment_id RETURNING * INTO v_appt;
    v_notif_title := 'Salle de consultation ouverte';
    v_notif_body := 'La salle privée de votre consultation à distance est prête.';

  ELSIF _action = 'regenerate_code' THEN
    UPDATE public.appointments
    SET responsible_id = COALESCE(responsible_id, v_uid),
        video_room_code = 'MNM-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
        video_room_token = replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
    WHERE id = _appointment_id RETURNING * INTO v_appt;
    v_notif_title := 'Nouveau code de salle attribué';
    v_notif_body := 'Le code privé de votre consultation a été renouvelé.';

  ELSIF _action = 'reschedule' THEN
    IF _new_date IS NULL THEN
      RAISE EXCEPTION 'Veuillez saisir la nouvelle date proposée.';
    END IF;
    PERFORM public._assert_nima_slot_available(
      COALESCE(v_appt.responsible_id, v_uid), _new_date, COALESCE(v_appt.duration_minutes, 45), v_appt.id
    );
    UPDATE public.appointments
    SET responsible_id = COALESCE(responsible_id, v_uid),
        preferred_date = _new_date,
        status = 'postponed',
        consultation_status = 'awaiting_confirmation',
        responsible_note = COALESCE(v_clean_note, responsible_note)
    WHERE id = _appointment_id RETURNING * INTO v_appt;
    v_notif_title := 'Nouveau créneau proposé';
    v_notif_body := 'Un autre horaire vous est proposé pour votre consultation.';

  ELSIF _action = 'refuse' OR _action = 'cancel' THEN
    UPDATE public.appointments
    SET status = CASE WHEN _action = 'refuse' THEN 'refused' ELSE 'cancelled' END,
        consultation_status = 'cancelled',
        cancelled_by = v_uid,
        cancellation_reason = v_clean_note,
        responsible_note = COALESCE(v_clean_note, responsible_note),
        outcome_note = COALESCE(v_clean_note, outcome_note)
    WHERE id = _appointment_id RETURNING * INTO v_appt;
    IF v_appt.availability_id IS NOT NULL THEN
      UPDATE public.appointment_availability SET is_booked = false WHERE id = v_appt.availability_id;
    END IF;
    v_notif_title := 'Consultation annulée';
    v_notif_body := 'La consultation prévue a été annulée. Consultez votre espace pour plus de détails.';

  ELSIF _action = 'complete' THEN
    UPDATE public.appointments
    SET status = 'completed',
        consultation_status = 'completed',
        consultation_ended_at = COALESCE(consultation_ended_at, now()),
        outcome_note = COALESCE(v_clean_note, outcome_note)
    WHERE id = _appointment_id RETURNING * INTO v_appt;
    v_notif_title := 'Consultation terminée';
    v_notif_body := 'Votre consultation a été marquée comme terminée.';

  ELSIF _action = 'no_show' THEN
    UPDATE public.appointments
    SET status = 'no_show',
        consultation_status = 'no_show',
        consultation_ended_at = COALESCE(consultation_ended_at, now()),
        outcome_note = COALESCE(v_clean_note, outcome_note)
    WHERE id = _appointment_id RETURNING * INTO v_appt;
    v_notif_title := 'Consultation non honorée';
    v_notif_body := 'Votre consultation prévue a été enregistrée comme non honorée.';

  ELSE
    RAISE EXCEPTION 'Action non reconnue : %', _action;
  END IF;

  PERFORM public._insert_workflow_notification(
    v_appt.patient_id, NULL, 'consultation_updated', v_notif_title, v_notif_body,
    '/espace-patient?tab=consultations', 'appointment', v_appt.id
  );

  PERFORM public._log_consultation_audit(
    v_uid, v_appt.patient_id, 'online_consultation_' || _action, 'appointments', v_appt.id,
    jsonb_build_object('action', _action)
  );

  RETURN v_appt;
END;
$body$;

REVOKE ALL ON FUNCTION public.manage_online_consultation(uuid, text, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manage_online_consultation(uuid, text, text, timestamptz) TO authenticated;

COMMIT;
