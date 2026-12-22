-- ==============================================================================
-- MIGRATION 202612270001 : RBAC 5 RÔLES OFFICIELS, ÉGALITÉ DE DIRECTION,
-- CONFIDENTIALITÉ STRICTE PATIENTS & JOURNAL D'AUDIT IMMUABLE
-- Projet : MUNE NDAHU MAHANG — Institution : C.I.T.R.A.B. (Ntoum, Gabon)
--
-- VERSION ADAPTATIVE & TRANSACTIONNELLE (SANS TABLE FACTICE) :
--   • Vérifie l'existence réelle de chaque table (to_regclass) et de chaque
--     colonne (information_schema.columns) avant toute opération UPDATE,
--     ALTER TABLE, DROP/CREATE POLICY, TRIGGER ou FUNCTION.
--   • Ne crée JAMAIS artificiellement une table absente (ex. public.notifications
--     si 202612180001 n'a pas été exécutée).
--   • Corrige le nom de table IA : public.ai_knowledge_items (et non
--     public.ai_knowledge_base).
--   • Supprime également l'ancienne politique permissive media_items_manage_admin
--     (qui permettait DELETE aux éditeurs dans 202612170003).
--   • Aucune suppression de compte, profil, message, dossier ou historique.
--   • Seules les 4 nouvelles tables de gouvernance/audit propres à cette
--     migration sont créées (audit_logs, direction_change_requests,
--     patient_care_assignments, patient_access_requests).
--   • Rollback complet correspondant :
--       202612270001_rbac_five_roles_and_audit.down.sql
--
-- IMPORTANT : NE PAS EXÉCUTER SANS SAUVEGARDE PRÉALABLE ET REVUE EXPLICITE.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 0. PRÉREQUIS CŒUR STRICT (profiles & user_roles indispensables au RBAC)
-- ------------------------------------------------------------------------------
DO $do$
BEGIN
  IF to_regclass('public.profiles') IS NULL THEN
    RAISE EXCEPTION 'Table cœur manquante : public.profiles (exécutez d’abord 202612170001_google_auth_and_members.sql).';
  END IF;
  IF to_regclass('public.user_roles') IS NULL THEN
    RAISE EXCEPTION 'Table cœur manquante : public.user_roles (exécutez d’abord 202612170001_google_auth_and_members.sql).';
  END IF;
END
$do$;

-- ------------------------------------------------------------------------------
-- 1. MIGRATION SÉCURISÉE DES RÔLES : responsible -> spiritual_responsible
--    Préserve tous les user_id, profils, rôles cumulés et historiques.
-- ------------------------------------------------------------------------------
-- [SCHEMA-CHANGE] Lève toute contrainte CHECK sur public.user_roles.role.
DO $do$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
    JOIN pg_namespace n ON n.oid = t.relnamespace
    WHERE n.nspname = 'public'
      AND t.relname = 'user_roles'
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ~* '\mrole\M'
  LOOP
    EXECUTE format('ALTER TABLE public.user_roles DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;
END
$do$;

-- [DATA-UPDATE] Garantir qu'aucun compte portant uniquement 'visitor' ne reste sans rôle.
INSERT INTO public.user_roles (user_id, role, granted_by, created_at)
SELECT ur.user_id, 'member', ur.granted_by, ur.created_at
FROM public.user_roles ur
WHERE ur.role = 'visitor'
ON CONFLICT (user_id, role) DO NOTHING;

-- [DATA-UPDATE] Copier tout rôle 'responsible' vers 'spiritual_responsible'.
INSERT INTO public.user_roles (user_id, role, granted_by, created_at)
SELECT ur.user_id, 'spiritual_responsible', ur.granted_by, ur.created_at
FROM public.user_roles ur
WHERE ur.role = 'responsible'
ON CONFLICT (user_id, role) DO NOTHING;

-- [DATA-DELETE-LABEL-ONLY] Retire uniquement les libellés obsolètes après copie.
-- Aucun compte auth.users ni profil public.profiles n'est supprimé.
DELETE FROM public.user_roles WHERE role IN ('responsible', 'visitor');

ALTER TABLE public.user_roles
  ADD CONSTRAINT user_roles_role_check CHECK (
    role IN ('member', 'patient', 'editor', 'spiritual_responsible', 'administrator')
  );

-- [DATA-UPDATE CONDITIONNEL] Harmoniser recipient_role / sender_role uniquement
-- dans les tables réellement présentes avec la colonne correspondante.
DO $do$
DECLARE
  v_con record;
BEGIN
  -- 1a. public.notifications (créée par 202612180001 — optionnelle si non exécutée)
  IF to_regclass('public.notifications') IS NOT NULL AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'notifications' AND column_name = 'recipient_role'
  ) THEN
    UPDATE public.notifications
    SET recipient_role = 'spiritual_responsible'
    WHERE recipient_role = 'responsible';

    FOR v_con IN
      SELECT c.conname FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = 'public' AND t.relname = 'notifications' AND c.contype = 'c'
        AND pg_get_constraintdef(c.oid) ~* '\mrecipient_role\M'
        AND pg_get_constraintdef(c.oid) !~* 'recipient_user_id'
    LOOP
      EXECUTE format('ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS %I', v_con.conname);
    END LOOP;

    ALTER TABLE public.notifications
      ADD CONSTRAINT notifications_recipient_role_check CHECK (
        recipient_role IS NULL
        OR recipient_role IN ('member', 'patient', 'editor', 'spiritual_responsible', 'administrator')
      );
    RAISE NOTICE '[OK] public.notifications.recipient_role harmonisée.';
  ELSE
    RAISE NOTICE '[IGNORÉ] public.notifications absente (ou sans colonne recipient_role) — aucune table créée.';
  END IF;

  -- 1b. public.user_notifications (créée par 202612230001)
  IF to_regclass('public.user_notifications') IS NOT NULL AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user_notifications' AND column_name = 'recipient_role'
  ) THEN
    UPDATE public.user_notifications
    SET recipient_role = 'spiritual_responsible'
    WHERE recipient_role = 'responsible';

    FOR v_con IN
      SELECT c.conname FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = 'public' AND t.relname = 'user_notifications' AND c.contype = 'c'
        AND pg_get_constraintdef(c.oid) ~* '\mrecipient_role\M'
        AND pg_get_constraintdef(c.oid) !~* 'recipient_user_id'
    LOOP
      EXECUTE format('ALTER TABLE public.user_notifications DROP CONSTRAINT IF EXISTS %I', v_con.conname);
    END LOOP;

    ALTER TABLE public.user_notifications
      ADD CONSTRAINT user_notifications_recipient_role_check CHECK (
        recipient_role IS NULL
        OR recipient_role IN ('administrator', 'spiritual_responsible')
      );
    RAISE NOTICE '[OK] public.user_notifications.recipient_role harmonisée.';
  ELSE
    RAISE NOTICE '[IGNORÉ] public.user_notifications absente (ou sans colonne recipient_role).';
  END IF;

  -- 1c. public.location_shares (créée par 202612180001)
  IF to_regclass('public.location_shares') IS NOT NULL AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'location_shares' AND column_name = 'recipient_role'
  ) THEN
    UPDATE public.location_shares
    SET recipient_role = 'spiritual_responsible'
    WHERE recipient_role = 'responsible';

    FOR v_con IN
      SELECT c.conname FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = 'public' AND t.relname = 'location_shares' AND c.contype = 'c'
        AND pg_get_constraintdef(c.oid) ~* '\mrecipient_role\M'
    LOOP
      EXECUTE format('ALTER TABLE public.location_shares DROP CONSTRAINT IF EXISTS %I', v_con.conname);
    END LOOP;

    ALTER TABLE public.location_shares
      ADD CONSTRAINT location_shares_recipient_role_check CHECK (
        recipient_role IN ('spiritual_responsible')
      );
    ALTER TABLE public.location_shares
      ALTER COLUMN recipient_role SET DEFAULT 'spiritual_responsible';
    RAISE NOTICE '[OK] public.location_shares.recipient_role harmonisée.';
  ELSE
    RAISE NOTICE '[IGNORÉ] public.location_shares absente (ou sans colonne recipient_role).';
  END IF;

  -- 1d. public.private_messages (créée par 202612180001)
  IF to_regclass('public.private_messages') IS NOT NULL AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'private_messages' AND column_name = 'sender_role'
  ) THEN
    UPDATE public.private_messages
    SET sender_role = 'spiritual_responsible'
    WHERE sender_role = 'responsible';

    FOR v_con IN
      SELECT c.conname FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = 'public' AND t.relname = 'private_messages' AND c.contype = 'c'
        AND pg_get_constraintdef(c.oid) ~* '\msender_role\M'
    LOOP
      EXECUTE format('ALTER TABLE public.private_messages DROP CONSTRAINT IF EXISTS %I', v_con.conname);
    END LOOP;

    ALTER TABLE public.private_messages
      ADD CONSTRAINT private_messages_sender_role_check CHECK (
        sender_role IN ('patient', 'spiritual_responsible')
      );
    RAISE NOTICE '[OK] public.private_messages.sender_role harmonisée.';
  ELSE
    RAISE NOTICE '[IGNORÉ] public.private_messages absente (ou sans colonne sender_role).';
  END IF;
END
$do$;

-- ------------------------------------------------------------------------------
-- 2. HELPERS CENTRALISÉS (SECURITY DEFINER, SET search_path = public)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_direction_role(_user_id uuid)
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

-- [FUNCTION-CHANGE] Permet aux deux rôles de direction d'inspecter les rôles d'un tiers
-- tout en bloquant l'énumération pour les autres utilisateurs.
CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN _user_id IS NULL OR auth.uid() IS NULL THEN false
    WHEN _user_id <> auth.uid() AND NOT public.is_direction_role(auth.uid()) THEN false
    ELSE EXISTS (
      SELECT 1
      FROM public.user_roles ur
      WHERE ur.user_id = _user_id
        AND ur.role = _role
    )
  END;
$$;

-- ------------------------------------------------------------------------------
-- 3. TABLE CENTRALE IMMUABLE : public.audit_logs
--    [ADDITIVE] Aucune policy INSERT/UPDATE/DELETE côté client.
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_roles text[] NOT NULL DEFAULT '{}',
  target_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  action text NOT NULL CHECK (char_length(trim(action)) > 0 AND char_length(action) <= 100),
  resource_type text NOT NULL CHECK (char_length(trim(resource_type)) > 0 AND char_length(resource_type) <= 80),
  resource_id text,
  previous_value jsonb,
  new_value jsonb,
  justification text,
  is_exceptional boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_target_user ON public.audit_logs (target_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON public.audit_logs (action, created_at DESC);

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "audit_logs_select_direction" ON public.audit_logs;
CREATE POLICY "audit_logs_select_direction"
  ON public.audit_logs FOR SELECT TO authenticated
  USING (public.is_direction_role(auth.uid()));

-- [SECURITY-HARDENING] Immuabilité stricte côté privilèges SQL
REVOKE INSERT, UPDATE, DELETE ON public.audit_logs FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------------------
-- 4. PROTECTION DES COMPTES DE DIRECTION (PROCÉDURE EXCEPTIONNELLE AUDITÉE)
--    [ADDITIVE] Double contrôle (principe des quatre yeux) pour tout retrait,
--    suspension ou archivage d'un compte de direction.
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.direction_change_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requested_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  target_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  action_type text NOT NULL CHECK (
    action_type IN ('revoke_direction_role', 'suspend_direction_account', 'archive_direction_account')
  ),
  target_role text CHECK (
    target_role IS NULL OR target_role IN ('spiritual_responsible', 'administrator')
  ),
  justification text NOT NULL CHECK (char_length(trim(justification)) >= 20 AND char_length(justification) <= 1500),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'executed')),
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  review_note text CHECK (review_note IS NULL OR char_length(review_note) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  CONSTRAINT chk_direction_req_no_self CHECK (requested_by <> target_user_id)
);

CREATE INDEX IF NOT EXISTS idx_direction_change_requests_status
  ON public.direction_change_requests (status, created_at DESC);

ALTER TABLE public.direction_change_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "dir_req_select_direction" ON public.direction_change_requests;
CREATE POLICY "dir_req_select_direction"
  ON public.direction_change_requests FOR SELECT TO authenticated
  USING (public.is_direction_role(auth.uid()));

