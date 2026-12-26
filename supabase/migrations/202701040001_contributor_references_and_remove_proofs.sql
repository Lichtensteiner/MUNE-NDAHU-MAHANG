-- ==============================================================================
-- MUNE NDAHU MAHANG — C.I.T.R.A.B. (Ntoum, Gabon)
-- Migration : 202701040001_contributor_references_and_remove_proofs.sql
--
-- OBJECTIF (modifications ciblées uniquement) :
--   1. Nouveau système unifié de référence des contributeurs (membres inscrits
--      ET contributeurs externes) au format :
--        <3 LETTRES DU NOM>-<NUMÉRO CHRONOLOGIQUE 3+ CHIFFRES>-<STATUT>
--        ex. MEM-001-MEMBRE, ANT-003-RESPONSABLE, LUD-004-TRESORIER
--      - Séquence PostgreSQL unique, atomique, NO CYCLE (jamais réutilisée).
--      - Numéro et référence complète IMMUABLES (gelés par trigger BEFORE UPDATE)
--        même si le nom ou le statut institutionnel change ultérieurement.
--      - Statut institutionnel strictement séparé des rôles techniques RBAC
--        (public.user_roles).
--      - Backfill idempotent de tous les membres inscrits et contributeurs externes
--        existants, ordonné chronologiquement (created_at ASC, id ASC).
--      - Aucune modification d'auth.users, public.profiles.id, ni profiles.member_number.
--   2. Suppression logique de l'usage des captures/justificatifs :
--      - Les colonnes historiques NULLABLES proof_path / receipt_path et le bucket
--        privé storage 'finance-receipts' NE SONT PAS SUPPRIMÉS automatiquement
--        afin d'éviter toute perte irréversible de fichiers historiques déjà déposés.
--      - Des instructions SQL optionnelles de nettoyage sont fournies en commentaire
--        en fin de fichier pour exécution manuelle uniquement après vérification.
--
-- IMPORTANT : Ne pas exécuter aveuglément sur une base de production sans sauvegarde.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 0. PRÉREQUIS STRICT (la migration 202701030001 doit être exécutée en premier)
-- ------------------------------------------------------------------------------
DO $prereq$
BEGIN
  IF to_regclass('public.profiles') IS NULL THEN
    RAISE EXCEPTION 'Prérequis manquant : public.profiles introuvable.';
  END IF;
  IF to_regclass('public.finance_external_contributors') IS NULL
     OR to_regclass('public.finance_external_contrib_seq') IS NULL
     OR to_regprocedure('public.is_finance_admin(uuid)') IS NULL
     OR to_regprocedure('public.can_read_all_finances(uuid)') IS NULL
     OR to_regprocedure('public._write_finance_audit(uuid, text, text, text, jsonb, jsonb, text)') IS NULL THEN
    RAISE EXCEPTION 'Prérequis manquant : exécutez d’abord supabase/migrations/202701030001_financial_management_and_treasury.sql avant d’exécuter cette migration.';
  END IF;
END
$prereq$;

-- ------------------------------------------------------------------------------
-- 1. SÉQUENCE CHRONOLOGIQUE UNIQUE, ATOMIQUE ET JAMAIS RÉUTILISÉE
-- ------------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS public.finance_contributor_ref_seq
  START WITH 1
  INCREMENT BY 1
  NO CYCLE;

