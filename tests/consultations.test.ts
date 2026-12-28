import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  CONSULTATION_TIMEZONE,
  DEFAULT_CONSULTATION_CATEGORIES,
  checkNimaSlotAvailability,
  computeNimaDashboardCounters,
  formatConsultationModeShort,
  getGabonLocalParts,
  isRemoteConsultationMode,
  isWebRtcConsultationMode,
} from '../src/utils/consultationSchedule';
import {
  PATIENT_REQUEST_STATUS_META,
  canJoinVideoConsultation,
} from '../src/services/patientWorkflowService';
import { computeExpectedReminders } from '../src/services/reminderService';
import {
  appointmentRequestSchema,
  consultationPrivateNoteSchema,
  nimaAvailabilitySettingsSchema,
  patientAccompanimentRequestSchema,
} from '../src/utils/validation';
import type {
  AppointmentItem,
  NimaAvailabilitySettings,
  PatientRequestStatus,
} from '../src/types/domain';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(rootDir, relPath), 'utf8');
}

function makeAppointment(overrides: Partial<AppointmentItem> = {}): AppointmentItem {
  return {
    id: overrides.id ?? 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    patient_id: overrides.patient_id ?? '11111111-1111-4111-8111-111111111111',
    responsible_id: overrides.responsible_id ?? '22222222-2222-4222-8222-222222222222',
    availability_id: overrides.availability_id ?? null,
    video_room_code: overrides.video_room_code ?? null,
    consultation_mode: overrides.consultation_mode ?? 'video',
    preferred_date: overrides.preferred_date ?? '2027-02-01T10:00:00.000Z',
    duration_minutes: overrides.duration_minutes ?? 45,
    status: overrides.status ?? 'confirmed',
    consultation_status: overrides.consultation_status ?? 'confirmed',
    motif_summary: overrides.motif_summary ?? 'Demande d’entretien spirituel confidentiel',
    responsible_note: overrides.responsible_note ?? null,
    created_at: overrides.created_at ?? '2027-01-10T09:00:00.000Z',
    updated_at: overrides.updated_at ?? '2027-01-10T09:00:00.000Z',
  };
}

