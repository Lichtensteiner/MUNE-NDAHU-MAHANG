-- ==============================================================================
-- MIGRATION 202612240001 : CENTRE D'INTELLIGENCE ARTIFICIELLE
-- (Historique des conversations admin, métadonnées d'usage non sensibles,
--  mémoire documentaire validée, exclusion par défaut des contenus sensibles)
-- Projet : MUNE NDAHU MAHANG — Institution : C.I.T.R.A.G. (Ntoum, Gabon)
-- Additive, non destructive, idempotente, RLS strictes.
-- À exécuter MANUELLEMENT dans Supabase SQL Editor après validation.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. TABLE : public.ai_conversations (Historique privé administrateur)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (length(trim(title)) > 0 AND length(title) <= 160),
  conversation_type text NOT NULL DEFAULT 'admin_assistant'
    CHECK (conversation_type IN ('admin_assistant', 'editorial', 'analytics')),
  provider text NOT NULL DEFAULT 'gemini'
    CHECK (provider IN ('gemini', 'openai', 'anthropic')),
  model text NOT NULL DEFAULT 'gemini-helium' CHECK (length(model) <= 80),
  is_archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_conversations_user_updated
  ON public.ai_conversations (user_id, updated_at DESC);

ALTER TABLE public.ai_conversations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_conversations_select_owner_staff" ON public.ai_conversations;
DROP POLICY IF EXISTS "ai_conversations_insert_owner_staff" ON public.ai_conversations;
DROP POLICY IF EXISTS "ai_conversations_update_owner_staff" ON public.ai_conversations;
DROP POLICY IF EXISTS "ai_conversations_delete_owner_staff" ON public.ai_conversations;

CREATE POLICY "ai_conversations_select_owner_staff"
  ON public.ai_conversations FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    AND (
      public.has_role(auth.uid(), 'administrator')
      OR public.has_role(auth.uid(), 'responsible')
    )
  );

CREATE POLICY "ai_conversations_insert_owner_staff"
  ON public.ai_conversations FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND (
      public.has_role(auth.uid(), 'administrator')
      OR public.has_role(auth.uid(), 'responsible')
    )
  );

CREATE POLICY "ai_conversations_update_owner_staff"
  ON public.ai_conversations FOR UPDATE TO authenticated
  USING (
    user_id = auth.uid()
    AND (
      public.has_role(auth.uid(), 'administrator')
      OR public.has_role(auth.uid(), 'responsible')
    )
  )
  WITH CHECK (
    user_id = auth.uid()
    AND (
      public.has_role(auth.uid(), 'administrator')
      OR public.has_role(auth.uid(), 'responsible')
    )
  );

CREATE POLICY "ai_conversations_delete_owner_staff"
  ON public.ai_conversations FOR DELETE TO authenticated
  USING (
    user_id = auth.uid()
    AND (
      public.has_role(auth.uid(), 'administrator')
      OR public.has_role(auth.uid(), 'responsible')
    )
  );

-- ------------------------------------------------------------------------------
-- 2. TABLE : public.ai_messages (Messages & propositions éditoriales)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.ai_conversations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('user', 'assistant')),
  content text NOT NULL CHECK (length(trim(content)) > 0 AND length(content) <= 24000),
  suggested_title text CHECK (suggested_title IS NULL OR length(suggested_title) <= 200),
  suggested_category text CHECK (suggested_category IS NULL OR length(suggested_category) <= 80),
  suggested_html text CHECK (suggested_html IS NULL OR length(suggested_html) <= 24000),
  source_media_id uuid REFERENCES public.media_items(id) ON DELETE SET NULL,
  source_content_id uuid REFERENCES public.site_contents(id) ON DELETE SET NULL,
  provider text CHECK (provider IS NULL OR provider IN ('gemini', 'openai', 'anthropic')),
  model text CHECK (model IS NULL OR length(model) <= 80),
  prompt_tokens integer CHECK (prompt_tokens IS NULL OR prompt_tokens >= 0),
  completion_tokens integer CHECK (completion_tokens IS NULL OR completion_tokens >= 0),
  duration_ms integer CHECK (duration_ms IS NULL OR duration_ms >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_messages_conversation_created
  ON public.ai_messages (conversation_id, created_at ASC);

ALTER TABLE public.ai_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_messages_select_owner_staff" ON public.ai_messages;
DROP POLICY IF EXISTS "ai_messages_insert_owner_staff" ON public.ai_messages;
DROP POLICY IF EXISTS "ai_messages_delete_owner_staff" ON public.ai_messages;

CREATE POLICY "ai_messages_select_owner_staff"
  ON public.ai_messages FOR SELECT TO authenticated
  USING (
    user_id = auth.uid()
    AND (
      public.has_role(auth.uid(), 'administrator')
      OR public.has_role(auth.uid(), 'responsible')
    )
    AND EXISTS (
      SELECT 1 FROM public.ai_conversations c
      WHERE c.id = conversation_id AND c.user_id = auth.uid()
    )
  );

CREATE POLICY "ai_messages_insert_owner_staff"
  ON public.ai_messages FOR INSERT TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND (
      public.has_role(auth.uid(), 'administrator')
      OR public.has_role(auth.uid(), 'responsible')
    )
    AND EXISTS (
      SELECT 1 FROM public.ai_conversations c
      WHERE c.id = conversation_id AND c.user_id = auth.uid()
    )
  );