REVOKE INSERT, UPDATE, DELETE ON public.direction_change_requests FROM PUBLIC, anon, authenticated;

-- [TRIGGER-CHANGE] Remplace prevent_last_admin_removal() par protect_direction_accounts()
-- Compatible que public.user_roles ait ou non une colonne technique id.
CREATE OR REPLACE FUNCTION public.protect_direction_accounts()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_remaining_direction integer;
  v_in_exceptional_flow boolean := current_setting('app.exceptional_direction_change', true) = 'approved';
BEGIN
  IF (TG_OP = 'DELETE' AND OLD.role IN ('administrator', 'spiritual_responsible'))
     OR (TG_OP = 'UPDATE' AND OLD.role IN ('administrator', 'spiritual_responsible') AND NEW.role IS DISTINCT FROM OLD.role) THEN

    IF auth.uid() IS NOT NULL AND OLD.user_id = auth.uid() THEN
      RAISE EXCEPTION 'Par sécurité, vous ne pouvez pas retirer votre propre rôle de direction.';
    END IF;

    IF auth.uid() IS NOT NULL AND NOT v_in_exceptional_flow THEN
      RAISE EXCEPTION 'Les rôles de direction (administrator / spiritual_responsible) sont protégés. Utilisez la procédure exceptionnelle auditée.';
    END IF;

    SELECT count(DISTINCT ur.user_id) INTO v_remaining_direction
    FROM public.user_roles ur
    JOIN public.profiles p ON p.id = ur.user_id
    WHERE ur.role IN ('administrator', 'spiritual_responsible')
      AND p.account_status = 'active'
      AND (ur.user_id <> OLD.user_id OR ur.role <> OLD.role);

    IF v_remaining_direction = 0 THEN
      RAISE EXCEPTION 'Impossible de retirer le dernier compte de direction actif de la plateforme.';
    END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_last_admin_removal ON public.user_roles;
DROP TRIGGER IF EXISTS trg_protect_direction_accounts ON public.user_roles;
CREATE TRIGGER trg_protect_direction_accounts
  BEFORE UPDATE OR DELETE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.protect_direction_accounts();

-- ------------------------------------------------------------------------------
-- 5. ACCOMPAGNEMENT PATIENT EXPLICITE & ACCÈS EXCEPTIONNEL AUDITÉ
--    [ADDITIVE + RLS-CHANGE CONDITIONNEL]
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.patient_care_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  assigned_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  allowed_scopes text[] NOT NULL DEFAULT ARRAY['appointments']::text[]
    CHECK (allowed_scopes <@ ARRAY['appointments', 'records', 'documents', 'messages', 'location']::text[]),
  patient_consented boolean NOT NULL DEFAULT false,
  granted_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked', 'expired')),
  expires_at timestamptz,
  revoked_at timestamptz,
  note text CHECK (note IS NULL OR char_length(note) <= 600),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_patient_assignment UNIQUE (patient_id, assigned_user_id)
);

CREATE INDEX IF NOT EXISTS idx_patient_care_assignments_assigned
  ON public.patient_care_assignments (assigned_user_id, status);
CREATE INDEX IF NOT EXISTS idx_patient_care_assignments_patient
  ON public.patient_care_assignments (patient_id, status);

CREATE TABLE IF NOT EXISTS public.patient_access_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  patient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  requested_scopes text[] NOT NULL DEFAULT ARRAY['records']::text[]
    CHECK (requested_scopes <@ ARRAY['appointments', 'records', 'documents', 'messages', 'location']::text[]),
  justification text NOT NULL CHECK (char_length(trim(justification)) >= 20 AND char_length(justification) <= 1500),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'denied', 'expired')),
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  review_note text CHECK (review_note IS NULL OR char_length(review_note) <= 1000),
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_patient_access_requests_status
  ON public.patient_access_requests (status, created_at DESC);

ALTER TABLE public.patient_care_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patient_access_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "pca_select_involved_or_direction" ON public.patient_care_assignments;
CREATE POLICY "pca_select_involved_or_direction"
  ON public.patient_care_assignments FOR SELECT TO authenticated
  USING (
    patient_id = auth.uid()
    OR assigned_user_id = auth.uid()
    OR public.is_direction_role(auth.uid())
  );

