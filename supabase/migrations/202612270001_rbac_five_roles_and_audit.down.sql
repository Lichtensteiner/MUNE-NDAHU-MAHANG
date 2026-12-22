-- ==============================================================================
-- ROLLBACK 202612270001 : RETOUR ARRIÈRE NON DESTRUCTIF & ADAPTATIF
-- Projet : MUNE NDAHU MAHANG — Institution : C.I.T.R.A.B. (Ntoum, Gabon)
--
-- IMPORTANT :
--   • Vérifie l'existence réelle de chaque table (to_regclass) et colonne
--     avant toute instruction UPDATE / ALTER TABLE / DROP / CREATE POLICY.
--   • Préserve tous les comptes auth.users, profils public.profiles, messages
--     et historiques.
--   • Conserve les tables audit_logs, direction_change_requests,
--     patient_care_assignments et patient_access_requests (aucun DROP destructif).
--   • Aligne ai_knowledge_items (et non ai_knowledge_base).
-- ==============================================================================

BEGIN;

-- 0. Vérifier les tables cœur
DO $do$
BEGIN
  IF to_regclass('public.user_roles') IS NULL THEN
    RAISE EXCEPTION 'Table cœur manquante : public.user_roles.';
  END IF;
END
$do$;

-- 1. Restaurer le libellé 'responsible' en parallèle avant retrait de 'spiritual_responsible'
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

INSERT INTO public.user_roles (user_id, role, granted_by, created_at)
SELECT ur.user_id, 'responsible', ur.granted_by, ur.created_at
FROM public.user_roles ur
WHERE ur.role = 'spiritual_responsible'
ON CONFLICT (user_id, role) DO NOTHING;

DELETE FROM public.user_roles WHERE role = 'spiritual_responsible';

ALTER TABLE public.user_roles
  ADD CONSTRAINT user_roles_role_check CHECK (
    role IN ('visitor', 'member', 'patient', 'responsible', 'editor', 'administrator')
  );

-- 2. Restaurer recipient_role / sender_role uniquement si la table & colonne existent
DO $do$
DECLARE
  v_con record;
BEGIN
  IF to_regclass('public.notifications') IS NOT NULL AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'notifications' AND column_name = 'recipient_role'
  ) THEN
    UPDATE public.notifications SET recipient_role = 'responsible' WHERE recipient_role = 'spiritual_responsible';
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
        OR recipient_role IN ('member', 'patient', 'responsible', 'editor', 'administrator')
      );
  ELSE
    RAISE NOTICE '[IGNORÉ] public.notifications absente lors du rollback.';
  END IF;

  IF to_regclass('public.user_notifications') IS NOT NULL AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'user_notifications' AND column_name = 'recipient_role'
  ) THEN
    UPDATE public.user_notifications SET recipient_role = 'responsible' WHERE recipient_role = 'spiritual_responsible';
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
        OR recipient_role IN ('administrator', 'responsible')
      );
  END IF;

  IF to_regclass('public.location_shares') IS NOT NULL AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'location_shares' AND column_name = 'recipient_role'
  ) THEN
    UPDATE public.location_shares SET recipient_role = 'responsible' WHERE recipient_role = 'spiritual_responsible';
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
        recipient_role IN ('responsible')
      );
    ALTER TABLE public.location_shares
      ALTER COLUMN recipient_role SET DEFAULT 'responsible';
  END IF;

  IF to_regclass('public.private_messages') IS NOT NULL AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'private_messages' AND column_name = 'sender_role'
  ) THEN
    UPDATE public.private_messages SET sender_role = 'responsible' WHERE sender_role = 'spiritual_responsible';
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
        sender_role IN ('patient', 'responsible')
      );
  END IF;
END
$do$;

-- 3. Restaurer prevent_last_admin_removal() si la fonction existe
DROP TRIGGER IF EXISTS trg_protect_direction_accounts ON public.user_roles;
DROP TRIGGER IF EXISTS trg_prevent_last_admin_removal ON public.user_roles;
DO $do$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'prevent_last_admin_removal'
  ) THEN
    EXECUTE 'CREATE TRIGGER trg_prevent_last_admin_removal BEFORE UPDATE OR DELETE ON public.user_roles FOR EACH ROW EXECUTE FUNCTION public.prevent_last_admin_removal()';
  ELSE
    RAISE NOTICE '[IGNORÉ] public.prevent_last_admin_removal() absente — trigger non recréé.';
  END IF;
END
$do$;

-- 4. Aligner is_direction_role() et restaurer has_role() antérieure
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
      AND ur.role IN ('administrator', 'responsible')
  );
$$;

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN _user_id IS NULL OR auth.uid() IS NULL THEN false
    WHEN _user_id <> auth.uid() AND NOT EXISTS (
      SELECT 1 FROM public.user_roles a WHERE a.user_id = auth.uid() AND a.role = 'administrator'
    ) THEN false
    ELSE EXISTS (
      SELECT 1 FROM public.user_roles ur WHERE ur.user_id = _user_id AND ur.role = _role
    )
  END;
$$;

-- 5. Nettoyer la référence ai_knowledge_items et rétablir le nom antérieur de policy si besoin
DO $do$
BEGIN
  IF to_regclass('public.ai_knowledge_items') IS NOT NULL THEN
    EXECUTE 'DROP POLICY IF EXISTS "ai_knowledge_select_public_validated" ON public.ai_knowledge_items';
    EXECUTE 'DROP POLICY IF EXISTS "ai_knowledge_manage_staff" ON public.ai_knowledge_items';
    EXECUTE $pol$
      CREATE POLICY "ai_knowledge_select_public_validated" ON public.ai_knowledge_items FOR SELECT
        USING ((is_public = true AND is_validated = true AND is_sensitive_cultural = false) OR public.has_role(auth.uid(), 'administrator') OR public.has_role(auth.uid(), 'responsible'));
    $pol$;
    EXECUTE $pol$
      CREATE POLICY "ai_knowledge_manage_staff" ON public.ai_knowledge_items FOR ALL TO authenticated
        USING (public.has_role(auth.uid(), 'administrator') OR public.has_role(auth.uid(), 'responsible'))
        WITH CHECK (public.has_role(auth.uid(), 'administrator') OR public.has_role(auth.uid(), 'responsible'));
    $pol$;
  END IF;
END
$do$;

-- Note : Les tables audit_logs, direction_change_requests, patient_care_assignments
-- et patient_access_requests sont volontairement conservées pour préserver la trace d'audit.

COMMIT;
