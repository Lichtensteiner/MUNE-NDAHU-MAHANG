-- ==============================================================================
-- MIGRATION 202612280001 : TABLES CIBLÉES DE L'ESPACE PATIENT CONFIDENTIEL
-- Projet : MUNE NDAHU MAHANG — Institution : C.I.T.R.A.B. (Ntoum, Gabon)
--
-- PÉRIMÈTRE STRICT (EXACTEMENT 5 TABLES CRÉÉES, AUCUNE AUTRE) :
--   1. public.appointment_availability
--   2. public.appointments
--   3. public.patient_records
--   4. public.patient_documents
--   5. public.private_messages
--
-- GARANTIES DE SÉCURITÉ & COMPATIBILITÉ :
--   • 100 % autonome, additive, idempotente, réexécutable et non destructive.
--   • Transaction atomique unique (BEGIN; ... COMMIT;).
--   • Ne modifie aucune table existante (profiles, user_roles, media_items,
--     site_contents, site_settings, community, messaging, etc.).
--   • Ne supprime aucune donnée, aucun compte, aucun message ni historique.
--   • Confidentialité stricte : un patient accède uniquement à ses propres données.
--   • ZÉRO accès automatique pour administrator, spiritual_responsible ou responsible.
--   • Réutilise exactement la signature 3 paramètres de 202612270001 :
--       public.has_authorized_patient_access(_actor_id uuid, _patient_id uuid, _scope text)
--     Si 202612270001 n'a pas encore été exécutée, crée une version fail-closed
--     qui retourne false par défaut (et s'active automatiquement dès que
--     patient_care_assignments / patient_access_requests existeront).
--   • Aucune table confidentielle n'est exposée dans supabase_realtime.
--   • Accès anon totalement révoqué sur les 5 tables.
--
-- À exécuter MANUELLEMENT dans Supabase → SQL Editor après sauvegarde.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 0. VÉRIFICATION DES PRÉREQUIS DU SOCLE (202612170001)
-- ------------------------------------------------------------------------------
DO $do$
BEGIN
  IF to_regclass('public.profiles') IS NULL THEN
    RAISE EXCEPTION 'Prérequis manquant : table public.profiles absente. Exécutez d''abord 202612170001_google_auth_and_members.sql.';
  END IF;

  IF to_regclass('public.user_roles') IS NULL THEN
    RAISE EXCEPTION 'Prérequis manquant : table public.user_roles absente. Exécutez d''abord 202612170001_google_auth_and_members.sql.';
  END IF;

  IF to_regprocedure('public.has_role(uuid,text)') IS NULL THEN
    RAISE EXCEPTION 'Prérequis manquant : fonction public.has_role(uuid, text) absente. Exécutez d''abord 202612170001_google_auth_and_members.sql.';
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
    RAISE NOTICE '[OK] Fonction public.touch_updated_at() créée.';
  END IF;

  RAISE NOTICE '[OK] Prérequis du socle (profiles, user_roles, has_role, touch_updated_at) vérifiés.';
END;
$do$;

-- ------------------------------------------------------------------------------
-- 1. CONTRÔLE D'AUTORISATION PATIENT (FAIL-CLOSED, SANS CRÉER DE TABLE SUPPLÉMENTAIRE)
--    Signature strictement identique à 202612270001 :
--      public.has_authorized_patient_access(_actor_id uuid, _patient_id uuid, _scope text)
--    • Si déjà définie (202612270001 installée) : conservée intacte.
--    • Sinon : retourne false tant qu'aucune autorisation nominative explicite
--      n'existe dans patient_care_assignments ou patient_access_requests.
-- ------------------------------------------------------------------------------
DO $do$
BEGIN
  IF to_regprocedure('public.has_authorized_patient_access(uuid,uuid,text)') IS NOT NULL THEN
    RAISE NOTICE '[CONSERVÉ] public.has_authorized_patient_access(uuid, uuid, text) déjà présente.';
  ELSE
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

        -- Aucun accès automatique pour administrator, spiritual_responsible ou responsible
        RETURN false;
      END;
      $body$;
    $fn$;

    EXECUTE 'REVOKE ALL ON FUNCTION public.has_authorized_patient_access(uuid, uuid, text) FROM PUBLIC';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.has_authorized_patient_access(uuid, uuid, text) TO authenticated';
    RAISE NOTICE '[OK] public.has_authorized_patient_access(uuid, uuid, text) créée (mode fail-closed strict).';
  END IF;
