-- ==============================================================================
-- ROLLBACK : 202701070001_allow_null_event_on_contributions.down.sql
-- Rétablit la contrainte NOT NULL uniquement s'il n'existe aucune contribution
-- enregistrée sans événement (afin d'éviter toute perte de données).
-- ==============================================================================

BEGIN;

DO $check$
BEGIN
  IF EXISTS (SELECT 1 FROM public.finance_event_contributions WHERE finance_event_id IS NULL) THEN
    RAISE EXCEPTION 'Rollback interrompu : des contributions sans événement existent déjà dans finance_event_contributions.';
  END IF;
END
$check$;

ALTER TABLE public.finance_event_contributions
  ALTER COLUMN finance_event_id SET NOT NULL;

COMMIT;
