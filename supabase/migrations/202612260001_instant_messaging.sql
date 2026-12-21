-- ==============================================================================
-- MIGRATION : 202612260001_instant_messaging.sql
-- Projet : MUNE NDAHU MAHANG — C.I.T.R.A.B. (Ntoum, Gabon)
-- Objet : Messagerie instantanée sécurisée (type WhatsApp Web & Mobile)
--         avec Supabase Realtime, pièces jointes privées, accusés de lecture,
--         notifications, archivage, favoris, blocage, signalement et audit
--         administratif sans accès automatique aux conversations privées.
--
-- Prérequis : 202612170001_google_auth_and_members.sql (profiles, user_roles, has_role)
-- Note : Préserve intégralement la table existante public.private_messages.
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ------------------------------------------------------------------------------
-- 1. TABLES DE MESSAGERIE
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_type text NOT NULL DEFAULT 'direct'
    CHECK (conversation_type IN ('direct', 'group')),
  direct_key text UNIQUE,
  title text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  last_message_at timestamptz,
  last_message_preview text,
  last_message_sender_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.conversation_participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member'
    CHECK (role IN ('member', 'owner')),
  is_favorite boolean NOT NULL DEFAULT false,
  is_archived boolean NOT NULL DEFAULT false,
  is_muted boolean NOT NULL DEFAULT false,
  last_read_at timestamptz,
  joined_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (conversation_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reply_to_message_id uuid REFERENCES public.messages(id) ON DELETE SET NULL,
  message_type text NOT NULL DEFAULT 'text'
    CHECK (message_type IN ('text', 'image', 'document', 'mixed')),
  body text NOT NULL DEFAULT ''
    CHECK (char_length(body) <= 4000),
  deleted_at timestamptz,
  deleted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.message_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  uploader_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  bucket_id text NOT NULL DEFAULT 'message-attachments',
  storage_path text NOT NULL,
  original_filename text NOT NULL CHECK (char_length(original_filename) <= 255),
  mime_type text NOT NULL CHECK (char_length(mime_type) <= 120),
  file_size_bytes bigint NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 15728640),
  kind text NOT NULL DEFAULT 'document'
    CHECK (kind IN ('image', 'document', 'file')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.message_read_receipts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL REFERENCES public.messages(id) ON DELETE CASCADE,
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  delivered_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  UNIQUE (message_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.conversation_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  message_id uuid REFERENCES public.messages(id) ON DELETE CASCADE,
  recipient_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sender_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  preview_text text NOT NULL DEFAULT '' CHECK (char_length(preview_text) <= 240),
  is_read boolean NOT NULL DEFAULT false,
  read_at timestamptz,
  push_queued boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.user_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  blocker_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  blocked_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reason text CHECK (reason IS NULL OR char_length(reason) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (blocker_id <> blocked_user_id),
  UNIQUE (blocker_id, blocked_user_id)
);

CREATE TABLE IF NOT EXISTS public.message_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reported_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  conversation_id uuid REFERENCES public.conversations(id) ON DELETE SET NULL,
  message_id uuid REFERENCES public.messages(id) ON DELETE SET NULL,
  reason text NOT NULL
    CHECK (reason IN ('spam', 'harassment', 'inappropriate', 'fraud', 'other')),
  details text CHECK (details IS NULL OR char_length(details) <= 1000),
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'reviewing', 'resolved', 'dismissed')),
  admin_note text CHECK (admin_note IS NULL OR char_length(admin_note) <= 1000),
  resolved_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Journal d'audit des demandes d'accès exceptionnel (AUCUN accès automatique admin)