CREATE POLICY "ai_messages_delete_owner_staff"
  ON public.ai_messages FOR DELETE TO authenticated
  USING (
    user_id = auth.uid()
    AND (
      public.has_role(auth.uid(), 'administrator')
      OR public.has_role(auth.uid(), 'responsible')
    )
  );

-- ------------------------------------------------------------------------------
-- 3. TABLE : public.ai_usage_logs (Métadonnées techniques non sensibles)
-- Aucune donnée confidentielle, aucun prompt ni e-mail enregistré ici.
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_usage_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  feature text NOT NULL CHECK (
    feature IN ('admin_chat', 'editorial', 'analytics', 'smart_search')
  ),
  provider text NOT NULL CHECK (provider IN ('gemini', 'openai', 'anthropic', 'local_search')),
  model text NOT NULL CHECK (length(model) <= 80),
  status text NOT NULL CHECK (status IN ('ok', 'error', 'rate_limited')),
  prompt_tokens integer NOT NULL DEFAULT 0 CHECK (prompt_tokens >= 0),
  completion_tokens integer NOT NULL DEFAULT 0 CHECK (completion_tokens >= 0),
  estimated_cost_usd numeric(10, 6) NOT NULL DEFAULT 0 CHECK (estimated_cost_usd >= 0),
  duration_ms integer NOT NULL DEFAULT 0 CHECK (duration_ms >= 0),
  error_code text CHECK (error_code IS NULL OR length(error_code) <= 80),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_usage_logs_created
  ON public.ai_usage_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_ai_usage_logs_feature_status
  ON public.ai_usage_logs (feature, status, created_at DESC);

ALTER TABLE public.ai_usage_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_usage_logs_select_staff" ON public.ai_usage_logs;
DROP POLICY IF EXISTS "ai_usage_logs_insert_authenticated_own" ON public.ai_usage_logs;

CREATE POLICY "ai_usage_logs_select_staff"
  ON public.ai_usage_logs FOR SELECT TO authenticated
  USING (
    public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  );

CREATE POLICY "ai_usage_logs_insert_authenticated_own"
  ON public.ai_usage_logs FOR INSERT TO authenticated
  WITH CHECK (
    (user_id IS NULL OR user_id = auth.uid())
    AND (
      public.has_role(auth.uid(), 'administrator')
      OR public.has_role(auth.uid(), 'responsible')
      OR feature = 'smart_search'
    )
  );

-- ------------------------------------------------------------------------------
-- 4. TABLE : public.ai_knowledge_items (Base de connaissances officielle)
-- Les contenus culturels/traditionnels sensibles sont exclus par défaut.
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_knowledge_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (length(trim(title)) > 0 AND length(title) <= 200),
  category text NOT NULL DEFAULT 'institution' CHECK (
    category IN ('institution', 'temple', 'tradition', 'activites', 'evenements', 'reglement', 'faq', 'mediatheque')
  ),
  content text NOT NULL CHECK (length(trim(content)) >= 10 AND length(content) <= 8000),
  source_url text CHECK (source_url IS NULL OR (source_url LIKE '/%' AND source_url NOT LIKE '//%')),
  is_public boolean NOT NULL DEFAULT false,
  is_sensitive_cultural boolean NOT NULL DEFAULT false,
  is_validated boolean NOT NULL DEFAULT false,
  validated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  validated_at timestamptz,
  created_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ai_knowledge_public_search
  ON public.ai_knowledge_items (is_public, is_validated, is_sensitive_cultural, category);

ALTER TABLE public.ai_knowledge_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "ai_knowledge_select_public_validated" ON public.ai_knowledge_items;
DROP POLICY IF EXISTS "ai_knowledge_manage_staff" ON public.ai_knowledge_items;

CREATE POLICY "ai_knowledge_select_public_validated"
  ON public.ai_knowledge_items FOR SELECT
  USING (
    (is_public = true AND is_validated = true AND is_sensitive_cultural = false)
    OR (
      auth.uid() IS NOT NULL AND (
        public.has_role(auth.uid(), 'administrator')
        OR public.has_role(auth.uid(), 'responsible')
      )
    )
  );

CREATE POLICY "ai_knowledge_manage_staff"
  ON public.ai_knowledge_items FOR ALL TO authenticated
  USING (
    public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  )
  WITH CHECK (
    public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'responsible')
  );

