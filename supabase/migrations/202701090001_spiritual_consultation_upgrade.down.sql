-- ==============================================================================
-- ROLLBACK 202701090001 : AMÉLIORATION DU MODULE DE CONSULTATION SPIRITUELLE
-- À n'exécuter qu'après sauvegarde explicite si un retour arrière est requis.
-- Note : ne supprime PAS les demandes ni les rendez-vous existants.
-- ==============================================================================

BEGIN;

DROP FUNCTION IF EXISTS public.upsert_consultation_category(uuid, text, text, text, integer, boolean, boolean, boolean, boolean, integer);
DROP FUNCTION IF EXISTS public.manage_nima_blocked_period(text, timestamptz, timestamptz, text, uuid);
DROP FUNCTION IF EXISTS public.save_nima_availability_settings(integer[], time, time, integer, integer, integer);
DROP FUNCTION IF EXISTS public.add_consultation_private_note(uuid, text, uuid);
DROP FUNCTION IF EXISTS public.consultant_appointment_action(uuid, text, text);
DROP FUNCTION IF EXISTS public.submit_consultation_request_v2(text, text, text, text, text, text, uuid, text, text, boolean, text, text, boolean, boolean);
DROP FUNCTION IF EXISTS public._assert_nima_slot_available(uuid, timestamptz, integer, uuid);
DROP FUNCTION IF EXISTS public._log_consultation_audit(uuid, uuid, text, text, uuid, jsonb);
DROP FUNCTION IF EXISTS public.is_nima_or_spiritual_staff(uuid);

DROP TABLE IF EXISTS public.consultation_private_notes;
DROP TABLE IF EXISTS public.nima_blocked_periods;
DROP TABLE IF EXISTS public.nima_availability_settings;

-- Restaurer l'ancien accès patient_request_history si nécessaire
DROP POLICY IF EXISTS "prh_select_visible_only" ON public.patient_request_history;
CREATE POLICY "prh_select_visible_only"
  ON public.patient_request_history FOR SELECT TO authenticated
  USING (
    (
      visibility = 'all'
      AND EXISTS (
        SELECT 1
        FROM public.patient_accompaniment_requests r
        WHERE r.id = request_id
          AND r.patient_id = auth.uid()
          AND public.has_role(auth.uid(), 'patient')
      )
    )
    OR public.has_role(auth.uid(), 'administrator')
    OR public.has_role(auth.uid(), 'spiritual_responsible')
    OR public.has_role(auth.uid(), 'responsible')
    OR EXISTS (
      SELECT 1
      FROM public.patient_accompaniment_requests r
      WHERE r.id = request_id
        AND r.assigned_companion_id = auth.uid()
    )
  );

ALTER TABLE public.appointments
  DROP COLUMN IF EXISTS duration_minutes,
  DROP COLUMN IF EXISTS whatsapp_phone,
  DROP COLUMN IF EXISTS category_id,
  DROP COLUMN IF EXISTS reschedule_requested_at,
  DROP COLUMN IF EXISTS reschedule_note,
  DROP COLUMN IF EXISTS cancelled_by,
  DROP COLUMN IF EXISTS cancellation_reason;

ALTER TABLE public.patient_accompaniment_requests
  DROP COLUMN IF EXISTS category_id,
  DROP COLUMN IF EXISTS category_label,
  DROP COLUMN IF EXISTS whatsapp_phone,
  DROP COLUMN IF EXISTS is_bwiti_initiated,
  DROP COLUMN IF EXISTS knows_traditional_branch,
  DROP COLUMN IF EXISTS traditional_branch,
  DROP COLUMN IF EXISTS consulted_nima_before,
  DROP COLUMN IF EXISTS request_description,
  DROP COLUMN IF EXISTS privacy_consent_at,
  DROP COLUMN IF EXISTS reschedule_reason,
  DROP COLUMN IF EXISTS cancellation_reason,
  DROP COLUMN IF EXISTS cancelled_by,
  DROP COLUMN IF EXISTS cancelled_at;

DROP TABLE IF EXISTS public.consultation_categories;

COMMIT;
