-- ==============================================================================
-- MUNE NDAHU MAHANG — C.I.T.R.A.B. (Ntoum, Gabon)
-- Migration : 202701070001_allow_null_event_on_contributions.sql
--
-- OBJECTIF (modification ciblée uniquement) :
--   Autoriser l'enregistrement d'une contribution exceptionnelle SANS événement
--   ou cérémonie rattachée (finance_event_id NULL), afin de permettre la saisie
--   d'une contribution externe sans champ « Événement / Cérémonie ».
--
-- GARANTIES :
--   - Ne supprime AUCUNE colonne ni AUCUNE donnée.
--   - Conserve intégralement la clé étrangère REFERENCES public.finance_events(id)
--     et toute la gestion des événements et cérémonies existante.
--   - Les contributions déjà rattachées à un événement restent inchangées.
--   - La RPC record_finance_event_contribution accepte déjà _finance_event_id NULL.
-- ==============================================================================

BEGIN;

DO $prereq$
BEGIN
  IF to_regclass('public.finance_event_contributions') IS NULL THEN
    RAISE EXCEPTION 'Prérequis manquant : public.finance_event_contributions introuvable. Exécutez d’abord 202701030001_financial_management_and_treasury.sql.';
  END IF;
END
$prereq$;

ALTER TABLE public.finance_event_contributions
  ALTER COLUMN finance_event_id DROP NOT NULL;

COMMIT;