-- Amorçage idempotent des repères institutionnels publics non sensibles
INSERT INTO public.ai_knowledge_items (
  title, category, content, source_url, is_public, is_sensitive_cultural, is_validated, validated_at
)
SELECT v.title, v.category, v.content, v.source_url, true, false, true, now()
FROM (
  VALUES
    (
      'Présentation officielle de MUNE NDAHU MAHANG (C.I.T.R.A.G.)',
      'institution',
      'MUNE NDAHU MAHANG est la plateforme institutionnelle du Centre Initiatique Traditionnel « Bwiti » — C.I.T.R.A.G., situé dans la zone d’Estuaire à Ntoum en République Gabonaise, sous l’autorité spirituelle de Papa Eli. Aucune divulgation de secrets initiatiques, aucune promesse médicale et aucune vente ni expédition d’iboga.',
      '/temple'
    ),
    (
      'Harpe sacrée Ngombi — Patrimoine culturel',
      'tradition',
      'La harpe sacrée Ngombi occupe une place importante dans les traditions culturelles et cérémonielles présentées publiquement par MUNE NDAHU MAHANG. Elle accompagne les chants et symbolise la transmission, la mémoire ancestrale, l’unité et le partage.',
      '/tradition'
    ),
    (
      'Accueil des visiteurs et consultations encadrées',
      'activites',
      'Les visites, demandes d’accompagnement et consultations en présentiel à Ntoum ou à distance suivent une démarche transparente et réservée aux personnes majeures (18+). Les rendez-vous sont soumis à validation du responsable spirituel.',
      '/comment-consulter'
    ),
    (
      'Confidentialité et protection des données (Loi n°025/2023)',
      'reglement',
      'La plateforme applique la Loi n°025/2023 (APDPVP Gabon) : protection stricte des dossiers patients, des comptes membres et des données personnelles. La recherche publique n’accède jamais aux espaces privés ni aux informations confidentielles.',
      '/politique-confidentialite'
    )
) AS v(title, category, content, source_url)
WHERE NOT EXISTS (
  SELECT 1 FROM public.ai_knowledge_items k WHERE k.title = v.title
);

-- ------------------------------------------------------------------------------
-- 5. RPC : Synthèse réelle d'utilisation IA (réservée admin / responsable)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_ai_usage_summary(p_days integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
DECLARE
  v_days integer := GREATEST(1, LEAST(coalesce(p_days, 30), 365));
BEGIN
  IF auth.uid() IS NULL
     OR NOT (
       public.has_role(auth.uid(), 'administrator')
       OR public.has_role(auth.uid(), 'responsible')
     ) THEN
    RAISE EXCEPTION 'FORBIDDEN';
  END IF;

  RETURN jsonb_build_object(
    'window_days', v_days,
    'total_requests', (
      SELECT count(*) FROM public.ai_usage_logs
      WHERE created_at >= now() - make_interval(days => v_days)
    ),
    'error_count', (
      SELECT count(*) FROM public.ai_usage_logs
      WHERE status = 'error'
        AND created_at >= now() - make_interval(days => v_days)
    ),
    'rate_limited_count', (
      SELECT count(*) FROM public.ai_usage_logs
      WHERE status = 'rate_limited'
        AND created_at >= now() - make_interval(days => v_days)
    ),
    'total_prompt_tokens', (
      SELECT coalesce(sum(prompt_tokens), 0) FROM public.ai_usage_logs
      WHERE created_at >= now() - make_interval(days => v_days)
    ),
    'total_completion_tokens', (
      SELECT coalesce(sum(completion_tokens), 0) FROM public.ai_usage_logs
      WHERE created_at >= now() - make_interval(days => v_days)
    ),
    'estimated_cost_usd', (
      SELECT coalesce(round(sum(estimated_cost_usd)::numeric, 4), 0) FROM public.ai_usage_logs
      WHERE created_at >= now() - make_interval(days => v_days)
    ),
    'by_feature', coalesce((
      SELECT jsonb_agg(row_to_json(f))
      FROM (
        SELECT feature, count(*)::bigint AS count
        FROM public.ai_usage_logs
        WHERE created_at >= now() - make_interval(days => v_days)
        GROUP BY feature
        ORDER BY count DESC
      ) f
    ), '[]'::jsonb)
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.get_ai_usage_summary(integer) TO authenticated;

-- ------------------------------------------------------------------------------
-- 6. TRIGGER : Mise à jour automatique de updated_at sur ai_conversations
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_ai_message_touch_conversation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.ai_conversations
     SET updated_at = now()
   WHERE id = NEW.conversation_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_ai_message_touch_conversation ON public.ai_messages;
CREATE TRIGGER trg_ai_message_touch_conversation
  AFTER INSERT ON public.ai_messages
  FOR EACH ROW EXECUTE FUNCTION public.trg_ai_message_touch_conversation();
