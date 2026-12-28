import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  History,
  KeyRound,
  Lock,
  MessageCircle,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UserCheck,
  Video,
  XCircle,
} from 'lucide-react';
import { VideoConsultationRoom } from '../video/VideoConsultationRoom';
import { NimaAvailabilityPanel } from './NimaAvailabilityPanel';
import {
  ONLINE_CONSULTATION_STATUS_META,
  PATIENT_REQUEST_STATUS_META,
  PATIENT_REQUEST_STATUS_ORDER,
  addConsultationPrivateNote,
  createAvailabilitySlot,
  deleteAvailabilitySlot,
  fetchConsultationPrivateNotes,
  fetchManagedOnlineConsultations,
  fetchNimaAvailabilitySettings,
  fetchNimaBlockedPeriods,
  fetchOpenAvailabilitySlots,
  fetchPatientRequestHistory,
  fetchPatientRequests,
  manageOnlineConsultation,
  spiritualDecidePatientRequest,
} from '../../services/patientWorkflowService';
import {
  checkNimaSlotAvailability,
  computeNimaDashboardCounters,
  formatConsultationModeShort,
  isWebRtcConsultationMode,
} from '../../utils/consultationSchedule';
import type {
  AdminMemberSummary,
  AppointmentAvailability,
  ConsultationPrivateNote,
  ManagedOnlineConsultation,
  NimaAvailabilitySettings,
  NimaBlockedPeriod,
  PatientAccompanimentRequest,
  PatientRequestHistoryItem,
  PatientRequestStatus,
} from '../../types/domain';
import { formatGabonDateTime } from '../../utils/formatters';

interface SpiritualAccompanimentPanelProps {
  mode: 'accompaniment' | 'consultations';
  currentUserId: string;
  members: AdminMemberSummary[];
  initialAppointmentId?: string | null;
  onOpenMessaging?: () => void;
}

