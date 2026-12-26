-- ==============================================================================
-- Rollback : 202701040001_contributor_references_and_remove_proofs.down.sql
-- ATTENTION : Supprime la table des références contributeurs unifiées.
-- Ne modifie ni public.profiles, ni auth.users, ni les historiques de paiements.
-- ==============================================================================

BEGIN;

DROP TRIGGER IF EXISTS trg_assign_profile_contributor_ref ON public.profiles;
DROP FUNCTION IF EXISTS public.trg_fn_assign_profile_contributor_ref();

DROP FUNCTION IF EXISTS public.update_finance_contributor_status(uuid, text, text);
DROP FUNCTION IF EXISTS public.ensure_finance_contributor_reference(uuid, uuid, text);
DROP FUNCTION IF EXISTS public.create_finance_external_contributor(text, text, text, text, boolean, text);

DROP TABLE IF EXISTS public.finance_contributor_references;
DROP FUNCTION IF EXISTS public.prevent_delete_finance_contributor_reference();
DROP FUNCTION IF EXISTS public.freeze_finance_contributor_reference();
DROP FUNCTION IF EXISTS public._assign_finance_contributor_reference(uuid, uuid, text, text);
DROP FUNCTION IF EXISTS public.format_contributor_reference(text, bigint, text);
DROP FUNCTION IF EXISTS public.extract_last_name_for_prefix(text, text);
DROP FUNCTION IF EXISTS public.compute_contributor_name_prefix(text);
DROP SEQUENCE IF EXISTS public.finance_contributor_ref_seq;

COMMIT;
