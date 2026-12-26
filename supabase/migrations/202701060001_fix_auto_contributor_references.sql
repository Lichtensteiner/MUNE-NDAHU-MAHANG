-- ==============================================================================
-- MUNE NDAHU MAHANG — C.I.T.R.A.B. (Ntoum, Gabon)
-- Migration : 202701060001_fix_auto_contributor_references.sql
--
-- OBJECTIF (correctif ciblé, idempotent, sans reconstruction du module) :
--   Corriger et finaliser la génération 100 % automatique côté PostgreSQL des
--   références contributeurs au format :
--     <3 LETTRES DU NOM>-<NUMÉRO CHRONOLOGIQUE 3+ CHIFFRES>-<STATUT>
--     ex. MAR-001-MEMBRE, ANT-002-PRESIDENT, LUD-003-TRESORIER
--
--   Corrections appliquées :
--     1. Ajout du trigger manquant `trg_assign_external_contributor_ref`
--        (AFTER INSERT ON public.finance_external_contributors) afin que TOUT
--        nouveau contributeur externe reçoive automatiquement une référence,
--        quel que soit le canal d'insertion (RPC, import SQL, insertion directe).
--     2. Verrou consultatif transactionnel (`pg_advisory_xact_lock`) +
--        `ON CONFLICT (...) DO NOTHING` dans `_assign_finance_contributor_reference`
--        pour éliminer toute condition de course en cas de créations simultanées
--        (aucun numéro gaspillé pour un même propriétaire, séquence atomique pour
--        des contributeurs distincts).
--     3. Passage sécurisé du statut institutionnel initial via paramètre local à
--        la transaction (`app.initial_contrib_status`) dans
--        `create_finance_external_contributor` (6 paramètres, suppression de
--        l'ancienne surcharge 5 paramètres) avec réinitialisation immédiate.
--     4. Vérification/réattachement des triggers d'automatisation sur `profiles`,
--        d'immuabilité (gel du nom/numéro/statut sur la référence), et d'interdiction
--        de suppression physique (aucune réutilisation d'un numéro attribué).
--     5. Recalage monotone de `finance_contributor_ref_seq` (ne recule jamais)
--        puis backfill idempotent chronologique (created_at ASC, entity_id ASC)
--        pour tous les membres inscrits et contributeurs externes sans référence.
--
-- PRÉREQUIS STRICT : exécuter dans l'ordre :
--   1. 202701030001_financial_management_and_treasury.sql
--   2. 202701040001_contributor_references_and_remove_proofs.sql
--   3. 202701050001_member_dues_dashboard_realtime_and_notifications.sql
--   4. 202701060001_fix_auto_contributor_references.sql  (ce fichier)
--
-- IMPORTANT : Aucune modification d'auth.users, public.profiles.id ni
--   public.profiles.member_number. Aucune donnée financière supprimée.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 0. PRÉREQUIS STRICT
-- ------------------------------------------------------------------------------
DO $prereq$
DECLARE
  v_missing text[] := ARRAY[]::text[];
BEGIN
  IF to_regclass('public.profiles') IS NULL THEN
    v_missing := array_append(v_missing, 'public.profiles');
  END IF;
  IF to_regclass('public.finance_external_contributors') IS NULL THEN
    v_missing := array_append(v_missing, 'public.finance_external_contributors (202701030001)');
  END IF;
  IF to_regclass('public.finance_external_contrib_seq') IS NULL THEN
    v_missing := array_append(v_missing, 'public.finance_external_contrib_seq (202701030001)');
  END IF;
  IF to_regprocedure('public.is_finance_admin(uuid)') IS NULL THEN
    v_missing := array_append(v_missing, 'public.is_finance_admin(uuid) (202701030001)');
  END IF;
  IF to_regprocedure('public.can_read_all_finances(uuid)') IS NULL THEN
    v_missing := array_append(v_missing, 'public.can_read_all_finances(uuid) (202701030001)');
  END IF;
  IF to_regprocedure('public._write_finance_audit(uuid, text, text, text, jsonb, jsonb, text)') IS NULL THEN
    v_missing := array_append(v_missing, 'public._write_finance_audit(...) (202701030001)');
  END IF;
  IF to_regclass('public.finance_contributor_references') IS NULL THEN
    v_missing := array_append(v_missing, 'public.finance_contributor_references (202701040001)');
  END IF;
  IF to_regclass('public.finance_contributor_ref_seq') IS NULL THEN
    v_missing := array_append(v_missing, 'public.finance_contributor_ref_seq (202701040001)');
  END IF;
  IF array_length(v_missing, 1) IS NOT NULL THEN
    RAISE EXCEPTION 'Prérequis manquant(s) : %. Exécutez d’abord 202701030001_financial_management_and_treasury.sql et 202701040001_contributor_references_and_remove_proofs.sql avant cette migration.',
      array_to_string(v_missing, ', ');
  END IF;
END
$prereq$;

-- ------------------------------------------------------------------------------
-- 1. SÉQUENCE CHRONOLOGIQUE MONOTONE (NO CYCLE) & RECALAGE SANS RECUL
-- ------------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.finance_contributor_ref_seq
  START WITH 1
  INCREMENT BY 1
  NO CYCLE;

DO $resync$
DECLARE
  v_max_seq bigint;
  v_last_val bigint;
  v_is_called boolean;
BEGIN
  SELECT MAX(seq_number) INTO v_max_seq
  FROM public.finance_contributor_references;

  IF v_max_seq IS NOT NULL AND v_max_seq >= 1 THEN
    SELECT last_value, is_called INTO v_last_val, v_is_called
    FROM public.finance_contributor_ref_seq;

    -- Ne jamais faire reculer la séquence : uniquement avancer si MAX > position courante
    IF (NOT v_is_called AND v_max_seq >= v_last_val)
       OR (v_is_called AND v_max_seq > v_last_val) THEN
      PERFORM setval('public.finance_contributor_ref_seq', v_max_seq, true);
    END IF;
  END IF;
END
$resync$;

-- ------------------------------------------------------------------------------
-- 2. ATTRIBUTION ATOMIQUE, IDEMPOTENTE ET PROTÉGÉE CONTRE LA CONCURRENCE
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public._assign_finance_contributor_reference(
  _member_id uuid,
  _external_contributor_id uuid,
  _name_for_prefix text,
  _institutional_status text DEFAULT 'MEMBRE'
)
RETURNS public.finance_contributor_references
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing public.finance_contributor_references%ROWTYPE;
  v_status text := upper(trim(COALESCE(_institutional_status, 'MEMBRE')));
  v_lock_key text;
  v_seq bigint;
  v_ref text;
  v_prefix text;
  v_row public.finance_contributor_references%ROWTYPE;
BEGIN
  IF (_member_id IS NOT NULL AND _external_contributor_id IS NOT NULL)
     OR (_member_id IS NULL AND _external_contributor_id IS NULL) THEN
    RAISE EXCEPTION 'Spécifiez exactement un membre inscrit OU un contributeur externe.';
  END IF;

  IF v_status NOT IN ('MEMBRE', 'RESPONSABLE', 'TRESORIER', 'SECRETAIRE_GENERAL', 'PRESIDENT', 'AUTRE') THEN
    RAISE EXCEPTION 'Statut institutionnel invalide : %', v_status;
  END IF;

  -- Verrou consultatif transactionnel par propriétaire : empêche deux appels
  -- simultanés pour la MÊME personne de consommer deux numéros chronologiques.
  -- Deux contributeurs DISTINCTS s'exécutent en parallèle grâce à nextval() atomique.
  v_lock_key := CASE
    WHEN _member_id IS NOT NULL THEN 'finance_contrib_ref:member:' || _member_id::text
    ELSE 'finance_contrib_ref:external:' || _external_contributor_id::text
  END;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_lock_key, 0));

  -- Idempotence stricte sous verrou
  IF _member_id IS NOT NULL THEN
    SELECT * INTO v_existing
    FROM public.finance_contributor_references
    WHERE member_id = _member_id;
    IF FOUND THEN
      RETURN v_existing;
    END IF;
  ELSE
    SELECT * INTO v_existing
    FROM public.finance_contributor_references
    WHERE external_contributor_id = _external_contributor_id;
    IF FOUND THEN
      RETURN v_existing;
    END IF;
  END IF;

  v_prefix := public.compute_contributor_name_prefix(_name_for_prefix);
  v_seq := nextval('public.finance_contributor_ref_seq');
  v_ref := public.format_contributor_reference(v_prefix, v_seq, v_status);

  IF _member_id IS NOT NULL THEN
    INSERT INTO public.finance_contributor_references (
      member_id, external_contributor_id, seq_number, contributor_reference, institutional_status
    )
    VALUES (
      _member_id, NULL, v_seq, v_ref, v_status
    )
    ON CONFLICT (member_id) DO NOTHING
    RETURNING * INTO v_row;

    IF NOT FOUND THEN
      SELECT * INTO v_row
      FROM public.finance_contributor_references
      WHERE member_id = _member_id;
    END IF;
  ELSE
    INSERT INTO public.finance_contributor_references (
      member_id, external_contributor_id, seq_number, contributor_reference, institutional_status
    )
    VALUES (
      NULL, _external_contributor_id, v_seq, v_ref, v_status
    )
    ON CONFLICT (external_contributor_id) DO NOTHING
    RETURNING * INTO v_row;

    IF NOT FOUND THEN
      SELECT * INTO v_row
      FROM public.finance_contributor_references
      WHERE external_contributor_id = _external_contributor_id;
    END IF;
  END IF;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public._assign_finance_contributor_reference(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------------------
-- 3. TRIGGER AUTOMATIQUE SUR public.profiles (membres inscrits)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_fn_assign_profile_contributor_ref()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prefix text;
  v_status text;
BEGIN
  v_prefix := public.extract_last_name_for_prefix(NEW.full_name, NEW.email);
  v_status := upper(trim(COALESCE(NULLIF(current_setting('app.initial_contrib_status', true), ''), 'MEMBRE')));
  IF v_status NOT IN ('MEMBRE', 'RESPONSABLE', 'TRESORIER', 'SECRETAIRE_GENERAL', 'PRESIDENT', 'AUTRE') THEN
    v_status := 'MEMBRE';
  END IF;

  PERFORM public._assign_finance_contributor_reference(NEW.id, NULL, v_prefix, v_status);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_assign_profile_contributor_ref ON public.profiles;
CREATE TRIGGER trg_assign_profile_contributor_ref
  AFTER INSERT ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_assign_profile_contributor_ref();

-- ------------------------------------------------------------------------------
-- 4. TRIGGER AUTOMATIQUE MANQUANT SUR public.finance_external_contributors
--    Garantit qu'AUCUN contributeur externe ne peut être créé sans référence,
--    même hors RPC (import SQL, script administratif ou insertion directe).
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_fn_assign_external_contributor_ref()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_status text;
BEGIN
  v_status := upper(trim(COALESCE(NULLIF(current_setting('app.initial_contrib_status', true), ''), 'MEMBRE')));
  IF v_status NOT IN ('MEMBRE', 'RESPONSABLE', 'TRESORIER', 'SECRETAIRE_GENERAL', 'PRESIDENT', 'AUTRE') THEN
    v_status := 'MEMBRE';
  END IF;

  PERFORM public._assign_finance_contributor_reference(NULL, NEW.id, NEW.last_name, v_status);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_assign_external_contributor_ref ON public.finance_external_contributors;
CREATE TRIGGER trg_assign_external_contributor_ref
  AFTER INSERT ON public.finance_external_contributors
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_assign_external_contributor_ref();

-- ------------------------------------------------------------------------------
-- 5. MISE À JOUR DE LA RPC create_finance_external_contributor (6 paramètres)
--    S'appuie directement sur le trigger AFTER INSERT via app.initial_contrib_status
--    (portée transactionnelle uniquement), avec réinitialisation immédiate.
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.create_finance_external_contributor(text, text, text, text, boolean);

CREATE OR REPLACE FUNCTION public.create_finance_external_contributor(
  _last_name text,
  _first_name text,
  _phone text DEFAULT NULL,
  _notes text DEFAULT NULL,
  _confirm_distinct boolean DEFAULT false,
  _institutional_status text DEFAULT 'MEMBRE'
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
  v_status text := upper(trim(COALESCE(_institutional_status, 'MEMBRE')));
  v_norm text;
  v_norm_rev text;
  v_dup_count integer := 0;
  v_code text;
  v_id uuid;
  v_ref_row public.finance_contributor_references%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT public.is_finance_admin(v_actor) THEN
    RAISE EXCEPTION 'Accès refusé : seul un administrateur peut créer un contributeur externe.' USING ERRCODE = '42501';
  END IF;

  IF char_length(v_last) < 1 OR char_length(v_first) < 1 THEN
    RAISE EXCEPTION 'Le nom et le prénom du contributeur externe sont obligatoires.';
  END IF;

  IF v_status NOT IN ('MEMBRE', 'RESPONSABLE', 'TRESORIER', 'SECRETAIRE_GENERAL', 'PRESIDENT', 'AUTRE') THEN
    RAISE EXCEPTION 'Statut institutionnel invalide : %', v_status;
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

  -- Transmettre le statut initial au trigger AFTER INSERT (portée locale transaction)
  PERFORM set_config('app.initial_contrib_status', v_status, true);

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

  -- Réinitialiser immédiatement pour éviter toute propagation à un autre INSERT de la transaction
  PERFORM set_config('app.initial_contrib_status', '', true);

  -- Lire la référence créée automatiquement par trg_assign_external_contributor_ref
  SELECT * INTO v_ref_row
  FROM public.finance_contributor_references
  WHERE external_contributor_id = v_id;

  -- Filet de sécurité idempotent si le trigger était temporairement désactivé
  IF NOT FOUND THEN
    v_ref_row := public._assign_finance_contributor_reference(NULL, v_id, v_last, v_status);
  END IF;

  PERFORM public._write_finance_audit(
    v_actor, 'finance_external_contributor_created', 'finance_external_contributors', v_id::text,
    NULL,
    jsonb_build_object(
      'contributor_code', v_code,
      'contributor_reference', v_ref_row.contributor_reference,
      'seq_number', v_ref_row.seq_number,
      'institutional_status', v_ref_row.institutional_status,
      'last_name', v_last,
      'first_name', v_first,
      'phone', NULLIF(trim(COALESCE(_phone, '')), ''),
      'confirmed_distinct_despite_match', (v_dup_count > 0)
    ),
    CASE WHEN v_dup_count > 0 THEN 'Création confirmée distincte malgré homonymie détectée' ELSE NULL END
  );

  RETURN jsonb_build_object(
    'id', v_id,
    'contributor_code', v_code,
    'contributor_reference', v_ref_row.contributor_reference,
    'institutional_status', v_ref_row.institutional_status,
    'seq_number', v_ref_row.seq_number
  );
END;
$$;

-- ------------------------------------------------------------------------------
-- 6. VÉRIFICATION DES TRIGGERS D'IMMUABILITÉ, ANTI-SUPPRESSION, RLS & DROITS
-- ------------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_freeze_finance_contributor_reference ON public.finance_contributor_references;
CREATE TRIGGER trg_freeze_finance_contributor_reference
  BEFORE UPDATE ON public.finance_contributor_references
  FOR EACH ROW
  EXECUTE FUNCTION public.freeze_finance_contributor_reference();

DROP TRIGGER IF EXISTS trg_prevent_delete_finance_contributor_reference ON public.finance_contributor_references;
CREATE TRIGGER trg_prevent_delete_finance_contributor_reference
  BEFORE DELETE ON public.finance_contributor_references
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_delete_finance_contributor_reference();

ALTER TABLE public.finance_contributor_references ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "finance_contributor_references_select" ON public.finance_contributor_references;
CREATE POLICY "finance_contributor_references_select"
  ON public.finance_contributor_references FOR SELECT TO authenticated
  USING (
    public.can_read_all_finances(auth.uid())
    OR (member_id = auth.uid())
  );

REVOKE INSERT, UPDATE, DELETE ON public.finance_contributor_references FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION public.create_finance_external_contributor(text, text, text, text, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_finance_external_contributor(text, text, text, text, boolean, text) TO authenticated;

REVOKE ALL ON FUNCTION public.ensure_finance_contributor_reference(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_finance_contributor_reference(uuid, uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.update_finance_contributor_status(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_finance_contributor_status(uuid, text, text) TO authenticated;

-- ------------------------------------------------------------------------------
-- 7. BACKFILL IDEMPOTENT CHRONOLOGIQUE POUR TOUS LES CONTRIBUTEURS SANS RÉFÉRENCE
-- ------------------------------------------------------------------------------
DO $backfill$
DECLARE
  rec record;
BEGIN
  FOR rec IN (
    SELECT
      'member'::text AS kind,
      p.id AS entity_id,
      p.created_at,
      public.extract_last_name_for_prefix(p.full_name, p.email) AS prefix,
      'MEMBRE'::text AS initial_status
    FROM public.profiles p
    WHERE NOT EXISTS (
      SELECT 1 FROM public.finance_contributor_references r WHERE r.member_id = p.id
    )
    UNION ALL
    SELECT
      'external'::text AS kind,
      e.id AS entity_id,
      e.created_at,
      public.compute_contributor_name_prefix(e.last_name) AS prefix,
      'MEMBRE'::text AS initial_status
    FROM public.finance_external_contributors e
    WHERE NOT EXISTS (
      SELECT 1 FROM public.finance_contributor_references r WHERE r.external_contributor_id = e.id
    )
    ORDER BY created_at ASC, entity_id ASC
  )
  LOOP
    IF rec.kind = 'member' THEN
      PERFORM public._assign_finance_contributor_reference(rec.entity_id, NULL, rec.prefix, rec.initial_status);
    ELSE
      PERFORM public._assign_finance_contributor_reference(NULL, rec.entity_id, rec.prefix, rec.initial_status);
    END IF;
  END LOOP;
END;
$backfill$;

COMMIT;