export const SpiritualAccompanimentPanel: React.FC<SpiritualAccompanimentPanelProps> = ({
  mode,
  currentUserId,
  members,
  initialAppointmentId = null,
  onOpenMessaging,
}) => {
  const [requests, setRequests] = useState<PatientAccompanimentRequest[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [history, setHistory] = useState<PatientRequestHistoryItem[]>([]);
  const [privateNotes, setPrivateNotes] = useState<ConsultationPrivateNote[]>([]);
  const [privateNoteDraft, setPrivateNoteDraft] = useState('');
  const [notesMigrationPending, setNotesMigrationPending] = useState(false);

  const [consultations, setConsultations] = useState<ManagedOnlineConsultation[]>([]);
  const [slots, setSlots] = useState<AppointmentAvailability[]>([]);
  const [blockedPeriods, setBlockedPeriods] = useState<NimaBlockedPeriod[]>([]);
  const [availSettings, setAvailSettings] = useState<NimaAvailabilitySettings | null>(null);

  const [activeRoom, setActiveRoom] = useState<{ appointmentId: string; initialMode: 'video' | 'audio' } | null>(
    initialAppointmentId ? { appointmentId: initialAppointmentId, initialMode: 'video' } : null
  );
  const [loading, setLoading] = useState(true);
  const [migrationPending, setMigrationPending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Filtres
  const [statusFilter, setStatusFilter] = useState<'all' | PatientRequestStatus>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // Actions Nima
  const [decisionMessage, setDecisionMessage] = useState('');
  const [proposedDate, setProposedDate] = useState('');
  const [proposedMode, setProposedMode] = useState<'video' | 'audio' | 'whatsapp' | 'in_person'>('video');
  const [companionId, setCompanionId] = useState('');
  const [companionConsented, setCompanionConsented] = useState(false);

  // Nouveau créneau ponctuel
  const [slotStart, setSlotStart] = useState('');
  const [slotEnd, setSlotEnd] = useState('');
  const [slotMode, setSlotMode] = useState<'remote' | 'in_person' | 'both'>('remote');
  const [rescheduleDates, setRescheduleDates] = useState<Record<string, string>>({});

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [reqRes, consRes, slotList, blockRes, setRes] = await Promise.all([
        fetchPatientRequests(),
        fetchManagedOnlineConsultations(),
        fetchOpenAvailabilitySlots(),
        fetchNimaBlockedPeriods(),
        fetchNimaAvailabilitySettings(currentUserId),
      ]);
      setRequests(reqRes.items);
      setConsultations(consRes.items);
      setSlots(slotList);
      setBlockedPeriods(blockRes.items);
      setAvailSettings(setRes.settings);
      setMigrationPending(reqRes.migrationPending || consRes.migrationPending);
      if (reqRes.error) setFeedback({ type: 'error', text: reqRes.error });
      else if (consRes.error) setFeedback({ type: 'error', text: consRes.error });
    } finally {
      setLoading(false);
    }
  }, [currentUserId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!selectedId) {
      setHistory([]);
      setPrivateNotes([]);
      return;
    }
    void Promise.all([
      fetchPatientRequestHistory(selectedId),
      fetchConsultationPrivateNotes(selectedId),
    ]).then(([hist, notes]) => {
      setHistory(hist);
      setPrivateNotes(notes.items);
      setNotesMigrationPending(notes.migrationPending);
    });
  }, [selectedId]);

  const counters = useMemo(() => computeNimaDashboardCounters(requests), [requests]);

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return requests.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.reference_code.toLowerCase().includes(q) ||
        r.contact_full_name.toLowerCase().includes(q) ||
        (r.general_subject ?? '').toLowerCase().includes(q) ||
        (r.category_label ?? '').toLowerCase().includes(q)
      );
    });
  }, [requests, statusFilter, searchQuery]);

  const selected = requests.find((r) => r.id === selectedId) ?? null;

  const companionCandidates = members.filter(
    (m) => m.roles.includes('spiritual_responsible') || m.roles.includes('administrator')
  );

  const runDecision = async (
    action:
      | 'mark_review'
      | 'accept'
      | 'refuse'
      | 'request_info'
      | 'propose_appointment'
      | 'reschedule'
      | 'cancel'
      | 'assign_companion'
      | 'start_accompaniment'
      | 'complete'
      | 'close'
  ) => {
    if (!selected) return;
    setFeedback(null);

    if ((action === 'propose_appointment' || action === 'reschedule') && proposedDate) {
      const check = checkNimaSlotAvailability({
        startIso: new Date(proposedDate).toISOString(),
        durationMinutes: availSettings?.default_duration_minutes ?? 45,
        existingAppointments: consultations,
        blockedPeriods,
        settings: availSettings,
        excludeAppointmentId: action === 'reschedule' ? selected.linked_appointment_id : null,
      });
      if (!check.available) {
        setFeedback({ type: 'error', text: check.reason || 'Ce créneau n’est pas disponible.' });
        return;
      }
    }

    setBusy(true);
    try {
      await spiritualDecidePatientRequest({
        requestId: selected.id,
        action,
        message: decisionMessage || undefined,
        proposedDate:
          action === 'propose_appointment' || action === 'reschedule' ? proposedDate : undefined,
        consultationMode: proposedMode,
        companionId: action === 'assign_companion' ? companionId || null : null,
        companionConsented,
      });
      setDecisionMessage('');
      setProposedDate('');
      await loadData();
      const updatedHist = await fetchPatientRequestHistory(selected.id);
      setHistory(updatedHist);
      setFeedback({ type: 'success', text: 'Décision enregistrée et consultant notifié.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Action impossible.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAddPrivateNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || privateNoteDraft.trim().length < 2) return;
    setBusy(true);
    setFeedback(null);
    try {
      await addConsultationPrivateNote({
        requestId: selected.id,
        body: privateNoteDraft,
        appointmentId: selected.linked_appointment_id ?? null,
      });
      setPrivateNoteDraft('');
      const notes = await fetchConsultationPrivateNotes(selected.id);
      setPrivateNotes(notes.items);
      setFeedback({
        type: 'success',
        text: 'Observation privée enregistrée (invisible pour le consultant et l’administration).',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Impossible d’enregistrer l’observation.',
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
    if (action === 'reschedule' && rescheduleDates[appointmentId]) {
      const check = checkNimaSlotAvailability({
        startIso: new Date(rescheduleDates[appointmentId]).toISOString(),
        durationMinutes: availSettings?.default_duration_minutes ?? 45,
        existingAppointments: consultations,
        blockedPeriods,
        settings: availSettings,
        excludeAppointmentId: appointmentId,
      });
      if (!check.available) {
        setFeedback({ type: 'error', text: check.reason || 'Ce créneau est en conflit.' });
        return;
      }
    }
    setBusy(true);
    try {
      await manageOnlineConsultation({
        appointmentId,
        action,
        newDate: action === 'reschedule' ? rescheduleDates[appointmentId] : undefined,
      });
      await loadData();
      setFeedback({ type: 'success', text: 'Consultation mise à jour et consultant notifié.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Mise à jour impossible.',
      });
    } finally {
      setBusy(false);
    }
  };

  if (activeRoom) {
    return (
      <VideoConsultationRoom
        appointmentId={activeRoom.appointmentId}
        currentUserId={currentUserId}
        initialCallMode={activeRoom.initialMode}
        onExit={() => {
          setActiveRoom(null);
          void loadData();
        }}
      />
    );
  }

  const kpiItems = [
    { label: 'Nouvelles', value: counters.newRequests, tone: 'text-[#A68438]' },
    { label: 'En attente', value: counters.pending, tone: 'text-[#5C4033] dark:text-[#D5CFC2]' },
    { label: 'Acceptées', value: counters.accepted, tone: 'text-[#1B4332] dark:text-[#86C8A5]' },
    { label: 'Refusées', value: counters.refused, tone: 'text-[#8B2626] dark:text-[#F5B7B1]' },
    { label: 'Infos comp.', value: counters.additionalInfo, tone: 'text-[#9A4E00] dark:text-[#F6C177]' },
    { label: 'RDV prog.', value: counters.scheduledAppointments, tone: 'text-[#1B4332] dark:text-[#86C8A5]' },
    { label: 'Terminées', value: counters.completed, tone: 'text-[#5C4033] dark:text-[#B4ACA0]' },
    { label: 'Reportées', value: counters.rescheduled, tone: 'text-[#A68438]' },
    { label: 'Annulées', value: counters.cancelled, tone: 'text-[#8B2626] dark:text-[#F5B7B1]' },
  ];

  return (
    <div className="space-y-5 text-xs">
      {migrationPending && (
        <div className="p-4 bg-[#EFECE4] dark:bg-[#161B16] border border-[#A68438]/55 rounded-xl flex items-start gap-3 text-[#5C4033] dark:text-[#C9C2B2]">
          <AlertTriangle className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
          <p>
            Ce module attend l’exécution manuelle des migrations{' '}
            <span className="font-mono">202612290001</span> et{' '}
            <span className="font-mono">202701090001</span> dans Supabase SQL Editor.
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
          {/* En-tête */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                Tableau de bord du Nima — Demandes de consultation
              </h2>
              <p className="text-[#78655A] dark:text-[#C9C2B2]">
                Gestion administrative uniquement — aucun paiement en ligne. Vos observations
                privées ne sont jamais visibles par le consultant ni par l’administrateur technique.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Actualiser
            </button>
          </div>

          {/* 9 compteurs KPI */}
          <div className="grid grid-cols-3 sm:grid-cols-5 lg:grid-cols-9 gap-2.5">
            {kpiItems.map((k) => (
              <div
                key={k.label}
                className="p-3 rounded-xl bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] text-center"
              >
                <p className={`text-xl font-serif font-semibold tabular-nums ${k.tone}`}>
                  {k.value}
                </p>
                <p className="text-[10px] uppercase tracking-wider text-[#78655A] dark:text-[#C9C2B2] mt-0.5 truncate">
                  {k.label}
                </p>
              </div>
            ))}
          </div>

          {/* Filtres */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-[#78655A] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Rechercher par référence, nom, catégorie…"
                className="w-full pl-8 pr-3 py-2 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16]"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | PatientRequestStatus)}
              className="px-3 py-2 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16]"
            >
              <option value="all">Tous les statuts ({requests.length})</option>
              {PATIENT_REQUEST_STATUS_ORDER.map((st) => (
                <option key={st} value={st}>
                  {PATIENT_REQUEST_STATUS_META[st].label}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            {/* Liste */}
            <div className="lg:col-span-5 space-y-2 max-h-[680px] overflow-y-auto pr-1">
              {loading ? (
                <p className="text-[#78655A]">Chargement…</p>
              ) : filteredRequests.length === 0 ? (
                <div className="p-5 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl text-[#78655A]">
                  Aucune demande ne correspond à ce filtre.
                </div>
              ) : (
                filteredRequests.map((r) => {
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
                        <span className={`px-2 py-0.5 rounded-md border text-[10px] font-medium ${meta.badgeClass}`}>
                          {meta.shortLabel}
                        </span>
                      </div>
                      <p className="font-medium mt-1">{r.contact_full_name}</p>
                      <p className="text-[11px] text-[#78655A] mt-0.5">
                        {formatConsultationModeShort(r.preferred_mode)}
                        {r.category_label ? ` · ${r.category_label}` : ''}
                      </p>
                      <p className="text-[11px] text-[#78655A] line-clamp-1 mt-0.5">{r.general_subject}</p>
                    </button>
                  );
                })
              )}
            </div>

            {/* Détail & actions */}
            <div className="lg:col-span-7">
              {!selected ? (
                <div className="p-8 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl text-center text-[#78655A]">
                  Sélectionnez une demande pour consulter les informations, statuer ou noter vos
                  observations confidentielles.
                </div>
              ) : (
                <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-mono text-[11px] text-[#A68438]">{selected.reference_code}</p>
                      <h3 className="font-serif text-xl font-semibold">{selected.contact_full_name}</h3>
                    </div>
                    <div className="flex items-center gap-2">
                      {onOpenMessaging && (
                        <button
                          type="button"
                          onClick={onOpenMessaging}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-[#1B4332]/45 text-[#1B4332] dark:text-[#86C8A5] font-medium cursor-pointer"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          Messagerie privée
                        </button>
                      )}
                      <span className={`px-2.5 py-0.5 rounded-md border text-[11px] font-medium ${PATIENT_REQUEST_STATUS_META[selected.status].badgeClass}`}>
                        {PATIENT_REQUEST_STATUS_META[selected.status].label}
                      </span>
                    </div>
                  </div>

                  {/* Coordonnées & informations traditionnelles */}
                  <div className="p-3.5 bg-[#F8F6F0] dark:bg-[#111411] rounded-lg grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <p><strong>WhatsApp / Tél. :</strong> {selected.whatsapp_phone || selected.contact_phone || '—'}</p>
                    <p><strong>E-mail :</strong> {selected.contact_email || '—'}</p>
                    <p><strong>Localisation :</strong> {[selected.contact_city, selected.contact_country].filter(Boolean).join(', ') || '—'}</p>
                    <p><strong>Mode souhaité :</strong> {formatConsultationModeShort(selected.preferred_mode)}</p>
                    {selected.category_label && (
                      <p><strong>Catégorie :</strong> {selected.category_label}</p>
                    )}
                    {selected.is_bwiti_initiated !== null && selected.is_bwiti_initiated !== undefined && (
                      <p><strong>Initié(e) au Bwiti :</strong> {selected.is_bwiti_initiated ? 'Oui' : 'Non'}</p>
                    )}
                    {selected.knows_traditional_branch && (
                      <p>
                        <strong>Branche traditionnelle :</strong>{' '}
                        {selected.knows_traditional_branch === 'yes'
                          ? selected.traditional_branch || 'Oui'
                          : selected.knows_traditional_branch === 'no'
                            ? 'Non'
                            : 'Je ne sais pas'}
                      </p>
                    )}
                    {selected.consulted_nima_before !== null && selected.consulted_nima_before !== undefined && (
                      <p><strong>Déjà consulté un Nima :</strong> {selected.consulted_nima_before ? 'Oui' : 'Non'}</p>
                    )}
                    <p className="sm:col-span-2"><strong>Objet :</strong> {selected.general_subject}</p>
                    {selected.request_description && (
                      <p className="sm:col-span-2 whitespace-pre-line">
                        <strong>Description :</strong> {selected.request_description}
                      </p>
                    )}
                  </div>

                  {selected.patient_reply_message && (
                    <div className="p-3 bg-[#1B4332]/10 border border-[#1B4332]/30 rounded-lg">
                      <p className="font-semibold text-[#1B4332] dark:text-[#86C8A5]">
                        Réponse du consultant
                      </p>
                      <p className="mt-1">{selected.patient_reply_message}</p>
                    </div>
                  )}

                  {/* Message public / motif */}
                  <textarea
                    rows={2}
                    value={decisionMessage}
                    onChange={(e) => setDecisionMessage(e.target.value)}
                    placeholder="Message transmis au consultant ou motif (refus, annulation, précision, report)…"
                    className="w-full px-3 py-2 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
                  />

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runDecision('mark_review')}
                      className="px-3 py-1.5 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] font-medium cursor-pointer"
                    >
                      En examen
                    </button>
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
                      Demander infos
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runDecision('refuse')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#9B2C2C]/45 text-[#8B2626] dark:text-[#F5B7B1] font-medium cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Refuser
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runDecision('cancel')}
                      className="px-3 py-1.5 rounded-md border border-[#9B2C2C]/45 text-[#8B2626] dark:text-[#F5B7B1] font-medium cursor-pointer"
                    >
                      Annuler (motif)
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runDecision('start_accompaniment')}
                      className="px-3 py-1.5 rounded-md border border-[#1B4332]/50 font-medium cursor-pointer"
                    >
                      En cours
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void runDecision('complete')}
                      className="px-3 py-1.5 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] font-medium cursor-pointer"
                    >
                      Terminée
                    </button>
                  </div>

                  {/* Proposer ou modifier un RDV */}
                  <div className="p-3.5 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-lg space-y-2.5">
                    <p className="font-semibold inline-flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-[#A68438]" />
                      Proposer ou reporter un rendez-vous (Africa/Libreville)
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
                        onChange={(e) =>
                          setProposedMode(e.target.value as 'video' | 'audio' | 'whatsapp' | 'in_person')
                        }
                        className="px-2.5 py-1.5 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
                      >
                        <option value="video">Visioconférence</option>
                        <option value="audio">Appel audio</option>
                        <option value="whatsapp">WhatsApp</option>
                        <option value="in_person">Présentiel Ntoum</option>
                      </select>
                      <button
                        type="button"
                        disabled={busy || !proposedDate}
                        onClick={() => void runDecision('propose_appointment')}
                        className="px-3 py-1.5 rounded-md bg-[#A68438] text-[#111411] font-medium cursor-pointer disabled:opacity-50"
                      >
                        Proposer
                      </button>
                      {selected.linked_appointment_id && (
                        <button
                          type="button"
                          disabled={busy || !proposedDate}
                          onClick={() => void runDecision('reschedule')}
                          className="px-3 py-1.5 rounded-md border border-[#A68438] text-[#7A5E1F] dark:text-[#E5C97B] font-medium cursor-pointer disabled:opacity-50"
                        >
                          Reporter
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Observations privées du Nima (STRICTEMENT CONFIDENTIELLES) */}
                  <div className="p-3.5 bg-[#F8F6F0] dark:bg-[#111411] border border-[#1B4332]/30 rounded-lg space-y-2.5">
                    <p className="font-semibold text-[#1B4332] dark:text-[#86C8A5] inline-flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5" />
                      Observations privées du Nima (jamais visibles par le consultant ni l’admin)
                    </p>
                    {notesMigrationPending ? (
                      <p className="text-[11px] text-[#78655A]">
                        Disponible après exécution de la migration <span className="font-mono">202701090001</span>.
                      </p>
                    ) : (
                      <>
                        <form onSubmit={handleAddPrivateNote} className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={privateNoteDraft}
                            onChange={(e) => setPrivateNoteDraft(e.target.value)}
                            placeholder="Note confidentielle interne pour votre suivi…"
                            className="flex-1 px-3 py-1.5 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16]"
                          />
                          <button
                            type="submit"
                            disabled={busy || privateNoteDraft.trim().length < 2}
                            className="px-3 py-1.5 rounded-md bg-[#1B4332] text-[#F8F6F0] font-medium cursor-pointer disabled:opacity-50"
                          >
                            Enregistrer
                          </button>
                        </form>
                        {privateNotes.length > 0 && (
                          <div className="space-y-1.5 max-h-36 overflow-y-auto">
                            {privateNotes.map((n) => (
                              <div key={n.id} className="p-2 rounded bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33]">
                                <p className="text-[10px] text-[#78655A] tabular-nums">
                                  {formatGabonDateTime(n.created_at)}
                                </p>
                                <p className="mt-0.5 whitespace-pre-line">{n.body}</p>
                              </div>
                            ))}
                          </div>
                        )}
                      </>
                    )}
                  </div>

                  {/* Désigner un accompagnant */}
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
                        Consentement confirmé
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
                      Historique des statuts et échanges
                    </p>
                    <ol className="space-y-1.5 max-h-40 overflow-y-auto">
                      {history.map((h) => (
                        <li key={h.id} className="pl-3 border-l-2 border-[#A68438]/45">
                          <p className="text-[11px] text-[#78655A] tabular-nums">
                            {formatGabonDateTime(h.created_at)} · {h.action_type}
                            {h.new_status && PATIENT_REQUEST_STATUS_META[h.new_status]
                              ? ` → ${PATIENT_REQUEST_STATUS_META[h.new_status].shortLabel}`
                              : ''}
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
        /* Mode Consultations à distance & Disponibilités */
        <div className="space-y-5">
          <NimaAvailabilityPanel currentUserId={currentUserId} />

          <form
            onSubmit={handleCreateSlot}
            className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 space-y-3"
          >
            <h2 className="text-xl font-serif font-semibold flex items-center gap-2">
              <Calendar className="w-5 h-5 text-[#A68438]" />
              Publier un créneau ponctuel ouvert aux consultants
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
                  <option value="remote">À distance (vidéo/audio)</option>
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
                Consultations à distance ({consultations.length})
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
              <p className="text-[#78655A]">Aucune consultation à distance programmée.</p>
            ) : (
              <div className="space-y-3">
                {consultations.map((c) => {
                  const meta = ONLINE_CONSULTATION_STATUS_META[c.consultation_status];
                  const canJoin =
                    isWebRtcConsultationMode(c.consultation_mode) &&
                    (c.consultation_status === 'confirmed' ||
                      c.consultation_status === 'awaiting_consultation' ||
                      c.consultation_status === 'in_progress');
                  return (
                    <div
                      key={c.id}
                      className="p-4 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                            {c.patient_name}{' '}
                            <span className="font-normal text-[#78655A]">
                              · {formatConsultationModeShort(c.consultation_mode)}
                            </span>{' '}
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
                        <span className={`px-2.5 py-0.5 rounded-md border text-[11px] font-medium ${meta.badgeClass}`}>
                          {meta.label}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        {canJoin && (
                          <>
                            <button
                              type="button"
                              onClick={() => setActiveRoom({ appointmentId: c.id, initialMode: 'video' })}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#1B4332] text-[#F8F6F0] font-medium cursor-pointer"
                            >
                              <Video className="w-3.5 h-3.5" />
                              Rejoindre (vidéo)
                            </button>
                            <button
                              type="button"
                              onClick={() => setActiveRoom({ appointmentId: c.id, initialMode: 'audio' })}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#1B4332] text-[#1B4332] dark:text-[#86C8A5] font-medium cursor-pointer"
                            >
                              <Phone className="w-3.5 h-3.5" />
                              Audio seul
                            </button>
                          </>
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
