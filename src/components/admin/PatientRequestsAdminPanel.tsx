import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Copy,
  History,
  Lock,
  RefreshCw,
  Search,
  Send,
} from 'lucide-react';
import {
  PATIENT_REQUEST_STATUS_META,
  PATIENT_REQUEST_STATUS_ORDER,
  adminProcessPatientRequest,
  fetchPatientRequestHistory,
  fetchPatientRequests,
} from '../../services/patientWorkflowService';
import type {
  PatientAccompanimentRequest,
  PatientRequestHistoryItem,
  PatientRequestStatus,
} from '../../types/domain';
import { formatGabonDateTime } from '../../utils/formatters';
import { formatConsultationModeShort } from '../../utils/consultationSchedule';

export const PatientRequestsAdminPanel: React.FC = () => {
  const [requests, setRequests] = useState<PatientAccompanimentRequest[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [history, setHistory] = useState<PatientRequestHistoryItem[]>([]);
  const [statusFilter, setStatusFilter] = useState<PatientRequestStatus | 'all'>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [migrationPending, setMigrationPending] = useState(false);
  const [note, setNote] = useState('');
  const [duplicateTargetId, setDuplicateTargetId] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchPatientRequests();
      setRequests(res.items);
      setMigrationPending(res.migrationPending);
      if (res.error) setFeedback({ type: 'error', text: res.error });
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

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return requests.filter((r) => {
      if (statusFilter !== 'all' && r.status !== statusFilter) return false;
      if (!q) return true;
      return (
        r.reference_code.toLowerCase().includes(q) ||
        r.contact_full_name.toLowerCase().includes(q) ||
        (r.contact_email ?? '').toLowerCase().includes(q) ||
        (r.contact_city ?? '').toLowerCase().includes(q)
      );
    });
  }, [requests, statusFilter, search]);

  const selected = requests.find((r) => r.id === selectedId) ?? null;

  const runAction = async (
    action:
      | 'start_review'
      | 'flag_incomplete'
      | 'clear_incomplete'
      | 'flag_duplicate'
      | 'request_admin_correction'
      | 'forward_to_spiritual'
  ) => {
    if (!selected) return;
    setFeedback(null);
    setBusy(true);
    try {
      await adminProcessPatientRequest({
        requestId: selected.id,
        action,
        note: note || undefined,
        duplicateOfRequestId: action === 'flag_duplicate' ? duplicateTargetId || null : null,
      });
      setNote('');
      await loadData();
      const updatedHist = await fetchPatientRequestHistory(selected.id);
      setHistory(updatedHist);
      setFeedback({
        type: 'success',
        text:
          action === 'forward_to_spiritual'
            ? 'Demande transmise à la direction spirituelle. Notification envoyée.'
            : action === 'request_admin_correction'
              ? 'Demande de correction administrative transmise au patient.'
              : 'Action administrative enregistrée dans l’historique.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Opération impossible.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5 text-xs">
      <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#A68438]/45 rounded-xl p-4 flex items-start gap-3">
        <Lock className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
        <div className="space-y-1">
          <h2 className="text-lg font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
            Gestion des demandes patients
          </h2>
          <p className="text-[#5C4033] dark:text-[#C9C2B2]">
            Vue administrative limitée aux coordonnées, références et statuts du circuit. Aucun
            accès automatique n’est accordé aux dossiers patients confidentiels, documents
            personnels ni messages privés.
          </p>
        </div>
      </div>

      {migrationPending && (
        <div className="p-4 bg-[#EFECE4] dark:bg-[#161B16] border border-[#A68438]/55 rounded-xl flex items-start gap-3 text-[#5C4033] dark:text-[#C9C2B2]">
          <AlertTriangle className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
          <p>
            En attente de l’exécution manuelle de{' '}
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

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-[#78655A] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Rechercher par référence (MNM-…), nom, e-mail, ville…"
            className="w-full pl-8 pr-3 py-2 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16]"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as PatientRequestStatus | 'all')}
          className="px-3 py-2 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16]"
        >
          <option value="all">Tous les statuts ({requests.length})</option>
          {PATIENT_REQUEST_STATUS_ORDER.map((st) => (
            <option key={st} value={st}>
              {PATIENT_REQUEST_STATUS_META[st].label}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => void loadData()}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Actualiser
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 space-y-2 max-h-[560px] overflow-y-auto pr-1">
          {loading ? (
            <p className="text-[#78655A]">Chargement…</p>
          ) : filtered.length === 0 ? (
            <div className="p-5 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl text-[#78655A]">
              Aucune demande trouvée pour ce filtre.
            </div>
          ) : (
            filtered.map((r) => {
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
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-semibold text-[#111411] dark:text-[#F8F6F0]">
                      {r.reference_code}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full border text-[10px] font-medium ${meta.badgeClass}`}>
                      {meta.shortLabel}
                    </span>
                  </div>
                  <p className="font-medium text-[#111411] dark:text-[#F8F6F0] mt-1">
                    {r.contact_full_name}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 mt-1 text-[11px] text-[#78655A]">
                    <span className="tabular-nums">{formatGabonDateTime(r.created_at)}</span>
                    {r.is_incomplete && (
                      <span className="text-[#9A4E00] dark:text-[#F6C177] font-medium">· Incomplet</span>
                    )}
                    {r.duplicate_of_request_id && (
                      <span className="text-[#8B2626] dark:text-[#F5B7B1] font-medium">· Doublon</span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="lg:col-span-7">
          {!selected ? (
            <div className="p-8 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl text-center text-[#78655A]">
              Sélectionnez une demande à gauche pour vérifier ses informations administratives.
            </div>
          ) : (
            <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-mono text-[11px] text-[#A68438]">{selected.reference_code}</p>
                  <h3 className="font-serif text-xl font-semibold text-[#111411] dark:text-[#F8F6F0]">
                    {selected.contact_full_name}
                  </h3>
                </div>
                <span className={`px-2.5 py-0.5 rounded-full border text-[11px] font-medium ${PATIENT_REQUEST_STATUS_META[selected.status].badgeClass}`}>
                  {PATIENT_REQUEST_STATUS_META[selected.status].label}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 bg-[#F8F6F0] dark:bg-[#111411] rounded-lg">
                <p><strong>Téléphone :</strong> {selected.contact_phone || '—'}</p>
                <p><strong>E-mail :</strong> {selected.contact_email || '—'}</p>
                <p><strong>Ville / Pays :</strong> {[selected.contact_city, selected.contact_country].filter(Boolean).join(', ') || '—'}</p>
                <p><strong>Mode :</strong> {selected.preferred_mode === 'remote' ? 'À distance' : selected.preferred_mode === 'in_person' ? 'Présentiel' : 'À convenir'}</p>
                <p className="sm:col-span-2"><strong>Objet général :</strong> {selected.general_subject}</p>
              </div>

              {selected.patient_reply_message && (
                <div className="p-3 bg-[#1B4332]/10 border border-[#1B4332]/30 rounded-lg">
                  <p className="font-semibold text-[#1B4332] dark:text-[#86C8A5]">
                    Réponse administrative reçue
                  </p>
                  <p className="mt-1">{selected.patient_reply_message}</p>
                </div>
              )}

              <div className="space-y-3 pt-2 border-t border-[#EFECE4] dark:border-[#253B2F]">
                <textarea
                  rows={2}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Note administrative interne ou précision à demander au demandeur…"
                  className="w-full px-3 py-2 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
                />

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runAction('start_review')}
                    className="px-3 py-1.5 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] font-medium cursor-pointer hover:border-[#A68438]"
                  >
                    Mettre en vérification
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runAction(selected.is_incomplete ? 'clear_incomplete' : 'flag_incomplete')}
                    className="px-3 py-1.5 rounded-md border border-[#D9822B]/50 text-[#9A4E00] dark:text-[#F6C177] font-medium cursor-pointer"
                  >
                    {selected.is_incomplete ? 'Retirer drapeau incomplet' : 'Signaler incomplet'}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runAction('request_admin_correction')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#A68438]/55 font-medium cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Demander une correction
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void runAction('forward_to_spiritual')}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#1B4332] text-[#F8F6F0] font-medium cursor-pointer"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                    Transmettre à la direction spirituelle
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <select
                    value={duplicateTargetId}
                    onChange={(e) => setDuplicateTargetId(e.target.value)}
                    className="px-2.5 py-1.5 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
                  >
                    <option value="">Marquer doublon de…</option>
                    {requests
                      .filter((r) => r.id !== selected.id)
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.reference_code} · {r.contact_full_name}
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    disabled={busy || !duplicateTargetId}
                    onClick={() => void runAction('flag_duplicate')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md border border-[#9B2C2C]/45 text-[#8B2626] dark:text-[#F5B7B1] cursor-pointer disabled:opacity-50"
                  >
                    <Copy className="w-3 h-3" />
                    Signaler doublon
                  </button>
                </div>
              </div>

              <div className="space-y-2 pt-3 border-t border-[#EFECE4] dark:border-[#253B2F]">
                <p className="font-semibold inline-flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-[#A68438]" />
                  Historique des actions
                </p>
                {history.length === 0 ? (
                  <p className="text-[#78655A]">Aucune action enregistrée.</p>
                ) : (
                  <ol className="space-y-2 max-h-48 overflow-y-auto">
                    {history.map((h) => (
                      <li key={h.id} className="pl-3 border-l-2 border-[#A68438]/45">
                        <p className="text-[11px] text-[#78655A] tabular-nums">
                          {formatGabonDateTime(h.created_at)} · {h.actor_space} · {h.action_type}
                        </p>
                        {h.public_message && <p>{h.public_message}</p>}
                        {h.internal_note && (
                          <p className="italic text-[#78655A]">Note interne : {h.internal_note}</p>
                        )}
                      </li>
                    ))}
                  </ol>
                )}
              </div>

              {selected.forwarded_at && (
                <p className="text-[11px] text-[#1B4332] dark:text-[#86C8A5] inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Transmise à la direction spirituelle le {formatGabonDateTime(selected.forwarded_at)}.
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