END;
$do$;

-- ------------------------------------------------------------------------------
-- 2. CRÉATION IDEMPOTENTE DES 5 TABLES DE L'ESPACE PATIENT
--    Colonnes vérifiées avec platformService.ts, PatientSpacePage.tsx,
--    src/types/domain.ts et src/utils/validation.ts.
-- ------------------------------------------------------------------------------

-- 2.1 public.appointment_availability (créée en premier : référencée par appointments)
CREATE TABLE IF NOT EXISTS public.appointment_availability (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  responsible_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  start_at timestamptz NOT NULL,
  end_at timestamptz NOT NULL,
  mode text NOT NULL DEFAULT 'both'
    CHECK (mode IN ('in_person', 'remote', 'both')),
  is_booked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_appointment_availability_window CHECK (end_at > start_at)
);

CREATE INDEX IF NOT EXISTS idx_appointment_availability_open_start
  ON public.appointment_availability (is_booked, start_at);

-- 2.2 public.appointments
CREATE TABLE IF NOT EXISTS public.appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  responsible_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  availability_id uuid REFERENCES public.appointment_availability(id) ON DELETE SET NULL,
  consultation_mode text NOT NULL
    CHECK (consultation_mode IN ('in_person', 'remote')),
  preferred_date timestamptz,
  motif_summary text NOT NULL
    CHECK (length(trim(motif_summary)) > 0 AND length(motif_summary) <= 1500),
  status text NOT NULL DEFAULT 'pending'
    CHECK (
      status IN (
        'pending',
        'accepted',
        'postponed',
        'refused',
        'awaiting_payment',
        'paid',
        'confirmed',
        'completed',
        'cancelled'
      )
    ),
  responsible_note text
    CHECK (responsible_note IS NULL OR length(responsible_note) <= 1500),
  video_room_code text
    CHECK (video_room_code IS NULL OR length(video_room_code) <= 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_appointments_patient_created
  ON public.appointments (patient_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_appointments_status_created
  ON public.appointments (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_appointments_availability
  ON public.appointments (availability_id)
  WHERE availability_id IS NOT NULL;

-- 2.3 public.patient_records (UNIQUE sur patient_id pour upsert onConflict: 'patient_id')
CREATE TABLE IF NOT EXISTS public.patient_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  is_adult_attested boolean NOT NULL DEFAULT false,
  intake_notes text
    CHECK (intake_notes IS NULL OR length(intake_notes) <= 3000),
  spiritual_guidance text
    CHECK (spiritual_guidance IS NULL OR length(spiritual_guidance) <= 4000),
  follow_up_instructions text
    CHECK (follow_up_instructions IS NULL OR length(follow_up_instructions) <= 4000),
  validated_by_responsible uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2.4 public.patient_documents
CREATE TABLE IF NOT EXISTS public.patient_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL
    CHECK (length(trim(title)) > 0 AND length(title) <= 180),
  document_type text NOT NULL
    CHECK (document_type IN ('consigne', 'compte_rendu', 'piece_jointe')),
  storage_path text NOT NULL
    CHECK (length(trim(storage_path)) > 0 AND storage_path NOT LIKE '%..%'),
  authorized_for_patient boolean NOT NULL DEFAULT true,
  uploaded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_patient_documents_patient_created
  ON public.patient_documents (patient_id, created_at DESC);

-- 2.5 public.private_messages (compatible avec 'responsible' et 'spiritual_responsible')
CREATE TABLE IF NOT EXISTS public.private_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  sender_role text NOT NULL
    CHECK (sender_role IN ('patient', 'responsible', 'spiritual_responsible')),
  body text NOT NULL
    CHECK (length(trim(body)) > 0 AND length(body) <= 3000),
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_private_messages_patient_created
  ON public.private_messages (patient_id, created_at ASC);

-- Si private_messages existait déjà avec une ancienne contrainte sans 'spiritual_responsible',
-- on ne casse rien : on l'élargit uniquement après contrôle des lignes existantes.
DO $do$
DECLARE
  v_def text;
  v_bad bigint;
BEGIN
  SELECT pg_get_constraintdef(c.oid) INTO v_def
  FROM pg_constraint c
  WHERE c.conrelid = 'public.private_messages'::regclass
    AND c.conname = 'private_messages_sender_role_check'
    AND c.contype = 'c';

  IF v_def IS NOT NULL AND v_def NOT ILIKE '%spiritual_responsible%' THEN
    SELECT count(*) INTO v_bad
    FROM public.private_messages
    WHERE sender_role NOT IN ('patient', 'responsible', 'spiritual_responsible');

    IF v_bad = 0 THEN
      EXECUTE 'ALTER TABLE public.private_messages DROP CONSTRAINT IF EXISTS private_messages_sender_role_check';
      EXECUTE $sql$
        ALTER TABLE public.private_messages
          ADD CONSTRAINT private_messages_sender_role_check
          CHECK (sender_role IN ('patient', 'responsible', 'spiritual_responsible'))
      $sql$;
      RAISE NOTICE '[OK] Contrainte private_messages_sender_role_check étendue (spiritual_responsible inclus).';
    END IF;
  END IF;
END;
$do$;

-- ------------------------------------------------------------------------------
-- 3. TRIGGERS updated_at & ANTI-FALSIFICATION DES CHAMPS RÉSERVÉS
-- ------------------------------------------------------------------------------

DROP TRIGGER IF EXISTS trg_appointments_updated_at ON public.appointments;
CREATE TRIGGER trg_appointments_updated_at
  BEFORE UPDATE ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

DROP TRIGGER IF EXISTS trg_patient_records_updated_at ON public.patient_records;
CREATE TRIGGER trg_patient_records_updated_at
  BEFORE UPDATE ON public.patient_records
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

-- Empêche un patient (ou tout compte non habilité nominativement) de falsifier
-- les champs réservés à l'accompagnant autorisé sur patient_records.
CREATE OR REPLACE FUNCTION public.guard_patient_record_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT (
    NEW.patient_id <> auth.uid()
    AND public.has_authorized_patient_access(auth.uid(), NEW.patient_id, 'records')
  ) THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.spiritual_guidance IS NOT NULL
         OR NEW.follow_up_instructions IS NOT NULL
         OR NEW.validated_by_responsible IS NOT NULL THEN
        RAISE EXCEPTION 'Seul un accompagnant explicitement autorisé peut renseigner l orientation ou la validation du dossier patient.';
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.patient_id IS DISTINCT FROM OLD.patient_id
         OR NEW.spiritual_guidance IS DISTINCT FROM OLD.spiritual_guidance
         OR NEW.follow_up_instructions IS DISTINCT FROM OLD.follow_up_instructions
         OR NEW.validated_by_responsible IS DISTINCT FROM OLD.validated_by_responsible THEN
        RAISE EXCEPTION 'Modification interdite des champs réservés à l accompagnant autorisé.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS trg_guard_patient_record_columns ON public.patient_records;
CREATE TRIGGER trg_guard_patient_record_columns
  BEFORE INSERT OR UPDATE ON public.patient_records
  FOR EACH ROW EXECUTE FUNCTION public.guard_patient_record_columns();

-- Empêche un patient de forcer un rendez-vous à confirmed/paid/completed ou de forger video_room_code.
CREATE OR REPLACE FUNCTION public.guard_appointment_sensitive_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $fn$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF NOT (
    NEW.patient_id <> auth.uid()
    AND public.has_authorized_patient_access(auth.uid(), NEW.patient_id, 'appointments')
  ) THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.status IS DISTINCT FROM 'pending'
         OR NEW.responsible_id IS NOT NULL
         OR NEW.responsible_note IS NOT NULL
         OR NEW.video_room_code IS NOT NULL THEN
        RAISE EXCEPTION 'Un rendez-vous soumis par un patient doit démarrer en attente sans validation ni lien vidéo.';
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      IF NEW.patient_id IS DISTINCT FROM OLD.patient_id
         OR NEW.responsible_id IS DISTINCT FROM OLD.responsible_id
         OR NEW.responsible_note IS DISTINCT FROM OLD.responsible_note
         OR NEW.video_room_code IS DISTINCT FROM OLD.video_room_code
         OR (NEW.status IS DISTINCT FROM OLD.status AND NEW.status <> 'cancelled') THEN
        RAISE EXCEPTION 'Seul un accompagnant explicitement autorisé peut modifier le statut, la note ou le lien vidéo d un rendez-vous.';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$fn$;

DROP TRIGGER IF EXISTS trg_guard_appointment_sensitive_columns ON public.appointments;
CREATE TRIGGER trg_guard_appointment_sensitive_columns
  BEFORE INSERT OR UPDATE ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.guard_appointment_sensitive_columns();

-- ------------------------------------------------------------------------------
-- 4. PRIVILÈGES SQL MINIMAUX (DÉFENSE EN PROFONDEUR : AUCUN ACCÈS anon)
-- ------------------------------------------------------------------------------
REVOKE ALL ON TABLE public.appointment_availability FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.appointments FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.patient_records FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.patient_documents FROM PUBLIC, anon;
REVOKE ALL ON TABLE public.private_messages FROM PUBLIC, anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.appointment_availability TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.appointments TO authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.patient_records TO authenticated;
GRANT SELECT, INSERT ON TABLE public.patient_documents TO authenticated;
GRANT SELECT, INSERT ON TABLE public.private_messages TO authenticated;

-- ------------------------------------------------------------------------------
-- 5. ROW LEVEL SECURITY (RLS) STRICTE & CONFIDENTIELLE
--    • Patient : accès exclusif à ses propres enregistrements (avec rôle 'patient').
--    • Accompagnant tiers : uniquement si has_authorized_patient_access(...) = true.
--    • administrator / spiritual_responsible / responsible : AUCUN accès automatique.
-- ------------------------------------------------------------------------------
ALTER TABLE public.appointment_availability ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.private_messages ENABLE ROW LEVEL SECURITY;

-- 5.1 appointment_availability (créneaux publics aux authentifiés, aucune donnée patient)
DROP POLICY IF EXISTS "availability_select_authenticated" ON public.appointment_availability;
CREATE POLICY "availability_select_authenticated"
  ON public.appointment_availability
  FOR SELECT TO authenticated
  USING (true);

DROP POLICY IF EXISTS "availability_manage_responsible" ON public.appointment_availability;
CREATE POLICY "availability_manage_responsible"
  ON public.appointment_availability
  FOR ALL TO authenticated
  USING (
    responsible_id = auth.uid()
    AND (
      public.has_role(auth.uid(), 'spiritual_responsible')
      OR public.has_role(auth.uid(), 'responsible')
    )
  )
  WITH CHECK (
    responsible_id = auth.uid()
    AND (
      public.has_role(auth.uid(), 'spiritual_responsible')
      OR public.has_role(auth.uid(), 'responsible')
    )
  );

-- 5.2 appointments
DROP POLICY IF EXISTS "appointments_select_patient_or_responsible" ON public.appointments;
DROP POLICY IF EXISTS "appointments_select_patient_or_authorized" ON public.appointments;
DROP POLICY IF EXISTS "appointments_select_owner_or_authorized" ON public.appointments;
DROP POLICY IF EXISTS "appointments_insert_patient" ON public.appointments;
DROP POLICY IF EXISTS "appointments_update_patient_or_responsible" ON public.appointments;
DROP POLICY IF EXISTS "appointments_update_patient_or_authorized" ON public.appointments;
DROP POLICY IF EXISTS "appointments_update_owner_or_authorized" ON public.appointments;

CREATE POLICY "appointments_select_patient_or_authorized"
  ON public.appointments
  FOR SELECT TO authenticated
  USING (
    (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
    OR public.has_authorized_patient_access(auth.uid(), patient_id, 'appointments')
  );

CREATE POLICY "appointments_insert_patient"
  ON public.appointments
  FOR INSERT TO authenticated
  WITH CHECK (
    patient_id = auth.uid()
    AND public.has_role(auth.uid(), 'patient')
  );

CREATE POLICY "appointments_update_patient_or_authorized"
  ON public.appointments
  FOR UPDATE TO authenticated
  USING (
    (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
    OR public.has_authorized_patient_access(auth.uid(), patient_id, 'appointments')
  )
  WITH CHECK (
    (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
    OR public.has_authorized_patient_access(auth.uid(), patient_id, 'appointments')
  );

-- 5.3 patient_records (SELECT + INSERT + UPDATE séparés pour compatibilité upsert patient_id)
DROP POLICY IF EXISTS "patient_records_select_owner_or_responsible" ON public.patient_records;
DROP POLICY IF EXISTS "patient_records_select_owner_or_authorized" ON public.patient_records;
DROP POLICY IF EXISTS "patient_records_upsert_owner_or_responsible" ON public.patient_records;
DROP POLICY IF EXISTS "patient_records_upsert_owner_or_authorized" ON public.patient_records;
DROP POLICY IF EXISTS "patient_records_insert_owner_or_authorized" ON public.patient_records;
DROP POLICY IF EXISTS "patient_records_update_owner_or_authorized" ON public.patient_records;

CREATE POLICY "patient_records_select_owner_or_authorized"
  ON public.patient_records
  FOR SELECT TO authenticated
  USING (
    (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
    OR public.has_authorized_patient_access(auth.uid(), patient_id, 'records')
  );

CREATE POLICY "patient_records_insert_owner_or_authorized"
  ON public.patient_records
  FOR INSERT TO authenticated
  WITH CHECK (
    (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
    OR public.has_authorized_patient_access(auth.uid(), patient_id, 'records')
  );

CREATE POLICY "patient_records_update_owner_or_authorized"
  ON public.patient_records
  FOR UPDATE TO authenticated
  USING (
    (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
    OR public.has_authorized_patient_access(auth.uid(), patient_id, 'records')
  )
  WITH CHECK (
    (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
    OR public.has_authorized_patient_access(auth.uid(), patient_id, 'records')
  );

-- 5.4 patient_documents (immuables : aucune politique UPDATE ni DELETE)
DROP POLICY IF EXISTS "patient_documents_select_owner_or_responsible" ON public.patient_documents;
DROP POLICY IF EXISTS "patient_documents_select_owner_or_authorized" ON public.patient_documents;
DROP POLICY IF EXISTS "patient_documents_insert_owner_or_responsible" ON public.patient_documents;
DROP POLICY IF EXISTS "patient_documents_insert_owner_or_authorized" ON public.patient_documents;

CREATE POLICY "patient_documents_select_owner_or_authorized"
  ON public.patient_documents
  FOR SELECT TO authenticated
  USING (
    (
      patient_id = auth.uid()
      AND public.has_role(auth.uid(), 'patient')
      AND authorized_for_patient = true
    )
    OR public.has_authorized_patient_access(auth.uid(), patient_id, 'documents')
  );

CREATE POLICY "patient_documents_insert_owner_or_authorized"
  ON public.patient_documents
  FOR INSERT TO authenticated
  WITH CHECK (
    (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
    OR public.has_authorized_patient_access(auth.uid(), patient_id, 'documents')
  );

-- 5.5 private_messages (échanges confidentiels immuables : aucune politique UPDATE ni DELETE)
DROP POLICY IF EXISTS "private_messages_select_owner_or_responsible" ON public.private_messages;
DROP POLICY IF EXISTS "private_messages_select_owner_or_authorized" ON public.private_messages;
DROP POLICY IF EXISTS "private_messages_insert_owner_or_responsible" ON public.private_messages;
DROP POLICY IF EXISTS "private_messages_insert_owner_or_authorized" ON public.private_messages;

CREATE POLICY "private_messages_select_owner_or_authorized"
  ON public.private_messages
  FOR SELECT TO authenticated
  USING (
    (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
    OR public.has_authorized_patient_access(auth.uid(), patient_id, 'messages')
  );

CREATE POLICY "private_messages_insert_owner_or_authorized"
  ON public.private_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND (
      (
        sender_role = 'patient'
        AND patient_id = auth.uid()
        AND public.has_role(auth.uid(), 'patient')
      )
      OR (
        sender_role IN ('responsible', 'spiritual_responsible')
        AND public.has_authorized_patient_access(auth.uid(), patient_id, 'messages')
      )
    )
  );

-- ------------------------------------------------------------------------------
-- 6. RÉCAPITULATIF DE VÉRIFICATION DANS LE JOURNAL SQL EDITOR
-- ------------------------------------------------------------------------------
DO $do$
BEGIN
  RAISE NOTICE '[OK] Les 5 tables Espace Patient sont prêtes (appointment_availability, appointments, patient_records, patient_documents, private_messages).';
  RAISE NOTICE '[OK] RLS activée, accès anon révoqué, zéro accès automatique administrateur/responsable spirituel.';
END;
$do$;

COMMIT;
