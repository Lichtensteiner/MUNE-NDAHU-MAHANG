-- ==============================================================================
-- MIGRATION : 202612310001_admin_numbering_tasks_and_safe_deletion.sql
-- Projet : MUNE NDAHU MAHANG — C.I.T.R.A.B. (Ntoum, Gabon)
-- Objet :
--   1. Numérotation permanente, unique et NON réutilisable (NO CYCLE) :
--        - public.profiles.member_number        -> Membre N° 001
--        - public.messages.message_number       -> Message N° 0001
--        - public.user_notifications.notification_number -> Notification N° 0001
--        - public.admin_tasks.task_number       -> Tâche N° 0001
--      Conception anti-double-incrémentation :
--        - AUCUN DEFAULT nextval() sur ces colonnes (DROP DEFAULT explicite).
--        - Un seul trigger BEFORE INSERT appelle nextval() une unique fois.
--        - Un trigger BEFORE UPDATE distinct gèle la valeur (immuable).
--        - Recalage monotone via pg_sequences.last_value : une séquence ne
--          recule JAMAIS lors d'une réexécution ou après suppression.
--   2. Création idempotente de public.admin_tasks (vérifiée absente en base
--      active le 2026-12-22) avec statut 'cancelled' ('annulée'), responsable
--      assigné (ON DELETE SET NULL), date limite, RLS direction 5 rôles et
--      publication supabase_realtime.
--   3. Journal immuable public.admin_deletion_audit_logs (survit à
--      ON DELETE CASCADE) pour les archivages et suppressions de comptes.
--   4. RPC SECURITY DEFINER strictement réservées aux participants pour
--      supprimer un message ou une conversation (ZERO accès automatique aux
--      conversations privées patient <-> responsable spirituel).
--
-- IMPORTANT : Ce fichier est fourni pour revue avant exécution manuelle dans
-- Supabase SQL Editor. Il préserve intégralement les données existantes et
-- ne modifie pas guard_profile_sensitive_columns() (architecture 5 rôles).
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. SÉQUENCES PERMANENTES NON RÉUTILISABLES (NO CYCLE)
-- ------------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.member_number_seq START WITH 1 INCREMENT BY 1 NO CYCLE;
CREATE SEQUENCE IF NOT EXISTS public.message_number_seq START WITH 1 INCREMENT BY 1 NO CYCLE;
CREATE SEQUENCE IF NOT EXISTS public.notification_number_seq START WITH 1 INCREMENT BY 1 NO CYCLE;
CREATE SEQUENCE IF NOT EXISTS public.task_number_seq START WITH 1 INCREMENT BY 1 NO CYCLE;

-- ------------------------------------------------------------------------------
-- 2. FONCTIONS TRIGGER (ATTRIBUTION UNIQUE & IMMUABILITÉ)
--    Note : aucune n'est exécutable directement par PUBLIC, anon ou authenticated.
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.assign_member_number()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  -- Consomme exactement 1 numéro par insertion (aucun DEFAULT nextval sur la colonne)
  NEW.member_number := nextval('public.member_number_seq');
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.freeze_member_number()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.member_number IS NOT NULL THEN
    NEW.member_number := OLD.member_number;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.assign_message_number()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.message_number := nextval('public.message_number_seq');
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.freeze_message_number()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.message_number IS NOT NULL THEN
    NEW.message_number := OLD.message_number;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.assign_notification_number()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.notification_number := nextval('public.notification_number_seq');
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.freeze_notification_number()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.notification_number IS NOT NULL THEN
    NEW.notification_number := OLD.notification_number;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.assign_task_number()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  NEW.task_number := nextval('public.task_number_seq');
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.freeze_task_number()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF OLD.task_number IS NOT NULL THEN
    NEW.task_number := OLD.task_number;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.assign_member_number() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.freeze_member_number() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.assign_message_number() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.freeze_message_number() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.assign_notification_number() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.freeze_notification_number() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.assign_task_number() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.freeze_task_number() FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------------------
