-- ==============================================================================
-- MIGRATION 202612300001 : SYSTÈME INTELLIGENT DE RAPPELS AUTOMATIQUES
-- Projet : MUNE NDAHU MAHANG — Institution : C.I.T.R.A.B. (Ntoum, Gabon)
--
-- IMPORTANT : À EXÉCUTER MANUELLEMENT DANS SUPABASE → SQL EDITOR APRÈS SAUVEGARDE.
--             Prérequis : 202612280001 puis 202612290001.
--
-- PÉRIMÈTRE & GARANTIES (100 % ADDITIF, IDEMPOTENT, NON DESTRUCTIF) :
--   • Transaction atomique unique (BEGIN; ... COMMIT;).
--   • Ne supprime aucune table ni aucune donnée existante.
--   • Réutilise public.appointments, public.profiles et public.user_notifications.
--   • Crée UNIQUEMENT public.appointment_reminders (file d'attente + historique).
--   • 3 rappels automatiques par rendez-vous CONFIRMÉ :
--       - 24 heures avant (1440 min)
--       - 1 heure avant   (60 min)
--       - 15 minutes avant (15 min)
--   • Fuseau horaire officiel : Africa/Libreville (UTC+1).
--   • Annulation automatique sur annulation, refus, report ou clôture.
--   • Reprogrammation automatique si la date du rendez-vous est modifiée.
--   • Déduplication stricte via dedup_key UNIQUE + FOR UPDATE SKIP LOCKED.
--   • Aucune donnée confidentielle (motif, dossier, message) dans les rappels.
--   • RLS strict : chaque utilisateur lit uniquement ses propres rappels.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 0. VÉRIFICATION DES PRÉREQUIS
-- ------------------------------------------------------------------------------
DO $do$
BEGIN
  IF to_regclass('public.profiles') IS NULL THEN
    RAISE EXCEPTION 'Prérequis manquant : public.profiles absente.';
  END IF;
  IF to_regclass('public.appointments') IS NULL THEN
    RAISE EXCEPTION 'Prérequis manquant : public.appointments absente. Exécutez d''abord 202612280001 et 202612290001.';
  END IF;
  IF to_regprocedure('public.has_role(uuid,text)') IS NULL THEN
    RAISE EXCEPTION 'Prérequis manquant : public.has_role(uuid, text) absente.';
  END IF;

  IF to_regprocedure('public.touch_updated_at()') IS NULL THEN
    EXECUTE $fn$
      CREATE FUNCTION public.touch_updated_at()
      RETURNS trigger
      LANGUAGE plpgsql
      AS $body$
      BEGIN
        NEW.updated_at := now();
        RETURN NEW;
      END;
      $body$;
    $fn$;
  END IF;
END;
$do$;

-- ------------------------------------------------------------------------------
-- 1. TABLE : public.appointment_reminders
--    Stocke la planification, l'état d'envoi (interne + e-mail) et l'historique.
--    Aucune donnée confidentielle du patient n'y est enregistrée.
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.appointment_reminders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  appointment_id uuid NOT NULL REFERENCES public.appointments(id) ON DELETE CASCADE,
  recipient_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  recipient_role text NOT NULL
    CHECK (recipient_role IN ('patient', 'spiritual_responsible')),
  reminder_offset_minutes integer NOT NULL
    CHECK (reminder_offset_minutes IN (1440, 60, 15)),
  appointment_scheduled_for timestamptz NOT NULL,
  scheduled_for timestamptz NOT NULL,
  consultation_mode text NOT NULL
    CHECK (consultation_mode IN ('in_person', 'remote')),
  consultation_type_label text NOT NULL
    CHECK (length(trim(consultation_type_label)) > 0 AND length(consultation_type_label) <= 120),
  target_url text
    CHECK (target_url IS NULL OR (target_url LIKE '/%' AND target_url NOT LIKE '//%')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'sent', 'skipped', 'cancelled', 'failed')),
  channel_in_app_sent_at timestamptz,
  channel_email_status text NOT NULL DEFAULT 'pending'
    CHECK (channel_email_status IN ('pending', 'sent', 'skipped', 'failed')),
  channel_email_sent_at timestamptz,
  notification_id uuid,
  dedup_key text NOT NULL UNIQUE,
  attempts integer NOT NULL DEFAULT 0,
  last_error text
    CHECK (last_error IS NULL OR length(last_error) <= 500),
  sent_at timestamptz,
  cancelled_at timestamptz,
  cancel_reason text
    CHECK (cancel_reason IS NULL OR length(cancel_reason) <= 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_appointment_reminders_due
  ON public.appointment_reminders (status, scheduled_for)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS idx_appointment_reminders_email_pending
  ON public.appointment_reminders (status, channel_email_status, sent_at)
  WHERE status = 'sent' AND channel_email_status = 'pending';

CREATE INDEX IF NOT EXISTS idx_appointment_reminders_recipient_created
  ON public.appointment_reminders (recipient_user_id, scheduled_for DESC);

CREATE INDEX IF NOT EXISTS idx_appointment_reminders_appointment
  ON public.appointment_reminders (appointment_id, status);

DROP TRIGGER IF EXISTS trg_appointment_reminders_touch_updated_at ON public.appointment_reminders;
CREATE TRIGGER trg_appointment_reminders_touch_updated_at
  BEFORE UPDATE ON public.appointment_reminders
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

ALTER TABLE public.appointment_reminders ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.appointment_reminders FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.appointment_reminders FROM authenticated;
GRANT SELECT ON public.appointment_reminders TO authenticated;

DROP POLICY IF EXISTS "appointment_reminders_select_own" ON public.appointment_reminders;
CREATE POLICY "appointment_reminders_select_own"
  ON public.appointment_reminders FOR SELECT TO authenticated
  USING (recipient_user_id = auth.uid());

-- ------------------------------------------------------------------------------
-- 2. ÉLARGISSEMENT SÛR DE public.user_notifications (SI PRÉSENTE)
-- ------------------------------------------------------------------------------
DO $do$
DECLARE
  v_con record;
BEGIN
  IF to_regclass('public.user_notifications') IS NULL THEN
    RAISE NOTICE '[IGNORÉ] public.user_notifications absente — alertes internes ignorées jusqu''à sa création.';
    RETURN;
  END IF;

  FOR v_con IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.user_notifications'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ~* '\mnotification_type\M'
  LOOP
    EXECUTE format('ALTER TABLE public.user_notifications DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;

  ALTER TABLE public.user_notifications
    ADD CONSTRAINT user_notifications_notification_type_check CHECK (
      notification_type IN (
        'comment_created',
        'comment_reply',
        'review_submitted',
        'review_approved',
        'review_rejected',
        'patient_request_submitted',
        'patient_request_forwarded',
        'patient_request_updated',
        'patient_info_requested',
        'patient_reply_submitted',
        'appointment_proposed',
        'appointment_confirmed',
        'appointment_declined',
        'appointment_reminder',
        'consultation_scheduled',
        'consultation_updated',
        'system'
      )
    ) NOT VALID;

  IF NOT EXISTS (
    SELECT 1 FROM public.user_notifications
    WHERE notification_type NOT IN (
      'comment_created','comment_reply','review_submitted','review_approved','review_rejected',
      'patient_request_submitted','patient_request_forwarded','patient_request_updated',
      'patient_info_requested','patient_reply_submitted','appointment_proposed',
      'appointment_confirmed','appointment_declined','appointment_reminder',
      'consultation_scheduled','consultation_updated','system'
    )
  ) THEN
    ALTER TABLE public.user_notifications VALIDATE CONSTRAINT user_notifications_notification_type_check;
  END IF;
END;
$do$;

-- ------------------------------------------------------------------------------
-- 3. SYNCHRONISATION INTELLIGENTE D'UN RENDEZ-VOUS VERS SES 3 RAPPELS
--    Règles :
--      • Uniquement si status = 'confirmed' ET consultation_status non terminal.
--      • Si date modifiée → annule les anciens rappels pending ('rescheduled')
--        et recrée les nouveaux rappels (24h, 1h, 15min).
--      • Si annulé / terminé / non honoré / refusé / reporté → annule tous les
--        rappels pending.
--      • Déduplication stricte par dedup_key UNIQUE.
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.sync_reminders_for_appointment(_appointment_id uuid)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $body$
DECLARE
  v_appt public.appointments;
  v_effective_status text;
  v_is_confirmed boolean;
  v_offsets integer[] := ARRAY[1440, 60, 15];
  v_offset integer;
  v_sched_for timestamptz;
  v_epoch text;
  v_type_label text;
  v_patient_url text;
  v_dir_url text;
  v_dedup text;
  v_inserted integer := 0;
  v_rc integer;
  v_mode text;
BEGIN
  SELECT * INTO v_appt
  FROM public.appointments
  WHERE id = _appointment_id;

  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  v_effective_status := COALESCE(v_appt.consultation_status, v_appt.status);
  v_is_confirmed := (
    v_appt.status = 'confirmed'
    AND v_effective_status NOT IN ('completed', 'cancelled', 'no_show', 'refused', 'postponed')
    AND v_appt.preferred_date IS NOT NULL
  );

  -- Si le rendez-vous n'est plus confirmé ou n'est plus dans le futur : annuler les rappels en attente
  IF NOT v_is_confirmed OR v_appt.preferred_date <= now() THEN
    UPDATE public.appointment_reminders
    SET status = 'cancelled',
        channel_email_status = CASE WHEN channel_email_status = 'pending' THEN 'skipped' ELSE channel_email_status END,
        cancelled_at = COALESCE(cancelled_at, now()),
        cancel_reason = CASE
          WHEN v_effective_status IN ('completed', 'no_show', 'cancelled', 'refused', 'postponed') THEN v_effective_status
          WHEN v_appt.preferred_date IS NULL THEN 'date_removed'
          WHEN v_appt.preferred_date <= now() THEN 'past_appointment'
          ELSE 'status_' || v_appt.status
        END
    WHERE appointment_id = v_appt.id
      AND status = 'pending';
    RETURN 0;
  END IF;

  -- Si la date a changé (report / reprogrammation) : annuler les anciens rappels pending
  UPDATE public.appointment_reminders
  SET status = 'cancelled',
      channel_email_status = CASE WHEN channel_email_status = 'pending' THEN 'skipped' ELSE channel_email_status END,
      cancelled_at = now(),
      cancel_reason = 'rescheduled'
  WHERE appointment_id = v_appt.id
    AND status = 'pending'
    AND (
      appointment_scheduled_for <> v_appt.preferred_date
      OR consultation_mode <> v_appt.consultation_mode
    );

  v_mode := CASE WHEN v_appt.consultation_mode = 'remote' THEN 'remote' ELSE 'in_person' END;
  v_type_label := CASE
    WHEN v_mode = 'remote' THEN 'Consultation spirituelle à distance'
    ELSE 'Consultation spirituelle en présentiel'
  END;
  v_patient_url := CASE
    WHEN v_mode = 'remote' THEN '/espace-patient?tab=consultations&appointment=' || v_appt.id::text
    ELSE '/espace-patient?tab=rdv'
  END;
  v_dir_url := CASE
    WHEN v_mode = 'remote' THEN '/espace-direction-spirituelle?tab=consultations&appointment=' || v_appt.id::text
    ELSE '/espace-direction-spirituelle?tab=agenda'
  END;
  v_epoch := extract(epoch FROM v_appt.preferred_date)::bigint::text;

  FOREACH v_offset IN ARRAY v_offsets LOOP
    v_sched_for := v_appt.preferred_date - make_interval(mins => v_offset);

    -- Ne planifier que les rappels encore à venir (marge de 2 minutes)
    IF v_sched_for > (now() - interval '2 minutes') THEN
      -- 1) Rappel pour le patient
      v_dedup := 'appt:' || v_appt.id::text || ':role:patient:off:' || v_offset::text || ':at:' || v_epoch;
      INSERT INTO public.appointment_reminders (
        appointment_id, recipient_user_id, recipient_role,
        reminder_offset_minutes, appointment_scheduled_for, scheduled_for,
        consultation_mode, consultation_type_label, target_url, dedup_key
      ) VALUES (
        v_appt.id, v_appt.patient_id, 'patient',
        v_offset, v_appt.preferred_date, v_sched_for,
        v_mode, v_type_label, v_patient_url, v_dedup
      )
      ON CONFLICT (dedup_key) DO NOTHING;
      GET DIAGNOSTICS v_rc = ROW_COUNT;
      v_inserted := v_inserted + v_rc;

      -- 2) Rappel pour la direction spirituelle (si responsable assigné)
      IF v_appt.responsible_id IS NOT NULL THEN
        v_dedup := 'appt:' || v_appt.id::text || ':role:spiritual_responsible:off:' || v_offset::text || ':at:' || v_epoch;
        INSERT INTO public.appointment_reminders (
          appointment_id, recipient_user_id, recipient_role,
          reminder_offset_minutes, appointment_scheduled_for, scheduled_for,
          consultation_mode, consultation_type_label, target_url, dedup_key
        ) VALUES (
          v_appt.id, v_appt.responsible_id, 'spiritual_responsible',
          v_offset, v_appt.preferred_date, v_sched_for,
          v_mode, v_type_label, v_dir_url, v_dedup
        )
        ON CONFLICT (dedup_key) DO NOTHING;
        GET DIAGNOSTICS v_rc = ROW_COUNT;
        v_inserted := v_inserted + v_rc;
      END IF;
    END IF;
  END LOOP;

  RETURN v_inserted;
