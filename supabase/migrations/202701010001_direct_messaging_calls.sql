-- ==============================================================================
-- MIGRATION : 202701010001_direct_messaging_calls.sql
-- Projet : MUNE NDAHU MAHANG — C.I.T.R.A.B. (Ntoum, Gabon)
-- Objet :
--   Activer les appels audio et vidéo directs WebRTC dans la messagerie privée,
--   en réutilisant intégralement Supabase Auth, public.conversations,
--   public.conversation_participants, public.user_blocks et Supabase Realtime.
--
-- Garanties de sécurité :
--   - Seuls les deux participants légitimes d'une conversation directe peuvent
--     initier, voir, accepter, refuser ou rejoindre un appel.
--   - Aucun accès automatique pour l'administration (sauf si l'administrateur
--     est lui-même participant de la conversation).
--   - Aucun lien permanent public : room_token aléatoire unique généré côté serveur.
--   - Aucun enregistrement audio/vidéo stocké en base ou dans le Storage.
--   - Verrous transactionnels (pg_advisory_xact_lock) empêchant les appels
--     simultanés incompatibles et gérant proprement l'état 'busy' (occupé).
--   - Réexécutable sans doublon et sans suppression de données existantes.
--
-- IMPORTANT : Ce fichier est fourni pour revue avant exécution manuelle dans
-- Supabase SQL Editor. Il n'est pas exécuté automatiquement.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. TABLE DES SESSIONS D'APPEL (ÉTAT SERVEUR AUTORITAIRE)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.conversation_calls (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  caller_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  callee_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  call_type text NOT NULL CHECK (call_type IN ('audio', 'video')),
  status text NOT NULL DEFAULT 'ringing' CHECK (
    status IN (
      'ringing',
      'accepted',
      'connecting',
      'connected',
      'rejected',
      'missed',
      'busy',
      'cancelled',
      'ended',
      'failed'
    )
  ),
  room_token text NOT NULL UNIQUE
    DEFAULT (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')),
  started_at timestamptz NOT NULL DEFAULT now(),
  answered_at timestamptz,
  ended_at timestamptz,
  ended_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  end_reason text CHECK (end_reason IS NULL OR char_length(end_reason) <= 120),
  duration_seconds integer CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (caller_id <> callee_id)
);

CREATE INDEX IF NOT EXISTS idx_conv_calls_conv_created
  ON public.conversation_calls (conversation_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_conv_calls_callee_active
  ON public.conversation_calls (callee_id, status)
  WHERE status IN ('ringing', 'accepted', 'connecting', 'connected');

CREATE INDEX IF NOT EXISTS idx_conv_calls_caller_active
  ON public.conversation_calls (caller_id, status)
  WHERE status IN ('ringing', 'accepted', 'connecting', 'connected');

DO $$
BEGIN
  IF to_regprocedure('public.touch_updated_at()') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_conversation_calls_updated_at ON public.conversation_calls;
    CREATE TRIGGER trg_conversation_calls_updated_at
      BEFORE UPDATE ON public.conversation_calls
      FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();
  END IF;
END $$;

-- ------------------------------------------------------------------------------
-- 2. ROW LEVEL SECURITY (STRICTEMENT RÉSERVÉ AUX DEUX PARTICIPANTS)
-- ------------------------------------------------------------------------------
ALTER TABLE public.conversation_calls ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "conv_calls_select_participant" ON public.conversation_calls;
CREATE POLICY "conv_calls_select_participant"
  ON public.conversation_calls
  FOR SELECT TO authenticated
  USING (
    (auth.uid() = caller_id OR auth.uid() = callee_id)
    AND public.is_conversation_participant(conversation_id, auth.uid())
  );

-- Toutes les mutations passent exclusivement par les RPC sécurisées ci-dessous.
REVOKE INSERT, UPDATE, DELETE ON public.conversation_calls FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.conversation_calls TO authenticated;

-- ------------------------------------------------------------------------------
-- 3. UTILITAIRE INTERNE : EXPIRATION DES SONNERIES ORPHELINES (> 60 SECONDES)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._expire_stale_direct_calls(_user_ids uuid[])
RETURNS void
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  UPDATE public.conversation_calls
  SET status = 'missed',
      ended_at = now(),
      end_reason = 'timeout'
  WHERE status = 'ringing'
    AND started_at < now() - interval '60 seconds'
    AND (caller_id = ANY(_user_ids) OR callee_id = ANY(_user_ids));
$$;

REVOKE ALL ON FUNCTION public._expire_stale_direct_calls(uuid[]) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------------------
-- 4. RPC : LANCER UN APPEL AUDIO OU VIDÉO DIRECT
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.initiate_direct_call(
  _conversation_id uuid,
  _call_type text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_conv public.conversations%ROWTYPE;
  v_peer_id uuid;
  v_peer_count integer;
  v_lock_first bigint;
  v_lock_second bigint;
  v_call public.conversation_calls%ROWTYPE;
  v_caller_name text;
  v_caller_avatar text;
  v_callee_name text;
  v_callee_avatar text;
  v_caller_busy boolean;
  v_callee_busy boolean;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Authentification requise pour lancer un appel.';
  END IF;

  IF _call_type NOT IN ('audio', 'video') THEN
    RAISE EXCEPTION 'Type d’appel invalide (audio ou video attendu).';
  END IF;

  SELECT * INTO v_conv FROM public.conversations WHERE id = _conversation_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Conversation introuvable.';
  END IF;

  IF v_conv.conversation_type <> 'direct' THEN
    RAISE EXCEPTION 'Les appels directs sont disponibles uniquement dans les conversations privées à deux.';
  END IF;

  IF NOT public.is_conversation_participant(_conversation_id, v_me) THEN
    RAISE EXCEPTION 'Accès refusé : vous ne participez pas à cette conversation.';
  END IF;

  SELECT COUNT(*)::int, MIN(cp.user_id)
    INTO v_peer_count, v_peer_id
  FROM public.conversation_participants cp
  WHERE cp.conversation_id = _conversation_id
    AND cp.user_id <> v_me;

  IF v_peer_count <> 1 OR v_peer_id IS NULL THEN
    RAISE EXCEPTION 'Interlocuteur introuvable dans cette conversation.';
  END IF;

  IF public.is_blocked_between(v_me, v_peer_id) THEN
    RAISE EXCEPTION 'Appel impossible : un blocage est actif entre vos comptes.';
  END IF;

  -- Verrous consultatifs ordonnés pour empêcher toute course critique (2 appels simultanés)
  v_lock_first := LEAST(hashtextextended(v_me::text, 0), hashtextextended(v_peer_id::text, 0));
  v_lock_second := GREATEST(hashtextextended(v_me::text, 0), hashtextextended(v_peer_id::text, 0));
  PERFORM pg_advisory_xact_lock(v_lock_first);
  IF v_lock_second <> v_lock_first THEN
    PERFORM pg_advisory_xact_lock(v_lock_second);
  END IF;

  PERFORM public._expire_stale_direct_calls(ARRAY[v_me, v_peer_id]);

  SELECT EXISTS (
    SELECT 1 FROM public.conversation_calls
    WHERE (caller_id = v_me OR callee_id = v_me)
      AND status IN ('ringing', 'accepted', 'connecting', 'connected')
  ) INTO v_caller_busy;

  IF v_caller_busy THEN
    RAISE EXCEPTION 'Vous avez déjà un appel en cours. Terminez-le avant d’en lancer un autre.';
  END IF;

  SELECT COALESCE(p.full_name, 'Membre'), p.avatar_url
    INTO v_caller_name, v_caller_avatar
  FROM public.profiles p WHERE p.id = v_me;

  SELECT COALESCE(p.full_name, 'Correspondant'), p.avatar_url
    INTO v_callee_name, v_callee_avatar
  FROM public.profiles p WHERE p.id = v_peer_id;

  SELECT EXISTS (
    SELECT 1 FROM public.conversation_calls
    WHERE (caller_id = v_peer_id OR callee_id = v_peer_id)
      AND status IN ('ringing', 'accepted', 'connecting', 'connected')
  ) INTO v_callee_busy;

  IF v_callee_busy THEN
    INSERT INTO public.conversation_calls (
      conversation_id, caller_id, callee_id, call_type, status,
      ended_at, ended_by, end_reason, duration_seconds
    ) VALUES (
      _conversation_id, v_me, v_peer_id, _call_type, 'busy',
      now(), v_peer_id, 'callee_busy', 0
    )
    RETURNING * INTO v_call;

    RETURN jsonb_build_object(
      'ok', false,
      'reason', 'busy',
      'call', to_jsonb(v_call),
      'caller_name', COALESCE(v_caller_name, 'Membre'),
      'caller_avatar_url', v_caller_avatar,
      'callee_name', COALESCE(v_callee_name, 'Correspondant'),
      'callee_avatar_url', v_callee_avatar
    );
  END IF;

  INSERT INTO public.conversation_calls (
    conversation_id, caller_id, callee_id, call_type, status, room_token
  ) VALUES (
    _conversation_id,
    v_me,
    v_peer_id,
    _call_type,
    'ringing',
    replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
  )
  RETURNING * INTO v_call;

  RETURN jsonb_build_object(
    'ok', true,
    'reason', NULL,
    'call', to_jsonb(v_call),
    'caller_name', COALESCE(v_caller_name, 'Membre'),
    'caller_avatar_url', v_caller_avatar,
    'callee_name', COALESCE(v_callee_name, 'Correspondant'),
    'callee_avatar_url', v_callee_avatar
  );
END;
$$;

-- ------------------------------------------------------------------------------
-- 5. RPC : ACCEPTER OU REFUSER UN APPEL ENTRANT (DESTINATAIRE UNIQUEMENT)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.respond_to_direct_call(
  _call_id uuid,
  _decision text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_call public.conversation_calls%ROWTYPE;
  v_other_active boolean;
  v_caller_name text;
  v_caller_avatar text;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;

  IF _decision NOT IN ('accept', 'reject') THEN
    RAISE EXCEPTION 'Décision invalide (accept ou reject attendu).';
  END IF;

  SELECT * INTO v_call
  FROM public.conversation_calls
  WHERE id = _call_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Appel introuvable.';
  END IF;

  IF v_call.callee_id <> v_me OR NOT public.is_conversation_participant(v_call.conversation_id, v_me) THEN
    RAISE EXCEPTION 'Accès refusé : vous n’êtes pas le destinataire de cet appel.';
  END IF;

  IF v_call.status <> 'ringing' THEN
    RAISE EXCEPTION 'Cet appel n’est plus actif.';
  END IF;

  IF v_call.started_at < now() - interval '60 seconds' THEN
    UPDATE public.conversation_calls
    SET status = 'missed',
        ended_at = now(),
        end_reason = 'timeout',
        duration_seconds = 0
    WHERE id = v_call.id
    RETURNING * INTO v_call;
    RAISE EXCEPTION 'Cet appel a expiré.';
  END IF;

  IF _decision = 'accept' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(v_me::text, 0));

    SELECT EXISTS (
      SELECT 1 FROM public.conversation_calls
      WHERE id <> v_call.id
        AND (caller_id = v_me OR callee_id = v_me)
        AND status IN ('accepted', 'connecting', 'connected')
    ) INTO v_other_active;

    IF v_other_active THEN
      RAISE EXCEPTION 'Vous êtes déjà dans un autre appel actif.';
    END IF;

    UPDATE public.conversation_calls
    SET status = 'accepted',
        answered_at = now()
    WHERE id = v_call.id
    RETURNING * INTO v_call;
  ELSE
    UPDATE public.conversation_calls
    SET status = 'rejected',
        ended_at = now(),
        ended_by = v_me,
        end_reason = 'rejected_by_callee',
        duration_seconds = 0
    WHERE id = v_call.id
    RETURNING * INTO v_call;
  END IF;

  SELECT COALESCE(p.full_name, 'Membre'), p.avatar_url
    INTO v_caller_name, v_caller_avatar
  FROM public.profiles p WHERE p.id = v_call.caller_id;

  RETURN jsonb_build_object(
    'ok', true,
    'call', to_jsonb(v_call),
    'peer_name', COALESCE(v_caller_name, 'Membre'),
    'peer_avatar_url', v_caller_avatar
  );
END;
$$;

-- ------------------------------------------------------------------------------
-- 6. RPC : TRANSITIONS D'ÉTAT (CONNEXION, FIN, MANQUÉ, ÉCHEC)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_direct_call_state(
  _call_id uuid,
  _action text,
  _end_reason text DEFAULT NULL
)
RETURNS public.conversation_calls
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_call public.conversation_calls%ROWTYPE;
  v_duration integer;
  v_clean_reason text := NULLIF(left(trim(COALESCE(_end_reason, '')), 120), '');
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;

  IF _action NOT IN ('connecting', 'connected', 'end', 'missed', 'failed') THEN
    RAISE EXCEPTION 'Action d’appel invalide.';
  END IF;

  SELECT * INTO v_call
  FROM public.conversation_calls
  WHERE id = _call_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Appel introuvable.';
  END IF;

  IF (v_call.caller_id <> v_me AND v_call.callee_id <> v_me)
     OR NOT public.is_conversation_participant(v_call.conversation_id, v_me) THEN
    RAISE EXCEPTION 'Accès refusé à cet appel.';
  END IF;

  -- Si déjà clôturé, opération idempotente
  IF v_call.status IN ('rejected', 'missed', 'busy', 'cancelled', 'ended', 'failed') THEN
    RETURN v_call;
  END IF;

  IF _action = 'connecting' THEN
    IF v_call.status IN ('accepted', 'connecting') THEN
      UPDATE public.conversation_calls
      SET status = 'connecting',
          answered_at = COALESCE(answered_at, now())
      WHERE id = v_call.id
      RETURNING * INTO v_call;
    END IF;
  ELSIF _action = 'connected' THEN
    IF v_call.status IN ('accepted', 'connecting', 'connected') THEN
      UPDATE public.conversation_calls
      SET status = 'connected',
          answered_at = COALESCE(answered_at, now())
      WHERE id = v_call.id
      RETURNING * INTO v_call;
    END IF;
  ELSIF _action = 'missed' THEN
    IF v_call.status = 'ringing' THEN
      UPDATE public.conversation_calls
      SET status = 'missed',
          ended_at = now(),
          ended_by = v_me,
          end_reason = COALESCE(v_clean_reason, 'no_answer'),
          duration_seconds = 0
      WHERE id = v_call.id
      RETURNING * INTO v_call;
    END IF;
  ELSIF _action = 'failed' THEN
    v_duration := CASE
      WHEN v_call.answered_at IS NOT NULL THEN GREATEST(0, EXTRACT(EPOCH FROM (now() - v_call.answered_at))::int)
      ELSE 0
    END;
    UPDATE public.conversation_calls
    SET status = 'failed',
        ended_at = now(),
        ended_by = v_me,
        end_reason = COALESCE(v_clean_reason, 'connection_failed'),
        duration_seconds = v_duration
    WHERE id = v_call.id
    RETURNING * INTO v_call;
  ELSIF _action = 'end' THEN
    IF v_call.status = 'ringing' AND v_me = v_call.caller_id THEN
      UPDATE public.conversation_calls
      SET status = 'cancelled',
          ended_at = now(),
          ended_by = v_me,
          end_reason = COALESCE(v_clean_reason, 'cancelled_by_caller'),
          duration_seconds = 0
      WHERE id = v_call.id
      RETURNING * INTO v_call;
    ELSE
      v_duration := CASE
        WHEN v_call.answered_at IS NOT NULL THEN GREATEST(0, EXTRACT(EPOCH FROM (now() - v_call.answered_at))::int)
        ELSE 0
      END;
      UPDATE public.conversation_calls
      SET status = 'ended',
          ended_at = now(),
          ended_by = v_me,
          end_reason = COALESCE(v_clean_reason, 'completed'),
          duration_seconds = v_duration
      WHERE id = v_call.id
      RETURNING * INTO v_call;
    END IF;
  END IF;

  RETURN v_call;
END;
$$;

-- ------------------------------------------------------------------------------
-- 7. RPC : VÉRIFICATION D'ACCÈS STRICT AVANT getUserMedia() / SIGNALISATION
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_direct_call_access(_call_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_call public.conversation_calls%ROWTYPE;
  v_peer_id uuid;
  v_peer_name text;
  v_peer_avatar text;
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;

  SELECT * INTO v_call
  FROM public.conversation_calls
  WHERE id = _call_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Session d’appel introuvable.';
  END IF;

  IF (v_call.caller_id <> v_me AND v_call.callee_id <> v_me)
     OR NOT public.is_conversation_participant(v_call.conversation_id, v_me) THEN
    RAISE EXCEPTION 'Accès refusé : vous n’êtes pas participant à cet appel privé.';
  END IF;

  IF v_call.status NOT IN ('ringing', 'accepted', 'connecting', 'connected') THEN
    RAISE EXCEPTION 'Cet appel est déjà terminé.';
  END IF;

  v_peer_id := CASE WHEN v_call.caller_id = v_me THEN v_call.callee_id ELSE v_call.caller_id END;

  SELECT COALESCE(p.full_name, 'Correspondant'), p.avatar_url
    INTO v_peer_name, v_peer_avatar
  FROM public.profiles p WHERE p.id = v_peer_id;

  RETURN jsonb_build_object(
    'call_id', v_call.id,
    'conversation_id', v_call.conversation_id,
    'room_token', v_call.room_token,
    'call_type', v_call.call_type,
    'status', v_call.status,
    'is_caller', (v_call.caller_id = v_me),
    'peer_id', v_peer_id,
    'peer_name', COALESCE(v_peer_name, 'Correspondant'),
    'peer_avatar_url', v_peer_avatar
  );
END;
$$;

-- ------------------------------------------------------------------------------
-- 8. RPC : SYNCHRONISATION D'APPEL ACTIF & HISTORIQUE DE LA CONVERSATION
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_my_active_direct_call()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_call public.conversation_calls%ROWTYPE;
  v_peer_id uuid;
  v_peer_name text;
  v_peer_avatar text;
BEGIN
  IF v_me IS NULL THEN
    RETURN NULL;
  END IF;

  PERFORM public._expire_stale_direct_calls(ARRAY[v_me]);

  SELECT * INTO v_call
  FROM public.conversation_calls
  WHERE (caller_id = v_me OR callee_id = v_me)
    AND status IN ('ringing', 'accepted', 'connecting', 'connected')
    AND public.is_conversation_participant(conversation_id, v_me)
  ORDER BY created_at DESC
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  v_peer_id := CASE WHEN v_call.caller_id = v_me THEN v_call.callee_id ELSE v_call.caller_id END;
  SELECT COALESCE(p.full_name, 'Correspondant'), p.avatar_url
    INTO v_peer_name, v_peer_avatar
  FROM public.profiles p WHERE p.id = v_peer_id;

  RETURN jsonb_build_object(
    'call', to_jsonb(v_call),
    'is_caller', (v_call.caller_id = v_me),
    'peer_id', v_peer_id,
    'peer_name', COALESCE(v_peer_name, 'Correspondant'),
    'peer_avatar_url', v_peer_avatar
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.list_conversation_call_history(
  _conversation_id uuid,
  _limit integer DEFAULT 30
)
RETURNS SETOF public.conversation_calls
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_me uuid := auth.uid();
  v_safe_limit integer := LEAST(GREATEST(COALESCE(_limit, 30), 1), 100);
BEGIN
  IF v_me IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;

  IF NOT public.is_conversation_participant(_conversation_id, v_me) THEN
    RAISE EXCEPTION 'Accès refusé : vous ne participez pas à cette conversation.';
  END IF;

  RETURN QUERY
  SELECT *
  FROM public.conversation_calls
  WHERE conversation_id = _conversation_id
  ORDER BY created_at DESC
  LIMIT v_safe_limit;
END;
$$;

-- ------------------------------------------------------------------------------
-- 9. DROITS D'EXÉCUTION DES RPC & PUBLICATION REALTIME
-- ------------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.initiate_direct_call(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.respond_to_direct_call(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_direct_call_state(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_direct_call_access(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_my_active_direct_call() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.list_conversation_call_history(uuid, integer) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.initiate_direct_call(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.respond_to_direct_call(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_direct_call_state(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_direct_call_access(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_active_direct_call() TO authenticated;
GRANT EXECUTE ON FUNCTION public.list_conversation_call_history(uuid, integer) TO authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (
       SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime'
         AND schemaname = 'public'
         AND tablename = 'conversation_calls'
     ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.conversation_calls;
  END IF;
END $$;