-- 3. NUMÉROTATION DES MEMBRES (public.profiles -> Membre N° 001)
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_max bigint;
  v_seq_last bigint;
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL THEN
    ALTER TABLE public.profiles
      ADD COLUMN IF NOT EXISTS member_number bigint;

    -- Supprimer tout DEFAULT éventuel pour garantir 1 seul nextval() (via trigger)
    ALTER TABLE public.profiles
      ALTER COLUMN member_number DROP DEFAULT;

    -- Rétro-attribution stable des profils existants sans numéro
    WITH numbered AS (
      SELECT id, nextval('public.member_number_seq') AS seq_num
      FROM public.profiles
      WHERE member_number IS NULL
      ORDER BY created_at ASC, id ASC
    )
    UPDATE public.profiles p
    SET member_number = n.seq_num
    FROM numbered n
    WHERE p.id = n.id;

    -- Recalage STRICTEMENT monotone (ne recule jamais, même après suppression)
    SELECT COALESCE(MAX(member_number), 0) INTO v_max FROM public.profiles;
    SELECT s.last_value INTO v_seq_last
    FROM pg_sequences s
    WHERE s.schemaname = 'public' AND s.sequencename = 'member_number_seq';

    IF v_max > COALESCE(v_seq_last, 0) THEN
      PERFORM setval('public.member_number_seq', v_max, true);
    END IF;

    ALTER TABLE public.profiles
      ALTER COLUMN member_number SET NOT NULL;

    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.profiles'::regclass
        AND conname = 'uq_profiles_member_number'
    ) THEN
      ALTER TABLE public.profiles
        ADD CONSTRAINT uq_profiles_member_number UNIQUE (member_number);
    END IF;

    CREATE INDEX IF NOT EXISTS idx_profiles_member_number
      ON public.profiles (member_number);

    DROP TRIGGER IF EXISTS trg_assign_profiles_member_number ON public.profiles;
    CREATE TRIGGER trg_assign_profiles_member_number
      BEFORE INSERT ON public.profiles
      FOR EACH ROW EXECUTE FUNCTION public.assign_member_number();

    DROP TRIGGER IF EXISTS trg_freeze_profiles_member_number ON public.profiles;
    CREATE TRIGGER trg_freeze_profiles_member_number
      BEFORE UPDATE ON public.profiles
      FOR EACH ROW EXECUTE FUNCTION public.freeze_member_number();
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 4. NUMÉROTATION DES MESSAGES (public.messages -> Message N° 0001)
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_max bigint;
  v_seq_last bigint;
BEGIN
  IF to_regclass('public.messages') IS NOT NULL THEN
    ALTER TABLE public.messages
      ADD COLUMN IF NOT EXISTS message_number bigint;

    ALTER TABLE public.messages
      ALTER COLUMN message_number DROP DEFAULT;

    WITH numbered AS (
      SELECT id, nextval('public.message_number_seq') AS seq_num
      FROM public.messages
      WHERE message_number IS NULL
      ORDER BY created_at ASC, id ASC
    )
    UPDATE public.messages m
    SET message_number = n.seq_num
    FROM numbered n
    WHERE m.id = n.id;

    SELECT COALESCE(MAX(message_number), 0) INTO v_max FROM public.messages;
    SELECT s.last_value INTO v_seq_last
    FROM pg_sequences s
    WHERE s.schemaname = 'public' AND s.sequencename = 'message_number_seq';

    IF v_max > COALESCE(v_seq_last, 0) THEN
      PERFORM setval('public.message_number_seq', v_max, true);
    END IF;

    ALTER TABLE public.messages
      ALTER COLUMN message_number SET NOT NULL;

    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.messages'::regclass
        AND conname = 'uq_messages_message_number'
    ) THEN
      ALTER TABLE public.messages
        ADD CONSTRAINT uq_messages_message_number UNIQUE (message_number);
    END IF;

    CREATE INDEX IF NOT EXISTS idx_messages_message_number
      ON public.messages (message_number);

    DROP TRIGGER IF EXISTS trg_assign_messages_message_number ON public.messages;
    CREATE TRIGGER trg_assign_messages_message_number
      BEFORE INSERT ON public.messages
      FOR EACH ROW EXECUTE FUNCTION public.assign_message_number();

    DROP TRIGGER IF EXISTS trg_freeze_messages_message_number ON public.messages;
    CREATE TRIGGER trg_freeze_messages_message_number
      BEFORE UPDATE ON public.messages
      FOR EACH ROW EXECUTE FUNCTION public.freeze_message_number();
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 5. NUMÉROTATION DES NOTIFICATIONS (public.user_notifications -> Notification N° 0001)
-- ------------------------------------------------------------------------------
DO $$
DECLARE
  v_max bigint;
  v_seq_last bigint;
