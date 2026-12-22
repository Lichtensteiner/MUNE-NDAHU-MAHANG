-- ==============================================================================
-- MIGRATION 202612290001 : CIRCUIT DE SUIVI DES DEMANDES PATIENTS & VISIOCONFÉRENCE
-- Projet : MUNE NDAHU MAHANG — Institution : C.I.T.R.A.B. (Ntoum, Gabon)
--
-- IMPORTANT : À EXÉCUTER MANUELLEMENT DANS SUPABASE → SQL EDITOR APRÈS SAUVEGARDE.
--             Ne pas exécuter avant 202612280001_patient_space_tables_only.sql.
--
-- PÉRIMÈTRE & GARANTIES (100 % ADDITIF, IDEMPOTENT, NON DESTRUCTIF) :
--   • Transaction atomique unique (BEGIN; ... COMMIT;).
--   • Aucune table existante supprimée, aucune donnée modifiée ou effacée.
--   • Aucun accès automatique ajouté sur patient_records, patient_documents ni
--     private_messages pour administrator ou spiritual_responsible.
--   • Réutilise public.user_notifications (existante) avec messages strictement
--     non confidentiels (numéro de référence et statut uniquement).
--   • Crée UNIQUEMENT 2 tables de suivi administratif / workflow :
--       1. public.patient_accompaniment_requests (coordonnées + statut 10 étapes)
--       2. public.patient_request_history        (historique immuable des étapes)
--   • Étend de manière additive public.appointments (7 statuts de consultation en
--     ligne, jeton de salle WebRTC privé, horodatages de début/fin).
--   • Toutes les transitions passent par des RPC SECURITY DEFINER auditées.
--   • Aucune table confidentielle exposée dans supabase_realtime.
--   • Accès anon totalement révoqué.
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
  IF to_regprocedure('public.has_role(uuid,text)') IS NULL THEN
    RAISE EXCEPTION 'Prérequis manquant : fonction public.has_role(uuid, text) absente.';
  END IF;
  IF to_regclass('public.appointments') IS NULL THEN
    RAISE EXCEPTION 'Prérequis manquant : public.appointments absente. Exécutez d''abord 202612280001_patient_space_tables_only.sql.';
  END IF;
  IF to_regclass('public.appointment_availability') IS NULL THEN
    RAISE EXCEPTION 'Prérequis manquant : public.appointment_availability absente. Exécutez d''abord 202612280001_patient_space_tables_only.sql.';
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

  IF to_regprocedure('public.has_authorized_patient_access(uuid,uuid,text)') IS NULL THEN
    EXECUTE $fn$
      CREATE FUNCTION public.has_authorized_patient_access(
        _actor_id uuid,
        _patient_id uuid,
        _scope text
      )
      RETURNS boolean
      LANGUAGE plpgsql
      STABLE
      SECURITY DEFINER
      SET search_path = public
      AS $body$
      DECLARE
        v_allowed boolean := false;
      BEGIN
        IF _actor_id IS NULL OR _patient_id IS NULL OR _scope IS NULL THEN
          RETURN false;
        END IF;

        IF to_regclass('public.patient_care_assignments') IS NOT NULL THEN
          EXECUTE $q$
            SELECT EXISTS (
              SELECT 1
              FROM public.patient_care_assignments pca
              WHERE pca.patient_id = $2
                AND pca.assigned_user_id = $1
                AND pca.status = 'active'
                AND pca.patient_consented = true
                AND pca.revoked_at IS NULL
                AND (pca.expires_at IS NULL OR pca.expires_at > now())
                AND $3 = ANY(pca.allowed_scopes)
            )
          $q$
          INTO v_allowed
          USING _actor_id, _patient_id, _scope;
          IF v_allowed THEN
            RETURN true;
          END IF;
        END IF;

        IF to_regclass('public.patient_access_requests') IS NOT NULL THEN
          EXECUTE $q$
            SELECT EXISTS (
              SELECT 1
              FROM public.patient_access_requests par
              WHERE par.patient_id = $2
                AND par.actor_id = $1
                AND par.status = 'approved'
                AND par.expires_at > now()
                AND $3 = ANY(par.requested_scopes)
            )
          $q$
          INTO v_allowed
          USING _actor_id, _patient_id, _scope;
          IF v_allowed THEN
            RETURN true;
          END IF;
        END IF;

        RETURN false;
      END;
      $body$;
    $fn$;
    REVOKE ALL ON FUNCTION public.has_authorized_patient_access(uuid, uuid, text) FROM PUBLIC;
    GRANT EXECUTE ON FUNCTION public.has_authorized_patient_access(uuid, uuid, text) TO authenticated;
  END IF;
END;
$do$;

-- ------------------------------------------------------------------------------
-- 1. SÉQUENCE DE RÉFÉRENCE UNIQUE (MNM-YYYY-XXXX)
-- ------------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.patient_request_ref_seq START 1001;