DROP POLICY IF EXISTS "pca_manage_patient_consent_or_direction" ON public.patient_care_assignments;
CREATE POLICY "pca_manage_patient_consent_or_direction"
  ON public.patient_care_assignments FOR ALL TO authenticated
  USING (
    (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
    OR public.is_direction_role(auth.uid())
  )
  WITH CHECK (
    (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
    OR public.is_direction_role(auth.uid())
  );

DROP POLICY IF EXISTS "par_select_actor_patient_or_direction" ON public.patient_access_requests;
CREATE POLICY "par_select_actor_patient_or_direction"
  ON public.patient_access_requests FOR SELECT TO authenticated
  USING (
    actor_id = auth.uid()
    OR patient_id = auth.uid()
    OR public.is_direction_role(auth.uid())
  );

CREATE OR REPLACE FUNCTION public.has_authorized_patient_access(
  _actor_id uuid,
  _patient_id uuid,
  _scope text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT _actor_id IS NOT NULL AND _patient_id IS NOT NULL AND (
    EXISTS (
      SELECT 1 FROM public.patient_care_assignments pca
      WHERE pca.patient_id = _patient_id
        AND pca.assigned_user_id = _actor_id
        AND pca.status = 'active'
        AND pca.patient_consented = true
        AND pca.revoked_at IS NULL
        AND (pca.expires_at IS NULL OR pca.expires_at > now())
        AND _scope = ANY(pca.allowed_scopes)
    )
    OR EXISTS (
      SELECT 1 FROM public.patient_access_requests par
      WHERE par.patient_id = _patient_id
        AND par.actor_id = _actor_id
        AND par.status = 'approved'
        AND par.expires_at > now()
        AND _scope = ANY(par.requested_scopes)
    )
  );
$$;

-- [RLS-CHANGE CONDITIONNEL] Données confidentielles patients & Storage patient-docs
DO $do$
BEGIN
  -- appointments
  IF to_regclass('public.appointments') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "appointments_select_patient_or_responsible" ON public.appointments';
    EXECUTE 'DROP POLICY IF EXISTS "appointments_select_patient_or_authorized" ON public.appointments';
    EXECUTE 'DROP POLICY IF EXISTS "appointments_update_patient_or_responsible" ON public.appointments';
    EXECUTE 'DROP POLICY IF EXISTS "appointments_update_patient_or_authorized" ON public.appointments';
    EXECUTE $pol$
      CREATE POLICY "appointments_select_patient_or_authorized"
        ON public.appointments FOR SELECT TO authenticated
        USING (
          (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
          OR public.has_authorized_patient_access(auth.uid(), patient_id, 'appointments')
        );
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "appointments_update_patient_or_authorized"
        ON public.appointments FOR UPDATE TO authenticated
        USING (
          (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
          OR public.has_authorized_patient_access(auth.uid(), patient_id, 'appointments')
        )
        WITH CHECK (
          (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
          OR public.has_authorized_patient_access(auth.uid(), patient_id, 'appointments')
        );
    $pol$;
    RAISE NOTICE '[OK] RLS confidentielle appliquée sur public.appointments.';
  ELSE
    RAISE NOTICE '[IGNORÉ] public.appointments absente.';
  END IF;

  -- patient_records
  IF to_regclass('public.patient_records') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "patient_records_select_owner_or_responsible" ON public.patient_records';
    EXECUTE 'DROP POLICY IF EXISTS "patient_records_select_owner_or_authorized" ON public.patient_records';
    EXECUTE 'DROP POLICY IF EXISTS "patient_records_upsert_owner_or_responsible" ON public.patient_records';
    EXECUTE 'DROP POLICY IF EXISTS "patient_records_upsert_owner_or_authorized" ON public.patient_records';
    EXECUTE $pol$
      CREATE POLICY "patient_records_select_owner_or_authorized"
        ON public.patient_records FOR SELECT TO authenticated
        USING (
          (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
          OR public.has_authorized_patient_access(auth.uid(), patient_id, 'records')
        );
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "patient_records_upsert_owner_or_authorized"
        ON public.patient_records FOR ALL TO authenticated
        USING (
          (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
          OR public.has_authorized_patient_access(auth.uid(), patient_id, 'records')
        )
        WITH CHECK (
          (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
          OR public.has_authorized_patient_access(auth.uid(), patient_id, 'records')
        );
    $pol$;
    RAISE NOTICE '[OK] RLS confidentielle appliquée sur public.patient_records.';
  ELSE
    RAISE NOTICE '[IGNORÉ] public.patient_records absente.';
  END IF;

  -- patient_documents
  IF to_regclass('public.patient_documents') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "patient_documents_select_owner_or_responsible" ON public.patient_documents';
    EXECUTE 'DROP POLICY IF EXISTS "patient_documents_select_owner_or_authorized" ON public.patient_documents';
    EXECUTE 'DROP POLICY IF EXISTS "patient_documents_insert_owner_or_responsible" ON public.patient_documents';
    EXECUTE 'DROP POLICY IF EXISTS "patient_documents_insert_owner_or_authorized" ON public.patient_documents';
    EXECUTE $pol$
      CREATE POLICY "patient_documents_select_owner_or_authorized"
        ON public.patient_documents FOR SELECT TO authenticated
        USING (
          (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient') AND authorized_for_patient = true)
          OR public.has_authorized_patient_access(auth.uid(), patient_id, 'documents')
        );
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "patient_documents_insert_owner_or_authorized"
        ON public.patient_documents FOR INSERT TO authenticated
        WITH CHECK (
          (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
          OR public.has_authorized_patient_access(auth.uid(), patient_id, 'documents')
        );
    $pol$;
    RAISE NOTICE '[OK] RLS confidentielle appliquée sur public.patient_documents.';
  ELSE
    RAISE NOTICE '[IGNORÉ] public.patient_documents absente.';
  END IF;

  -- private_messages
  IF to_regclass('public.private_messages') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "private_messages_select_owner_or_responsible" ON public.private_messages';
    EXECUTE 'DROP POLICY IF EXISTS "private_messages_select_owner_or_authorized" ON public.private_messages';
    EXECUTE 'DROP POLICY IF EXISTS "private_messages_insert_owner_or_responsible" ON public.private_messages';
    EXECUTE 'DROP POLICY IF EXISTS "private_messages_insert_owner_or_authorized" ON public.private_messages';
    EXECUTE $pol$
      CREATE POLICY "private_messages_select_owner_or_authorized"
        ON public.private_messages FOR SELECT TO authenticated
        USING (
          (patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
          OR public.has_authorized_patient_access(auth.uid(), patient_id, 'messages')
        );
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "private_messages_insert_owner_or_authorized"
        ON public.private_messages FOR INSERT TO authenticated
        WITH CHECK (
          sender_id = auth.uid()
          AND (
            (sender_role = 'patient' AND patient_id = auth.uid() AND public.has_role(auth.uid(), 'patient'))
            OR (
              sender_role = 'spiritual_responsible'
              AND public.has_authorized_patient_access(auth.uid(), patient_id, 'messages')
            )
          )
        );
    $pol$;
    RAISE NOTICE '[OK] RLS confidentielle appliquée sur public.private_messages.';
  ELSE
    RAISE NOTICE '[IGNORÉ] public.private_messages absente.';
  END IF;

  -- location_shares
  IF to_regclass('public.location_shares') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "location_shares_select_owner_or_active_responsible" ON public.location_shares';
    EXECUTE 'DROP POLICY IF EXISTS "location_shares_select_owner_or_authorized" ON public.location_shares';
    EXECUTE $pol$
      CREATE POLICY "location_shares_select_owner_or_authorized"
        ON public.location_shares FOR SELECT TO authenticated
        USING (
          user_id = auth.uid()
          OR (
            revoked_at IS NULL
            AND expires_at > now()
            AND public.has_authorized_patient_access(auth.uid(), user_id, 'location')
          )
        );
    $pol$;
    RAISE NOTICE '[OK] RLS confidentielle appliquée sur public.location_shares.';
  ELSE
    RAISE NOTICE '[IGNORÉ] public.location_shares absente.';
  END IF;

  -- appointment_availability
  IF to_regclass('public.appointment_availability') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "availability_manage_responsible" ON public.appointment_availability';
    EXECUTE 'DROP POLICY IF EXISTS "availability_manage_direction" ON public.appointment_availability';
    EXECUTE $pol$
      CREATE POLICY "availability_manage_direction"
        ON public.appointment_availability FOR ALL TO authenticated
        USING (public.is_direction_role(auth.uid()))
        WITH CHECK (public.is_direction_role(auth.uid()));
    $pol$;
    RAISE NOTICE '[OK] RLS appliquée sur public.appointment_availability.';
  ELSE
    RAISE NOTICE '[IGNORÉ] public.appointment_availability absente.';
  END IF;

  -- storage.objects : bucket patient-docs
  IF to_regclass('storage.objects') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "patient_docs_strict_confidential" ON storage.objects';
    EXECUTE $pol$
      CREATE POLICY "patient_docs_strict_confidential"
        ON storage.objects FOR ALL TO authenticated
        USING (
          bucket_id = 'patient-docs'
          AND (
            ((storage.foldername(name))[1] = auth.uid()::text AND public.has_role(auth.uid(), 'patient'))
            OR (
              (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
              AND public.has_authorized_patient_access(auth.uid(), ((storage.foldername(name))[1])::uuid, 'documents')
            )
          )
        )
        WITH CHECK (
          bucket_id = 'patient-docs'
          AND (
            ((storage.foldername(name))[1] = auth.uid()::text AND public.has_role(auth.uid(), 'patient'))
            OR (
              (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
              AND public.has_authorized_patient_access(auth.uid(), ((storage.foldername(name))[1])::uuid, 'documents')
            )
          )
        );
    $pol$;
    RAISE NOTICE '[OK] RLS confidentielle appliquée sur storage.objects (patient-docs).';
  END IF;
END
$do$;

-- [TRIGGER-CHANGE CONDITIONNEL] Gardes de colonnes patients & rendez-vous
DO $do$
BEGIN
  IF to_regclass('public.patient_records') IS NOT NULL THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.guard_patient_record_columns()
      RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $body$
      BEGIN
        IF auth.uid() IS NULL THEN RETURN NEW; END IF;
        IF NOT public.has_authorized_patient_access(auth.uid(), NEW.patient_id, 'records') THEN
          IF TG_OP = 'INSERT' THEN
            IF NEW.spiritual_guidance IS NOT NULL
               OR NEW.follow_up_instructions IS NOT NULL
               OR NEW.validated_by_responsible IS NOT NULL THEN
              RAISE EXCEPTION 'Les champs d’accompagnement sont réservés à une personne explicitement autorisée.';
            END IF;
          ELSIF TG_OP = 'UPDATE' THEN
            IF NEW.patient_id IS DISTINCT FROM OLD.patient_id
               OR NEW.spiritual_guidance IS DISTINCT FROM OLD.spiritual_guidance
               OR NEW.follow_up_instructions IS DISTINCT FROM OLD.follow_up_instructions
               OR NEW.validated_by_responsible IS DISTINCT FROM OLD.validated_by_responsible THEN
              RAISE EXCEPTION 'Modification interdite des champs d’accompagnement réservés.';
            END IF;
          END IF;
        END IF;
        RETURN NEW;
      END;
      $body$;
    $fn$;
  END IF;

  IF to_regclass('public.appointments') IS NOT NULL THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.guard_appointment_sensitive_columns()
      RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $body$
      BEGIN
        IF auth.uid() IS NULL THEN RETURN NEW; END IF;
        IF NOT public.has_authorized_patient_access(auth.uid(), NEW.patient_id, 'appointments') THEN
          IF TG_OP = 'INSERT' THEN
            IF NEW.status IS DISTINCT FROM 'pending'
               OR NEW.responsible_id IS NOT NULL
               OR NEW.responsible_note IS NOT NULL
               OR NEW.video_room_code IS NOT NULL THEN
              RAISE EXCEPTION 'Un rendez-vous soumis par un patient doit démarrer en attente.';
            END IF;
          ELSIF TG_OP = 'UPDATE' THEN
            IF NEW.patient_id IS DISTINCT FROM OLD.patient_id
               OR NEW.responsible_id IS DISTINCT FROM OLD.responsible_id
               OR NEW.responsible_note IS DISTINCT FROM OLD.responsible_note
               OR NEW.video_room_code IS DISTINCT FROM OLD.video_room_code
               OR (NEW.status IS DISTINCT FROM OLD.status AND NEW.status <> 'cancelled') THEN
              RAISE EXCEPTION 'Seule une personne autorisée à accompagner ce patient peut statuer sur ce rendez-vous.';
            END IF;
          END IF;
        END IF;
        RETURN NEW;
      END;
      $body$;
    $fn$;
  END IF;
END
$do$;

-- ------------------------------------------------------------------------------
-- 6. ÉGALITÉ ADMINISTRATIVE COMPLÈTE (administrator == spiritual_responsible)
--    [RLS-CHANGE] Tables cœur + toutes les tables optionnelles gardées.
-- ------------------------------------------------------------------------------

-- 6a. Tables cœur garanties : profiles, user_roles
DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
DROP POLICY IF EXISTS "profiles_select_own_or_direction" ON public.profiles;
CREATE POLICY "profiles_select_own_or_direction"
  ON public.profiles FOR SELECT TO authenticated
  USING (auth.uid() = id OR public.is_direction_role(auth.uid()));

DROP POLICY IF EXISTS "profiles_admin_update_all" ON public.profiles;
DROP POLICY IF EXISTS "profiles_direction_update_all" ON public.profiles;
CREATE POLICY "profiles_direction_update_all"
  ON public.profiles FOR UPDATE TO authenticated
  USING (public.is_direction_role(auth.uid()))
  WITH CHECK (public.is_direction_role(auth.uid()));

CREATE OR REPLACE FUNCTION public.guard_profile_sensitive_columns()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_is_direction boolean;
  v_target_is_direction boolean;
  v_in_exceptional_flow boolean := current_setting('app.exceptional_direction_change', true) = 'approved';
BEGIN
  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'Modification de l identifiant interdite.';
  END IF;
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;

  v_is_direction := public.is_direction_role(auth.uid());

  IF NEW.account_status IS DISTINCT FROM OLD.account_status THEN
    IF NOT v_is_direction THEN
      RAISE EXCEPTION 'Seule la direction (administrator / spiritual_responsible) peut modifier account_status.';
    END IF;
    v_target_is_direction := public.is_direction_role(OLD.id);
    IF v_target_is_direction AND NEW.account_status <> 'active' AND NOT v_in_exceptional_flow THEN
      RAISE EXCEPTION 'La suspension ou l’archivage d’un compte de direction requiert la procédure exceptionnelle auditée.';
    END IF;
  END IF;

  IF NEW.email IS DISTINCT FROM OLD.email AND NOT v_is_direction THEN
    RAISE EXCEPTION 'La modification directe de l adresse e-mail du profil est interdite.';
  END IF;
  IF NEW.auth_provider IS DISTINCT FROM OLD.auth_provider AND NOT v_is_direction THEN
    RAISE EXCEPTION 'La modification du fournisseur d authentification est interdite.';
  END IF;
  RETURN NEW;
END;
$$;

DROP POLICY IF EXISTS "user_roles_select_own_or_admin" ON public.user_roles;
DROP POLICY IF EXISTS "user_roles_select_own_or_direction" ON public.user_roles;
DROP POLICY IF EXISTS "user_roles_manage_admin_only" ON public.user_roles;
DROP POLICY IF EXISTS "user_roles_manage_direction" ON public.user_roles;
CREATE POLICY "user_roles_select_own_or_direction"
  ON public.user_roles FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.is_direction_role(auth.uid()));
CREATE POLICY "user_roles_manage_direction"
  ON public.user_roles FOR ALL TO authenticated
  USING (public.is_direction_role(auth.uid()))
  WITH CHECK (public.is_direction_role(auth.uid()));

-- 6b. Toutes les tables modulaires (exécutées uniquement si la table existe)
DO $do$
BEGIN
  -- user_activity_logs (202612170001)
  IF to_regclass('public.user_activity_logs') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "user_activity_logs_select_own_or_admin" ON public.user_activity_logs';
    EXECUTE 'DROP POLICY IF EXISTS "user_activity_logs_select_own_or_direction" ON public.user_activity_logs';
    EXECUTE $pol$
      CREATE POLICY "user_activity_logs_select_own_or_direction"
        ON public.user_activity_logs FOR SELECT TO authenticated
        USING (auth.uid() = user_id OR public.is_direction_role(auth.uid()));
    $pol$;
  END IF;

  -- system_error_logs (202612180001)
  IF to_regclass('public.system_error_logs') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "system_error_logs_select_admin" ON public.system_error_logs';
    EXECUTE 'DROP POLICY IF EXISTS "system_error_logs_select_direction" ON public.system_error_logs';
    EXECUTE 'DROP POLICY IF EXISTS "system_error_logs_update_admin" ON public.system_error_logs';
    EXECUTE 'DROP POLICY IF EXISTS "system_error_logs_update_direction" ON public.system_error_logs';
    EXECUTE $pol$
      CREATE POLICY "system_error_logs_select_direction"
        ON public.system_error_logs FOR SELECT TO authenticated
        USING (public.is_direction_role(auth.uid()));
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "system_error_logs_update_direction"
        ON public.system_error_logs FOR UPDATE TO authenticated
        USING (public.is_direction_role(auth.uid()))
        WITH CHECK (public.is_direction_role(auth.uid()));
    $pol$;
  END IF;

  -- login_notification_events (202612210001)
  IF to_regclass('public.login_notification_events') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS login_notification_events_select_admin ON public.login_notification_events';
    EXECUTE 'DROP POLICY IF EXISTS login_notification_events_select_direction ON public.login_notification_events';
    EXECUTE $pol$
      CREATE POLICY login_notification_events_select_direction
        ON public.login_notification_events FOR SELECT TO authenticated
        USING (public.is_direction_role(auth.uid()));
    $pol$;
  END IF;

  -- site_features (202612170003)
  IF to_regclass('public.site_features') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "site_features_manage_admin_only" ON public.site_features';
    EXECUTE 'DROP POLICY IF EXISTS "site_features_manage_direction" ON public.site_features';
    EXECUTE $pol$
      CREATE POLICY "site_features_manage_direction"
        ON public.site_features FOR ALL TO authenticated
        USING (public.is_direction_role(auth.uid()))
        WITH CHECK (public.is_direction_role(auth.uid()));
    $pol$;
  END IF;

  -- site_settings (202612170003 / 202612180001)
  IF to_regclass('public.site_settings') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "site_settings_insert_admin_only" ON public.site_settings';
    EXECUTE 'DROP POLICY IF EXISTS "site_settings_insert_direction" ON public.site_settings';
    EXECUTE 'DROP POLICY IF EXISTS "site_settings_update_admin_or_scoped_responsible" ON public.site_settings';
    EXECUTE 'DROP POLICY IF EXISTS "site_settings_update_direction" ON public.site_settings';
    EXECUTE 'DROP POLICY IF EXISTS "site_settings_manage_admin" ON public.site_settings';
    EXECUTE $pol$
      CREATE POLICY "site_settings_insert_direction"
        ON public.site_settings FOR INSERT TO authenticated
        WITH CHECK (public.is_direction_role(auth.uid()));
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "site_settings_update_direction"
        ON public.site_settings FOR UPDATE TO authenticated
        USING (public.is_direction_role(auth.uid()))
        WITH CHECK (public.is_direction_role(auth.uid()));
    $pol$;
  END IF;

  -- site_contents (202612170003)
  IF to_regclass('public.site_contents') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "site_contents_select_public_or_admin" ON public.site_contents';
    EXECUTE 'DROP POLICY IF EXISTS "site_contents_select_public_or_staff" ON public.site_contents';
    EXECUTE 'DROP POLICY IF EXISTS "site_contents_manage_admin" ON public.site_contents';
    EXECUTE 'DROP POLICY IF EXISTS "site_contents_manage_staff" ON public.site_contents';
    EXECUTE $pol$
      CREATE POLICY "site_contents_select_public_or_staff" ON public.site_contents FOR SELECT
        USING (status = 'published' OR public.is_direction_role(auth.uid()) OR public.has_role(auth.uid(), 'editor'));
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "site_contents_manage_staff" ON public.site_contents FOR ALL TO authenticated
        USING (public.is_direction_role(auth.uid()) OR public.has_role(auth.uid(), 'editor'))
        WITH CHECK (public.is_direction_role(auth.uid()) OR public.has_role(auth.uid(), 'editor'));
    $pol$;
  END IF;

  -- temple_events (202612170003)
  IF to_regclass('public.temple_events') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "temple_events_select_public_or_admin" ON public.temple_events';
    EXECUTE 'DROP POLICY IF EXISTS "temple_events_select_public_or_staff" ON public.temple_events';
    EXECUTE 'DROP POLICY IF EXISTS "temple_events_manage_admin" ON public.temple_events';
    EXECUTE 'DROP POLICY IF EXISTS "temple_events_manage_staff" ON public.temple_events';
    EXECUTE $pol$
      CREATE POLICY "temple_events_select_public_or_staff" ON public.temple_events FOR SELECT
        USING (status = 'published' OR public.is_direction_role(auth.uid()) OR public.has_role(auth.uid(), 'editor'));
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "temple_events_manage_staff" ON public.temple_events FOR ALL TO authenticated
        USING (public.is_direction_role(auth.uid()) OR public.has_role(auth.uid(), 'editor'))
        WITH CHECK (public.is_direction_role(auth.uid()) OR public.has_role(auth.uid(), 'editor'));
    $pol$;
  END IF;

  -- media_items (202612170003 / 202612200001 / 202612220001)
  -- Inclut le retrait explicite de media_items_manage_admin (qui autorisait DELETE à editor).
  IF to_regclass('public.media_items') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "media_items_select_public_or_admin" ON public.media_items';
    EXECUTE 'DROP POLICY IF EXISTS "media_items_select_public_or_staff" ON public.media_items';
    EXECUTE 'DROP POLICY IF EXISTS "media_items_manage_admin" ON public.media_items';
    EXECUTE 'DROP POLICY IF EXISTS "media_items_insert_staff" ON public.media_items';
    EXECUTE 'DROP POLICY IF EXISTS "media_items_update_staff" ON public.media_items';
    EXECUTE 'DROP POLICY IF EXISTS "media_items_delete_admin_responsible" ON public.media_items';
    EXECUTE 'DROP POLICY IF EXISTS "media_items_delete_direction" ON public.media_items';
    EXECUTE $pol$
      CREATE POLICY "media_items_select_public_or_staff" ON public.media_items FOR SELECT
        USING (status = 'published' OR public.is_direction_role(auth.uid()) OR public.has_role(auth.uid(), 'editor'));
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "media_items_insert_staff" ON public.media_items FOR INSERT TO authenticated
        WITH CHECK (public.is_direction_role(auth.uid()) OR public.has_role(auth.uid(), 'editor'));
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "media_items_update_staff" ON public.media_items FOR UPDATE TO authenticated
        USING (public.is_direction_role(auth.uid()) OR public.has_role(auth.uid(), 'editor'))
        WITH CHECK (public.is_direction_role(auth.uid()) OR public.has_role(auth.uid(), 'editor'));
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "media_items_delete_direction" ON public.media_items FOR DELETE TO authenticated
        USING (public.is_direction_role(auth.uid()));
    $pol$;
  END IF;

  -- storage.objects : public-media
  IF to_regclass('storage.objects') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "public_media_write_staff" ON storage.objects';
    EXECUTE 'DROP POLICY IF EXISTS "public_media_update_staff" ON storage.objects';
    EXECUTE 'DROP POLICY IF EXISTS "public_media_delete_staff" ON storage.objects';
    EXECUTE 'DROP POLICY IF EXISTS "public_media_delete_admin_responsible" ON storage.objects';
    EXECUTE 'DROP POLICY IF EXISTS "public_media_delete_direction" ON storage.objects';
    EXECUTE $pol$
      CREATE POLICY "public_media_write_staff" ON storage.objects FOR INSERT TO authenticated
        WITH CHECK (bucket_id = 'public-media' AND (public.is_direction_role(auth.uid()) OR public.has_role(auth.uid(), 'editor')));
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "public_media_update_staff" ON storage.objects FOR UPDATE TO authenticated
        USING (bucket_id = 'public-media' AND (public.is_direction_role(auth.uid()) OR public.has_role(auth.uid(), 'editor')))
        WITH CHECK (bucket_id = 'public-media' AND (public.is_direction_role(auth.uid()) OR public.has_role(auth.uid(), 'editor')));
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "public_media_delete_direction" ON storage.objects FOR DELETE TO authenticated
        USING (bucket_id = 'public-media' AND public.is_direction_role(auth.uid()));
    $pol$;
  END IF;

  -- content_translations (202612210001)
  IF to_regclass('public.content_translations') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS content_translations_select_staff ON public.content_translations';
    EXECUTE 'DROP POLICY IF EXISTS content_translations_insert_staff ON public.content_translations';
    EXECUTE 'DROP POLICY IF EXISTS content_translations_update_staff ON public.content_translations';
    EXECUTE 'DROP POLICY IF EXISTS content_translations_delete_admin ON public.content_translations';
    EXECUTE 'DROP POLICY IF EXISTS content_translations_delete_direction ON public.content_translations';
    EXECUTE $pol$
      CREATE POLICY content_translations_select_staff ON public.content_translations FOR SELECT TO authenticated
        USING (public.is_direction_role(auth.uid()) OR public.has_role(auth.uid(), 'editor'));
    $pol$;
    EXECUTE $pol$
      CREATE POLICY content_translations_insert_staff ON public.content_translations FOR INSERT TO authenticated
        WITH CHECK (public.is_direction_role(auth.uid()) OR (public.has_role(auth.uid(), 'editor') AND status IN ('draft', 'pending_validation')));
    $pol$;
    EXECUTE $pol$
      CREATE POLICY content_translations_update_staff ON public.content_translations FOR UPDATE TO authenticated
        USING (public.is_direction_role(auth.uid()) OR public.has_role(auth.uid(), 'editor'))
        WITH CHECK (public.is_direction_role(auth.uid()) OR (public.has_role(auth.uid(), 'editor') AND status IN ('draft', 'pending_validation')));
    $pol$;
    EXECUTE $pol$
      CREATE POLICY content_translations_delete_direction ON public.content_translations FOR DELETE TO authenticated
        USING (public.is_direction_role(auth.uid()));
    $pol$;
  END IF;

  -- site_settings_history (202612180001)
  IF to_regclass('public.site_settings_history') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "site_settings_history_select_admin" ON public.site_settings_history';
    EXECUTE 'DROP POLICY IF EXISTS "site_settings_history_select_direction" ON public.site_settings_history';
    EXECUTE $pol$
      CREATE POLICY "site_settings_history_select_direction" ON public.site_settings_history FOR SELECT TO authenticated
        USING (public.is_direction_role(auth.uid()));
    $pol$;
  END IF;

  -- admin_activity_logs (202612180001)
  IF to_regclass('public.admin_activity_logs') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "admin_activity_logs_select_admin" ON public.admin_activity_logs';
    EXECUTE 'DROP POLICY IF EXISTS "admin_activity_logs_select_direction" ON public.admin_activity_logs';
    EXECUTE 'DROP POLICY IF EXISTS "admin_activity_logs_insert_privileged" ON public.admin_activity_logs';
    EXECUTE $pol$
      CREATE POLICY "admin_activity_logs_select_direction" ON public.admin_activity_logs FOR SELECT TO authenticated
        USING (public.is_direction_role(auth.uid()));
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "admin_activity_logs_insert_privileged" ON public.admin_activity_logs FOR INSERT TO authenticated
        WITH CHECK (actor_id = auth.uid() AND (public.is_direction_role(auth.uid()) OR public.has_role(auth.uid(), 'editor')));
    $pol$;
  END IF;

  -- notifications (202612180001 — absente sur certaines instances, jamais créée artificiellement)
  IF to_regclass('public.notifications') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "notifications_insert_privileged" ON public.notifications';
    EXECUTE 'DROP POLICY IF EXISTS "notifications_insert_direction" ON public.notifications';
    EXECUTE $pol$
      CREATE POLICY "notifications_insert_direction" ON public.notifications FOR INSERT TO authenticated
        WITH CHECK (public.is_direction_role(auth.uid()));
    $pol$;
    RAISE NOTICE '[OK] RLS appliquée sur public.notifications.';
  ELSE
    RAISE NOTICE '[IGNORÉ] public.notifications absente — politiques RLS non modifiées.';
  END IF;

  -- event_registrations (202612180001)
  IF to_regclass('public.event_registrations') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "event_registrations_select_own_or_admin" ON public.event_registrations';
    EXECUTE 'DROP POLICY IF EXISTS "event_registrations_select_own_or_direction" ON public.event_registrations';
    EXECUTE 'DROP POLICY IF EXISTS "event_registrations_update_own_or_admin" ON public.event_registrations';
    EXECUTE 'DROP POLICY IF EXISTS "event_registrations_update_own_or_direction" ON public.event_registrations';
    EXECUTE $pol$
      CREATE POLICY "event_registrations_select_own_or_direction" ON public.event_registrations FOR SELECT TO authenticated
        USING (user_id = auth.uid() OR public.is_direction_role(auth.uid()));
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "event_registrations_update_own_or_direction" ON public.event_registrations FOR UPDATE TO authenticated
        USING (user_id = auth.uid() OR public.is_direction_role(auth.uid()));
    $pol$;
  END IF;

  -- support_requests (202612180001)
  IF to_regclass('public.support_requests') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "support_requests_select_own_or_admin" ON public.support_requests';
    EXECUTE 'DROP POLICY IF EXISTS "support_requests_select_own_or_direction" ON public.support_requests';
    EXECUTE 'DROP POLICY IF EXISTS "support_requests_update_admin" ON public.support_requests';
    EXECUTE 'DROP POLICY IF EXISTS "support_requests_update_direction" ON public.support_requests';
    EXECUTE $pol$
      CREATE POLICY "support_requests_select_own_or_direction" ON public.support_requests FOR SELECT TO authenticated
        USING (user_id = auth.uid() OR public.is_direction_role(auth.uid()));
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "support_requests_update_direction" ON public.support_requests FOR UPDATE TO authenticated
        USING (public.is_direction_role(auth.uid()))
        WITH CHECK (public.is_direction_role(auth.uid()));
    $pol$;
  END IF;

  -- content_versions (202612180001)
  IF to_regclass('public.content_versions') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "content_versions_select_editorial" ON public.content_versions';
    EXECUTE 'DROP POLICY IF EXISTS "content_versions_insert_editorial" ON public.content_versions';
    EXECUTE $pol$
      CREATE POLICY "content_versions_select_editorial" ON public.content_versions FOR SELECT TO authenticated
        USING (public.is_direction_role(auth.uid()) OR public.has_role(auth.uid(), 'editor'));
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "content_versions_insert_editorial" ON public.content_versions FOR INSERT TO authenticated
        WITH CHECK (public.is_direction_role(auth.uid()) OR public.has_role(auth.uid(), 'editor'));
    $pol$;
  END IF;

  -- admin_tasks (202612180001)
  IF to_regclass('public.admin_tasks') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "admin_tasks_manage_staff" ON public.admin_tasks';
    EXECUTE 'DROP POLICY IF EXISTS "admin_tasks_manage_direction" ON public.admin_tasks';
    EXECUTE $pol$
      CREATE POLICY "admin_tasks_manage_direction" ON public.admin_tasks FOR ALL TO authenticated
        USING (public.is_direction_role(auth.uid()))
        WITH CHECK (public.is_direction_role(auth.uid()));
    $pol$;
  END IF;

  -- Communauté : post_likes, post_comments, community_reviews (202612230001)
  IF to_regclass('public.post_likes') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "post_likes_select_own_or_moderator" ON public.post_likes';
    EXECUTE 'DROP POLICY IF EXISTS "post_likes_delete_own_or_admin" ON public.post_likes';
    EXECUTE 'DROP POLICY IF EXISTS "post_likes_delete_own_or_direction" ON public.post_likes';
    EXECUTE $pol$
      CREATE POLICY "post_likes_select_own_or_moderator" ON public.post_likes FOR SELECT TO authenticated
        USING (user_id = auth.uid() OR public.is_direction_role(auth.uid()));
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "post_likes_delete_own_or_direction" ON public.post_likes FOR DELETE TO authenticated
        USING (user_id = auth.uid() OR public.is_direction_role(auth.uid()));
    $pol$;
  END IF;

  IF to_regclass('public.post_comments') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "post_comments_select_visible_or_owner_or_moderator" ON public.post_comments';
    EXECUTE 'DROP POLICY IF EXISTS "post_comments_update_owner_or_moderator" ON public.post_comments';
    EXECUTE 'DROP POLICY IF EXISTS "post_comments_delete_owner_or_moderator" ON public.post_comments';
    EXECUTE $pol$
      CREATE POLICY "post_comments_select_visible_or_owner_or_moderator" ON public.post_comments FOR SELECT
        USING (status = 'visible' OR user_id = auth.uid() OR public.is_direction_role(auth.uid()));
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "post_comments_update_owner_or_moderator" ON public.post_comments FOR UPDATE TO authenticated
        USING (user_id = auth.uid() OR public.is_direction_role(auth.uid()))
        WITH CHECK (user_id = auth.uid() OR public.is_direction_role(auth.uid()));
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "post_comments_delete_owner_or_moderator" ON public.post_comments FOR DELETE TO authenticated
        USING (user_id = auth.uid() OR public.is_direction_role(auth.uid()));
    $pol$;
  END IF;

  IF to_regclass('public.community_reviews') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "community_reviews_select_approved_or_owner_or_moderator" ON public.community_reviews';
    EXECUTE 'DROP POLICY IF EXISTS "community_reviews_update_owner_or_moderator" ON public.community_reviews';
    EXECUTE 'DROP POLICY IF EXISTS "community_reviews_delete_owner_or_moderator" ON public.community_reviews';
    EXECUTE $pol$
      CREATE POLICY "community_reviews_select_approved_or_owner_or_moderator" ON public.community_reviews FOR SELECT
        USING (status = 'approved' OR user_id = auth.uid() OR public.is_direction_role(auth.uid()));
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "community_reviews_update_owner_or_moderator" ON public.community_reviews FOR UPDATE TO authenticated
        USING (user_id = auth.uid() OR public.is_direction_role(auth.uid()))
        WITH CHECK (user_id = auth.uid() OR public.is_direction_role(auth.uid()));
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "community_reviews_delete_owner_or_moderator" ON public.community_reviews FOR DELETE TO authenticated
        USING (user_id = auth.uid() OR public.is_direction_role(auth.uid()));
    $pol$;
  END IF;

  -- Centre IA : ai_conversations, ai_messages, ai_usage_logs, ai_knowledge_items (202612240001)
  IF to_regclass('public.ai_conversations') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "ai_conversations_select_owner_staff" ON public.ai_conversations';
    EXECUTE 'DROP POLICY IF EXISTS "ai_conversations_insert_owner_staff" ON public.ai_conversations';
    EXECUTE 'DROP POLICY IF EXISTS "ai_conversations_update_owner_staff" ON public.ai_conversations';
    EXECUTE 'DROP POLICY IF EXISTS "ai_conversations_delete_owner_staff" ON public.ai_conversations';
    EXECUTE $pol$
      CREATE POLICY "ai_conversations_select_owner_staff" ON public.ai_conversations FOR SELECT TO authenticated
        USING (user_id = auth.uid() AND public.is_direction_role(auth.uid()));
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "ai_conversations_insert_owner_staff" ON public.ai_conversations FOR INSERT TO authenticated
        WITH CHECK (user_id = auth.uid() AND public.is_direction_role(auth.uid()));
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "ai_conversations_update_owner_staff" ON public.ai_conversations FOR UPDATE TO authenticated
        USING (user_id = auth.uid() AND public.is_direction_role(auth.uid()))
        WITH CHECK (user_id = auth.uid() AND public.is_direction_role(auth.uid()));
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "ai_conversations_delete_owner_staff" ON public.ai_conversations FOR DELETE TO authenticated
        USING (user_id = auth.uid() AND public.is_direction_role(auth.uid()));
    $pol$;
  END IF;

  IF to_regclass('public.ai_messages') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "ai_messages_select_owner_staff" ON public.ai_messages';
    EXECUTE 'DROP POLICY IF EXISTS "ai_messages_insert_owner_staff" ON public.ai_messages';
    EXECUTE 'DROP POLICY IF EXISTS "ai_messages_delete_owner_staff" ON public.ai_messages';
    EXECUTE $pol$
      CREATE POLICY "ai_messages_select_owner_staff" ON public.ai_messages FOR SELECT TO authenticated
        USING (user_id = auth.uid() AND public.is_direction_role(auth.uid()));
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "ai_messages_insert_owner_staff" ON public.ai_messages FOR INSERT TO authenticated
        WITH CHECK (user_id = auth.uid() AND public.is_direction_role(auth.uid()));
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "ai_messages_delete_owner_staff" ON public.ai_messages FOR DELETE TO authenticated
        USING (user_id = auth.uid() AND public.is_direction_role(auth.uid()));
    $pol$;
  END IF;

  IF to_regclass('public.ai_usage_logs') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "ai_usage_logs_select_staff" ON public.ai_usage_logs';
    EXECUTE $pol$
      CREATE POLICY "ai_usage_logs_select_staff" ON public.ai_usage_logs FOR SELECT TO authenticated
        USING (public.is_direction_role(auth.uid()));
    $pol$;
  END IF;

  -- CORRECTION : nom réel = public.ai_knowledge_items (202612240001:207), et non ai_knowledge_base
  IF to_regclass('public.ai_knowledge_items') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "ai_knowledge_select_public_validated" ON public.ai_knowledge_items';
    EXECUTE 'DROP POLICY IF EXISTS "ai_knowledge_manage_staff" ON public.ai_knowledge_items';
    EXECUTE $pol$
      CREATE POLICY "ai_knowledge_select_public_validated" ON public.ai_knowledge_items FOR SELECT
        USING ((is_public = true AND is_validated = true AND is_sensitive_cultural = false) OR public.is_direction_role(auth.uid()));
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "ai_knowledge_manage_staff" ON public.ai_knowledge_items FOR ALL TO authenticated
        USING (public.is_direction_role(auth.uid()))
        WITH CHECK (public.is_direction_role(auth.uid()));
    $pol$;
    RAISE NOTICE '[OK] RLS appliquée sur public.ai_knowledge_items.';
  ELSE
    RAISE NOTICE '[IGNORÉ] public.ai_knowledge_items absente.';
  END IF;

  -- Notifications communautaires : public.user_notifications (202612230001)
  IF to_regclass('public.user_notifications') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "user_notifications_select_recipient_only" ON public.user_notifications';
    EXECUTE 'DROP POLICY IF EXISTS "user_notifications_update_read_own" ON public.user_notifications';
    EXECUTE $pol$
      CREATE POLICY "user_notifications_select_recipient_only"
        ON public.user_notifications FOR SELECT TO authenticated
        USING (
          recipient_user_id = auth.uid()
          OR (
            recipient_user_id IS NULL
            AND recipient_role IS NOT NULL
            AND (
              public.has_role(auth.uid(), recipient_role)
              OR (recipient_role = 'administrator' AND public.has_role(auth.uid(), 'spiritual_responsible'))
            )
          )
        );
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "user_notifications_update_read_own"
        ON public.user_notifications FOR UPDATE TO authenticated
        USING (
          recipient_user_id = auth.uid()
          OR (
            recipient_user_id IS NULL
            AND recipient_role IS NOT NULL
            AND (
              public.has_role(auth.uid(), recipient_role)
              OR (recipient_role = 'administrator' AND public.has_role(auth.uid(), 'spiritual_responsible'))
            )
          )
        )
        WITH CHECK (
          recipient_user_id = auth.uid()
          OR (
            recipient_user_id IS NULL
            AND recipient_role IS NOT NULL
            AND (
              public.has_role(auth.uid(), recipient_role)
              OR (recipient_role = 'administrator' AND public.has_role(auth.uid(), 'spiritual_responsible'))
            )
          )
        );
    $pol$;
  END IF;

  -- Supervision messagerie (égalité stricte — les tables privées de conversation restent strictement participantes)
  IF to_regclass('public.message_reports') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "msg_reports_select_own_or_admin" ON public.message_reports';
    EXECUTE 'DROP POLICY IF EXISTS "msg_reports_select_own_or_direction" ON public.message_reports';
    EXECUTE 'DROP POLICY IF EXISTS "msg_reports_update_admin" ON public.message_reports';
    EXECUTE 'DROP POLICY IF EXISTS "msg_reports_update_direction" ON public.message_reports';
    EXECUTE $pol$
      CREATE POLICY "msg_reports_select_own_or_direction" ON public.message_reports FOR SELECT TO authenticated
        USING (reporter_id = auth.uid() OR public.is_direction_role(auth.uid()));
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "msg_reports_update_direction" ON public.message_reports FOR UPDATE TO authenticated
        USING (public.is_direction_role(auth.uid()))
        WITH CHECK (public.is_direction_role(auth.uid()));
    $pol$;
  END IF;

  IF to_regclass('public.message_access_audit_logs') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "msg_audit_select_admin" ON public.message_access_audit_logs';
    EXECUTE 'DROP POLICY IF EXISTS "msg_audit_select_direction" ON public.message_access_audit_logs';
    EXECUTE $pol$
      CREATE POLICY "msg_audit_select_direction" ON public.message_access_audit_logs FOR SELECT TO authenticated
        USING (public.is_direction_role(auth.uid()));
    $pol$;
  END IF;
END
$do$;

-- ------------------------------------------------------------------------------
-- 7. ALIGNEMENT DES FONCTIONS SECURITY DEFINER EXISTANTES (GARDÉ PAR TABLE/COLONNE)
-- ------------------------------------------------------------------------------
DO $do$
BEGIN
  -- 7a. guard_notification_update_columns (uniquement si public.notifications existe)
  IF to_regclass('public.notifications') IS NOT NULL THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.guard_notification_update_columns()
      RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $body$
      BEGIN
        IF auth.uid() IS NULL THEN RETURN NEW; END IF;
        IF NOT public.is_direction_role(auth.uid()) THEN
          IF NEW.id IS DISTINCT FROM OLD.id OR NEW.recipient_user_id IS DISTINCT FROM OLD.recipient_user_id
             OR NEW.recipient_role IS DISTINCT FROM OLD.recipient_role OR NEW.title IS DISTINCT FROM OLD.title
             OR NEW.body IS DISTINCT FROM OLD.body OR NEW.priority IS DISTINCT FROM OLD.priority
             OR NEW.action_url IS DISTINCT FROM OLD.action_url OR NEW.created_by IS DISTINCT FROM OLD.created_by THEN
            RAISE EXCEPTION 'Seul le marquage comme lu (read_at) est autorisé.';
          END IF;
        END IF;
        RETURN NEW;
      END;
      $body$;
    $fn$;
  ELSE
    RAISE NOTICE '[IGNORÉ] guard_notification_update_columns — public.notifications absente.';
  END IF;

  -- 7b. guard_content_editor_publish (site_contents)
  IF to_regclass('public.site_contents') IS NOT NULL THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.guard_content_editor_publish()
      RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $body$
      BEGIN
        IF auth.uid() IS NULL THEN RETURN NEW; END IF;
        IF NOT public.is_direction_role(auth.uid()) THEN
          IF NEW.status NOT IN ('draft', 'pending_validation') THEN
            RAISE EXCEPTION 'Un éditeur ne peut enregistrer que des brouillons ou soumettre pour validation.';
          END IF;
          NEW.published_at := NULL;
        END IF;
        RETURN NEW;
      END;
      $body$;
    $fn$;
  END IF;

  -- 7c. save_site_setting_with_version & restore_site_setting_from_history
  --     (uniquement si site_settings + site_settings_history + colonnes version & is_sensitive existent)
  IF to_regclass('public.site_settings') IS NOT NULL
     AND to_regclass('public.site_settings_history') IS NOT NULL
     AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'site_settings' AND column_name = 'version')
     AND EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'site_settings' AND column_name = 'is_sensitive') THEN

    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.save_site_setting_with_version(
        _key text, _value text, _expected_version integer, _note text DEFAULT NULL
      ) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $body$
      DECLARE
        v_uid uuid := auth.uid();
        v_row public.site_settings%ROWTYPE;
        v_old_value text;
        v_clean_value text;
      BEGIN
        IF NOT public.is_direction_role(v_uid) THEN
          RAISE EXCEPTION 'Autorisation insuffisante pour modifier le paramètre %.', _key;
        END IF;
        SELECT * INTO v_row FROM public.site_settings WHERE key = _key FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Paramètre introuvable (%).', _key; END IF;
        IF v_row.version <> _expected_version THEN
          RETURN jsonb_build_object('conflict', true, 'current_version', v_row.version, 'current_value', v_row.value, 'updated_at', v_row.updated_at);
        END IF;
        v_old_value := v_row.value;
        v_clean_value := left(coalesce(trim(_value), ''), 4000);
        UPDATE public.site_settings SET value = v_clean_value, version = v_row.version + 1, updated_by = v_uid, updated_at = now()
        WHERE key = _key RETURNING * INTO v_row;
        INSERT INTO public.site_settings_history (setting_key, old_value, new_value, version, changed_by, outcome, note)
        VALUES (_key, CASE WHEN v_row.is_sensitive THEN '[CONFIDENTIEL_MASQUÉ]' ELSE v_old_value END,
                CASE WHEN v_row.is_sensitive THEN '[CONFIDENTIEL_MASQUÉ]' ELSE v_clean_value END,
                v_row.version, v_uid, 'saved', left(coalesce(_note, 'Sauvegarde'), 240));
        INSERT INTO public.audit_logs (actor_id, action, resource_type, resource_id, previous_value, new_value)
        VALUES (v_uid, 'setting_saved', 'site_settings', _key,
                jsonb_build_object('value', CASE WHEN v_row.is_sensitive THEN '[MASQUÉ]' ELSE v_old_value END),
                jsonb_build_object('value', CASE WHEN v_row.is_sensitive THEN '[MASQUÉ]' ELSE v_clean_value END));
        RETURN jsonb_build_object('conflict', false, 'setting', to_jsonb(v_row));
      END;
      $body$;
    $fn$;

    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.restore_site_setting_from_history(_history_id uuid)
      RETURNS public.site_settings LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $body$
      DECLARE
        v_uid uuid := auth.uid();
        v_hist public.site_settings_history%ROWTYPE;
        v_setting public.site_settings%ROWTYPE;
        v_old_value text;
      BEGIN
        IF NOT public.is_direction_role(v_uid) THEN
          RAISE EXCEPTION 'Seule la direction peut restaurer une version antérieure.';
        END IF;
        SELECT * INTO v_hist FROM public.site_settings_history WHERE id = _history_id;
        IF NOT FOUND THEN RAISE EXCEPTION 'Version historique introuvable.'; END IF;
        SELECT * INTO v_setting FROM public.site_settings WHERE key = v_hist.setting_key FOR UPDATE;
        IF v_setting.is_sensitive THEN RAISE EXCEPTION 'Restauration automatique désactivée pour les paramètres sensibles.'; END IF;
        v_old_value := v_setting.value;
        UPDATE public.site_settings SET value = coalesce(v_hist.new_value, ''), version = v_setting.version + 1, updated_by = v_uid, updated_at = now()
        WHERE key = v_hist.setting_key RETURNING * INTO v_setting;
        INSERT INTO public.audit_logs (actor_id, action, resource_type, resource_id, previous_value, new_value)
        VALUES (v_uid, 'setting_restored', 'site_settings', v_hist.setting_key, jsonb_build_object('value', v_old_value), jsonb_build_object('value', v_hist.new_value));
        RETURN v_setting;
      END;
      $body$;
    $fn$;
  ELSE
    RAISE NOTICE '[IGNORÉ] save_site_setting_with_version / restore_site_setting_from_history — site_settings_history ou colonnes version/is_sensitive absentes.';
  END IF;
END
$do$;

-- 7d. get_admin_platform_metrics() : adaptatif (retourne 0 pour toute table absente,
--     notamment public.notifications si 202612180001 n'a pas été exécutée).
CREATE OR REPLACE FUNCTION public.get_admin_platform_metrics()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_total_profiles bigint := 0;
  v_active_profiles bigint := 0;
  v_new_members_30d bigint := 0;
  v_patients_count bigint := 0;
  v_published_contents bigint := 0;
  v_pending_contents bigint := 0;
  v_published_events bigint := 0;
  v_events_completed bigint := 0;
  v_media_count bigint := 0;
  v_total_event_registrations bigint := 0;
  v_open_support_requests bigint := 0;
  v_contact_pending_count bigint := 0;
  v_assistance_requests_count bigint := 0;
  v_appointments_total_count bigint := 0;
  v_appointments_pending_count bigint := 0;
  v_appointments_confirmed_count bigint := 0;
  v_unread_notifications_count bigint := 0;
  v_unresolved_errors_count bigint := 0;
  v_open_tasks_count bigint := 0;
BEGIN
  IF NOT public.is_direction_role(v_uid) THEN
    RAISE EXCEPTION 'Accès réservé à la direction habilitée.';
  END IF;

  SELECT count(*) INTO v_total_profiles FROM public.profiles;
  SELECT count(*) INTO v_active_profiles FROM public.profiles WHERE account_status = 'active';
  SELECT count(*) INTO v_new_members_30d FROM public.profiles WHERE created_at >= now() - interval '30 days';
  SELECT count(DISTINCT user_id) INTO v_patients_count FROM public.user_roles WHERE role = 'patient';

  IF to_regclass('public.site_contents') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.site_contents WHERE status = ''published''' INTO v_published_contents;
    EXECUTE 'SELECT count(*) FROM public.site_contents WHERE status = ''pending_validation''' INTO v_pending_contents;
  END IF;

  IF to_regclass('public.temple_events') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.temple_events WHERE status = ''published''' INTO v_published_events;
    EXECUTE 'SELECT count(*) FROM public.temple_events WHERE status = ''published'' AND event_date < now()' INTO v_events_completed;
  END IF;

  IF to_regclass('public.media_items') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.media_items' INTO v_media_count;
  END IF;

  IF to_regclass('public.event_registrations') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.event_registrations WHERE status = ''registered''' INTO v_total_event_registrations;
  END IF;

  IF to_regclass('public.support_requests') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.support_requests WHERE status IN (''open'', ''in_progress'')' INTO v_open_support_requests;
    EXECUTE 'SELECT count(*) FROM public.support_requests WHERE category = ''contact'' AND status IN (''open'', ''in_progress'')' INTO v_contact_pending_count;
    EXECUTE 'SELECT count(*) FROM public.support_requests WHERE category IN (''assistance'', ''patient_access'')' INTO v_assistance_requests_count;
  END IF;

  IF to_regclass('public.appointments') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.appointments' INTO v_appointments_total_count;
    EXECUTE 'SELECT count(*) FROM public.appointments WHERE status = ''pending''' INTO v_appointments_pending_count;
    EXECUTE 'SELECT count(*) FROM public.appointments WHERE status IN (''confirmed'', ''paid'', ''completed'')' INTO v_appointments_confirmed_count;
  END IF;

  IF to_regclass('public.notifications') IS NOT NULL THEN
    EXECUTE $q$
      SELECT count(*) FROM public.notifications
      WHERE read_at IS NULL
        AND (
          recipient_user_id = $1
          OR recipient_role IN (SELECT role FROM public.user_roles WHERE user_id = $1)
        )
    $q$ INTO v_unread_notifications_count USING v_uid;
  ELSIF to_regclass('public.user_notifications') IS NOT NULL THEN
    EXECUTE $q$
      SELECT count(*) FROM public.user_notifications
      WHERE is_read = false
        AND (
          recipient_user_id = $1
          OR recipient_role IN (SELECT role FROM public.user_roles WHERE user_id = $1)
          OR (recipient_role = 'administrator' AND public.is_direction_role($1))
        )
    $q$ INTO v_unread_notifications_count USING v_uid;
  END IF;

  IF to_regclass('public.system_error_logs') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.system_error_logs WHERE resolved = false' INTO v_unresolved_errors_count;
  END IF;

  IF to_regclass('public.admin_tasks') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM public.admin_tasks WHERE status <> ''done''' INTO v_open_tasks_count;
  END IF;

  RETURN jsonb_build_object(
    'total_profiles', v_total_profiles,
    'active_profiles', v_active_profiles,
    'new_members_30d', v_new_members_30d,
    'patients_count', v_patients_count,
    'published_contents', v_published_contents,
    'pending_contents', v_pending_contents,
    'published_events', v_published_events,
    'events_completed', v_events_completed,
    'media_count', v_media_count,
    'total_event_registrations', v_total_event_registrations,
    'open_support_requests', v_open_support_requests,
    'contact_pending_count', v_contact_pending_count,
    'assistance_requests_count', v_assistance_requests_count,
    'appointments_total_count', v_appointments_total_count,
    'appointments_pending_count', v_appointments_pending_count,
    'appointments_confirmed_count', v_appointments_confirmed_count,
    'unread_notifications_count', v_unread_notifications_count,
    'unresolved_errors_count', v_unresolved_errors_count,
    'open_tasks_count', v_open_tasks_count
  );
END;
$$;

-- 7e. Autres RPC SECURITY DEFINER modulaires (gardées par existence des tables)
DO $do$
BEGIN
  IF to_regclass('storage.objects') IS NOT NULL THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.get_public_media_storage_usage()
      RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, storage AS $body$
      DECLARE v_count bigint := 0; v_bytes bigint := 0;
      BEGIN
        IF NOT (public.is_direction_role(auth.uid()) OR public.has_role(auth.uid(), 'editor')) THEN
          RAISE EXCEPTION 'Accès réservé aux profils habilités.';
        END IF;
        SELECT count(*)::bigint, COALESCE(sum((metadata->>'size')::bigint), 0)::bigint INTO v_count, v_bytes
        FROM storage.objects WHERE bucket_id = 'public-media';
        RETURN jsonb_build_object('bucket', 'public-media', 'file_count', v_count, 'total_bytes', v_bytes, 'max_file_bytes', 52428800, 'measured_at', now());
      END;
      $body$;
    $fn$;
  END IF;

  IF to_regclass('public.login_notification_events') IS NOT NULL THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.get_auth_notification_stats(p_days integer DEFAULT 30)
      RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $body$
      DECLARE v_signups bigint := 0; v_logins bigint := 0;
      BEGIN
        IF NOT public.is_direction_role(auth.uid()) THEN
          RAISE EXCEPTION 'Accès réservé à la direction.' USING ERRCODE = '42501';
        END IF;
        SELECT count(*) FILTER (WHERE event_category = 'signup'), count(*) FILTER (WHERE event_category = 'login')
        INTO v_signups, v_logins FROM public.login_notification_events WHERE event_category IN ('signup', 'login');
        RETURN jsonb_build_object('total_signups', v_signups, 'total_logins', v_logins);
      END;
      $body$;
    $fn$;
  END IF;

  IF to_regclass('public.post_likes') IS NOT NULL
     AND to_regclass('public.post_comments') IS NOT NULL
     AND to_regclass('public.community_reviews') IS NOT NULL THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.get_admin_community_stats()
      RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public STABLE AS $body$
      BEGIN
        IF NOT public.is_direction_role(auth.uid()) THEN
          RAISE EXCEPTION 'FORBIDDEN';
        END IF;
        RETURN jsonb_build_object(
          'total_likes', (SELECT count(*) FROM public.post_likes),
          'total_comments', (SELECT count(*) FROM public.post_comments),
          'visible_comments', (SELECT count(*) FROM public.post_comments WHERE status = 'visible'),
          'hidden_comments', (SELECT count(*) FROM public.post_comments WHERE status = 'hidden'),
          'total_reviews', (SELECT count(*) FROM public.community_reviews),
          'pending_reviews', (SELECT count(*) FROM public.community_reviews WHERE status = 'pending'),
          'approved_reviews', (SELECT count(*) FROM public.community_reviews WHERE status = 'approved'),
          'rejected_reviews', (SELECT count(*) FROM public.community_reviews WHERE status = 'rejected'),
          'average_rating', (SELECT coalesce(round(avg(rating)::numeric, 2), 0) FROM public.community_reviews WHERE status = 'approved'),
          'top_liked', coalesce((
            SELECT jsonb_agg(row_to_json(t)) FROM (
              SELECT target_type, target_id, target_id::text AS title, count(*)::int AS count
              FROM public.post_likes GROUP BY target_type, target_id ORDER BY count DESC LIMIT 5
            ) t
          ), '[]'::jsonb),
          'top_commented', coalesce((
            SELECT jsonb_agg(row_to_json(t)) FROM (
              SELECT target_type, target_id, target_id::text AS title, count(*)::int AS count
              FROM public.post_comments WHERE status = 'visible' GROUP BY target_type, target_id ORDER BY count DESC LIMIT 5
            ) t
          ), '[]'::jsonb)
        );
      END;
      $body$;
    $fn$;
  END IF;

  IF to_regclass('public.ai_usage_logs') IS NOT NULL THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.get_ai_usage_summary(p_days integer DEFAULT 30)
      RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public STABLE AS $body$
      DECLARE v_days integer := greatest(1, least(365, coalesce(p_days, 30)));
      BEGIN
        IF NOT public.is_direction_role(auth.uid()) THEN
          RAISE EXCEPTION 'Accès réservé à la direction.';
        END IF;
        RETURN jsonb_build_object(
          'window_days', v_days,
          'total_requests', (SELECT count(*)::int FROM public.ai_usage_logs WHERE created_at >= now() - make_interval(days => v_days)),
          'error_count', (SELECT count(*)::int FROM public.ai_usage_logs WHERE created_at >= now() - make_interval(days => v_days) AND status = 'error'),
          'rate_limited_count', (SELECT count(*)::int FROM public.ai_usage_logs WHERE created_at >= now() - make_interval(days => v_days) AND status = 'rate_limited'),
          'total_prompt_tokens', (SELECT coalesce(sum(prompt_tokens), 0)::bigint FROM public.ai_usage_logs WHERE created_at >= now() - make_interval(days => v_days)),
          'total_completion_tokens', (SELECT coalesce(sum(completion_tokens), 0)::bigint FROM public.ai_usage_logs WHERE created_at >= now() - make_interval(days => v_days)),
          'estimated_cost_usd', (SELECT coalesce(round(sum(estimated_cost_usd)::numeric, 6), 0) FROM public.ai_usage_logs WHERE created_at >= now() - make_interval(days => v_days)),
          'by_feature', coalesce((
            SELECT jsonb_agg(jsonb_build_object('feature', feature, 'count', cnt))
            FROM (
              SELECT feature, count(*)::int AS cnt FROM public.ai_usage_logs
              WHERE created_at >= now() - make_interval(days => v_days) GROUP BY feature ORDER BY cnt DESC
            ) t
          ), '[]'::jsonb)
        );
      END;
      $body$;
    $fn$;
  END IF;

  -- Messagerie instantanée (202612260001)
  IF to_regclass('public.conversations') IS NOT NULL
     AND to_regclass('public.conversation_participants') IS NOT NULL
     AND to_regclass('public.messages') IS NOT NULL
     AND to_regclass('public.user_blocks') IS NOT NULL
     AND to_regclass('public.message_reports') IS NOT NULL
     AND to_regclass('public.message_access_audit_logs') IS NOT NULL THEN

    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.list_messagable_contacts(_search text DEFAULT '')
      RETURNS TABLE (id uuid, full_name text, avatar_url text, primary_role text)
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $body$
        SELECT
          p.id,
          COALESCE(NULLIF(trim(p.full_name), ''), split_part(COALESCE(p.email, 'Membre'), '@', 1)) AS full_name,
          p.avatar_url,
          COALESCE(
            (
              SELECT ur.role FROM public.user_roles ur WHERE ur.user_id = p.id
              ORDER BY CASE ur.role
                WHEN 'spiritual_responsible' THEN 1
                WHEN 'administrator' THEN 2
                WHEN 'editor' THEN 3
                WHEN 'patient' THEN 4
                ELSE 5
              END
              LIMIT 1
            ),
            'member'
          ) AS primary_role
        FROM public.profiles p
        WHERE auth.uid() IS NOT NULL
          AND p.id <> auth.uid()
          AND p.account_status = 'active'
          AND NOT public.is_blocked_between(auth.uid(), p.id)
          AND (
            trim(COALESCE(_search, '')) = ''
            OR p.full_name ILIKE '%' || trim(_search) || '%'
            OR p.email ILIKE '%' || trim(_search) || '%'
          )
        ORDER BY full_name ASC
        LIMIT 50;
      $body$;
    $fn$;

    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.get_conversation_directory_profiles(_conversation_ids uuid[])
      RETURNS TABLE (user_id uuid, full_name text, avatar_url text, primary_role text)
      LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $body$
        SELECT DISTINCT
          p.id AS user_id,
          COALESCE(NULLIF(trim(p.full_name), ''), split_part(COALESCE(p.email, 'Membre'), '@', 1)) AS full_name,
          p.avatar_url,
          COALESCE(
            (
              SELECT ur.role FROM public.user_roles ur WHERE ur.user_id = p.id
              ORDER BY CASE ur.role
                WHEN 'spiritual_responsible' THEN 1
                WHEN 'administrator' THEN 2
                WHEN 'editor' THEN 3
                WHEN 'patient' THEN 4
                ELSE 5
              END
              LIMIT 1
            ),
            'member'
          ) AS primary_role
        FROM public.conversation_participants cp
        JOIN public.profiles p ON p.id = cp.user_id
        WHERE auth.uid() IS NOT NULL
          AND cp.conversation_id = ANY(_conversation_ids)
          AND public.is_conversation_participant(cp.conversation_id, auth.uid());
      $body$;
    $fn$;

    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.get_messaging_supervision_stats()
      RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $body$
      BEGIN
        IF NOT public.is_direction_role(auth.uid()) THEN
          RAISE EXCEPTION 'Accès réservé à la direction habilitée.';
        END IF;
        RETURN jsonb_build_object(
          'total_conversations', (SELECT count(*)::int FROM public.conversations),
          'total_messages', (SELECT count(*)::int FROM public.messages WHERE deleted_at IS NULL),
          'active_users_30d', (SELECT count(DISTINCT sender_id)::int FROM public.messages WHERE created_at >= now() - interval '30 days'),
          'open_reports', (SELECT count(*)::int FROM public.message_reports WHERE status IN ('open', 'reviewing')),
          'total_reports', (SELECT count(*)::int FROM public.message_reports),
          'total_blocks', (SELECT count(*)::int FROM public.user_blocks),
          'exceptional_access_requests', (SELECT count(*)::int FROM public.message_access_audit_logs)
        );
      END;
      $body$;
    $fn$;

    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.request_exceptional_message_access(
        _report_id uuid, _conversation_id uuid, _justification text
      ) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $body$
      DECLARE v_me uuid := auth.uid(); v_log_id uuid;
      BEGIN
        IF NOT public.is_direction_role(v_me) THEN
          RAISE EXCEPTION 'Réservé à la direction habilitée.';
        END IF;
        IF char_length(trim(COALESCE(_justification, ''))) < 20 THEN
          RAISE EXCEPTION 'Justification détaillée (minimum 20 caractères) obligatoire.';
        END IF;
        INSERT INTO public.message_access_audit_logs (actor_id, report_id, conversation_id, justification, status, expires_at)
        VALUES (v_me, _report_id, _conversation_id, trim(_justification), 'pending_approval', now() + interval '24 hours')
        RETURNING id INTO v_log_id;
        INSERT INTO public.audit_logs (actor_id, action, resource_type, resource_id, justification, is_exceptional)
        VALUES (v_me, 'exceptional_message_access_requested', 'conversations', _conversation_id::text, trim(_justification), true);
        RETURN v_log_id;
      END;
      $body$;
    $fn$;
  ELSE
    RAISE NOTICE '[IGNORÉ] Fonctions RPC messagerie — tables 202612260001 absentes ou incomplètes.';
  END IF;
END
$do$;

-- ------------------------------------------------------------------------------
-- 8. RPC ATOMIQUES : RÔLES, STATUTS, PROCÉDURES EXCEPTIONNELLES & ACCÈS PATIENT
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.direction_manage_user_role(
  _target_user_id uuid,
  _role text,
  _operation text,
  _justification text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_actor_roles text[];
  v_prev_roles text[];
  v_next_roles text[];
BEGIN
  IF NOT public.is_direction_role(v_actor) THEN
    RAISE EXCEPTION 'Accès réservé à la direction (administrator / spiritual_responsible).';
  END IF;
  IF _role NOT IN ('member', 'patient', 'editor', 'spiritual_responsible', 'administrator') THEN
    RAISE EXCEPTION 'Rôle invalide (%).', _role;
  END IF;
  IF _operation NOT IN ('grant', 'revoke') THEN
    RAISE EXCEPTION 'Opération invalide.';
  END IF;
  IF _operation = 'revoke' AND _role = 'member' THEN
    RAISE EXCEPTION 'Le rôle de base member est conservé pour tout compte actif.';
  END IF;
  IF _operation = 'revoke' AND _role IN ('administrator', 'spiritual_responsible') THEN
    RAISE EXCEPTION 'Le retrait d’un rôle de direction exige la procédure exceptionnelle auditée.';
  END IF;

  SELECT coalesce(array_agg(role ORDER BY role), '{}') INTO v_actor_roles FROM public.user_roles WHERE user_id = v_actor;
  SELECT coalesce(array_agg(role ORDER BY role), '{}') INTO v_prev_roles FROM public.user_roles WHERE user_id = _target_user_id;

  IF _operation = 'grant' THEN
    INSERT INTO public.user_roles (user_id, role, granted_by)
    VALUES (_target_user_id, _role, v_actor)
    ON CONFLICT (user_id, role) DO NOTHING;
  ELSE
    DELETE FROM public.user_roles WHERE user_id = _target_user_id AND role = _role;
  END IF;

  SELECT coalesce(array_agg(role ORDER BY role), '{}') INTO v_next_roles FROM public.user_roles WHERE user_id = _target_user_id;

  INSERT INTO public.audit_logs (
    actor_id, actor_roles, target_user_id, action, resource_type, resource_id,
    previous_value, new_value, justification, is_exceptional
  ) VALUES (
    v_actor, v_actor_roles, _target_user_id,
    CASE WHEN _operation = 'grant' THEN 'role_granted' ELSE 'role_revoked' END,
    'user_roles', _target_user_id::text,
    jsonb_build_object('roles', v_prev_roles),
    jsonb_build_object('roles', v_next_roles, 'changed_role', _role),
    nullif(trim(coalesce(_justification, '')), ''),
    false
  );

  RETURN jsonb_build_object('user_id', _target_user_id, 'roles', v_next_roles);
END;
$$;

CREATE OR REPLACE FUNCTION public.direction_set_account_status(
  _target_user_id uuid,
  _new_status text,
  _justification text DEFAULT NULL
)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_actor_roles text[];
  v_old_status text;
BEGIN
  IF NOT public.is_direction_role(v_actor) THEN
    RAISE EXCEPTION 'Accès réservé à la direction.';
  END IF;
  IF _new_status NOT IN ('active', 'suspended', 'pending_verification', 'archived') THEN
    RAISE EXCEPTION 'Statut invalide.';
  END IF;
  IF v_actor = _target_user_id AND _new_status <> 'active' THEN
    RAISE EXCEPTION 'Vous ne pouvez pas suspendre ou archiver votre propre compte.';
  END IF;
  IF public.is_direction_role(_target_user_id) AND _new_status <> 'active' THEN
    RAISE EXCEPTION 'La suspension/archivage d’un compte de direction exige la procédure exceptionnelle auditée.';
  END IF;

  SELECT account_status INTO v_old_status FROM public.profiles WHERE id = _target_user_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Compte introuvable.'; END IF;

  SELECT coalesce(array_agg(role ORDER BY role), '{}') INTO v_actor_roles FROM public.user_roles WHERE user_id = v_actor;

  UPDATE public.profiles SET account_status = _new_status, updated_at = now() WHERE id = _target_user_id;

  INSERT INTO public.audit_logs (
    actor_id, actor_roles, target_user_id, action, resource_type, resource_id,
    previous_value, new_value, justification, is_exceptional
  ) VALUES (
    v_actor, v_actor_roles, _target_user_id, 'account_status_updated', 'profiles', _target_user_id::text,
    jsonb_build_object('account_status', v_old_status),
    jsonb_build_object('account_status', _new_status),
    nullif(trim(coalesce(_justification, '')), ''),
    false
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.direction_request_exceptional_change(
  _target_user_id uuid,
  _action_type text,
  _target_role text,
  _justification text
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor uuid := auth.uid(); v_req_id uuid;
BEGIN
  IF NOT public.is_direction_role(v_actor) THEN
    RAISE EXCEPTION 'Accès réservé à la direction.';
  END IF;
  IF v_actor = _target_user_id THEN
    RAISE EXCEPTION 'Vous ne pouvez pas ouvrir une procédure exceptionnelle contre votre propre compte.';
  END IF;
  IF char_length(trim(coalesce(_justification, ''))) < 20 THEN
    RAISE EXCEPTION 'Une justification détaillée (minimum 20 caractères) est obligatoire.';
  END IF;

  INSERT INTO public.direction_change_requests (requested_by, target_user_id, action_type, target_role, justification)
  VALUES (v_actor, _target_user_id, _action_type, _target_role, trim(_justification))
  RETURNING id INTO v_req_id;

  INSERT INTO public.audit_logs (actor_id, target_user_id, action, resource_type, resource_id, new_value, justification, is_exceptional)
  VALUES (v_actor, _target_user_id, 'direction_change_requested', 'direction_change_requests', v_req_id::text,
          jsonb_build_object('action_type', _action_type, 'target_role', _target_role), trim(_justification), true);
  RETURN v_req_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.direction_review_exceptional_change(
  _request_id uuid,
  _approve boolean,
  _review_note text
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_reviewer uuid := auth.uid();
  v_req public.direction_change_requests%ROWTYPE;
BEGIN
  IF NOT public.is_direction_role(v_reviewer) THEN
    RAISE EXCEPTION 'Accès réservé à la direction.';
  END IF;
  SELECT * INTO v_req FROM public.direction_change_requests WHERE id = _request_id FOR UPDATE;
  IF NOT FOUND OR v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Demande introuvable ou déjà traitée.';
  END IF;
  IF v_req.requested_by = v_reviewer THEN
    RAISE EXCEPTION 'Principe des quatre yeux : un autre responsable de direction doit valider cette demande.';
  END IF;
  IF v_req.target_user_id = v_reviewer THEN
    RAISE EXCEPTION 'Un compte ciblé ne peut pas valider une modification exceptionnelle le concernant.';
  END IF;

  IF NOT _approve THEN
    UPDATE public.direction_change_requests
    SET status = 'rejected', reviewed_by = v_reviewer, review_note = left(coalesce(_review_note, ''), 1000), reviewed_at = now()
    WHERE id = _request_id;
    INSERT INTO public.audit_logs (actor_id, target_user_id, action, resource_type, resource_id, justification, is_exceptional)
    VALUES (v_reviewer, v_req.target_user_id, 'direction_change_rejected', 'direction_change_requests', _request_id::text, coalesce(_review_note, ''), true);
    RETURN jsonb_build_object('status', 'rejected');
  END IF;

  PERFORM set_config('app.exceptional_direction_change', 'approved', true);
  IF v_req.action_type = 'revoke_direction_role' AND v_req.target_role IS NOT NULL THEN
    DELETE FROM public.user_roles WHERE user_id = v_req.target_user_id AND role = v_req.target_role;
  ELSIF v_req.action_type = 'suspend_direction_account' THEN
    UPDATE public.profiles SET account_status = 'suspended', updated_at = now() WHERE id = v_req.target_user_id;
  ELSIF v_req.action_type = 'archive_direction_account' THEN
    UPDATE public.profiles SET account_status = 'archived', updated_at = now() WHERE id = v_req.target_user_id;
  END IF;

  UPDATE public.direction_change_requests
  SET status = 'executed', reviewed_by = v_reviewer, review_note = left(coalesce(_review_note, ''), 1000), reviewed_at = now()
  WHERE id = _request_id;

  INSERT INTO public.audit_logs (actor_id, target_user_id, action, resource_type, resource_id, new_value, justification, is_exceptional)
  VALUES (v_reviewer, v_req.target_user_id, 'direction_change_executed', 'direction_change_requests', _request_id::text,
          jsonb_build_object('action_type', v_req.action_type, 'target_role', v_req.target_role), v_req.justification, true);
  RETURN jsonb_build_object('status', 'executed');
END;
$$;

CREATE OR REPLACE FUNCTION public.request_exceptional_patient_access(
  _patient_id uuid,
  _scopes text[],
  _justification text
)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_actor uuid := auth.uid(); v_req_id uuid;
BEGIN
  IF NOT public.is_direction_role(v_actor) THEN
    RAISE EXCEPTION 'Réservé à la direction habilitée.';
  END IF;
  IF char_length(trim(coalesce(_justification, ''))) < 20 THEN
    RAISE EXCEPTION 'Justification écrite détaillée (minimum 20 caractères) obligatoire.';
  END IF;
  INSERT INTO public.patient_access_requests (actor_id, patient_id, requested_scopes, justification, status, expires_at)
  VALUES (v_actor, _patient_id, _scopes, trim(_justification), 'pending', now() + interval '24 hours')
  RETURNING id INTO v_req_id;
  INSERT INTO public.audit_logs (actor_id, target_user_id, action, resource_type, resource_id, new_value, justification, is_exceptional)
  VALUES (v_actor, _patient_id, 'exceptional_patient_access_requested', 'patient_access_requests', v_req_id::text,
          jsonb_build_object('scopes', _scopes), trim(_justification), true);
  RETURN v_req_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.review_exceptional_patient_access(
  _request_id uuid,
  _approve boolean,
  _review_note text,
  _duration_hours integer DEFAULT 24
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_reviewer uuid := auth.uid();
  v_req public.patient_access_requests%ROWTYPE;
  v_safe_hours integer := greatest(1, least(72, coalesce(_duration_hours, 24)));
BEGIN
  SELECT * INTO v_req FROM public.patient_access_requests WHERE id = _request_id FOR UPDATE;
  IF NOT FOUND OR v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Demande introuvable ou déjà traitée.';
  END IF;
  IF NOT (v_req.patient_id = v_reviewer OR (public.is_direction_role(v_reviewer) AND v_req.actor_id <> v_reviewer)) THEN
    RAISE EXCEPTION 'Seul le patient concerné ou un autre membre de direction peut statuer.';
  END IF;

  UPDATE public.patient_access_requests
  SET
    status = CASE WHEN _approve THEN 'approved' ELSE 'denied' END,
    reviewed_by = v_reviewer,
    review_note = left(coalesce(_review_note, ''), 1000),
    expires_at = CASE WHEN _approve THEN now() + make_interval(hours => v_safe_hours) ELSE now() END,
    reviewed_at = now()
  WHERE id = _request_id;

  INSERT INTO public.audit_logs (actor_id, target_user_id, action, resource_type, resource_id, new_value, justification, is_exceptional)
  VALUES (
    v_reviewer, v_req.patient_id,
    CASE WHEN _approve THEN 'exceptional_patient_access_approved' ELSE 'exceptional_patient_access_denied' END,
    'patient_access_requests', _request_id::text,
    jsonb_build_object('actor_id', v_req.actor_id, 'scopes', v_req.requested_scopes, 'duration_hours', v_safe_hours),
    coalesce(nullif(trim(_review_note), ''), v_req.justification),
    true
  );
  RETURN jsonb_build_object('status', CASE WHEN _approve THEN 'approved' ELSE 'denied' END);
END;
$$;

-- Droits d'exécution stricts
REVOKE ALL ON FUNCTION public.is_direction_role(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_direction_role(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.has_role(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, text) TO authenticated;
REVOKE ALL ON FUNCTION public.has_authorized_patient_access(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_authorized_patient_access(uuid, uuid, text) TO authenticated;
REVOKE ALL ON FUNCTION public.get_admin_platform_metrics() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_admin_platform_metrics() TO authenticated;
REVOKE ALL ON FUNCTION public.direction_manage_user_role(uuid, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.direction_manage_user_role(uuid, text, text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.direction_set_account_status(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.direction_set_account_status(uuid, text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.direction_request_exceptional_change(uuid, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.direction_request_exceptional_change(uuid, text, text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.direction_review_exceptional_change(uuid, boolean, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.direction_review_exceptional_change(uuid, boolean, text) TO authenticated;
REVOKE ALL ON FUNCTION public.request_exceptional_patient_access(uuid, text[], text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.request_exceptional_patient_access(uuid, text[], text) TO authenticated;
REVOKE ALL ON FUNCTION public.review_exceptional_patient_access(uuid, boolean, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.review_exceptional_patient_access(uuid, boolean, text, integer) TO authenticated;

-- ------------------------------------------------------------------------------
-- 9. TRIGGERS COMMUNAUTAIRES CONDITIONNELS (remplace 'responsible' -> is_direction_role)
-- ------------------------------------------------------------------------------
DO $do$
BEGIN
  IF to_regclass('public.post_comments') IS NOT NULL THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.trg_post_comments_before_update()
      RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $body$
      DECLARE
        v_is_moderator boolean;
      BEGIN
        v_is_moderator := public.is_direction_role(auth.uid());

        NEW.id := OLD.id;
        NEW.user_id := OLD.user_id;
        NEW.target_type := OLD.target_type;
        NEW.target_id := OLD.target_id;
        NEW.media_item_id := OLD.media_item_id;
        NEW.site_content_id := OLD.site_content_id;
        NEW.parent_comment_id := OLD.parent_comment_id;
        NEW.created_at := OLD.created_at;
        NEW.updated_at := now();

        IF NOT v_is_moderator THEN
          IF OLD.user_id <> auth.uid() THEN
            RAISE EXCEPTION 'Action non autorisée sur le commentaire d’un autre utilisateur.';
          END IF;
          NEW.status := OLD.status;
          NEW.moderated_by := OLD.moderated_by;
          NEW.moderated_at := OLD.moderated_at;
          NEW.moderation_note := OLD.moderation_note;
          NEW.author_display_name := OLD.author_display_name;
          NEW.author_avatar_url := OLD.author_avatar_url;
          NEW.body := btrim(NEW.body);
          IF NEW.body IS DISTINCT FROM OLD.body THEN
            NEW.is_edited := true;
            NEW.edited_at := now();
          END IF;
        ELSE
          IF NEW.status IS DISTINCT FROM OLD.status THEN
            NEW.moderated_by := auth.uid();
            NEW.moderated_at := now();
          END IF;
          IF NEW.body IS DISTINCT FROM OLD.body AND OLD.user_id = auth.uid() THEN
            NEW.body := btrim(NEW.body);
            NEW.is_edited := true;
            NEW.edited_at := now();
          ELSIF NEW.body IS DISTINCT FROM OLD.body THEN
            NEW.body := OLD.body;
          END IF;
        END IF;

        RETURN NEW;
      END;
      $body$;
    $fn$;
  END IF;

  IF to_regclass('public.community_reviews') IS NOT NULL THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION public.trg_community_reviews_before_update()
      RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $body$
      DECLARE
        v_is_moderator boolean;
      BEGIN
        v_is_moderator := public.is_direction_role(auth.uid());

        NEW.id := OLD.id;
        NEW.user_id := OLD.user_id;
        NEW.context_key := OLD.context_key;
        NEW.created_at := OLD.created_at;
        NEW.updated_at := now();

        IF NOT v_is_moderator THEN
          IF OLD.user_id <> auth.uid() THEN
            RAISE EXCEPTION 'Action non autorisée sur l’avis d’un autre utilisateur.';
          END IF;
          NEW.comment := btrim(NEW.comment);
          NEW.author_display_name := public.community_safe_display_name(NEW.user_id, NEW.author_display_name);
          NEW.status := 'pending';
          NEW.moderated_by := NULL;
          NEW.moderated_at := NULL;
          NEW.moderation_note := NULL;
        ELSE
          IF OLD.user_id <> auth.uid() THEN
            NEW.rating := OLD.rating;
            NEW.comment := OLD.comment;
            NEW.author_display_name := OLD.author_display_name;
          END IF;
          IF NEW.status IS DISTINCT FROM OLD.status THEN
            NEW.moderated_by := auth.uid();
            NEW.moderated_at := now();
          END IF;
        END IF;

        RETURN NEW;
      END;
      $body$;
    $fn$;
  END IF;
END
$do$;

COMMIT;