BEGIN
  IF to_regclass('public.user_notifications') IS NOT NULL THEN
    ALTER TABLE public.user_notifications
      ADD COLUMN IF NOT EXISTS notification_number bigint;

    ALTER TABLE public.user_notifications
      ALTER COLUMN notification_number DROP DEFAULT;

    WITH numbered AS (
      SELECT id, nextval('public.notification_number_seq') AS seq_num
      FROM public.user_notifications
      WHERE notification_number IS NULL
      ORDER BY created_at ASC, id ASC
    )
    UPDATE public.user_notifications n
    SET notification_number = num.seq_num
    FROM numbered num
    WHERE n.id = num.id;

    SELECT COALESCE(MAX(notification_number), 0) INTO v_max FROM public.user_notifications;
    SELECT s.last_value INTO v_seq_last
    FROM pg_sequences s
    WHERE s.schemaname = 'public' AND s.sequencename = 'notification_number_seq';

    IF v_max > COALESCE(v_seq_last, 0) THEN
      PERFORM setval('public.notification_number_seq', v_max, true);
    END IF;

    ALTER TABLE public.user_notifications
      ALTER COLUMN notification_number SET NOT NULL;

    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.user_notifications'::regclass
        AND conname = 'uq_user_notifications_number'
    ) THEN
      ALTER TABLE public.user_notifications
        ADD CONSTRAINT uq_user_notifications_number UNIQUE (notification_number);
    END IF;

    CREATE INDEX IF NOT EXISTS idx_user_notifications_number
      ON public.user_notifications (notification_number);

    DROP TRIGGER IF EXISTS trg_assign_user_notifications_number ON public.user_notifications;
    CREATE TRIGGER trg_assign_user_notifications_number
      BEFORE INSERT ON public.user_notifications
      FOR EACH ROW EXECUTE FUNCTION public.assign_notification_number();

    DROP TRIGGER IF EXISTS trg_freeze_user_notifications_number ON public.user_notifications;
    CREATE TRIGGER trg_freeze_user_notifications_number
      BEFORE UPDATE ON public.user_notifications
      FOR EACH ROW EXECUTE FUNCTION public.freeze_notification_number();
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 6. CRÉATION / EXTENSION IDEMPOTENTE DE public.admin_tasks (Tâche N° 0001)
--    Statuts : 'todo', 'in_progress', 'waiting', 'done', 'cancelled'
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_number bigint NOT NULL,
  title text NOT NULL CHECK (char_length(trim(title)) > 0 AND char_length(title) <= 180),
  description text CHECK (description IS NULL OR char_length(description) <= 2000),
  status text NOT NULL DEFAULT 'todo'
    CHECK (status IN ('todo', 'in_progress', 'waiting', 'done', 'cancelled')),
  priority text NOT NULL DEFAULT 'normal'
    CHECK (priority IN ('low', 'normal', 'high')),
  assigned_to uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  due_at timestamptz,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DO $$
DECLARE
  v_max bigint;
  v_seq_last bigint;
  v_conname text;