-- ------------------------------------------------------------------------------
-- 2. FONCTIONS UTILITAIRES DE FORMATAGE (ACCENT-INSENSITIVE, DÉTERMINISTE)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.compute_contributor_name_prefix(_name text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_clean text;
BEGIN
  v_clean := trim(COALESCE(_name, ''));
  -- Translittération française et diacrits courants vers ASCII majuscules
  v_clean := translate(
    v_clean,
    'ÀÁÂÃÄÅàáâãäåÇçÈÉÊËèéêëÌÍÎÏìíîïÑñÒÓÔÕÖØòóôõöøÙÚÛÜùúûüÝýŸÿ',
    'AAAAAAaaaaaaCcEEEEeeeeIIIIiiiiNnOOOOOOooooooUUUUuuuuYyyY'
  );
  v_clean := upper(regexp_replace(v_clean, '[^A-Za-z]', '', 'g'));
  IF char_length(v_clean) = 0 THEN
    RETURN 'XXX';
  END IF;
  RETURN rpad(left(v_clean, 3), 3, 'X');
END;
$$;

CREATE OR REPLACE FUNCTION public.extract_last_name_for_prefix(_full_name text, _fallback_email text DEFAULT NULL)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  v_clean text := trim(COALESCE(_full_name, ''));
  v_last_word text;
BEGIN
  IF char_length(v_clean) = 0 AND _fallback_email IS NOT NULL THEN
    v_clean := split_part(trim(_fallback_email), '@', 1);
  END IF;
  v_clean := regexp_replace(v_clean, '\s+', ' ', 'g');
  -- Prend le dernier mot comme nom de famille (ou l'unique mot disponible)
  v_last_word := regexp_replace(v_clean, '^.* ', '');
  RETURN public.compute_contributor_name_prefix(v_last_word);
END;
$$;

CREATE OR REPLACE FUNCTION public.format_contributor_reference(
  _prefix text,
  _seq bigint,
  _institutional_status text
)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT public.compute_contributor_name_prefix(_prefix)
    || '-'
    || lpad(_seq::text, GREATEST(3, char_length(_seq::text)), '0')
    || '-'
    || upper(trim(_institutional_status));
$$;

-- ------------------------------------------------------------------------------
-- 3. TABLE D'ENREGISTREMENT UNIFIÉE DES RÉFÉRENCES CONTRIBUTEURS
--    Strict XOR : soit un membre inscrit (member_id), soit un contributeur
--    externe (external_contributor_id).
--    Découplée de auth.users et de public.user_roles.
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.finance_contributor_references (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id uuid UNIQUE REFERENCES public.profiles(id) ON DELETE RESTRICT,
  external_contributor_id uuid UNIQUE REFERENCES public.finance_external_contributors(id) ON DELETE RESTRICT,
  seq_number bigint NOT NULL UNIQUE,
  contributor_reference text NOT NULL UNIQUE
    CHECK (contributor_reference ~ '^[A-Z]{3}-[0-9]{3,}-(MEMBRE|RESPONSABLE|TRESORIER|SECRETAIRE_GENERAL|PRESIDENT|AUTRE)$'),
  institutional_status text NOT NULL DEFAULT 'MEMBRE'
    CHECK (institutional_status IN ('MEMBRE', 'RESPONSABLE', 'TRESORIER', 'SECRETAIRE_GENERAL', 'PRESIDENT', 'AUTRE')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  CONSTRAINT chk_finance_contrib_ref_single_owner CHECK (
    (member_id IS NOT NULL AND external_contributor_id IS NULL)
    OR (member_id IS NULL AND external_contributor_id IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_finance_contrib_refs_seq
  ON public.finance_contributor_references (seq_number ASC);
CREATE INDEX IF NOT EXISTS idx_finance_contrib_refs_status
  ON public.finance_contributor_references (institutional_status);
CREATE INDEX IF NOT EXISTS idx_finance_contrib_refs_reference
  ON public.finance_contributor_references (contributor_reference);

-- Trigger : geler la référence, le numéro chronologique et le propriétaire
-- même si le nom ou le statut institutionnel change ultérieurement.
CREATE OR REPLACE FUNCTION public.freeze_finance_contributor_reference()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.seq_number IS DISTINCT FROM OLD.seq_number THEN
    RAISE EXCEPTION 'Le numéro chronologique du contributeur est immuable et ne peut jamais être modifié.';
  END IF;
  IF NEW.contributor_reference IS DISTINCT FROM OLD.contributor_reference THEN
    RAISE EXCEPTION 'La référence contributeur est immuable et reste stable même après changement de nom ou de statut.';
  END IF;
  IF NEW.member_id IS DISTINCT FROM OLD.member_id
     OR NEW.external_contributor_id IS DISTINCT FROM OLD.external_contributor_id THEN
    RAISE EXCEPTION 'Le rattachement identitaire d’une référence contributeur ne peut pas être réaffecté.';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_freeze_finance_contributor_reference ON public.finance_contributor_references;
CREATE TRIGGER trg_freeze_finance_contributor_reference
  BEFORE UPDATE ON public.finance_contributor_references
  FOR EACH ROW
  EXECUTE FUNCTION public.freeze_finance_contributor_reference();

-- Interdire toute suppression physique pour ne jamais réutiliser un numéro
CREATE OR REPLACE FUNCTION public.prevent_delete_finance_contributor_reference()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'La suppression physique d’une référence contributeur est interdite afin de garantir l’unicité historique.';
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_delete_finance_contributor_reference ON public.finance_contributor_references;
CREATE TRIGGER trg_prevent_delete_finance_contributor_reference
  BEFORE DELETE ON public.finance_contributor_references
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_delete_finance_contributor_reference();

-- ------------------------------------------------------------------------------
-- 4. FONCTION INTERNE D'ATTRIBUTION ATOMIQUE (IDEMPOTENTE)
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

  -- Idempotence : si une référence existe déjà, la retourner sans consommer la séquence
  IF _member_id IS NOT NULL THEN
    SELECT * INTO v_existing FROM public.finance_contributor_references WHERE member_id = _member_id;
    IF FOUND THEN RETURN v_existing; END IF;
  ELSE
    SELECT * INTO v_existing FROM public.finance_contributor_references WHERE external_contributor_id = _external_contributor_id;
    IF FOUND THEN RETURN v_existing; END IF;
  END IF;

  v_prefix := public.compute_contributor_name_prefix(_name_for_prefix);
  v_seq := nextval('public.finance_contributor_ref_seq');
  v_ref := public.format_contributor_reference(v_prefix, v_seq, v_status);

  INSERT INTO public.finance_contributor_references (
    member_id, external_contributor_id, seq_number, contributor_reference, institutional_status
  )
  VALUES (
    _member_id, _external_contributor_id, v_seq, v_ref, v_status
  )
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION public._assign_finance_contributor_reference(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------------------
-- 5. ATTRIBUTION AUTOMATIQUE À LA CRÉATION D'UN NOUVEAU MEMBRE INSCRIT
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_fn_assign_profile_contributor_ref()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_prefix text;
BEGIN
  v_prefix := public.extract_last_name_for_prefix(NEW.full_name, NEW.email);
  PERFORM public._assign_finance_contributor_reference(NEW.id, NULL, v_prefix, 'MEMBRE');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_assign_profile_contributor_ref ON public.profiles;
CREATE TRIGGER trg_assign_profile_contributor_ref
  AFTER INSERT ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.trg_fn_assign_profile_contributor_ref();

-- ------------------------------------------------------------------------------
-- 6. MISE À JOUR DE LA RPC CONTRIBUTEUR EXTERNE (statut institutionnel optionnel)
--    Suppression de l'ancienne surcharge à 5 paramètres pour éviter toute ambiguïté
--    PostgREST ; le 6e paramètre possède DEFAULT 'MEMBRE' (rétrocompatible).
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

  -- Attribuer immédiatement la référence unifiée chronologique (immuable)
  v_ref_row := public._assign_finance_contributor_reference(NULL, v_id, v_last, v_status);

  PERFORM public._write_finance_audit(
    v_actor, 'finance_external_contributor_created', 'finance_external_contributors', v_id::text,
    NULL,
    jsonb_build_object(
      'contributor_code', v_code,
      'contributor_reference', v_ref_row.contributor_reference,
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
    'institutional_status', v_ref_row.institutional_status
  );
END;
$$;

-- ------------------------------------------------------------------------------
-- 7. RPC AUDITÉES : GARANTIR LA RÉFÉRENCE & METTRE À JOUR LE STATUT INSTITUTIONNEL
--    (Le statut change ; la référence et le numéro restent STRICTEMENT gelés.)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ensure_finance_contributor_reference(
  _member_id uuid DEFAULT NULL,
  _external_contributor_id uuid DEFAULT NULL,
  _institutional_status text DEFAULT 'MEMBRE'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_prefix text;
  v_row public.finance_contributor_references%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT public.is_finance_admin(v_actor) THEN
    RAISE EXCEPTION 'Accès refusé : seul un administrateur peut attribuer une référence contributeur.' USING ERRCODE = '42501';
  END IF;

  IF _member_id IS NOT NULL THEN
    SELECT public.extract_last_name_for_prefix(p.full_name, p.email) INTO v_prefix
    FROM public.profiles p WHERE p.id = _member_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Membre inscrit introuvable.'; END IF;
  ELSIF _external_contributor_id IS NOT NULL THEN
    SELECT public.compute_contributor_name_prefix(e.last_name) INTO v_prefix
    FROM public.finance_external_contributors e WHERE e.id = _external_contributor_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Contributeur externe introuvable.'; END IF;
  ELSE
    RAISE EXCEPTION 'Spécifiez un membre inscrit ou un contributeur externe.';
  END IF;

  v_row := public._assign_finance_contributor_reference(
    _member_id, _external_contributor_id, v_prefix, _institutional_status
  );

  RETURN jsonb_build_object(
    'id', v_row.id,
    'contributor_reference', v_row.contributor_reference,
    'institutional_status', v_row.institutional_status,
    'seq_number', v_row.seq_number
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.update_finance_contributor_status(
  _reference_id uuid,
  _institutional_status text,
  _reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_status text := upper(trim(COALESCE(_institutional_status, '')));
  v_old public.finance_contributor_references%ROWTYPE;
  v_new public.finance_contributor_references%ROWTYPE;
BEGIN
  IF v_actor IS NULL OR NOT public.is_finance_admin(v_actor) THEN
    RAISE EXCEPTION 'Accès refusé : seul un administrateur peut modifier le statut institutionnel.' USING ERRCODE = '42501';
  END IF;
  IF v_status NOT IN ('MEMBRE', 'RESPONSABLE', 'TRESORIER', 'SECRETAIRE_GENERAL', 'PRESIDENT', 'AUTRE') THEN
    RAISE EXCEPTION 'Statut institutionnel invalide : %', v_status;
  END IF;
  IF _reason IS NULL OR char_length(trim(_reason)) < 10 THEN
    RAISE EXCEPTION 'Un motif détaillé (au moins 10 caractères) est obligatoire.';
  END IF;

  SELECT * INTO v_old FROM public.finance_contributor_references WHERE id = _reference_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Référence contributeur introuvable.'; END IF;

  UPDATE public.finance_contributor_references
  SET institutional_status = v_status,
      updated_by = v_actor
  WHERE id = _reference_id
  RETURNING * INTO v_new;

  PERFORM public._write_finance_audit(
    v_actor, 'finance_contributor_status_updated', 'finance_contributor_references', _reference_id::text,
    jsonb_build_object('contributor_reference', v_old.contributor_reference, 'institutional_status', v_old.institutional_status),
    jsonb_build_object('contributor_reference', v_new.contributor_reference, 'institutional_status', v_new.institutional_status),
    trim(_reason)
  );

  RETURN jsonb_build_object(
    'id', v_new.id,
    'contributor_reference', v_new.contributor_reference,
    'institutional_status', v_new.institutional_status
  );
END;
$$;

-- Verrouiller les droits d'exécution RPC
REVOKE ALL ON FUNCTION public.create_finance_external_contributor(text, text, text, text, boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ensure_finance_contributor_reference(uuid, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.update_finance_contributor_status(uuid, text, text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_finance_external_contributor(text, text, text, text, boolean, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_finance_contributor_reference(uuid, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.update_finance_contributor_status(uuid, text, text) TO authenticated;

-- ------------------------------------------------------------------------------
-- 8. ROW LEVEL SECURITY (RLS) STRICTE
--    - administrator & spiritual_responsible : lecture globale
--    - member : lecture de SA propre référence uniquement
--    - aucune écriture directe client (uniquement via RPC SECURITY DEFINER)
-- ------------------------------------------------------------------------------
ALTER TABLE public.finance_contributor_references ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "finance_contributor_references_select" ON public.finance_contributor_references;
CREATE POLICY "finance_contributor_references_select"
  ON public.finance_contributor_references FOR SELECT TO authenticated
  USING (
    public.can_read_all_finances(auth.uid())
    OR (member_id = auth.uid())
  );

REVOKE INSERT, UPDATE, DELETE ON public.finance_contributor_references FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------------------
-- 9. BACKFILL IDEMPOTENT CHRONOLOGIQUE (MEMBRES INSCRITS + CONTRIBUTEURS EXTERNES)
--    Ne crée aucun doublon et ne modifie jamais les IDs Auth / UUID / member_number.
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

-- ------------------------------------------------------------------------------
-- 10. NOTE DE SÉCURITÉ CONCERNANT LES ANCIENNES CAPTURES / JUSTIFICATIFS
-- ------------------------------------------------------------------------------
-- Par précaution comptable et pour éviter toute perte silencieuse de données :
--   - Les colonnes nullables `proof_path` (finance_dues_payments,
--     finance_event_contributions) et `receipt_path` (finance_expenses) sont
--     conservées mais ne sont plus alimentées ni affichées par l'application.
--   - Le bucket privé `finance-receipts` n'est PAS vidé ni supprimé ici.
--
-- Nettoyage manuel OPTIONNEL (uniquement après export/sauvegarde et accord) :
--   ALTER TABLE public.finance_dues_payments DROP COLUMN IF EXISTS proof_path;
--   ALTER TABLE public.finance_event_contributions DROP COLUMN IF EXISTS proof_path;
--   ALTER TABLE public.finance_expenses DROP COLUMN IF EXISTS receipt_path;
--   -- Puis suppression manuelle des objets du bucket 'finance-receipts' via le
--   -- tableau de bord Supabase Storage avant suppression du bucket.
--
-- Conséquences d'une suppression définitive :
--   - Toute capture/pièce précédemment déposée deviendra définitivement inaccessible.
--   - Les signatures historiques des RPC qui acceptent `_proof_path` / `_receipt_path`
--     (maintenant passés à NULL) continuent de fonctionner tant que les colonnes
--     restent présentes.

COMMIT;