END;
$body$;

REVOKE ALL ON FUNCTION public.sync_reminders_for_appointment(uuid) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------------------
-- 4. TRIGGER AUTOMATIQUE SUR public.appointments
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_appointments_sync_reminders()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $body$
BEGIN
  PERFORM public.sync_reminders_for_appointment(NEW.id);
  RETURN NEW;
END;
$body$;

DROP TRIGGER IF EXISTS trg_appointments_sync_reminders ON public.appointments;
CREATE TRIGGER trg_appointments_sync_reminders
  AFTER INSERT OR UPDATE OF status, consultation_status, preferred_date, responsible_id, consultation_mode
  ON public.appointments
  FOR EACH ROW EXECUTE FUNCTION public.trg_appointments_sync_reminders();

-- Initialisation idempotente pour les rendez-vous déjà confirmés et à venir
DO $do$
DECLARE
  v_id uuid;
BEGIN
  FOR v_id IN
    SELECT id FROM public.appointments
    WHERE status = 'confirmed'
      AND preferred_date IS NOT NULL
      AND preferred_date > now()
  LOOP
    PERFORM public.sync_reminders_for_appointment(v_id);
  END LOOP;
END;
$do$;

-- ------------------------------------------------------------------------------
-- 5. RPC SERVEUR : ENVOI ATOMIQUE DES RAPPELS DUS (INTERNES, AFRICA/LIBREVILLE)
--    Appelée par pg_cron et/ou par l'Edge Function send-appointment-reminders.
--    Utilise FOR UPDATE SKIP LOCKED pour empêcher tout envoi en double.
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dispatch_due_appointment_reminders(_max_batch integer DEFAULT 50)
RETURNS TABLE (
  reminder_id uuid,
  appointment_id uuid,
  recipient_user_id uuid,
  recipient_role text,
  reminder_offset_minutes integer,
  appointment_scheduled_for timestamptz,
  consultation_mode text,
  consultation_type_label text,
  target_url text,
  date_gabon text,
  time_gabon text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $body$
DECLARE
  v_limit integer := LEAST(GREATEST(COALESCE(_max_batch, 50), 1), 200);
  v_rem record;
  v_appt public.appointments;
  v_eff_status text;
  v_date_fr text;
  v_time_fr text;
  v_offset_label text;
  v_mode_label text;
  v_title text;
  v_body text;
  v_notif_id uuid;
BEGIN
  FOR v_rem IN
    SELECT r.*
    FROM public.appointment_reminders r
    WHERE r.status = 'pending'
      AND r.scheduled_for <= now()
    ORDER BY r.scheduled_for ASC
    LIMIT v_limit
    FOR UPDATE SKIP LOCKED
  LOOP
    SELECT * INTO v_appt FROM public.appointments WHERE id = v_rem.appointment_id;
    v_eff_status := COALESCE(v_appt.consultation_status, v_appt.status);

    -- Double garde-fou avant envoi réel
    IF NOT FOUND
       OR v_appt.status <> 'confirmed'
       OR v_eff_status IN ('completed', 'cancelled', 'no_show', 'refused', 'postponed')
       OR v_appt.preferred_date IS NULL
       OR v_appt.preferred_date <> v_rem.appointment_scheduled_for
       OR v_appt.preferred_date <= now()
    THEN
      UPDATE public.appointment_reminders
      SET status = 'cancelled',
          channel_email_status = 'skipped',
          cancelled_at = now(),
          cancel_reason = CASE
            WHEN NOT FOUND THEN 'appointment_deleted'
            WHEN v_appt.preferred_date IS DISTINCT FROM v_rem.appointment_scheduled_for THEN 'rescheduled'
            WHEN v_appt.preferred_date <= now() THEN 'past_appointment'
            ELSE COALESCE(v_eff_status, 'not_confirmed')
          END
      WHERE id = v_rem.id;
      CONTINUE;
    END IF;

    -- Formatage strict en heure de Libreville (Africa/Libreville, UTC+1)
    v_date_fr := to_char(v_rem.appointment_scheduled_for AT TIME ZONE 'Africa/Libreville', 'DD/MM/YYYY');
    v_time_fr := to_char(v_rem.appointment_scheduled_for AT TIME ZONE 'Africa/Libreville', 'HH24:MI');

    v_offset_label := CASE v_rem.reminder_offset_minutes
      WHEN 1440 THEN 'dans 24 heures'
      WHEN 60 THEN 'dans 1 heure'
      ELSE 'dans 15 minutes'
    END;

    v_mode_label := CASE
      WHEN v_rem.consultation_mode = 'remote' THEN 'Visioconférence (à distance)'
      ELSE 'Présentiel (Ntoum)'
    END;

    v_title := 'Rappel de rendez-vous — ' || v_offset_label;

    -- Corps STRICTEMENT NON CONFIDENTIEL (date, heure, type, mode uniquement)
    v_body := v_rem.consultation_type_label
      || ' prévu le ' || v_date_fr || ' à ' || v_time_fr || ' (heure de Libreville). '
      || 'Mode : ' || v_mode_label || '.';

    v_notif_id := NULL;
    IF to_regclass('public.user_notifications') IS NOT NULL THEN
      INSERT INTO public.user_notifications (
        recipient_user_id,
        recipient_role,
        notification_type,
        title,
        body,
        target_url,
        related_entity_type,
        related_entity_id
      ) VALUES (
        v_rem.recipient_user_id,
        NULL,
        'appointment_reminder',
        left(v_title, 160),
        left(v_body, 800),
        v_rem.target_url,
        'appointment',
        v_rem.appointment_id
      )
      RETURNING id INTO v_notif_id;
    END IF;

    UPDATE public.appointment_reminders
    SET status = 'sent',
        sent_at = now(),
        channel_in_app_sent_at = CASE WHEN v_notif_id IS NOT NULL THEN now() ELSE NULL END,
        notification_id = v_notif_id,
        attempts = attempts + 1
    WHERE id = v_rem.id;

    reminder_id := v_rem.id;
    appointment_id := v_rem.appointment_id;
    recipient_user_id := v_rem.recipient_user_id;
    recipient_role := v_rem.recipient_role;
    reminder_offset_minutes := v_rem.reminder_offset_minutes;
    appointment_scheduled_for := v_rem.appointment_scheduled_for;
    consultation_mode := v_rem.consultation_mode;
    consultation_type_label := v_rem.consultation_type_label;
    target_url := v_rem.target_url;
    date_gabon := v_date_fr;
    time_gabon := v_time_fr;
    RETURN NEXT;
  END LOOP;
END;
$body$;

REVOKE ALL ON FUNCTION public.dispatch_due_appointment_reminders(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dispatch_due_appointment_reminders(integer) TO service_role;

-- ------------------------------------------------------------------------------
-- 6. RPC : LECTURE DE MES RAPPELS (PATIENT OU DIRECTION, STRICTEMENT PROPRES)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.list_my_appointment_reminders()
RETURNS SETOF public.appointment_reminders
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $body$
  SELECT *
  FROM public.appointment_reminders
  WHERE recipient_user_id = auth.uid()
  ORDER BY
    CASE WHEN status = 'pending' THEN 0 ELSE 1 END,
    CASE WHEN status = 'pending' THEN scheduled_for END ASC,
    scheduled_for DESC
  LIMIT 120;
$body$;

REVOKE ALL ON FUNCTION public.list_my_appointment_reminders() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.list_my_appointment_reminders() TO authenticated;

-- ------------------------------------------------------------------------------
-- 7. RPC : AGENDA QUOTIDIEN & À VENIR (DIRECTION SPIRITUELLE UNIQUEMENT)
--    N'expose AUCUN motif confidentiel, dossier patient ni message privé.
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_spiritual_agenda(
  _from_date timestamptz DEFAULT now() - interval '1 day',
  _to_date timestamptz DEFAULT now() + interval '30 days'
)
RETURNS TABLE (
  appointment_id uuid,
  preferred_date timestamptz,
  consultation_mode text,
  status text,
  consultation_status text,
  patient_display_name text,
  linked_reference_code text,
  video_room_code text,
  reminders_pending_count bigint,
  reminders_sent_count bigint,
  reminders_cancelled_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $body$
DECLARE
  v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentification requise.';
  END IF;
  IF NOT (
    public.has_role(v_uid, 'spiritual_responsible')
    OR public.has_role(v_uid, 'responsible')
    OR public.has_role(v_uid, 'administrator')
  ) THEN
    RAISE EXCEPTION 'Accès réservé à la direction spirituelle.';
  END IF;

  RETURN QUERY
  SELECT
    a.id AS appointment_id,
    a.preferred_date,
    a.consultation_mode,
    a.status,
    COALESCE(a.consultation_status, a.status) AS consultation_status,
    COALESCE(p.full_name, 'Demandeur') AS patient_display_name,
    CASE
      WHEN to_regclass('public.patient_accompaniment_requests') IS NOT NULL THEN r.reference_code
      ELSE NULL
    END AS linked_reference_code,
    a.video_room_code,
    (SELECT count(*) FROM public.appointment_reminders ar WHERE ar.appointment_id = a.id AND ar.status = 'pending') AS reminders_pending_count,
    (SELECT count(*) FROM public.appointment_reminders ar WHERE ar.appointment_id = a.id AND ar.status = 'sent') AS reminders_sent_count,
    (SELECT count(*) FROM public.appointment_reminders ar WHERE ar.appointment_id = a.id AND ar.status = 'cancelled') AS reminders_cancelled_count
  FROM public.appointments a
  LEFT JOIN public.profiles p ON p.id = a.patient_id
  LEFT JOIN public.patient_accompaniment_requests r ON r.id = a.linked_request_id
  WHERE a.preferred_date IS NOT NULL
    AND a.preferred_date >= _from_date
    AND a.preferred_date <= _to_date
    AND (
      a.responsible_id = v_uid
      OR a.responsible_id IS NULL
      OR public.has_role(v_uid, 'spiritual_responsible')
      OR public.has_role(v_uid, 'responsible')
    )
  ORDER BY a.preferred_date ASC
  LIMIT 150;
END;
$body$;

REVOKE ALL ON FUNCTION public.get_spiritual_agenda(timestamptz, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_spiritual_agenda(timestamptz, timestamptz) TO authenticated;

-- ------------------------------------------------------------------------------
-- 8. PLANIFICATION SUPABASE CRON (SI L'EXTENSION pg_cron EST ACTIVÉE)
--    Ne fait jamais échouer la migration si pg_cron n'est pas encore activé.
-- ------------------------------------------------------------------------------
DO $do$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    -- Supprimer une ancienne tâche du même nom avant recréation (idempotent)
    PERFORM cron.unschedule(jobid)
    FROM cron.job
    WHERE jobname = 'citrag_dispatch_appointment_reminders';

    PERFORM cron.schedule(
      'citrag_dispatch_appointment_reminders',
      '* * * * *',
      $cron$SELECT public.dispatch_due_appointment_reminders(50);$cron$
    );
    RAISE NOTICE '[OK] Tâche Supabase Cron citrag_dispatch_appointment_reminders planifiée (chaque minute).';
  ELSE
    RAISE NOTICE '[INFO] Extension pg_cron non active — activez Database → Extensions → pg_cron puis exécutez cron.schedule(...) ou déclenchez l''Edge Function send-appointment-reminders.';
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE '[INFO] Planification pg_cron ignorée : %', SQLERRM;
END;
$do$;

COMMIT;