BEGIN
  ALTER TABLE public.admin_tasks
    ADD COLUMN IF NOT EXISTS task_number bigint;
  ALTER TABLE public.admin_tasks
    ADD COLUMN IF NOT EXISTS due_at timestamptz;

  ALTER TABLE public.admin_tasks
    ALTER COLUMN task_number DROP DEFAULT;

  WITH numbered AS (
    SELECT id, nextval('public.task_number_seq') AS seq_num
    FROM public.admin_tasks
    WHERE task_number IS NULL
    ORDER BY created_at ASC, id ASC
  )
  UPDATE public.admin_tasks t
  SET task_number = n.seq_num
  FROM numbered n
  WHERE t.id = n.id;

  SELECT COALESCE(MAX(task_number), 0) INTO v_max FROM public.admin_tasks;
  SELECT s.last_value INTO v_seq_last
  FROM pg_sequences s
  WHERE s.schemaname = 'public' AND s.sequencename = 'task_number_seq';

  IF v_max > COALESCE(v_seq_last, 0) THEN
    PERFORM setval('public.task_number_seq', v_max, true);
  END IF;

  ALTER TABLE public.admin_tasks
    ALTER COLUMN task_number SET NOT NULL;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.admin_tasks'::regclass
      AND conname = 'uq_admin_tasks_task_number'
  ) THEN
    ALTER TABLE public.admin_tasks
      ADD CONSTRAINT uq_admin_tasks_task_number UNIQUE (task_number);
  END IF;

  -- Mise à jour idempotente du CHECK status pour inclure 'cancelled'
  FOR v_conname IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.admin_tasks'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%status%'
      AND pg_get_constraintdef(c.oid) ILIKE '%in_progress%'
  LOOP
    EXECUTE format('ALTER TABLE public.admin_tasks DROP CONSTRAINT %I', v_conname);
  END LOOP;

  ALTER TABLE public.admin_tasks
    DROP CONSTRAINT IF EXISTS chk_admin_tasks_status;
  ALTER TABLE public.admin_tasks
    ADD CONSTRAINT chk_admin_tasks_status
    CHECK (status IN ('todo', 'in_progress', 'waiting', 'done', 'cancelled'));

  CREATE INDEX IF NOT EXISTS idx_admin_tasks_task_number
    ON public.admin_tasks (task_number);
  CREATE INDEX IF NOT EXISTS idx_admin_tasks_status_due
    ON public.admin_tasks (status, due_at ASC NULLS LAST);
  CREATE INDEX IF NOT EXISTS idx_admin_tasks_assigned
    ON public.admin_tasks (assigned_to);

  IF to_regprocedure('public.touch_updated_at()') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_admin_tasks_updated_at ON public.admin_tasks;
    CREATE TRIGGER trg_admin_tasks_updated_at
      BEFORE UPDATE ON public.admin_tasks
      FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
  END IF;

  DROP TRIGGER IF EXISTS trg_assign_admin_tasks_task_number ON public.admin_tasks;
  CREATE TRIGGER trg_assign_admin_tasks_task_number
    BEFORE INSERT ON public.admin_tasks
    FOR EACH ROW EXECUTE FUNCTION public.assign_task_number();

  DROP TRIGGER IF EXISTS trg_freeze_admin_tasks_task_number ON public.admin_tasks;
  CREATE TRIGGER trg_freeze_admin_tasks_task_number
    BEFORE UPDATE ON public.admin_tasks
    FOR EACH ROW EXECUTE FUNCTION public.freeze_task_number();

  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = 'admin_tasks'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.admin_tasks;
  END IF;
END $$;

ALTER TABLE public.admin_tasks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin_tasks_manage_staff" ON public.admin_tasks;
DROP POLICY IF EXISTS "admin_tasks_manage_direction" ON public.admin_tasks;
CREATE POLICY "admin_tasks_manage_direction"
  ON public.admin_tasks FOR ALL TO authenticated
  USING (public.is_direction_role(auth.uid()))
  WITH CHECK (public.is_direction_role(auth.uid()));

-- ------------------------------------------------------------------------------
-- 7. JOURNAL IMMUABLE DES ARCHIVAGES / SUPPRESSIONS DE COMPTES
--    Survit aux ON DELETE CASCADE (target_user_id_snapshot sans FK).
--    Lecture réservée à 'administrator'. Écriture exclusive service_role.
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.admin_deletion_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_email_snapshot text,
  target_user_id_snapshot uuid NOT NULL,
  target_member_number bigint,
  target_email_snapshot text,
  target_roles_snapshot text[] NOT NULL DEFAULT '{}',
  operation_mode text NOT NULL CHECK (operation_mode IN ('archive', 'permanent')),
  impact_counts jsonb NOT NULL DEFAULT '{}'::jsonb,
  reason text CHECK (reason IS NULL OR char_length(reason) <= 500),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_admin_deletion_audit_created
  ON public.admin_deletion_audit_logs (created_at DESC);