CREATE TABLE IF NOT EXISTS public.message_access_audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  report_id uuid REFERENCES public.message_reports(id) ON DELETE SET NULL,
  conversation_id uuid REFERENCES public.conversations(id) ON DELETE SET NULL,
  justification text NOT NULL CHECK (char_length(trim(justification)) >= 20 AND char_length(justification) <= 1500),
  status text NOT NULL DEFAULT 'pending_approval'
    CHECK (status IN ('pending_approval', 'approved_time_limited', 'denied', 'expired')),
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------------------------
-- 2. INDEX DE PERFORMANCE
-- ------------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_conversations_last_msg
  ON public.conversations(last_message_at DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS idx_conv_participants_user
  ON public.conversation_participants(user_id, is_archived, is_favorite);
CREATE INDEX IF NOT EXISTS idx_conv_participants_conv
  ON public.conversation_participants(conversation_id);
CREATE INDEX IF NOT EXISTS idx_messages_conv_created
  ON public.messages(conversation_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_messages_sender
  ON public.messages(sender_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_msg_attachments_msg
  ON public.message_attachments(message_id);
CREATE INDEX IF NOT EXISTS idx_msg_attachments_conv
  ON public.message_attachments(conversation_id);
CREATE INDEX IF NOT EXISTS idx_msg_receipts_conv_user
  ON public.message_read_receipts(conversation_id, user_id);
CREATE INDEX IF NOT EXISTS idx_conv_notif_recipient_unread
  ON public.conversation_notifications(recipient_user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_user_blocks_pair
  ON public.user_blocks(blocker_id, blocked_user_id);
CREATE INDEX IF NOT EXISTS idx_msg_reports_status
  ON public.message_reports(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_msg_audit_created
  ON public.message_access_audit_logs(created_at DESC);

-- ------------------------------------------------------------------------------
-- 3. FONCTIONS SÉCURISÉES (SECURITY DEFINER)
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.is_conversation_participant(
  _conversation_id uuid,
  _user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.conversation_participants cp
    WHERE cp.conversation_id = _conversation_id
      AND cp.user_id = _user_id
  );
$$;

CREATE OR REPLACE FUNCTION public.is_blocked_between(
  _user_a uuid,
  _user_b uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_blocks ub
    WHERE (ub.blocker_id = _user_a AND ub.blocked_user_id = _user_b)
       OR (ub.blocker_id = _user_b AND ub.blocked_user_id = _user_a)
  );
$$;

CREATE OR REPLACE FUNCTION public.get_or_create_direct_conversation(
  _other_user_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_low text;
  v_high text;
  v_direct_key text;
  v_conv_id uuid;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;
  IF _other_user_id IS NULL OR _other_user_id = v_me THEN
    RAISE EXCEPTION 'Correspondant invalide.';
  END IF;
  IF public.is_blocked_between(v_me, _other_user_id) THEN
    RAISE EXCEPTION 'Conversation impossible : un blocage est actif entre ces comptes.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _other_user_id) THEN
    RAISE EXCEPTION 'Utilisateur introuvable.';
  END IF;

  IF v_me::text < _other_user_id::text THEN
    v_low := v_me::text;
    v_high := _other_user_id::text;
  ELSE
    v_low := _other_user_id::text;
    v_high := v_me::text;
  END IF;
  v_direct_key := v_low || ':' || v_high;

  SELECT id INTO v_conv_id
  FROM public.conversations
  WHERE direct_key = v_direct_key;

  IF v_conv_id IS NOT NULL THEN
    INSERT INTO public.conversation_participants (conversation_id, user_id, role)
    VALUES (v_conv_id, v_me, 'member'), (v_conv_id, _other_user_id, 'member')
    ON CONFLICT (conversation_id, user_id) DO NOTHING;
    RETURN v_conv_id;
  END IF;

  INSERT INTO public.conversations (conversation_type, direct_key, created_by)
  VALUES ('direct', v_direct_key, v_me)
  ON CONFLICT (direct_key) DO UPDATE SET updated_at = now()
  RETURNING id INTO v_conv_id;

  INSERT INTO public.conversation_participants (conversation_id, user_id, role)
  VALUES (v_conv_id, v_me, 'owner'), (v_conv_id, _other_user_id, 'member')
  ON CONFLICT (conversation_id, user_id) DO NOTHING;

  RETURN v_conv_id;
END;
$$;

-- Répertoire minimal des contacts disponibles (exclut les données sensibles & utilisateurs bloqués)
CREATE OR REPLACE FUNCTION public.list_messagable_contacts(_search text DEFAULT '')
RETURNS TABLE (
  id uuid,
  full_name text,
  avatar_url text,
  primary_role text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    p.id,
    COALESCE(NULLIF(trim(p.full_name), ''), split_part(COALESCE(p.email, 'Membre'), '@', 1)) AS full_name,
    p.avatar_url,
    COALESCE(
      (
        SELECT ur.role
        FROM public.user_roles ur
        WHERE ur.user_id = p.id
        ORDER BY CASE ur.role
          WHEN 'responsible' THEN 1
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
$$;

-- Retourne uniquement les profils minimaux des correspondants de MES conversations
CREATE OR REPLACE FUNCTION public.get_conversation_directory_profiles(_conversation_ids uuid[])
RETURNS TABLE (
  user_id uuid,
  full_name text,
  avatar_url text,
  primary_role text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT DISTINCT
    p.id AS user_id,
    COALESCE(NULLIF(trim(p.full_name), ''), split_part(COALESCE(p.email, 'Membre'), '@', 1)) AS full_name,
    p.avatar_url,
    COALESCE(
      (
        SELECT ur.role
        FROM public.user_roles ur
        WHERE ur.user_id = p.id
        ORDER BY CASE ur.role
          WHEN 'responsible' THEN 1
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
$$;

CREATE OR REPLACE FUNCTION public.mark_conversation_read(_conversation_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_now timestamptz := now();
  v_updated integer := 0;
BEGIN
  IF v_me IS NULL OR NOT public.is_conversation_participant(_conversation_id, v_me) THEN
    RAISE EXCEPTION 'Accès refusé à cette conversation.';
  END IF;

  UPDATE public.conversation_participants
  SET last_read_at = v_now
  WHERE conversation_id = _conversation_id
    AND user_id = v_me;

  INSERT INTO public.message_read_receipts (message_id, conversation_id, user_id, delivered_at, read_at)
  SELECT m.id, m.conversation_id, v_me, COALESCE(m.created_at, v_now), v_now
  FROM public.messages m
  WHERE m.conversation_id = _conversation_id
    AND m.sender_id <> v_me
    AND m.deleted_at IS NULL
  ON CONFLICT (message_id, user_id)
  DO UPDATE SET read_at = COALESCE(public.message_read_receipts.read_at, v_now);

  GET DIAGNOSTICS v_updated = ROW_COUNT;

  UPDATE public.conversation_notifications
  SET is_read = true, read_at = v_now
  WHERE conversation_id = _conversation_id
    AND recipient_user_id = v_me
    AND is_read = false;

  RETURN v_updated;
END;
$$;

-- Suppression logique (soft-delete) par l'auteur uniquement (règle : 48h max)
CREATE OR REPLACE FUNCTION public.soft_delete_own_message(_message_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_msg public.messages%ROWTYPE;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;

  SELECT * INTO v_msg FROM public.messages WHERE id = _message_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Message introuvable.';
  END IF;
  IF v_msg.sender_id <> v_me THEN
    RAISE EXCEPTION 'Vous ne pouvez supprimer que vos propres messages.';
  END IF;
  IF v_msg.deleted_at IS NOT NULL THEN
    RETURN true;
  END IF;
  IF now() - v_msg.created_at > interval '48 hours' THEN
    RAISE EXCEPTION 'Un message ne peut être supprimé que dans les 48 heures suivant son envoi.';
  END IF;

  UPDATE public.messages
  SET body = '',
      deleted_at = now(),
      deleted_by = v_me,
      updated_at = now()
  WHERE id = _message_id;

  -- Mettre à jour l'aperçu si c'était le dernier message de la conversation
  UPDATE public.conversations c
  SET last_message_preview = 'Message supprimé',
      updated_at = now()
  WHERE c.id = v_msg.conversation_id
    AND c.last_message_at = v_msg.created_at
    AND c.last_message_sender_id = v_me;

  RETURN true;
END;
$$;

-- Statistiques agrégées STRICTEMENT ANONYMISÉES pour la supervision admin
-- (aucun contenu privé ni message exposé aux administrateurs)
CREATE OR REPLACE FUNCTION public.get_messaging_supervision_stats()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT (
    public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  ) THEN
    RAISE EXCEPTION 'Accès réservé à l’administration habilitée.';
  END IF;

  RETURN jsonb_build_object(
    'total_conversations', (SELECT count(*)::int FROM public.conversations),
    'total_messages', (SELECT count(*)::int FROM public.messages WHERE deleted_at IS NULL),
    'active_users_30d', (
      SELECT count(DISTINCT sender_id)::int
      FROM public.messages
      WHERE created_at >= now() - interval '30 days'
    ),
    'open_reports', (SELECT count(*)::int FROM public.message_reports WHERE status IN ('open', 'reviewing')),
    'total_reports', (SELECT count(*)::int FROM public.message_reports),
    'total_blocks', (SELECT count(*)::int FROM public.user_blocks),
    'exceptional_access_requests', (SELECT count(*)::int FROM public.message_access_audit_logs)
  );
END;
$$;

-- Demande d'accès exceptionnel audité (ne lit jamais le contenu automatiquement)
CREATE OR REPLACE FUNCTION public.request_exceptional_message_access(
  _report_id uuid,
  _conversation_id uuid,
  _justification text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_log_id uuid;
BEGIN
  IF NOT public.has_role(v_me, 'administrator') THEN
    RAISE EXCEPTION 'Réservé aux administrateurs habilités.';
  END IF;
  IF char_length(trim(COALESCE(_justification, ''))) < 20 THEN
    RAISE EXCEPTION 'Une justification écrite détaillée (minimum 20 caractères) est obligatoire.';
  END IF;

  INSERT INTO public.message_access_audit_logs (
    actor_id,
    report_id,
    conversation_id,
    justification,
    status,
    expires_at
  )
  VALUES (
    v_me,
    _report_id,
    _conversation_id,
    trim(_justification),
    'pending_approval',
    now() + interval '24 hours'
  )
  RETURNING id INTO v_log_id;

  RETURN v_log_id;
END;
$$;

-- ------------------------------------------------------------------------------
-- 4. TRIGGERS AUTOMATIQUES (APERÇU CONVERSATION, ACCUSÉS & NOTIFICATIONS)
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.handle_new_chat_message()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_preview text;
BEGIN
  v_preview := CASE
    WHEN NEW.deleted_at IS NOT NULL THEN 'Message supprimé'
    WHEN char_length(trim(COALESCE(NEW.body, ''))) > 0 THEN left(trim(NEW.body), 120)
    WHEN NEW.message_type = 'image' THEN 'Image'
    ELSE 'Document joint'
  END;

  UPDATE public.conversations
  SET last_message_at = NEW.created_at,
      last_message_preview = v_preview,
      last_message_sender_id = NEW.sender_id,
      updated_at = now()
  WHERE id = NEW.conversation_id;

  -- Désarchiver automatiquement pour les destinataires si un nouveau message arrive
  UPDATE public.conversation_participants
  SET is_archived = false
  WHERE conversation_id = NEW.conversation_id
    AND user_id <> NEW.sender_id
    AND is_archived = true;

  -- Créer l'accusé de réception (statut reçu) et la notification interne pour les autres participants
  INSERT INTO public.message_read_receipts (message_id, conversation_id, user_id, delivered_at)
  SELECT NEW.id, NEW.conversation_id, cp.user_id, now()
  FROM public.conversation_participants cp
  WHERE cp.conversation_id = NEW.conversation_id
    AND cp.user_id <> NEW.sender_id
    AND NOT public.is_blocked_between(NEW.sender_id, cp.user_id)
  ON CONFLICT (message_id, user_id) DO NOTHING;

  INSERT INTO public.conversation_notifications (
    conversation_id,
    message_id,
    recipient_user_id,
    sender_id,
    preview_text,
    push_queued
  )
  SELECT
    NEW.conversation_id,
    NEW.id,
    cp.user_id,
    NEW.sender_id,
    v_preview,
    NOT cp.is_muted
  FROM public.conversation_participants cp
  WHERE cp.conversation_id = NEW.conversation_id
    AND cp.user_id <> NEW.sender_id
    AND NOT public.is_blocked_between(NEW.sender_id, cp.user_id);

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_chat_message_created ON public.messages;
CREATE TRIGGER on_chat_message_created
  AFTER INSERT ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_chat_message();

-- ------------------------------------------------------------------------------
-- 5. SÉCURITÉ RLS STRICTE (ZERO ACCÈS ADMIN AUTOMATIQUE AUX CONVERSATIONS)
-- ------------------------------------------------------------------------------

ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_read_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversation_notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.message_access_audit_logs ENABLE ROW LEVEL SECURITY;

-- Conversations : uniquement les participants
DROP POLICY IF EXISTS "conv_select_participant" ON public.conversations;
CREATE POLICY "conv_select_participant" ON public.conversations
  FOR SELECT TO authenticated
  USING (public.is_conversation_participant(id, auth.uid()));

DROP POLICY IF EXISTS "conv_insert_auth" ON public.conversations;
CREATE POLICY "conv_insert_auth" ON public.conversations
  FOR INSERT TO authenticated
  WITH CHECK (created_by = auth.uid());

-- Participants : voir les participants de ses propres conversations ; modifier ses propres préférences
DROP POLICY IF EXISTS "conv_part_select_own_conv" ON public.conversation_participants;
CREATE POLICY "conv_part_select_own_conv" ON public.conversation_participants
  FOR SELECT TO authenticated
  USING (public.is_conversation_participant(conversation_id, auth.uid()));

DROP POLICY IF EXISTS "conv_part_update_self" ON public.conversation_participants;
CREATE POLICY "conv_part_update_self" ON public.conversation_participants
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- Messages : lire uniquement ses conversations ; écrire/modifier uniquement ses propres messages
DROP POLICY IF EXISTS "messages_select_participant" ON public.messages;
CREATE POLICY "messages_select_participant" ON public.messages
  FOR SELECT TO authenticated
  USING (public.is_conversation_participant(conversation_id, auth.uid()));

DROP POLICY IF EXISTS "messages_insert_sender" ON public.messages;
CREATE POLICY "messages_insert_sender" ON public.messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND public.is_conversation_participant(conversation_id, auth.uid())
    AND NOT EXISTS (
      SELECT 1
      FROM public.conversation_participants cp
      WHERE cp.conversation_id = messages.conversation_id
        AND cp.user_id <> auth.uid()
        AND public.is_blocked_between(auth.uid(), cp.user_id)
    )
  );

DROP POLICY IF EXISTS "messages_update_own" ON public.messages;
CREATE POLICY "messages_update_own" ON public.messages
  FOR UPDATE TO authenticated
  USING (sender_id = auth.uid())
  WITH CHECK (sender_id = auth.uid());

-- Pièces jointes : uniquement les participants
DROP POLICY IF EXISTS "msg_att_select_participant" ON public.message_attachments;
CREATE POLICY "msg_att_select_participant" ON public.message_attachments
  FOR SELECT TO authenticated
  USING (public.is_conversation_participant(conversation_id, auth.uid()));

DROP POLICY IF EXISTS "msg_att_insert_uploader" ON public.message_attachments;
CREATE POLICY "msg_att_insert_uploader" ON public.message_attachments
  FOR INSERT TO authenticated
  WITH CHECK (
    uploader_id = auth.uid()
    AND public.is_conversation_participant(conversation_id, auth.uid())
  );

-- Accusés de lecture : uniquement les participants
DROP POLICY IF EXISTS "msg_receipts_select_participant" ON public.message_read_receipts;
CREATE POLICY "msg_receipts_select_participant" ON public.message_read_receipts
  FOR SELECT TO authenticated
  USING (public.is_conversation_participant(conversation_id, auth.uid()));

DROP POLICY IF EXISTS "msg_receipts_upsert_self" ON public.message_read_receipts;
CREATE POLICY "msg_receipts_upsert_self" ON public.message_read_receipts
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND public.is_conversation_participant(conversation_id, auth.uid())
  );

DROP POLICY IF EXISTS "msg_receipts_update_self" ON public.message_read_receipts;
CREATE POLICY "msg_receipts_update_self" ON public.message_read_receipts
  FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- Notifications de conversation : destinataire uniquement
DROP POLICY IF EXISTS "conv_notif_select_recipient" ON public.conversation_notifications;
CREATE POLICY "conv_notif_select_recipient" ON public.conversation_notifications
  FOR SELECT TO authenticated
  USING (recipient_user_id = auth.uid());

DROP POLICY IF EXISTS "conv_notif_update_recipient" ON public.conversation_notifications;
CREATE POLICY "conv_notif_update_recipient" ON public.conversation_notifications
  FOR UPDATE TO authenticated
  USING (recipient_user_id = auth.uid())
  WITH CHECK (recipient_user_id = auth.uid());

-- Blocages : auteur uniquement
DROP POLICY IF EXISTS "user_blocks_manage_own" ON public.user_blocks;
CREATE POLICY "user_blocks_manage_own" ON public.user_blocks
  FOR ALL TO authenticated
  USING (blocker_id = auth.uid())
  WITH CHECK (blocker_id = auth.uid());

-- Signalements : auteur voit les siens ; admin/responsable modère les signalements (sans accès aux messages privés)
DROP POLICY IF EXISTS "msg_reports_insert_auth" ON public.message_reports;
CREATE POLICY "msg_reports_insert_auth" ON public.message_reports
  FOR INSERT TO authenticated
  WITH CHECK (reporter_id = auth.uid());

DROP POLICY IF EXISTS "msg_reports_select_own_or_admin" ON public.message_reports;
CREATE POLICY "msg_reports_select_own_or_admin" ON public.message_reports
  FOR SELECT TO authenticated
  USING (
    reporter_id = auth.uid()
    OR public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  );

DROP POLICY IF EXISTS "msg_reports_update_admin" ON public.message_reports;
CREATE POLICY "msg_reports_update_admin" ON public.message_reports
  FOR UPDATE TO authenticated
  USING (
    public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  );

-- Journal d'audit des accès exceptionnels : lecture admin uniquement, aucune écriture directe client
DROP POLICY IF EXISTS "msg_audit_select_admin" ON public.message_access_audit_logs;
CREATE POLICY "msg_audit_select_admin" ON public.message_access_audit_logs
  FOR SELECT TO authenticated
  USING (public.has_role(auth.uid(), 'administrator'));

REVOKE INSERT, UPDATE, DELETE ON public.message_access_audit_logs FROM anon, authenticated;

-- ------------------------------------------------------------------------------
-- 6. BUCKET PRIVÉ POUR LES PIÈCES JOINTES
-- ------------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'message-attachments',
  'message-attachments',
  false,
  15728640,
  ARRAY[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'application/pdf',
    'text/plain',
    'text/csv',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  ]
)
ON CONFLICT (id) DO NOTHING;

-- Chemin strict : <conversation_id>/<uploader_id>/<uuid>.<ext>
DROP POLICY IF EXISTS "msg_bucket_select_participant" ON storage.objects;
CREATE POLICY "msg_bucket_select_participant" ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'message-attachments'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
    AND public.is_conversation_participant(((storage.foldername(name))[1])::uuid, auth.uid())
  );

DROP POLICY IF EXISTS "msg_bucket_insert_participant" ON storage.objects;
CREATE POLICY "msg_bucket_insert_participant" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'message-attachments'
    AND (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
    AND (storage.foldername(name))[2] = auth.uid()::text
    AND public.is_conversation_participant(((storage.foldername(name))[1])::uuid, auth.uid())
  );

DROP POLICY IF EXISTS "msg_bucket_delete_own" ON storage.objects;
CREATE POLICY "msg_bucket_delete_own" ON storage.objects
  FOR DELETE TO authenticated
  USING (
    bucket_id = 'message-attachments'
    AND (storage.foldername(name))[2] = auth.uid()::text
  );

-- ------------------------------------------------------------------------------
-- 7. PUBLICATION SUPABASE REALTIME
-- ------------------------------------------------------------------------------

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.conversations; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.conversation_participants; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.messages; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.message_read_receipts; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.conversation_notifications; EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 8. DROITS D'EXÉCUTION DES RPC
-- ------------------------------------------------------------------------------

GRANT EXECUTE ON FUNCTION public.is_conversation_participant(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_blocked_between(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_or_create_direct_conversation(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_messagable_contacts(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_conversation_directory_profiles(uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.mark_conversation_read(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.soft_delete_own_message(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_messaging_supervision_stats() TO authenticated;
GRANT EXECUTE ON FUNCTION public.request_exceptional_message_access(uuid, uuid, text) TO authenticated;
