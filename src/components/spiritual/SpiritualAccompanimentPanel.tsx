import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  History,
  KeyRound,
  Plus,
  RefreshCw,
  Trash2,
  UserCheck,
  Video,
  XCircle,
} from 'lucide-react';
import { VideoConsultationRoom } from '../video/VideoConsultationRoom';
import {
  ONLINE_CONSULTATION_STATUS_META,
  PATIENT_REQUEST_STATUS_META,
  createAvailabilitySlot,
  deleteAvailabilitySlot,
  fetchManagedOnlineConsultations,
  fetchOpenAvailabilitySlots,
  fetchPatientRequestHistory,
  fetchPatientRequests,
  manageOnlineConsultation,
  spiritualDecidePatientRequest,
} from '../../services/patientWorkflowService';
import type {
  AdminMemberSummary,
  AppointmentAvailability,
  ManagedOnlineConsultation,
  PatientAccompanimentRequest,
  PatientRequestHistoryItem,
} from '../../types/domain';
import { formatGabonDateTime } from '../../utils/formatters';

interface SpiritualAccompanimentPanelProps {
  mode: 'accompaniment' | 'consultations';
  currentUserId: string;
  members: AdminMemberSummary[];
  initialAppointmentId?: string | null;
}

export const SpiritualAccompanimentPanel: React.FC<SpiritualAccompanimentPanelProps> = ({
  mode,
  currentUserId,
  members,
  initialAppointmentId = null,
}) => {
  const [requests, setRequests] = useState<PatientAccompanimentRequest[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [history, setHistory] = useState<PatientRequestHistoryItem[]>([]);
  const [consultations, setConsultations] = useState<ManagedOnlineConsultation[]>([]);
  const [slots, setSlots] = useState<AppointmentAvailability[]>([]);
  const [activeRoomAppointmentId, setActiveRoomAppointmentId] = useState<string | null>(
    initialAppointmentId
  );
  const [loading, setLoading] = useState(true);
  const [migrationPending, setMigrationPending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Actions direction spirituelle
  const [decisionMessage, setDecisionMessage] = useState('');
  const [proposedDate, setProposedDate] = useState('');
  const [proposedMode, setProposedMode] = useState<'remote' | 'in_person'>('remote');
  const [companionId, setCompanionId] = useState('');
  const [companionConsented, setCompanionConsented] = useState(false);

  // Nouveau créneau
  const [slotStart, setSlotStart] = useState('');
  const [slotEnd, setSlotEnd] = useState('');
  const [slotMode, setSlotMode] = useState<'remote' | 'in_person' | 'both'>('remote');
  const [rescheduleDates, setRescheduleDates] = useState<Record<string, string>>({});

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [reqRes, consRes, slotList] = await Promise.all([
        fetchPatientRequests(),
        fetchManagedOnlineConsultations(),
        fetchOpenAvailabilitySlots(),
      ]);
      setRequests(reqRes.items);
      setConsultations(consRes.items);
      setSlots(slotList);
      setMigrationPending(reqRes.migrationPending || consRes.migrationPending);
      if (reqRes.error) setFeedback({ type: 'error', text: reqRes.error });
      else if (consRes.error) setFeedback({ type: 'error', text: consRes.error });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!selectedId) {
      setHistory([]);
      return;
    }
    void fetchPatientRequestHistory(selectedId).then(setHistory);
  }, [selectedId]);

  const selected = requests.find((r) => r.id === selectedId) ?? null;

  const companionCandidates = members.filter(
    (m) =>
      m.roles.includes('spiritual_responsible') ||
      m.roles.includes('administrator')
  );

  const runDecision = async (
    action:
      | 'accept'
      | 'refuse'
      | 'request_info'
      | 'propose_appointment'
      | 'assign_companion'
      | 'start_accompaniment'
      | 'close'
  ) => {
    if (!selected) return;
    setFeedback(null);
    setBusy(true);
    try {
      await spiritualDecidePatientRequest({
        requestId: selected.id,
        action,
        message: decisionMessage || undefined,
        proposedDate: action === 'propose_appointment' ? proposedDate : undefined,
        consultationMode: proposedMode,
        companionId: action === 'assign_companion' ? companionId || null : null,
        companionConsented,
      });
      setDecisionMessage('');
      setProposedDate('');
      await loadData();
      const updatedHist = await fetchPatientRequestHistory(selected.id);
      setHistory(updatedHist);
      setFeedback({ type: 'success', text: 'Décision enregistrée et patient notifié.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Action impossible.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setBusy(true);
    try {
      await createAvailabilitySlot({
        startAt: slotStart,
        endAt: slotEnd,
        mode: slotMode,
      });
      setSlotStart('');
      setSlotEnd('');
      await loadData();
      setFeedback({ type: 'success', text: 'Créneau de disponibilité publié.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Création impossible.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleConsultationAction = async (
    appointmentId: string,
    action: 'confirm' | 'ready' | 'regenerate_code' | 'reschedule' | 'refuse' | 'cancel' | 'complete' | 'no_show'
  ) => {
    setFeedback(null);
    setBusy(true);
    try {
      await manageOnlineConsultation({
        appointmentId,
        action,
        newDate: action === 'reschedule' ? rescheduleDates[appointmentId] : undefined,
      });
      await loadData();
      setFeedback({ type: 'success', text: 'Consultation mise à jour et patient notifié.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Mise à jour impossible.',
      });
    } finally {
      setBusy(false);
    }
  };

  if (activeRoomAppointmentId) {
    return (
      <VideoConsultationRoom
        appointmentId={activeRoomAppointmentId}
        currentUserId={currentUserId}
        onExit={() => {
          setActiveRoomAppointmentId(null);
          void loadData();
        }}
      />
    );
  }

  return (
    <div className="space-y-5 text-xs">
      {migrationPending && (
        <div className="p-4 bg-[#EFECE4] dark:bg-[#161B16] border border-[#A68438]/55 rounded-xl flex items-start gap-3 text-[#5C4033] dark:text-[#C9C2B2]">
          <AlertTriangle className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
          <p>
            Ce module attend l’exécution manuelle de{' '}
            <span className="font-mono">
              202612290001_patient_workflow_and_video_consultations.sql
            </span>{' '}
            dans Supabase SQL Editor.
          </p>
        </div>
      )}

      {feedback && (
        <div
          className={`p-3 rounded-lg border ${
            feedback.type === 'error'
              ? 'bg-[#FFF5F5] dark:bg-[#231414] border-[#9B2C2C]/45 text-[#742A2A] dark:text-[#F5B7B1]'
              : 'bg-[#FFFFFF] dark:bg-[#161B16] border-[#1B4332]/40 text-[#1B4332] dark:text-[#86C8A5]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {mode === 'accompaniment' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                Accompagnement et suivi spirituel
              </h2>
              <p className="text-[#78655A] dark:text-[#C9C2B2]">
                Demandes transmises par l’administration. Les dossiers confidentiels et messages
                privés restent protégés sans autorisation explicite du patient.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Actualiser
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-5 space-y-2 max-h-[540px] overflow-y-auto pr-1">
              {loading ? (
                <p className="text-[#78655A]">Chargement…</p>
              ) : requests.length === 0 ? (
                <div className="p-5 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl text-[#78655A]">
                  Aucune demande en attente pour le moment.
                </div>
              ) : (
                requests.map((r) => {
                  const meta = PATIENT_REQUEST_STATUS_META[r.status];
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setSelectedId(r.id)}
                      className={`w-full text-left p-3.5 rounded-xl border transition-colors cursor-pointer ${
                        selectedId === r.id
                          ? 'border-[#1B4332] bg-[#1B4332]/5 dark:bg-[#1B4332]/15'
                          : 'border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] hover:border-[#A68438]/60'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono font-semibold">{r.reference_code}</span>
                        <span className={`px-2 py-0.5 rounded-full border text-[10px] font-medium ${meta.badgeClass}`}>
                          {meta.shortLabel}
                        </span>
                      </div>
                      <p className="font-medium mt-1">{r.contact_full_name}</p>
                      <p className="text-[11px] text-[#78655A] line-clamp-1 mt-0.5">{r.general_subject}</p>
                    </button>
                  );
                })
              )}
            </div>

            <div className="lg:col-span-7">
              {!selected ? (
                <div className="p-8 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl text-center text-[#78655A]">
                  Sélectionnez une demande pour examiner les informations et statuer.
                </div>
              ) : (
                <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-mono text-[11px] text-[#A68438]">{selected.reference_code}</p>
                      <h3 className="font-serif text-xl font-semibold">{selected.contact_full_name}</h3>
                    </div>
                    <span className={`px-2.5 py-0.5 rounded-full border text-[11px] font-medium ${PATIENT_REQUEST_STATUS_META[selected.status].badgeClass}`}>
                      {PATIENT_REQUEST_STATUS_META[selected.status].label}
                    </span>
                  </div>

                  <div className="p-3.5 bg-[#F8F6F0] dark:bg-[#111411] rounded-lg space-y-1">
                    <p><strong>Contact :</strong> {selected.contact_phone || '—'} · {selected.contact_email || '—'}</p>
                    <p><strong>Localisation :</strong> {[selected.contact_city, selected.contact_country].filter(Boolean).join(', ') || '—'}</p>
                    <p><strong>Objet :</strong> {selected.general_subject}</p>
                  </div>

                  {selected.patient_reply_message && (
                    <div className="p-3 bg-[#1B4332]/10 border border-[#1B4332]/30 rounded-lg">
                      <p className="font-semibold text-[#1B4332] dark:text-[#86C8A5]">
                        Réponse du patient
                      </p>
                      <p className="mt-1">{selected.patient_reply_message}</p>
                    </div>
                  )}

                  <textarea
                    rows={2}
                    value={decisionMessage}
                    onChange={(e) => setDecisionMessage(e.target.value)}
                    placeholder="Motif, précision souhaitée ou message respectueux transmis au demandeur…"
                    className="w-full px-3 py-2 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
                  />

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runDecision('accept')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#1B4332] text-[#F8F6F0] font-medium cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Accepter
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runDecision('request_info')}
                      className="px-3 py-1.5 rounded-md border border-[#D9822B]/55 text-[#9A4E00] dark:text-[#F6C177] font-medium cursor-pointer"
                    >
                      Demander des informations
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runDecision('refuse')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#9B2C2C]/45 text-[#8B2626] dark:text-[#F5B7B1] font-medium cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Refuser avec motif
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runDecision('start_accompaniment')}
                      className="px-3 py-1.5 rounded-md border border-[#1B4332]/50 font-medium cursor-pointer"
                    >
                      Accompagnement en cours
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runDecision('close')}
                      className="px-3 py-1.5 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] font-medium cursor-pointer"
                    >
                      Clôturer le dossier
                    </button>
                  </div>

                  {/* Proposer un rendez-vous */}
                  <div className="p-3.5 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-lg space-y-2.5">
                    <p className="font-semibold inline-flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-[#A68438]" />
                      Proposer un rendez-vous
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="datetime-local"
                        value={proposedDate}
                        onChange={(e) => setProposedDate(e.target.value)}
                        className="px-2.5 py-1.5 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
                      />
                      <select
                        value={proposedMode}
                        onChange={(e) => setProposedMode(e.target.value as 'remote' | 'in_person')}
                        className="px-2.5 py-1.5 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
                      >
                        <option value="remote">À distance (visioconférence)</option>
                        <option value="in_person">En présentiel à Ntoum</option>
                      </select>
                      <button
                        type="button"
                        disabled={busy || !proposedDate}
                        onClick={() => void runDecision('propose_appointment')}
                        className="px-3 py-1.5 rounded-md bg-[#A68438] text-[#111411] font-medium cursor-pointer disabled:opacity-50"
                      >
                        Proposer
                      </button>
                    </div>
                  </div>

                  {/* Désigner un accompagnant avec consentement */}
                  <div className="p-3.5 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-lg space-y-2.5">
                    <p className="font-semibold inline-flex items-center gap-1.5">
                      <UserCheck className="w-3.5 h-3.5 text-[#A68438]" />
                      Désigner un accompagnant (consentement requis)
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={companionId}
                        onChange={(e) => setCompanionId(e.target.value)}
                        className="px-2.5 py-1.5 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
                      >
                        <option value="">Choisir un accompagnant…</option>
                        {companionCandidates.map((m) => (
                          <option key={m.profile.id} value={m.profile.id}>
                            {m.profile.full_name || m.profile.email}
                          </option>
                        ))}
                      </select>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={companionConsented}
                          onChange={(e) => setCompanionConsented(e.target.checked)}
                          className="accent-[#1B4332]"
                        />
                        Consentement du patient confirmé
                      </label>
                      <button
                        type="button"
                        disabled={busy || !companionId}
                        onClick={() => void runDecision('assign_companion')}
                        className="px-3 py-1.5 rounded-md border border-[#1B4332]/50 font-medium cursor-pointer disabled:opacity-50"
                      >
                        Assigner
                      </button>
                    </div>
                  </div>

                  {/* Historique */}
                  <div className="space-y-2 pt-2 border-t border-[#EFECE4] dark:border-[#253B2F]">
                    <p className="font-semibold inline-flex items-center gap-1.5">
                      <History className="w-3.5 h-3.5 text-[#A68438]" />
                      Historique des décisions
                    </p>
                    <ol className="space-y-1.5 max-h-40 overflow-y-auto">
                      {history.map((h) => (
                        <li key={h.id} className="pl-3 border-l-2 border-[#A68438]/45">
                          <p className="text-[11px] text-[#78655A] tabular-nums">
                            {formatGabonDateTime(h.created_at)} · {h.action_type}
                          </p>
                          {h.public_message && <p>{h.public_message}</p>}
                        </li>
                      ))}
                    </ol>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* Mode Consultations en ligne */
        <div className="space-y-5">
          <form
            onSubmit={handleCreateSlot}
            className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 space-y-3"
          >
            <h2 className="text-xl font-serif font-semibold flex items-center gap-2">
              <Calendar className="w-5 h-5 text-[#A68438]" />
              Définir des créneaux de consultation
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
              <div>
                <label className="block font-medium mb-1">Début</label>
                <input
                  type="datetime-local"
                  required
                  value={slotStart}
                  onChange={(e) => setSlotStart(e.target.value)}
                  className="w-full px-3 py-2 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Fin</label>
                <input
                  type="datetime-local"
                  required
                  value={slotEnd}
                  onChange={(e) => setSlotEnd(e.target.value)}
                  className="w-full px-3 py-2 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
                />
              </div>
              <div>
                <label className="block font-medium mb-1">Mode</label>
                <select
                  value={slotMode}
                  onChange={(e) => setSlotMode(e.target.value as 'remote' | 'in_person' | 'both')}
                  className="w-full px-3 py-2 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
                >
                  <option value="remote">À distance (vidéo)</option>
                  <option value="both">Présentiel ou distance</option>
                  <option value="in_person">Présentiel uniquement</option>
                </select>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-md bg-[#1B4332] text-[#F8F6F0] font-medium cursor-pointer disabled:opacity-50"
              >
                <Plus className="w-4 h-4" />
                Publier
              </button>
            </div>

            {slots.length > 0 && (
              <div className="pt-2 flex flex-wrap gap-2">
                {slots.map((s) => (
                  <div
                    key={s.id}
                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#F8F6F0] dark:bg-[#111411] border border-[#DFDAD0] dark:border-[#2C3F33]"
                  >
                    <span className="tabular-nums">{formatGabonDateTime(s.start_at)}</span>
                    <button
                      type="button"
                      onClick={() => void deleteAvailabilitySlot(s.id).then(loadData)}
                      aria-label="Supprimer ce créneau"
                      className="text-[#8B2626] cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </form>

          <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xl font-serif font-semibold flex items-center gap-2">
                <Video className="w-5 h-5 text-[#1B4332] dark:text-[#A68438]" />
                Consultations en ligne ({consultations.length})
              </h3>
              <button
                type="button"
                onClick={() => void loadData()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Actualiser
              </button>
            </div>

            {consultations.length === 0 ? (
              <p className="text-[#78655A]">Aucune consultation en ligne programmée.</p>
            ) : (
              <div className="space-y-3">
                {consultations.map((c) => {
                  const meta = ONLINE_CONSULTATION_STATUS_META[c.consultation_status];
                  const canJoin =
                    c.consultation_status === 'confirmed' ||
                    c.consultation_status === 'awaiting_consultation' ||
                    c.consultation_status === 'in_progress';
                  return (
                    <div
                      key={c.id}
                      className="p-4 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                            {c.patient_name}{' '}
                            {c.linked_reference_code && (
                              <span className="font-mono text-[#A68438] text-[11px]">
                                ({c.linked_reference_code})
                              </span>
                            )}
                          </p>
                          <p className="text-[11px] text-[#78655A] tabular-nums">
                            {c.preferred_date ? formatGabonDateTime(c.preferred_date) : 'Date à définir'}
                            {c.video_room_code ? ` · Salle : ${c.video_room_code}` : ''}
                          </p>
                        </div>
                        <span className={`px-2.5 py-0.5 rounded-full border text-[11px] font-medium ${meta.badgeClass}`}>
                          {meta.label}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {canJoin && (
                          <button
                            type="button"
                            onClick={() => setActiveRoomAppointmentId(c.id)}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#1B4332] text-[#F8F6F0] font-medium cursor-pointer"
                          >
                            <Video className="w-3.5 h-3.5" />
                            Entrer dans la salle vidéo
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleConsultationAction(c.id, 'confirm')}
                          className="px-3 py-1.5 rounded-md border border-[#1B4332]/45 font-medium cursor-pointer"
                        >
                          Confirmer
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleConsultationAction(c.id, 'ready')}
                          className="px-3 py-1.5 rounded-md border border-[#A68438]/55 font-medium cursor-pointer"
                        >
                          Ouvrir la salle
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleConsultationAction(c.id, 'regenerate_code')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] cursor-pointer"
                        >
                          <KeyRound className="w-3 h-3" />
                          Nouveau code
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleConsultationAction(c.id, 'complete')}
                          className="px-3 py-1.5 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] cursor-pointer"
                        >
                          Terminée
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleConsultationAction(c.id, 'no_show')}
                          className="px-3 py-1.5 rounded-md border border-[#D9822B]/45 text-[#9A4E00] dark:text-[#F6C177] cursor-pointer"
                        >
                          Non honorée
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleConsultationAction(c.id, 'refuse')}
                          className="px-3 py-1.5 rounded-md border border-[#9B2C2C]/45 text-[#8B2626] dark:text-[#F5B7B1] cursor-pointer"
                        >
                          Refuser
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="datetime-local"
                          value={rescheduleDates[c.id] ?? ''}
                          onChange={(e) =>
                            setRescheduleDates((prev) => ({ ...prev, [c.id]: e.target.value }))
                          }
                          className="px-2.5 py-1 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
                        />
                        <button
                          type="button"
                          disabled={busy || !rescheduleDates[c.id]}
                          onClick={() => void handleConsultationAction(c.id, 'reschedule')}
                          className="px-3 py-1 rounded-md border border-[#A68438]/55 cursor-pointer disabled:opacity-50"
                        >
                          Proposer cet autre créneau
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