ALTER TABLE public.admin_deletion_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "admin_del_audit_select_direction" ON public.admin_deletion_audit_logs;
CREATE POLICY "admin_del_audit_select_direction"
  ON public.admin_deletion_audit_logs FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'administrator'));

REVOKE INSERT, UPDATE, DELETE ON public.admin_deletion_audit_logs FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------------------
-- 8. SUPPRESSION SÉCURISÉE DES MESSAGES & CONVERSATIONS (PARTICIPANTS UNIQUEMENT)
--    - Aucun accès aux conversations privées patient <-> responsable spirituel.
--    - Renvoie la liste des storage_path pour nettoyage côté serveur (Storage).
--    - Préserve message_reports et message_access_audit_logs (ON DELETE SET NULL).
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.delete_message_as_participant(_message_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_msg public.messages%ROWTYPE;
  v_last public.messages%ROWTYPE;
  v_paths text[];
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;

  SELECT * INTO v_msg FROM public.messages WHERE id = _message_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Message introuvable.';
  END IF;

  IF NOT public.is_conversation_participant(v_msg.conversation_id, v_me) THEN
    RAISE EXCEPTION 'Accès refusé : vous ne participez pas à cette conversation.';
  END IF;

  IF v_msg.sender_id <> v_me AND NOT public.has_role(v_me, 'administrator') THEN
    RAISE EXCEPTION 'Seul l’auteur ou un administrateur participant peut supprimer ce message.';
  END IF;

  SELECT COALESCE(array_agg(ma.storage_path), '{}')
    INTO v_paths
  FROM public.message_attachments ma
  WHERE ma.message_id = _message_id
    AND ma.bucket_id = 'message-attachments';

  DELETE FROM public.messages WHERE id = _message_id;

  SELECT * INTO v_last
  FROM public.messages
  WHERE conversation_id = v_msg.conversation_id
  ORDER BY created_at DESC
  LIMIT 1;

  IF FOUND THEN
    UPDATE public.conversations
    SET last_message_at = v_last.created_at,
        last_message_preview = CASE
          WHEN v_last.deleted_at IS NOT NULL THEN 'Message supprimé'
          WHEN char_length(trim(COALESCE(v_last.body, ''))) > 0 THEN left(trim(v_last.body), 120)
          WHEN v_last.message_type = 'image' THEN 'Image'
          ELSE 'Document joint'
        END,
        last_message_sender_id = v_last.sender_id,
        updated_at = now()
    WHERE id = v_msg.conversation_id;
  ELSE
    UPDATE public.conversations
    SET last_message_at = NULL,
        last_message_preview = NULL,
        last_message_sender_id = NULL,
        updated_at = now()
    WHERE id = v_msg.conversation_id;
  END IF;

  RETURN jsonb_build_object(
    'deleted', true,
    'conversation_id', v_msg.conversation_id,
    'message_number', v_msg.message_number,
    'storage_paths', to_jsonb(v_paths)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.delete_conversation_as_participant(_conversation_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_paths text[];
  v_msg_count integer := 0;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;

  IF NOT public.is_conversation_participant(_conversation_id, v_me) THEN
    RAISE EXCEPTION 'Accès refusé : vous ne participez pas à cette conversation.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.conversations WHERE id = _conversation_id) THEN
    RAISE EXCEPTION 'Conversation introuvable.';
  END IF;

  SELECT COUNT(*)::int INTO v_msg_count
  FROM public.messages
  WHERE conversation_id = _conversation_id;

  SELECT COALESCE(array_agg(ma.storage_path), '{}')
    INTO v_paths
  FROM public.message_attachments ma
  WHERE ma.conversation_id = _conversation_id
    AND ma.bucket_id = 'message-attachments';

  -- Les messages, participants, pièces jointes, accusés et notifications cascadent.
  -- message_reports et message_access_audit_logs restent préservés (ON DELETE SET NULL).
  DELETE FROM public.conversations WHERE id = _conversation_id;

  RETURN jsonb_build_object(
    'deleted', true,
    'conversation_id', _conversation_id,
    'deleted_messages_count', v_msg_count,
    'storage_paths', to_jsonb(v_paths)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.delete_message_as_participant(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_conversation_as_participant(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_message_as_participant(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_conversation_as_participant(uuid) TO authenticated;