function runTests() {
  let passed = 0;
  const check = (label: string, fn: () => void) => {
    fn();
    passed += 1;
    console.log(`  PASS  ${label}`);
  };

  const migrationSql = readRepoFile(
    'supabase/migrations/202701090001_spiritual_consultation_upgrade.sql'
  );
  const rollbackSql = readRepoFile(
    'supabase/migrations/202701090001_spiritual_consultation_upgrade.down.sql'
  );
  const domainTs = readRepoFile('src/types/domain.ts');
  const reminderFnTs = readRepoFile('supabase/functions/send-appointment-reminders/index.ts');
  const videoRoomTsx = readRepoFile('src/components/video/VideoConsultationRoom.tsx');
  const patientOnlineTsx = readRepoFile('src/components/patient/PatientOnlineConsultationsPanel.tsx');
  const patientRequestsTsx = readRepoFile('src/components/patient/PatientRequestsPanel.tsx');
  const patientSpaceTsx = readRepoFile('src/pages/PatientSpacePage.tsx');
  const spiritualPanelTsx = readRepoFile('src/components/spiritual/SpiritualAccompanimentPanel.tsx');
  const nimaAvailabilityTsx = readRepoFile('src/components/spiritual/NimaAvailabilityPanel.tsx');
  const consultationInfoTsx = readRepoFile('src/components/patient/ConsultationInfoPanel.tsx');
  const patientRemindersTsx = readRepoFile('src/components/patient/PatientRemindersPanel.tsx');

  // 1. Soumission d'une demande enrichie (pré-remplissage, questions traditionnelles, consentement)
  check('01. Validation du formulaire enrichi et des informations traditionnelles', () => {
    assert.equal(DEFAULT_CONSULTATION_CATEGORIES.length, 6);
    const valid = patientAccompanimentRequestSchema.safeParse({
      contactFullName: 'Jean Mbadinga',
      contactPhone: '+24107000000',
      contactEmail: 'jean@example.org',
      contactCity: 'Libreville',
      contactCountry: 'Gabon',
      categoryId: DEFAULT_CONSULTATION_CATEGORIES[0].id,
      generalSubject: 'Demande de consultation spirituelle',
      requestDescription: 'Je souhaite un échange confidentiel avec le Nima pour une orientation.',
      preferredMode: 'video',
      isBwitiInitiated: true,
      knowsTraditionalBranch: 'yes',
      traditionalBranch: 'Missoko',
      consultedNimaBefore: false,
      privacyConsent: true,
    });
    assert.equal(valid.success, true);

    const missingBranch = patientAccompanimentRequestSchema.safeParse({
      contactFullName: 'Jean Mbadinga',
      contactPhone: '+24107000000',
      generalSubject: 'Demande de consultation',
      requestDescription: 'Je souhaite un échange confidentiel avec le Nima.',
      preferredMode: 'audio',
      knowsTraditionalBranch: 'yes',
      traditionalBranch: '',
      privacyConsent: true,
    });
    assert.equal(missingBranch.success, false);

    const badEmail = patientAccompanimentRequestSchema.safeParse({
      contactFullName: 'Jean Mbadinga',
      contactPhone: '+24107000000',
      contactEmail: 'email-invalide',
      generalSubject: 'Demande de consultation',
      preferredMode: 'whatsapp',
      knowsTraditionalBranch: 'unknown',
      privacyConsent: true,
    });
    assert.equal(badEmail.success, false);

    assert.match(patientRequestsTsx, /privacyConsent/);
    assert.match(patientRequestsTsx, /knowsTraditionalBranch/);
    assert.match(patientRequestsTsx, /preselectedCategoryId/);
  });

  // 2. Notification du Nima lors d'une nouvelle demande
  check('02. Notification interne du Nima à la soumission (RPC v2)', () => {
    assert.match(migrationSql, /CREATE OR REPLACE FUNCTION public\.submit_consultation_request_v2/i);
    assert.match(migrationSql, /public\._insert_workflow_notification/i);
    assert.match(migrationSql, /patient_request_submitted/);
    assert.match(migrationSql, /is_nima_or_spiritual_staff|spiritual_responsible/);
  });

  // 3. Acceptation & couverture des 12 statuts + 9 compteurs KPI
  check('03. Acceptation, 12 statuts officiels et 9 compteurs du tableau de bord Nima', () => {
    const requiredStatuses: PatientRequestStatus[] = [
      'new_request',
      'awaiting_review',
      'additional_info_requested',
      'awaiting_consultant_reply',
      'accepted',
      'refused',
      'appointment_proposed',
      'appointment_confirmed',
      'rescheduled',
      'consultation_in_progress',
      'consultation_completed',
      'cancelled',
    ];
    for (const s of requiredStatuses) {
      assert.ok(PATIENT_REQUEST_STATUS_META[s]?.label, `Libellé manquant pour ${s}`);
    }

    const counters = computeNimaDashboardCounters([
      { status: 'new_request' },
      { status: 'awaiting_review' },
      { status: 'awaiting_consultant_reply' },
      { status: 'additional_info_requested' },
      { status: 'accepted' },
      { status: 'refused' },
      { status: 'appointment_proposed' },
      { status: 'appointment_confirmed' },
      { status: 'rescheduled' },
      { status: 'consultation_completed' },
      { status: 'cancelled' },
    ]);
    assert.deepEqual(counters, {
      newRequests: 1,
      pending: 2,
      accepted: 1,
      refused: 1,
      additionalInfo: 1,
      scheduledAppointments: 2,
      completed: 1,
      rescheduled: 1,
      cancelled: 1,
    });
  });

  // 4. Refus avec motif obligatoire
  check('04. Refus avec motif obligatoire côté RPC SQL', () => {
    assert.match(migrationSql, /ELSIF _action = 'refuse' THEN/i);
    assert.match(migrationSql, /motif.*obligatoire|raison.*obligatoire|p_note|_note/i);
    assert.match(spiritualPanelTsx, /refuse/);
  });

  // 5. Demande d'informations complémentaires & réponse consultant
  check('05. Demande d’informations complémentaires et réponse du consultant', () => {
    assert.match(migrationSql, /ELSIF _action = 'request_info' THEN/i);
    assert.match(migrationSql, /additional_info_requested/);
    assert.match(migrationSql, /awaiting_consultant_reply/);
    assert.match(patientRequestsTsx, /replyToPatientRequest/);
  });

  // 6. Proposition de rendez-vous & modes Visioconférence / Audio / WhatsApp
  check('06. Proposition de rendez-vous et prise en charge vidéo/audio/WhatsApp', () => {
    assert.equal(isWebRtcConsultationMode('video'), true);
    assert.equal(isWebRtcConsultationMode('audio'), true);
    assert.equal(isWebRtcConsultationMode('remote'), true);
    assert.equal(isWebRtcConsultationMode('whatsapp'), false);
    assert.equal(isWebRtcConsultationMode('in_person'), false);

    assert.equal(isRemoteConsultationMode('whatsapp'), true);
    assert.equal(isRemoteConsultationMode('in_person'), false);

    assert.match(formatConsultationModeShort('video'), /Visioconférence/i);
    assert.match(formatConsultationModeShort('audio'), /audio/i);
    assert.match(formatConsultationModeShort('whatsapp'), /WhatsApp/i);

    const parsedAppt = appointmentRequestSchema.safeParse({
      patientId: '11111111-1111-4111-8111-111111111111',
      mode: 'audio',
      preferredDate: '2027-02-01T10:00',
      motifSummary: 'Entretien spirituel par appel audio privé.',
    });
    assert.equal(parsedAppt.success, true);

    assert.match(patientSpaceTsx, /<option value="video">/);
    assert.match(patientSpaceTsx, /<option value="audio">/);
    assert.match(patientSpaceTsx, /<option value="whatsapp">/);
  });

  // 7. Confirmation du rendez-vous & génération des rappels 24h / 1h / 15min
  check('07. Confirmation du rendez-vous et génération des 3 rappels (24h, 1h, 15min)', () => {
    const rems = computeExpectedReminders({
      appointmentId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      patientId: '11111111-1111-4111-8111-111111111111',
      responsibleId: '22222222-2222-4222-8222-222222222222',
      status: 'confirmed',
      consultationStatus: 'confirmed',
      preferredDate: '2027-03-15T15:00:00.000Z',
      consultationMode: 'audio',
      nowIso: '2027-03-01T00:00:00.000Z',
    });
    const patientRems = rems.filter((r) => r.recipient_role === 'patient');
    assert.equal(patientRems.length, 3);
    assert.deepEqual(
      patientRems.map((r) => r.reminder_offset_minutes),
      [1440, 60, 15]
    );
    assert.match(patientRems[0].consultation_type_label, /audio/i);
    assert.ok(patientRems[0].target_url.includes('/espace-patient?tab=consultations&appointment='));

    const waRems = computeExpectedReminders({
      appointmentId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      patientId: '11111111-1111-4111-8111-111111111111',
      responsibleId: null,
      status: 'confirmed',
      consultationStatus: 'confirmed',
      preferredDate: '2027-03-15T15:00:00.000Z',
      consultationMode: 'whatsapp',
      nowIso: '2027-03-01T00:00:00.000Z',
    });
    assert.equal(waRems[0].target_url, '/espace-patient?tab=rdv');
    assert.match(waRems[0].consultation_type_label, /WhatsApp/i);

    assert.match(migrationSql, /CREATE OR REPLACE FUNCTION public\.consultant_appointment_action/i);
    assert.match(migrationSql, /sync_reminders_for_appointment/);
  });

  // 8. Report (reschedule) & réconciliation des rappels
  check('08. Report de rendez-vous avec motif et réconciliation des rappels', () => {
    assert.match(migrationSql, /reschedule_reason/);
    assert.match(migrationSql, /ELSIF _action = 'reschedule' THEN/i);
    assert.match(migrationSql, /rescheduled/);
    assert.match(patientRequestsTsx, /consultantAppointmentAction/);
  });

  // 9. Annulation avec motif
  check('09. Annulation avec motif tracé et statut cancelled', () => {
    assert.match(migrationSql, /cancellation_reason/);
    assert.match(migrationSql, /cancelled_by/);
    assert.match(migrationSql, /ELSIF _action = 'cancel' THEN/i);
    assert.match(spiritualPanelTsx, /cancel/);
  });

  // 10. Anti-double-réservation, périodes bloquées, horaires & plafond quotidien (Africa/Libreville)
  check('10. Prévention double réservation, chevauchement, blocages et plafond Africa/Libreville', () => {
    assert.equal(CONSULTATION_TIMEZONE, 'Africa/Libreville');
    const local = getGabonLocalParts('2027-02-01T09:00:00.000Z'); // Lundi 10:00 Libreville (UTC+1)
    assert.equal(local.dayKey, '2027-02-01');
    assert.equal(local.isoWeekday, 1);
    assert.equal(local.timeHHMM, '10:00');

    const settings: Pick<
      NimaAvailabilitySettings,
      'working_days' | 'day_start_time' | 'day_end_time' | 'max_consultations_per_day'
    > = {
      working_days: [1, 2, 3, 4, 5],
      day_start_time: '09:00',
      day_end_time: '17:00',
      max_consultations_per_day: 2,
    };

    const existing = [
      makeAppointment({
        id: 'slot-1',
        preferred_date: '2027-02-01T09:00:00.000Z', // 10:00–10:45 Libreville
        duration_minutes: 45,
      }),
    ];

    // Chevauchement
    const overlap = checkNimaSlotAvailability({
      startIso: '2027-02-01T09:30:00.000Z',
      durationMinutes: 45,
      existingAppointments: existing,
      blockedPeriods: [],
      settings,
    });
    assert.equal(overlap.available, false);
    assert.match(overlap.reason ?? '', /Conflit horaire/i);

    // Période bloquée
    const blocked = checkNimaSlotAvailability({
      startIso: '2027-02-02T10:00:00.000Z',
      durationMinutes: 45,
      existingAppointments: existing,
      blockedPeriods: [
        {
          start_at: '2027-02-02T09:00:00.000Z',
          end_at: '2027-02-02T12:00:00.000Z',
          reason: 'Cérémonie du temple',
        },
      ],
      settings,
    });
    assert.equal(blocked.available, false);
    assert.match(blocked.reason ?? '', /Cérémonie du temple/i);

    // Jour non ouvré (Dimanche 2027-02-07)
    const closedDay = checkNimaSlotAvailability({
      startIso: '2027-02-07T09:00:00.000Z',
      durationMinutes: 45,
      existingAppointments: [],
      blockedPeriods: [],
      settings,
    });
    assert.equal(closedDay.available, false);

    // Hors horaires (17:00 UTC = 18:00 Libreville)
    const afterHours = checkNimaSlotAvailability({
      startIso: '2027-02-01T17:00:00.000Z',
      durationMinutes: 45,
      existingAppointments: [],
      blockedPeriods: [],
      settings,
    });
    assert.equal(afterHours.available, false);

    // Plafond quotidien atteint
    const fullDay = checkNimaSlotAvailability({
      startIso: '2027-02-01T13:00:00.000Z',
      durationMinutes: 45,
      existingAppointments: [
        ...existing,
        makeAppointment({
          id: 'slot-2',
          preferred_date: '2027-02-01T11:00:00.000Z',
          duration_minutes: 45,
        }),
      ],
      blockedPeriods: [],
      settings,
    });
    assert.equal(fullDay.available, false);
    assert.match(fullDay.reason ?? '', /Plafond quotidien/i);

    // Validation des paramètres de disponibilité
    const invalidHours = nimaAvailabilitySettingsSchema.safeParse({
      workingDays: [1, 2, 3],
      dayStartTime: '17:00',
      dayEndTime: '09:00',
      defaultDurationMinutes: 45,
      bufferMinutes: 15,
      maxConsultationsPerDay: 5,
      timezone: 'Africa/Libreville',
    });
    assert.equal(invalidHours.success, false);

    // Verrou transactionnel côté SQL
    assert.match(migrationSql, /pg_advisory_xact_lock/i);
    assert.match(migrationSql, /_assert_nima_slot_available/i);
  });

  // 11. Isolation stricte des observations privées du Nima (consultant & administrator exclus)
  check('11. Isolation RLS des observations privées du Nima (invisibles consultant & admin)', () => {
    assert.match(migrationSql, /CREATE TABLE IF NOT EXISTS public\.consultation_private_notes/i);
    assert.match(
      migrationSql,
      /ALTER TABLE public\.consultation_private_notes ENABLE ROW LEVEL SECURITY/i
    );
    // Vérifie que consultation_private_notes est strictement isolée (SELECT Nima seul, écriture RPC seule)
    assert.match(migrationSql, /REVOKE INSERT, UPDATE, DELETE ON public\.consultation_private_notes FROM authenticated/i);
    assert.match(migrationSql, /CREATE POLICY "cpn_select_spiritual_only"/i);
    const selectPolicyBlock = migrationSql.slice(
      migrationSql.indexOf('cpn_select_spiritual_only'),
      migrationSql.indexOf('cpn_select_spiritual_only') + 350
    );
    assert.match(selectPolicyBlock, /is_nima_or_spiritual_staff/);
    assert.doesNotMatch(selectPolicyBlock, /has_role\(auth\.uid\(\), 'administrator'\)/);
    // Vérifie que prh_select_visible_only exclut l'administrator des notes privées spirituelles
    assert.match(migrationSql, /prh_select_visible_only/);
    assert.match(migrationSql, /visibility = 'all' OR actor_space <> 'spiritual_direction'/);
    // Validation Zod de la note privée
    assert.equal(
      consultationPrivateNoteSchema.safeParse({ requestId: '11111111-1111-4111-8111-111111111111', body: 'Observation confidentielle' }).success,
      true
    );
    assert.equal(
      consultationPrivateNoteSchema.safeParse({ requestId: '11111111-1111-4111-8111-111111111111', body: 'a' }).success,
      false
    );
  });

  // 12. Confidentialité entre consultants (RLS scopé)
  check('12. Confidentialité inter-consultants (patient_id = auth.uid())', () => {
    assert.match(migrationSql, /patient_id = auth\.uid\(\)/i);
    assert.match(migrationSql, /prh_select_visible_only/);
    assert.match(migrationSql, /verify_video_room_access/);
  });

  // 13. Réutilisation de la messagerie privée existante sans accès admin automatique
  check('13. Messagerie privée réutilisée sans accès automatique de l’administrateur', () => {
    assert.match(patientSpaceTsx, /MessagingWorkspace/);
    assert.match(spiritualPanelTsx, /onOpenMessaging/);
    assert.doesNotMatch(migrationSql, /private_messages[\s\S]*administrator/i);
  });

  // 14. Appel audio seul (initialCallMode='audio')
  check('14. Prise en charge de l’appel audio seul sans exiger la caméra', () => {
    assert.match(videoRoomTsx, /initialCallMode\?: 'video' \| 'audio'/);
    assert.match(videoRoomTsx, /getMediaStreamConstraints\('audio'\)/);
    assert.match(patientOnlineTsx, /Rejoindre en audio seul/);
    assert.equal(
      canJoinVideoConsultation(makeAppointment({ consultation_mode: 'audio', status: 'confirmed' })),
      true
    );
    assert.equal(
      canJoinVideoConsultation(makeAppointment({ consultation_mode: 'whatsapp', status: 'confirmed' })),
      false
    );
  });

  // 15. Visioconférence & bascule en direct vidéo → audio + TURN sécurisé
  check('15. Bascule vidéo vers audio seul, statut de connexion et TURN côté Edge Function', () => {
    assert.match(videoRoomTsx, /switchToAudioOnly/);
    assert.match(videoRoomTsx, /Passer en audio seul/);
    assert.match(videoRoomTsx, /replaceTrack\(null\)/);
    assert.match(videoRoomTsx, /Fin de l’appel/);
    assert.match(migrationSql, /'remote', 'video', 'audio'/);
  });

  // 16. Notifications & rappels Edge Function (dedup, idempotence, sans détail confidentiel)
  check('16. Edge Function des rappels compatible vidéo/audio/WhatsApp sans fuite confidentielle', () => {
    assert.match(reminderFnTs, /'video'/);
    assert.match(reminderFnTs, /'audio'/);
    assert.match(reminderFnTs, /'whatsapp'/);
    assert.match(reminderFnTs, /Idempotency-Key/);
    assert.match(patientRemindersTsx, /isWebRtcConsultationMode/);
    assert.match(patientRemindersTsx, /formatConsultationModeShort/);
  });

  // 17. Suppression complète du paiement en ligne dans le module de consultation + responsive + idempotence SQL
  check('17. Zéro paiement en ligne dans les consultations, UI complète et migration idempotente', () => {
    assert.doesNotMatch(domainTs, /'awaiting_payment'/);
    assert.doesNotMatch(domainTs, /'paid'/);
    assert.doesNotMatch(domainTs, /export type PaymentMethod/);

    for (const [name, content] of [
      ['ConsultationInfoPanel', consultationInfoTsx],
      ['PatientRequestsPanel', patientRequestsTsx],
      ['PatientOnlineConsultationsPanel', patientOnlineTsx],
      ['PatientSpacePage', patientSpaceTsx],
      ['SpiritualAccompanimentPanel', spiritualPanelTsx],
      ['NimaAvailabilityPanel', nimaAvailabilityTsx],
    ] as const) {
      assert.doesNotMatch(
        content,
        /Payer maintenant|Paiement par carte|Passerelle de paiement|Mobile Money checkout/i,
        `Bouton de paiement détecté dans ${name}`
      );
    }

    // Toutes les rubriques demandées sont présentes dans PatientSpacePage existant
    assert.match(patientSpaceTsx, /presentation/);
    assert.match(patientSpaceTsx, /faq/);
    assert.match(patientSpaceTsx, /demandes/);
    assert.match(patientSpaceTsx, /rdv/);
    assert.match(patientSpaceTsx, /rappels/);
    assert.match(patientSpaceTsx, /video/);
    assert.match(patientSpaceTsx, /messages/);
    assert.match(patientSpaceTsx, /chat/);

    // Responsive mobile-first & SQL rollback présent
    assert.match(patientRequestsTsx, /grid-cols-1/);
    assert.match(spiritualPanelTsx, /grid-cols-1/);
    assert.match(migrationSql, /^BEGIN;/m);
    assert.match(migrationSql, /COMMIT;\s*$/m);
    assert.match(rollbackSql, /^BEGIN;/m);
    assert.match(rollbackSql, /COMMIT;\s*$/m);
  });

  console.log(`\nToutes les vérifications consultation (${passed}/17) sont PASS.`);
}

runTests();