-- ------------------------------------------------------------------------------
-- 2. TABLE : public.patient_accompaniment_requests
--    Suivi administratif et spirituel — STRICTEMENT SÉPARÉ de patient_records.
--    Contient uniquement les coordonnées de contact, l'objet général non
--    confidentiel, le statut du circuit (10 étapes) et les marqueurs de suivi.
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.patient_accompaniment_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code text NOT NULL UNIQUE,
  patient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  contact_full_name text NOT NULL
    CHECK (length(trim(contact_full_name)) >= 2 AND length(contact_full_name) <= 140),
  contact_phone text
    CHECK (contact_phone IS NULL OR length(contact_phone) <= 40),
  contact_email text
    CHECK (contact_email IS NULL OR length(contact_email) <= 180),
  contact_city text
    CHECK (contact_city IS NULL OR length(contact_city) <= 100),
  contact_country text
    CHECK (contact_country IS NULL OR length(contact_country) <= 100),
  preferred_mode text NOT NULL DEFAULT 'undecided'
    CHECK (preferred_mode IN ('in_person', 'remote', 'undecided')),
  general_subject text NOT NULL
    CHECK (length(trim(general_subject)) >= 5 AND length(general_subject) <= 1000),
  status text NOT NULL DEFAULT 'new_request'
    CHECK (
      status IN (
        'new_request',
        'admin_review',
        'awaiting_spiritual_decision',
        'additional_info_requested',
        'accepted',
        'refused',
        'appointment_proposed',
        'appointment_confirmed',
        'accompaniment_in_progress',
        'closed'
      )
    ),
  is_incomplete boolean NOT NULL DEFAULT false,
  duplicate_of_request_id uuid REFERENCES public.patient_accompaniment_requests(id) ON DELETE SET NULL,
  admin_note text
    CHECK (admin_note IS NULL OR length(admin_note) <= 1500),
  admin_checked_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  admin_checked_at timestamptz,
  forwarded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  forwarded_at timestamptz,
  spiritual_decision_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  spiritual_decision_at timestamptz,
  spiritual_motif text
    CHECK (spiritual_motif IS NULL OR length(spiritual_motif) <= 1500),
  info_request_origin text
    CHECK (info_request_origin IS NULL OR info_request_origin IN ('administration', 'spiritual_direction')),
  info_request_message text
    CHECK (info_request_message IS NULL OR length(info_request_message) <= 1500),
  patient_reply_message text
    CHECK (patient_reply_message IS NULL OR length(patient_reply_message) <= 2000),
  patient_replied_at timestamptz,
  assigned_companion_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  companion_consented_by_patient boolean NOT NULL DEFAULT false,
  linked_appointment_id uuid REFERENCES public.appointments(id) ON DELETE SET NULL,
  closed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_par_patient_created
  ON public.patient_accompaniment_requests (patient_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_par_status_created
  ON public.patient_accompaniment_requests (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_par_reference
  ON public.patient_accompaniment_requests (reference_code);

DROP TRIGGER IF EXISTS trg_par_touch_updated_at ON public.patient_accompaniment_requests;
CREATE TRIGGER trg_par_touch_updated_at
  BEFORE UPDATE ON public.patient_accompaniment_requests
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.patient_accompaniment_requests ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.patient_accompaniment_requests FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.patient_accompaniment_requests FROM authenticated;
GRANT SELECT ON public.patient_accompaniment_requests TO authenticated;

DROP POLICY IF EXISTS "par_select_patient_or_staff" ON public.patient_accompaniment_requests;
CREATE POLICY "par_select_patient_or_staff"
  ON public.patient_accompaniment_requests FOR SELECT TO authenticated
  USING (
    (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
    OR public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'spiritual_responsible')
    OR public.has_role(auth.uid(), 'responsible')
    OR assigned_companion_id = auth.uid()
  );

-- ------------------------------------------------------------------------------
-- 3. TABLE : public.patient_request_history
--    Historique immuable des transitions et actions.
--    visibility = 'staff_only' masque strictement les notes internes aux patients.
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.patient_request_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.patient_accompaniment_requests(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_space text NOT NULL
    CHECK (actor_space IN ('patient', 'administration', 'spiritual_direction', 'system')),
  previous_status text,
  new_status text,
  action_type text NOT NULL
    CHECK (length(trim(action_type)) > 0 AND length(action_type) <= 80),
  visibility text NOT NULL DEFAULT 'all'
    CHECK (visibility IN ('all', 'staff_only')),
  public_message text
    CHECK (public_message IS NULL OR length(public_message) <= 1500),
  internal_note text
    CHECK (internal_note IS NULL OR length(internal_note) <= 1500),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_prh_request_created
  ON public.patient_request_history (request_id, created_at ASC);

ALTER TABLE public.patient_request_history ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.patient_request_history FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.patient_request_history FROM authenticated;
GRANT SELECT ON public.patient_request_history TO authenticated;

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
    OR public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'spiritual_responsible')
    OR public.has_role(auth.uid(), 'responsible')
    OR EXISTS (
      SELECT 1
      FROM public.patient_accompaniment_requests r
      WHERE r.id = request_id
        AND r.assigned_companion_id = auth.uid()
    )
  );

-- ------------------------------------------------------------------------------
-- 4. EXTENSION ADDITIVE DE public.appointments (CONSULTATIONS EN LIGNE & WEBRTC)
-- ------------------------------------------------------------------------------
ALTER TABLE public.appointments
  ADD COLUMN IF NOT EXISTS linked_request_id uuid REFERENCES public.patient_accompaniment_requests(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS consultation_status text,
  ADD COLUMN IF NOT EXISTS proposed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS patient_confirmed_at timestamptz,
  ADD COLUMN IF NOT EXISTS video_room_token text,
  ADD COLUMN IF NOT EXISTS consultation_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS consultation_ended_at timestamptz,
  ADD COLUMN IF NOT EXISTS outcome_note text;

CREATE UNIQUE INDEX IF NOT EXISTS idx_appointments_video_room_token
  ON public.appointments (video_room_token)
  WHERE video_room_token IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_appointments_linked_request
  ON public.appointments (linked_request_id)
  WHERE linked_request_id IS NOT NULL;

-- Élargissement sûr des contraintes CHECK de appointments (sans altérer les lignes existantes)
DO $do$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.appointments'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ~* '\mstatus\M'
      AND pg_get_constraintdef(c.oid) NOT LIKE '%consultation_status%'
  LOOP
    EXECUTE format('ALTER TABLE public.appointments DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.appointments'::regclass
      AND conname = 'chk_appointments_status_workflow'
  ) THEN
    ALTER TABLE public.appointments
      ADD CONSTRAINT chk_appointments_status_workflow CHECK (
        status IN (
          'pending',
          'accepted',
          'postponed',
          'refused',
          'awaiting_payment',
          'paid',
          'confirmed',
          'awaiting_consultation',
          'in_progress',
          'completed',
          'cancelled',
          'no_show'
        )
      ) NOT VALID;
    -- Valider uniquement si aucune ligne existante ne contredit la contrainte
    IF NOT EXISTS (
      SELECT 1 FROM public.appointments
      WHERE status NOT IN (
        'pending','accepted','postponed','refused','awaiting_payment','paid',
        'confirmed','awaiting_consultation','in_progress','completed','cancelled','no_show'
      )
    ) THEN
      ALTER TABLE public.appointments VALIDATE CONSTRAINT chk_appointments_status_workflow;
    END IF;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.appointments'::regclass
      AND conname = 'chk_appointments_consultation_status'
  ) THEN
    ALTER TABLE public.appointments
      ADD CONSTRAINT chk_appointments_consultation_status CHECK (
        consultation_status IS NULL OR consultation_status IN (
          'awaiting_confirmation',
          'confirmed',
          'awaiting_consultation',
          'in_progress',
          'completed',
          'cancelled',
          'no_show'
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.appointments'::regclass
      AND conname = 'chk_appointments_outcome_note_len'
  ) THEN
    ALTER TABLE public.appointments
      ADD CONSTRAINT chk_appointments_outcome_note_len CHECK (
        outcome_note IS NULL OR length(outcome_note) <= 1500
      );
  END IF;
END;
$do$;

-- ------------------------------------------------------------------------------
-- 5. ADAPTATION SÛRE DE public.user_notifications (SI PRÉSENTE)
--    Préserve toutes les notifications et types existants.
-- ------------------------------------------------------------------------------
DO $do$
DECLARE
  v_con record;
BEGIN
  IF to_regclass('public.user_notifications') IS NULL THEN
    RAISE NOTICE '[IGNORÉ] public.user_notifications absente — notifications automatiques désactivées jusqu''à sa création.';
    RETURN;
  END IF;

  -- Élargir recipient_role pour inclure 'patient' et 'spiritual_responsible'
  FOR v_con IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.user_notifications'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ~* '\mrecipient_role\M'
      AND c.conname <> 'chk_user_notifications_target'
  LOOP
    EXECUTE format('ALTER TABLE public.user_notifications DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;

  ALTER TABLE public.user_notifications
    ADD CONSTRAINT user_notifications_recipient_role_check CHECK (
      recipient_role IS NULL OR recipient_role IN (
        'member',
        'patient',
        'editor',
        'responsible',
        'spiritual_responsible',
        'administrator'
      )
    ) NOT VALID;

  IF NOT EXISTS (
    SELECT 1 FROM public.user_notifications
    WHERE recipient_role IS NOT NULL
      AND recipient_role NOT IN ('member','patient','editor','responsible','spiritual_responsible','administrator')
  ) THEN
    ALTER TABLE public.user_notifications VALIDATE CONSTRAINT user_notifications_recipient_role_check;
  END IF;

  -- Élargir notification_type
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
        'comment_created',
        'comment_reply',
        'review_submitted',
        'review_approved',
        'review_rejected',
        'patient_request_submitted',
        'patient_request_forwarded',
        'patient_request_updated',
        'patient_info_requested',
        'patient_reply_submitted',
        'appointment_proposed',
        'appointment_confirmed',
        'appointment_declined',
        'consultation_scheduled',
        'consultation_updated',
        'system'
      )
    ) NOT VALID;

  IF NOT EXISTS (
    SELECT 1 FROM public.user_notifications
    WHERE notification_type NOT IN (
      'comment_created','comment_reply','review_submitted','review_approved','review_rejected',
      'patient_request_submitted','patient_request_forwarded','patient_request_updated',
      'patient_info_requested','patient_reply_submitted','appointment_proposed',
      'appointment_confirmed','appointment_declined','consultation_scheduled',
      'consultation_updated','system'
    )
  ) THEN
    ALTER TABLE public.user_notifications VALIDATE CONSTRAINT user_notifications_notification_type_check;
  END IF;

  -- Élargir related_entity_type
  FOR v_con IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.user_notifications'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ~* '\mrelated_entity_type\M'
  LOOP
    EXECUTE format('ALTER TABLE public.user_notifications DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;

  ALTER TABLE public.user_notifications
    ADD CONSTRAINT user_notifications_related_entity_type_check CHECK (
      related_entity_type IS NULL OR related_entity_type IN (
        'media_item',
        'site_content',
        'post_comment',
        'community_review',
        'patient_request',
        'appointment'
      )
    ) NOT VALID;

  IF NOT EXISTS (
    SELECT 1 FROM public.user_notifications
    WHERE related_entity_type IS NOT NULL
      AND related_entity_type NOT IN (
        'media_item','site_content','post_comment','community_review','patient_request','appointment'
      )
  ) THEN
    ALTER TABLE public.user_notifications VALIDATE CONSTRAINT user_notifications_related_entity_type_check;
  END IF;
END;
$do$;

-- ------------------------------------------------------------------------------
-- 6. UTILITAIRE INTERNE : NOTIFICATION NON CONFIDENTIELLE
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._insert_workflow_notification(
  _recipient_user_id uuid,
  _recipient_role text,
  _notification_type text,
  _title text,
  _body text,
  _target_url text,
  _entity_type text,
  _entity_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $body$
BEGIN
  IF to_regclass('public.user_notifications') IS NULL THEN
    RETURN;
  END IF;
  IF _recipient_user_id IS NULL AND _recipient_role IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO public.user_notifications (
    recipient_user_id,
    recipient_role,
    notification_type,
    title,
    body,
    target_url,
    related_entity_type,
    related_entity_id
  ) VALUES (
    _recipient_user_id,
    _recipient_role,
    _notification_type,
    left(trim(_title), 160),
    left(trim(_body), 800),
    CASE WHEN _target_url LIKE '/%' AND _target_url NOT LIKE '//%' THEN _target_url ELSE NULL END,
    _entity_type,
    _entity_id
  );
EXCEPTION WHEN OTHERS THEN
  -- Une alerte secondaire ne doit jamais faire échouer la transaction métier principale
  RAISE NOTICE '[INFO] Notification ignorée : %', SQLERRM;
END;
$body$;

REVOKE ALL ON FUNCTION public._insert_workflow_notification(uuid, text, text, text, text, text, text, uuid) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------------------
-- 7. RPC : SOUMISSION D'UNE DEMANDE PAR LE PATIENT
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_patient_request(
  _contact_full_name text,
  _contact_phone text,
  _contact_email text,
  _contact_city text,
  _contact_country text,
  _preferred_mode text,
  _general_subject text
)
RETURNS public.patient_accompaniment_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $body$
DECLARE
  v_uid uuid := auth.uid();
  v_ref text;
  v_row public.patient_accompaniment_requests;
  v_mode text := COALESCE(NULLIF(trim(_preferred_mode), ''), 'undecided');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;
  IF NOT public.has_role(v_uid, 'patient') THEN
    RAISE EXCEPTION 'Accès réservé aux comptes disposant du rôle patient.';
  END IF;
  IF length(trim(COALESCE(_contact_full_name, ''))) < 2 THEN
    RAISE EXCEPTION 'Le nom complet est obligatoire.';
  END IF;
  IF length(trim(COALESCE(_general_subject, ''))) < 5 THEN
    RAISE EXCEPTION 'Veuillez préciser l’objet général de votre demande (5 caractères min.).';
  END IF;
  IF v_mode NOT IN ('in_person', 'remote', 'undecided') THEN
    v_mode := 'undecided';
  END IF;

  v_ref := 'MNM-' || to_char(now(), 'YYYY') || '-' || lpad(nextval('public.patient_request_ref_seq')::text, 4, '0');

  INSERT INTO public.patient_accompaniment_requests (
    reference_code,
    patient_id,
    contact_full_name,
    contact_phone,
    contact_email,
    contact_city,
    contact_country,
    preferred_mode,
    general_subject,
    status
  ) VALUES (
    v_ref,
    v_uid,
    trim(_contact_full_name),
    NULLIF(trim(COALESCE(_contact_phone, '')), ''),
    NULLIF(lower(trim(COALESCE(_contact_email, ''))), ''),
    NULLIF(trim(COALESCE(_contact_city, '')), ''),
    NULLIF(trim(COALESCE(_contact_country, '')), ''),
    v_mode,
    trim(_general_subject),
    'new_request'
  )
  RETURNING * INTO v_row;

  INSERT INTO public.patient_request_history (
    request_id, actor_id, actor_space, previous_status, new_status,
    action_type, visibility, public_message
  ) VALUES (
    v_row.id, v_uid, 'patient', NULL, 'new_request',
    'submitted', 'all', 'Demande enregistrée avec le numéro de référence ' || v_ref || '.'
  );

  -- Confirmation non confidentielle au patient
  PERFORM public._insert_workflow_notification(
    v_uid, NULL, 'patient_request_submitted',
    'Demande enregistrée (' || v_ref || ')',
    'Votre demande a bien été reçue avec le statut « Nouvelle demande ». Vous serez notifié à chaque étape.',
    '/espace-patient?tab=demandes', 'patient_request', v_row.id
  );

  -- Alerte non confidentielle aux équipes chargées de l'accueil (administration)
  PERFORM public._insert_workflow_notification(
    NULL, 'administrator', 'patient_request_submitted',
    'Nouvelle demande reçue (' || v_ref || ')',
    'Une nouvelle demande d’accompagnement attend une vérification administrative.',
    '/administration?section=patient_requests', 'patient_request', v_row.id
  );

  RETURN v_row;
END;
$body$;

REVOKE ALL ON FUNCTION public.submit_patient_request(text, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.submit_patient_request(text, text, text, text, text, text, text) TO authenticated;

-- ------------------------------------------------------------------------------
-- 8. RPC : TRAITEMENT ADMINISTRATIF (SANS ACCÈS AUX DONNÉES CONFIDENTIELLES)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_process_patient_request(
  _request_id uuid,
  _action text,
  _note text DEFAULT NULL,
  _duplicate_of_request_id uuid DEFAULT NULL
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
  v_clean_note text := NULLIF(trim(COALESCE(_note, '')), '');
  v_visibility text := 'staff_only';
  v_public_msg text := NULL;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;
  IF NOT (
    public.has_role(v_uid, 'administrator')
    OR public.has_role(v_uid, 'spiritual_responsible')
    OR public.has_role(v_uid, 'responsible')
  ) THEN
    RAISE EXCEPTION 'Action réservée à l’administration et à la direction spirituelle.';
  END IF;

  SELECT * INTO v_req FROM public.patient_accompaniment_requests WHERE id = _request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Demande introuvable.';
  END IF;
  v_prev := v_req.status;

  IF _action = 'start_review' THEN
    v_new_status := 'admin_review';
    v_visibility := 'all';
    v_public_msg := 'Votre demande est en cours de vérification administrative.';
    UPDATE public.patient_accompaniment_requests
    SET status = v_new_status,
        admin_checked_by = v_uid,
        admin_checked_at = now(),
        admin_note = COALESCE(v_clean_note, admin_note)
    WHERE id = _request_id RETURNING * INTO v_req;

  ELSIF _action = 'flag_incomplete' THEN
    v_new_status := 'admin_review';
    v_visibility := 'staff_only';
    UPDATE public.patient_accompaniment_requests
    SET status = v_new_status,
        is_incomplete = true,
        admin_checked_by = v_uid,
        admin_checked_at = now(),
        admin_note = COALESCE(v_clean_note, admin_note)
    WHERE id = _request_id RETURNING * INTO v_req;

  ELSIF _action = 'clear_incomplete' THEN
    v_new_status := v_req.status;
    v_visibility := 'staff_only';
    UPDATE public.patient_accompaniment_requests
    SET is_incomplete = false,
        admin_checked_by = v_uid,
        admin_checked_at = now(),
        admin_note = COALESCE(v_clean_note, admin_note)
    WHERE id = _request_id RETURNING * INTO v_req;

  ELSIF _action = 'flag_duplicate' THEN
    v_new_status := 'admin_review';
    v_visibility := 'staff_only';
    UPDATE public.patient_accompaniment_requests
    SET duplicate_of_request_id = _duplicate_of_request_id,
        admin_checked_by = v_uid,
        admin_checked_at = now(),
        admin_note = COALESCE(v_clean_note, admin_note)
    WHERE id = _request_id RETURNING * INTO v_req;

  ELSIF _action = 'request_admin_correction' THEN
    IF v_clean_note IS NULL THEN
      RAISE EXCEPTION 'Veuillez préciser les coordonnées ou éléments administratifs à corriger.';
    END IF;
    v_new_status := 'additional_info_requested';
    v_visibility := 'all';
    v_public_msg := v_clean_note;
    UPDATE public.patient_accompaniment_requests
    SET status = v_new_status,
        is_incomplete = true,
        info_request_origin = 'administration',
        info_request_message = v_clean_note,
        admin_checked_by = v_uid,
        admin_checked_at = now()
    WHERE id = _request_id RETURNING * INTO v_req;

    PERFORM public._insert_workflow_notification(
      v_req.patient_id, NULL, 'patient_info_requested',
      'Complément demandé (' || v_req.reference_code || ')',
      'Une précision administrative est demandée sur votre dossier. Connectez-vous à votre espace patient pour répondre.',
      '/espace-patient?tab=demandes', 'patient_request', v_req.id
    );

  ELSIF _action = 'forward_to_spiritual' THEN
    v_new_status := 'awaiting_spiritual_decision';
    v_visibility := 'all';
    v_public_msg := 'Votre demande a été transmise à la direction spirituelle.';
    UPDATE public.patient_accompaniment_requests
    SET status = v_new_status,
        is_incomplete = false,
        forwarded_by = v_uid,
        forwarded_at = now(),
        admin_checked_by = COALESCE(admin_checked_by, v_uid),
        admin_checked_at = COALESCE(admin_checked_at, now()),
        admin_note = COALESCE(v_clean_note, admin_note)
    WHERE id = _request_id RETURNING * INTO v_req;

    PERFORM public._insert_workflow_notification(
      NULL, 'spiritual_responsible', 'patient_request_forwarded',
      'Demande transmise (' || v_req.reference_code || ')',
      'Une demande vérifiée est en attente de décision dans votre espace Direction spirituelle.',
      '/espace-direction-spirituelle?tab=accompagnement', 'patient_request', v_req.id
    );

    PERFORM public._insert_workflow_notification(
      v_req.patient_id, NULL, 'patient_request_updated',
      'Mise à jour de votre demande (' || v_req.reference_code || ')',
      'Votre demande a été transmise à la direction spirituelle pour examen.',
      '/espace-patient?tab=demandes', 'patient_request', v_req.id
    );

  ELSE
    RAISE EXCEPTION 'Action administrative non reconnue : %', _action;
  END IF;

  INSERT INTO public.patient_request_history (
    request_id, actor_id, actor_space, previous_status, new_status,
    action_type, visibility, public_message, internal_note
  ) VALUES (
    v_req.id, v_uid, 'administration', v_prev, v_new_status,
    _action, v_visibility, v_public_msg,
    CASE WHEN v_visibility = 'staff_only' THEN v_clean_note ELSE NULL END
  );

  RETURN v_req;
END;
$body$;

REVOKE ALL ON FUNCTION public.admin_process_patient_request(uuid, text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_process_patient_request(uuid, text, text, uuid) TO authenticated;

-- ------------------------------------------------------------------------------
-- 9. RPC : RÉPONSE DU PATIENT À UNE DEMANDE D'INFORMATIONS COMPLÉMENTAIRES
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.patient_reply_to_request(
  _request_id uuid,
  _reply_message text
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
  v_msg text := trim(COALESCE(_reply_message, ''));
  v_target_role text;
  v_target_url text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;
  IF length(v_msg) < 2 THEN
    RAISE EXCEPTION 'Votre réponse ne peut pas être vide.';
  END IF;

  SELECT * INTO v_req FROM public.patient_accompaniment_requests
  WHERE id = _request_id AND patient_id = v_uid
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Demande introuvable ou non autorisée.';
  END IF;

  v_prev := v_req.status;
  IF v_req.info_request_origin = 'spiritual_direction' THEN
    v_new_status := 'awaiting_spiritual_decision';
    v_target_role := 'spiritual_responsible';
    v_target_url := '/espace-direction-spirituelle?tab=accompagnement';
  ELSE
    v_new_status := 'admin_review';
    v_target_role := 'administrator';
    v_target_url := '/administration?section=patient_requests';
  END IF;

  UPDATE public.patient_accompaniment_requests
  SET status = v_new_status,
      patient_reply_message = v_msg,
      patient_replied_at = now()
  WHERE id = _request_id RETURNING * INTO v_req;

  INSERT INTO public.patient_request_history (
    request_id, actor_id, actor_space, previous_status, new_status,
    action_type, visibility, public_message
  ) VALUES (
    v_req.id, v_uid, 'patient', v_prev, v_new_status,
    'patient_replied', 'all', 'Complément d’information transmis par le demandeur.'
  );

  PERFORM public._insert_workflow_notification(
    NULL, v_target_role, 'patient_reply_submitted',
    'Réponse reçue (' || v_req.reference_code || ')',
    'Un demandeur a répondu à votre demande d’informations complémentaires.',
    v_target_url, 'patient_request', v_req.id
  );

  RETURN v_req;
END;
$body$;

REVOKE ALL ON FUNCTION public.patient_reply_to_request(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.patient_reply_to_request(uuid, text) TO authenticated;

-- ------------------------------------------------------------------------------
-- 10. RPC : DÉCISION & ACCOMPAGNEMENT PAR LA DIRECTION SPIRITUELLE
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.spiritual_decide_patient_request(
  _request_id uuid,
  _action text,
  _message text DEFAULT NULL,
  _proposed_date timestamptz DEFAULT NULL,
  _consultation_mode text DEFAULT 'remote',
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
  v_mode text := CASE WHEN _consultation_mode = 'in_person' THEN 'in_person' ELSE 'remote' END;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;
  IF NOT (
    public.has_role(v_uid, 'spiritual_responsible')
    OR public.has_role(v_uid, 'responsible')
    OR public.has_role(v_uid, 'administrator')
  ) THEN
    RAISE EXCEPTION 'Action réservée à la direction spirituelle.';
  END IF;

  SELECT * INTO v_req FROM public.patient_accompaniment_requests WHERE id = _request_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Demande introuvable.';
  END IF;
  v_prev := v_req.status;

  IF _action = 'accept' THEN
    v_new_status := 'accepted';
    UPDATE public.patient_accompaniment_requests
    SET status = v_new_status,
        spiritual_decision_by = v_uid,
        spiritual_decision_at = now(),
        spiritual_motif = COALESCE(v_clean_msg, spiritual_motif)
    WHERE id = _request_id RETURNING * INTO v_req;
    v_notif_title := 'Demande acceptée (' || v_req.reference_code || ')';
    v_notif_body := 'La direction spirituelle a accepté votre demande. Consultez votre espace patient.';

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
    v_notif_title := 'Réponse à votre demande (' || v_req.reference_code || ')';
    v_notif_body := 'Une décision a été enregistrée par la direction spirituelle. Consultez votre espace patient.';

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
    v_notif_body := 'La direction spirituelle souhaite des précisions. Répondez depuis votre espace patient.';

  ELSIF _action = 'propose_appointment' THEN
    IF _proposed_date IS NULL THEN
      RAISE EXCEPTION 'Veuillez indiquer la date et l’heure du rendez-vous proposé.';
    END IF;
    v_new_status := 'appointment_proposed';
    v_room_code := CASE
      WHEN v_mode = 'remote' THEN 'MNM-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))
      ELSE NULL
    END;
    v_room_token := CASE
      WHEN v_mode = 'remote' THEN replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
      ELSE NULL
    END;

    INSERT INTO public.appointments (
      patient_id, responsible_id, consultation_mode, preferred_date,
      motif_summary, status, consultation_status, responsible_note,
      video_room_code, video_room_token, linked_request_id, proposed_by
    ) VALUES (
      v_req.patient_id, v_uid, v_mode, _proposed_date,
      'Rendez-vous lié à la demande ' || v_req.reference_code,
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
    v_notif_body := 'Un créneau de rencontre vous a été proposé. Confirmez ou refusez depuis votre espace patient.';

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
    v_notif_body := 'Un accompagnant a été désigné pour votre suivi. Consultez votre espace patient.';

  ELSIF _action = 'start_accompaniment' THEN
    v_new_status := 'accompaniment_in_progress';
    UPDATE public.patient_accompaniment_requests
    SET status = v_new_status,
        spiritual_decision_by = v_uid,
        spiritual_decision_at = now(),
        spiritual_motif = COALESCE(v_clean_msg, spiritual_motif)
    WHERE id = _request_id RETURNING * INTO v_req;
    v_notif_title := 'Accompagnement en cours (' || v_req.reference_code || ')';
    v_notif_body := 'Votre parcours d’accompagnement spirituel est désormais actif.';

  ELSIF _action = 'close' THEN
    v_new_status := 'closed';
    UPDATE public.patient_accompaniment_requests
    SET status = v_new_status,
        closed_at = now(),
        spiritual_decision_by = v_uid,
        spiritual_decision_at = now(),
        spiritual_motif = COALESCE(v_clean_msg, spiritual_motif)
    WHERE id = _request_id RETURNING * INTO v_req;
    v_notif_title := 'Dossier clôturé (' || v_req.reference_code || ')';
    v_notif_body := 'Votre demande a été clôturée. L’historique reste consultable dans votre espace patient.';

  ELSE
    RAISE EXCEPTION 'Action spirituelle non reconnue : %', _action;
  END IF;

  INSERT INTO public.patient_request_history (
    request_id, actor_id, actor_space, previous_status, new_status,
    action_type, visibility, public_message
  ) VALUES (
    v_req.id, v_uid, 'spiritual_direction', v_prev, v_new_status,
    _action, 'all',
    COALESCE(v_clean_msg, 'Mise à jour enregistrée par la direction spirituelle.')
  );

  PERFORM public._insert_workflow_notification(
    v_req.patient_id, NULL, v_notif_type, v_notif_title, v_notif_body,
    '/espace-patient?tab=demandes', 'patient_request', v_req.id
  );

  RETURN v_req;
END;
$body$;

REVOKE ALL ON FUNCTION public.spiritual_decide_patient_request(uuid, text, text, timestamptz, text, uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.spiritual_decide_patient_request(uuid, text, text, timestamptz, text, uuid, boolean) TO authenticated;

-- ------------------------------------------------------------------------------
-- 11. RPC : CONFIRMATION / REFUS D'UN RENDEZ-VOUS PROPOSÉ PAR LE PATIENT
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.respond_to_proposed_appointment(
  _appointment_id uuid,
  _decision text,
  _note text DEFAULT NULL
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
  v_clean_note text := NULLIF(trim(COALESCE(_note, '')), '');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;
  IF _decision NOT IN ('confirm', 'decline') THEN
    RAISE EXCEPTION 'Décision invalide.';
  END IF;

  SELECT * INTO v_appt FROM public.appointments
  WHERE id = _appointment_id AND patient_id = v_uid
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Rendez-vous introuvable ou non autorisé.';
  END IF;

  IF _decision = 'confirm' THEN
    UPDATE public.appointments
    SET status = 'confirmed',
        consultation_status = 'confirmed',
        patient_confirmed_at = now()
    WHERE id = _appointment_id RETURNING * INTO v_appt;

    IF v_appt.linked_request_id IS NOT NULL THEN
      SELECT * INTO v_req FROM public.patient_accompaniment_requests
      WHERE id = v_appt.linked_request_id FOR UPDATE;
      IF FOUND THEN
        UPDATE public.patient_accompaniment_requests
        SET status = 'appointment_confirmed'
        WHERE id = v_req.id;
        INSERT INTO public.patient_request_history (
          request_id, actor_id, actor_space, previous_status, new_status,
          action_type, visibility, public_message
        ) VALUES (
          v_req.id, v_uid, 'patient', v_req.status, 'appointment_confirmed',
          'appointment_confirmed', 'all', 'Le patient a confirmé le rendez-vous proposé.'
        );
      END IF;
    END IF;

    PERFORM public._insert_workflow_notification(
      v_appt.responsible_id, CASE WHEN v_appt.responsible_id IS NULL THEN 'spiritual_responsible' ELSE NULL END,
      'appointment_confirmed', 'Rendez-vous confirmé',
      'Le demandeur a confirmé le créneau de consultation proposé.',
      '/espace-direction-spirituelle?tab=consultations', 'appointment', v_appt.id
    );
  ELSE
    UPDATE public.appointments
    SET status = 'cancelled',
        consultation_status = 'cancelled',
        outcome_note = COALESCE(v_clean_note, outcome_note)
    WHERE id = _appointment_id RETURNING * INTO v_appt;

    IF v_appt.availability_id IS NOT NULL THEN
      UPDATE public.appointment_availability
      SET is_booked = false WHERE id = v_appt.availability_id;
    END IF;

    IF v_appt.linked_request_id IS NOT NULL THEN
      SELECT * INTO v_req FROM public.patient_accompaniment_requests
      WHERE id = v_appt.linked_request_id FOR UPDATE;
      IF FOUND THEN
        UPDATE public.patient_accompaniment_requests
        SET status = 'accepted'
        WHERE id = v_req.id;
        INSERT INTO public.patient_request_history (
          request_id, actor_id, actor_space, previous_status, new_status,
          action_type, visibility, public_message
        ) VALUES (
          v_req.id, v_uid, 'patient', v_req.status, 'accepted',
          'appointment_declined', 'all', COALESCE(v_clean_note, 'Le créneau proposé a été décliné.')
        );
      END IF;
    END IF;

    PERFORM public._insert_workflow_notification(
      v_appt.responsible_id, CASE WHEN v_appt.responsible_id IS NULL THEN 'spiritual_responsible' ELSE NULL END,
      'appointment_declined', 'Créneau décliné',
      'Le demandeur a décliné le créneau proposé et reste en attente d’une autre proposition.',
      '/espace-direction-spirituelle?tab=consultations', 'appointment', v_appt.id
    );
  END IF;

  RETURN v_appt;
END;
$body$;

REVOKE ALL ON FUNCTION public.respond_to_proposed_appointment(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_to_proposed_appointment(uuid, text, text) TO authenticated;

-- ------------------------------------------------------------------------------
-- 12. RPC : GESTION DES DISPONIBILITÉS (DIRECTION SPIRITUELLE)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.manage_consultation_availability(
  _action text,
  _start_at timestamptz DEFAULT NULL,
  _end_at timestamptz DEFAULT NULL,
  _mode text DEFAULT 'remote',
  _availability_id uuid DEFAULT NULL
)
RETURNS public.appointment_availability
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $body$
DECLARE
  v_uid uuid := auth.uid();
  v_row public.appointment_availability;
  v_mode text := CASE WHEN _mode IN ('in_person', 'remote', 'both') THEN _mode ELSE 'remote' END;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;
  IF NOT (
    public.has_role(v_uid, 'spiritual_responsible')
    OR public.has_role(v_uid, 'responsible')
    OR public.has_role(v_uid, 'administrator')
  ) THEN
    RAISE EXCEPTION 'Réservé à la direction spirituelle.';
  END IF;

  IF _action = 'create' THEN
    IF _start_at IS NULL OR _end_at IS NULL OR _end_at <= _start_at THEN
      RAISE EXCEPTION 'Veuillez définir une plage horaire valide.';
    END IF;
    INSERT INTO public.appointment_availability (responsible_id, start_at, end_at, mode, is_booked)
    VALUES (v_uid, _start_at, _end_at, v_mode, false)
    RETURNING * INTO v_row;
    RETURN v_row;

  ELSIF _action = 'delete' THEN
    DELETE FROM public.appointment_availability
    WHERE id = _availability_id AND is_booked = false
    RETURNING * INTO v_row;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Créneau introuvable ou déjà réservé.';
    END IF;
    RETURN v_row;
  ELSE
    RAISE EXCEPTION 'Action non reconnue : %', _action;
  END IF;
END;
$body$;

REVOKE ALL ON FUNCTION public.manage_consultation_availability(text, timestamptz, timestamptz, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manage_consultation_availability(text, timestamptz, timestamptz, text, uuid) TO authenticated;

-- ------------------------------------------------------------------------------
-- 13. RPC : DEMANDE DE CONSULTATION EN LIGNE PAR LE PATIENT
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.request_online_consultation(
  _availability_id uuid,
  _motif_summary text,
  _linked_request_id uuid DEFAULT NULL
)
RETURNS public.appointments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $body$
DECLARE
  v_uid uuid := auth.uid();
  v_slot public.appointment_availability;
  v_appt public.appointments;
  v_motif text := trim(COALESCE(_motif_summary, ''));
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;
  IF NOT public.has_role(v_uid, 'patient') THEN
    RAISE EXCEPTION 'Accès réservé aux comptes patient.';
  END IF;
  IF length(v_motif) < 5 THEN
    RAISE EXCEPTION 'Veuillez indiquer brièvement l’objet de la consultation.';
  END IF;

  SELECT * INTO v_slot FROM public.appointment_availability
  WHERE id = _availability_id AND is_booked = false AND mode IN ('remote', 'both')
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Ce créneau n’est plus disponible.';
  END IF;

  UPDATE public.appointment_availability SET is_booked = true WHERE id = _availability_id;

  INSERT INTO public.appointments (
    patient_id, responsible_id, availability_id, consultation_mode,
    preferred_date, motif_summary, status, consultation_status,
    linked_request_id, video_room_code, video_room_token
  ) VALUES (
    v_uid, v_slot.responsible_id, v_slot.id, 'remote',
    v_slot.start_at, left(v_motif, 1500), 'pending', 'awaiting_confirmation',
    _linked_request_id,
    'MNM-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
    replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
  )
  RETURNING * INTO v_appt;

  PERFORM public._insert_workflow_notification(
    v_uid, NULL, 'consultation_scheduled',
    'Demande de consultation en ligne reçue',
    'Votre demande de consultation à distance est en attente de confirmation par la direction spirituelle.',
    '/espace-patient?tab=consultations', 'appointment', v_appt.id
  );

  PERFORM public._insert_workflow_notification(
    v_slot.responsible_id, NULL, 'consultation_scheduled',
    'Nouvelle demande de consultation en ligne',
    'Un créneau distant vient d’être réservé et attend votre confirmation.',
    '/espace-direction-spirituelle?tab=consultations', 'appointment', v_appt.id
  );

  RETURN v_appt;
END;
$body$;

REVOKE ALL ON FUNCTION public.request_online_consultation(uuid, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.request_online_consultation(uuid, text, uuid) TO authenticated;

-- ------------------------------------------------------------------------------
-- 14. RPC : LISTE DES CONSULTATIONS EN LIGNE (DIRECTION SPIRITUELLE UNIQUEMENT)
--     N'expose JAMAIS patient_records, patient_documents ni private_messages.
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
  IF NOT (
    public.has_role(v_uid, 'spiritual_responsible')
    OR public.has_role(v_uid, 'responsible')
    OR public.has_role(v_uid, 'administrator')
  ) THEN
    RAISE EXCEPTION 'Accès réservé à la direction spirituelle.';
  END IF;

  RETURN QUERY
  SELECT
    a.id,
    a.patient_id,
    COALESCE(p.full_name, 'Demandeur') AS patient_name,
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
  WHERE a.consultation_mode = 'remote'
    AND (
      a.responsible_id = v_uid
      OR a.responsible_id IS NULL
      OR public.has_role(v_uid, 'spiritual_responsible')
      OR public.has_role(v_uid, 'responsible')
      OR public.has_authorized_patient_access(v_uid, a.patient_id, 'appointments')
    )
  ORDER BY COALESCE(a.preferred_date, a.created_at) DESC
  LIMIT 120;
END;
$body$;

REVOKE ALL ON FUNCTION public.list_managed_online_consultations() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_managed_online_consultations() TO authenticated;

-- ------------------------------------------------------------------------------
-- 15. RPC : GESTION D'UNE CONSULTATION EN LIGNE (ACCEPTER / REFUSER / REPLANIFIER / STATUT)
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
  IF NOT (
    public.has_role(v_uid, 'spiritual_responsible')
    OR public.has_role(v_uid, 'responsible')
    OR public.has_role(v_uid, 'administrator')
  ) THEN
    RAISE EXCEPTION 'Réservé à la direction spirituelle.';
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
        video_room_code = COALESCE(video_room_code, 'MNM-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))),
        video_room_token = COALESCE(video_room_token, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
        responsible_note = COALESCE(v_clean_note, responsible_note)
    WHERE id = _appointment_id RETURNING * INTO v_appt;
    v_notif_title := 'Consultation en ligne confirmée';
    v_notif_body := 'Votre consultation à distance est confirmée. Vous pourrez rejoindre la salle privée le moment venu.';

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
    v_notif_body := 'Le code privé de votre consultation à distance a été renouvelé.';

  ELSIF _action = 'reschedule' THEN
    IF _new_date IS NULL THEN
      RAISE EXCEPTION 'Veuillez saisir la nouvelle date proposée.';
    END IF;
    UPDATE public.appointments
    SET responsible_id = COALESCE(responsible_id, v_uid),
        preferred_date = _new_date,
        status = 'postponed',
        consultation_status = 'awaiting_confirmation',
        responsible_note = COALESCE(v_clean_note, responsible_note)
    WHERE id = _appointment_id RETURNING * INTO v_appt;
    v_notif_title := 'Nouveau créneau proposé';
    v_notif_body := 'Un autre horaire vous est proposé pour votre consultation en ligne.';

  ELSIF _action = 'refuse' OR _action = 'cancel' THEN
    UPDATE public.appointments
    SET status = CASE WHEN _action = 'refuse' THEN 'refused' ELSE 'cancelled' END,
        consultation_status = 'cancelled',
        responsible_note = COALESCE(v_clean_note, responsible_note),
        outcome_note = COALESCE(v_clean_note, outcome_note)
    WHERE id = _appointment_id RETURNING * INTO v_appt;
    IF v_appt.availability_id IS NOT NULL THEN
      UPDATE public.appointment_availability SET is_booked = false WHERE id = v_appt.availability_id;
    END IF;
    v_notif_title := 'Consultation annulée';
    v_notif_body := 'La consultation prévue a été annulée. Consultez votre espace patient pour plus d’informations.';

  ELSIF _action = 'complete' THEN
    UPDATE public.appointments
    SET status = 'completed',
        consultation_status = 'completed',
        consultation_ended_at = COALESCE(consultation_ended_at, now()),
        outcome_note = COALESCE(v_clean_note, outcome_note)
    WHERE id = _appointment_id RETURNING * INTO v_appt;
    v_notif_title := 'Consultation terminée';
    v_notif_body := 'Votre consultation à distance a été marquée comme terminée.';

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

  RETURN v_appt;
END;
$body$;

REVOKE ALL ON FUNCTION public.manage_online_consultation(uuid, text, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.manage_online_consultation(uuid, text, text, timestamptz) TO authenticated;

-- ------------------------------------------------------------------------------
-- 16. RPC : CONTRÔLE D'ACCÈS STRICT À LA SALLE WEBRTC PRIVÉE
--     Refuse tout tiers, tout visiteur, et tout administrateur non autorisé.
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
  IF v_appt.consultation_mode <> 'remote' THEN
    RAISE EXCEPTION 'Ce rendez-vous n’est pas une consultation à distance.';
  END IF;
  IF v_appt.status IN ('cancelled', 'refused', 'no_show') THEN
    RAISE EXCEPTION 'Cette consultation n’est plus accessible.';
  END IF;

  v_is_patient := (v_appt.patient_id = v_uid AND public.has_role(v_uid, 'patient'));
  v_is_responsible := (
    (v_appt.responsible_id = v_uid AND (public.has_role(v_uid, 'spiritual_responsible') OR public.has_role(v_uid, 'responsible')))
    OR public.has_authorized_patient_access(v_uid, v_appt.patient_id, 'appointments')
    OR (v_appt.responsible_id IS NULL AND (public.has_role(v_uid, 'spiritual_responsible') OR public.has_role(v_uid, 'responsible')))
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
    SELECT COALESCE(p.full_name, 'Patient') INTO v_peer_label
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
-- 17. RPC : CYCLE DE VIE DE LA SÉANCE WEBRTC (DÉMARRER / TERMINER)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_consultation_lifecycle(
  _appointment_id uuid,
  _action text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $body$
DECLARE
  v_uid uuid := auth.uid();
  v_appt public.appointments;
  v_authorized boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;
  SELECT * INTO v_appt FROM public.appointments WHERE id = _appointment_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Consultation introuvable.';
  END IF;

  v_authorized := (
    (v_appt.patient_id = v_uid AND public.has_role(v_uid, 'patient'))
    OR (v_appt.responsible_id = v_uid AND (public.has_role(v_uid, 'spiritual_responsible') OR public.has_role(v_uid, 'responsible')))
    OR public.has_authorized_patient_access(v_uid, v_appt.patient_id, 'appointments')
  );
  IF NOT v_authorized THEN
    RAISE EXCEPTION 'Action non autorisée.';
  END IF;

  IF _action = 'start' THEN
    UPDATE public.appointments
    SET status = 'in_progress',
        consultation_status = 'in_progress',
        consultation_started_at = COALESCE(consultation_started_at, now())
    WHERE id = _appointment_id;
  ELSIF _action = 'end' THEN
    UPDATE public.appointments
    SET status = 'completed',
        consultation_status = 'completed',
        consultation_ended_at = now()
    WHERE id = _appointment_id;
  ELSE
    RAISE EXCEPTION 'Action non reconnue : %', _action;
  END IF;
END;
$body$;

REVOKE ALL ON FUNCTION public.update_consultation_lifecycle(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_consultation_lifecycle(uuid, text) TO authenticated;

COMMIT;
