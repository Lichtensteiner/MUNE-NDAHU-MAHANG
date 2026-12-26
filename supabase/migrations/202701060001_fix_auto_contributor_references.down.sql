-- ==============================================================================
-- ROLLBACK : 202701060001_fix_auto_contributor_references.down.sql
-- Retire uniquement le trigger ajouté sur public.finance_external_contributors.
-- NE SUPPRIME PAS les références déjà attribuées ni la séquence afin de
-- préserver l'unicité historique et la non-réutilisation des numéros.
-- ==============================================================================

BEGIN;

DROP TRIGGER IF EXISTS trg_assign_external_contributor_ref ON public.finance_external_contributors;
DROP FUNCTION IF EXISTS public.trg_fn_assign_external_contributor_ref();

COMMIT;
