import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Calendar,
  CheckCircle2,
  Clock,
  History,
  MessageSquare,
  Send,
  XCircle,
} from 'lucide-react';
import {
  PATIENT_REQUEST_STATUS_META,
  fetchMyWorkflowNotifications,
  fetchPatientRequestHistory,
  fetchPatientRequests,
  markWorkflowNotificationRead,
  replyToPatientRequest,
  respondToProposedAppointment,
  submitPatientAccompanimentRequest,
} from '../../services/patientWorkflowService';
import type {
  AppointmentItem,
  MemberProfile,
  PatientAccompanimentRequest,
  PatientRequestHistoryItem,
  PreferredContactMode,
  WorkflowUserNotification,
} from '../../types/domain';
import { formatGabonDateTime } from '../../utils/formatters';

interface PatientRequestsPanelProps {
  profile: MemberProfile | null;
  appointments: AppointmentItem[];
  onRefreshParent: () => Promise<void>;
}

export const PatientRequestsPanel: React.FC<PatientRequestsPanelProps> = ({
  profile,
  appointments,
  onRefreshParent,
}) => {
  const [requests, setRequests] = useState<PatientAccompanimentRequest[]>([]);
  const [notifications, setNotifications] = useState<WorkflowUserNotification[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [history, setHistory] = useState<PatientRequestHistoryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [migrationPending, setMigrationPending] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Formulaire nouvelle demande
  const [fullName, setFullName] = useState(profile?.full_name ?? '');
  const [phone, setPhone] = useState(profile?.phone ?? '');
  const [email, setEmail] = useState(profile?.email ?? '');
  const [city, setCity] = useState(profile?.city ?? '');
  const [country, setCountry] = useState(profile?.country ?? 'Gabon');
  const [preferredMode, setPreferredMode] = useState<PreferredContactMode>('undecided');
  const [subject, setSubject] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Réponse à une demande d'informations
  const [replyText, setReplyText] = useState('');
  const [replying, setReplying] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [reqRes, notifRes] = await Promise.all([
        fetchPatientRequests(),
        fetchMyWorkflowNotifications(20),
      ]);
      setRequests(reqRes.items);
      setMigrationPending(reqRes.migrationPending);
      setNotifications(notifRes);
      if (reqRes.error) {
        setFeedback({ type: 'error', text: reqRes.error });
      }
      if (!selectedId && reqRes.items.length > 0) {
        setSelectedId(reqRes.items[0].id);
      }
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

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
  const linkedAppt = selected?.linked_appointment_id
    ? appointments.find((a) => a.id === selected.linked_appointment_id) ?? null
    : null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSubmitting(true);
    try {
      const created = await submitPatientAccompanimentRequest({
        contactFullName: fullName,
        contactPhone: phone || null,
        contactEmail: email || null,
        contactCity: city || null,
        contactCountry: country || null,
        preferredMode,
        generalSubject: subject,
      });
      setSubject('');
      setSelectedId(created.id);
      await loadData();
      setFeedback({
        type: 'success',
        text: `Votre demande a été enregistrée avec la référence ${created.reference_code} (statut : « Nouvelle demande »).`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Envoi impossible.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setFeedback(null);
    setReplying(true);
    try {
      await replyToPatientRequest({
        requestId: selected.id,
        replyMessage: replyText,
      });
      setReplyText('');
      await loadData();
      const updatedHist = await fetchPatientRequestHistory(selected.id);
      setHistory(updatedHist);
      setFeedback({ type: 'success', text: 'Votre complément d’information a bien été transmis.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Envoi de la réponse impossible.',
      });
    } finally {
      setReplying(false);
    }
  };

  const handleAppointmentDecision = async (apptId: string, decision: 'confirm' | 'decline') => {
    setFeedback(null);
    try {
      await respondToProposedAppointment({ appointmentId: apptId, decision });
      await Promise.all([loadData(), onRefreshParent()]);
      if (selected) {
        const updatedHist = await fetchPatientRequestHistory(selected.id);
        setHistory(updatedHist);
      }
      setFeedback({
        type: 'success',
        text:
          decision === 'confirm'
            ? 'Rendez-vous confirmé. La direction spirituelle a été notifiée.'
            : 'Le créneau proposé a été décliné. La direction spirituelle vous proposera une alternative.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Action impossible.',
      });
    }
  };

  const handleMarkRead = async (id: string) => {
    await markWorkflowNotificationRead(id);
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, is_read: true, read_at: new Date().toISOString() } : n))
    );
  };

  return (
    <div className="space-y-6 text-xs">
      {migrationPending && (
        <div className="p-4 bg-[#EFECE4] dark:bg-[#161B16] border border-[#A68438]/55 rounded-xl flex items-start gap-3 text-[#5C4033] dark:text-[#C9C2B2]">
          <AlertTriangle className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
          <p>
            Le suivi complet des demandes attend l’exécution manuelle de la migration{' '}
            <span className="font-mono">
              202612290001_patient_workflow_and_video_consultations.sql
            </span>{' '}
            dans Supabase SQL Editor.
          </p>
        </div>
      )}

      {feedback && (
        <div
          className={`p-3.5 rounded-lg border ${
            feedback.type === 'error'
              ? 'bg-[#FFF5F5] dark:bg-[#231414] border-[#9B2C2C]/45 text-[#742A2A] dark:text-[#F5B7B1]'
              : 'bg-[#FFFFFF] dark:bg-[#161B16] border-[#1B4332]/40 text-[#1B4332] dark:text-[#86C8A5]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Formulaire de soumission */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 sm:p-6 space-y-3.5"
        >
          <div>
            <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
              Soumettre une demande d’accompagnement
            </h2>
            <p className="text-[#78655A] dark:text-[#C9C2B2] mt-1">
              Vos coordonnées sont rattachées à votre compte avec un numéro de référence unique.
              N’écrivez aucun détail confidentiel dans l’objet général.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block font-medium mb-1">Nom complet *</label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Téléphone</label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+241…"
                className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">E-mail de contact</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Ville</label>
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Libreville, Ntoum…"
                className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
              />
            </div>
            <div>
              <label className="block font-medium mb-1">Pays</label>
              <input
                type="text"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
              />
            </div>
          </div>

          <div>
            <label className="block font-medium mb-1">Mode de rencontre souhaité</label>
            <select
              value={preferredMode}
              onChange={(e) => setPreferredMode(e.target.value as PreferredContactMode)}
              className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
            >
              <option value="undecided">À convenir avec la direction</option>
              <option value="in_person">En présentiel à Ntoum</option>
              <option value="remote">À distance (visioconférence)</option>
            </select>
          </div>

          <div>
            <label className="block font-medium mb-1">Objet général de la démarche *</label>
            <textarea
              required
              rows={3}
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Ex. : Demande de premier échange et d’orientation spirituelle…"
              className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || migrationPending}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 bg-[#1B4332] hover:bg-[#143326] text-[#F8F6F0] rounded-md font-medium cursor-pointer disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            {submitting ? 'Transmission…' : 'Transmettre ma demande'}
          </button>
        </form>

        {/* Liste & suivi détaillé */}
        <div className="lg:col-span-7 space-y-5">
          <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 space-y-3">
            <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
              Mes demandes ({requests.length})
            </h2>
            {loading ? (
              <p className="text-[#78655A]">Chargement…</p>
            ) : requests.length === 0 ? (
              <p className="text-[#78655A] dark:text-[#C9C2B2]">
                Vous n’avez pas encore transmis de demande d’accompagnement.
              </p>
            ) : (
              <div className="space-y-2">
                {requests.map((r) => {
                  const meta = PATIENT_REQUEST_STATUS_META[r.status];
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => setSelectedId(r.id)}
                      className={`w-full text-left p-3.5 rounded-lg border transition-colors cursor-pointer ${
                        selectedId === r.id
                          ? 'border-[#1B4332] bg-[#1B4332]/5 dark:bg-[#1B4332]/15'
                          : 'border-[#EFECE4] dark:border-[#253B2F] hover:border-[#A68438]/60'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono font-semibold text-[#111411] dark:text-[#F8F6F0]">
                          {r.reference_code}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full border text-[11px] font-medium ${meta.badgeClass}`}>
                          {meta.label}
                        </span>
                      </div>
                      <p className="mt-1 text-[#5C4033] dark:text-[#C9C2B2] line-clamp-1">
                        {r.general_subject}
                      </p>
                      <p className="mt-1 text-[11px] text-[#78655A] tabular-nums">
                        Soumise le {formatGabonDateTime(r.created_at)}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {selected && (
            <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-mono text-[11px] text-[#A68438]">{selected.reference_code}</p>
                  <h3 className="text-lg font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                    {PATIENT_REQUEST_STATUS_META[selected.status].label}
                  </h3>
                </div>
                <span className="text-[11px] text-[#78655A] inline-flex items-center gap-1 tabular-nums">
                  <Clock className="w-3.5 h-3.5" />
                  {formatGabonDateTime(selected.updated_at)}
                </span>
              </div>

              {selected.spiritual_motif && (
                <div className="p-3 bg-[#EFECE4] dark:bg-[#111411] rounded-lg space-y-1">
                  <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                    Message de la direction spirituelle
                  </p>
                  <p className="text-[#5C4033] dark:text-[#C9C2B2]">{selected.spiritual_motif}</p>
                </div>
              )}

              {/* Demande d'informations complémentaires */}
              {selected.status === 'additional_info_requested' && (
                <form
                  onSubmit={handleReply}
                  className="p-4 bg-[#FFF3E0]/70 dark:bg-[#2D2112] border border-[#D9822B]/45 rounded-lg space-y-3"
                >
                  <p className="font-semibold text-[#9A4E00] dark:text-[#F6C177] inline-flex items-center gap-1.5">
                    <MessageSquare className="w-4 h-4" />
                    Informations complémentaires demandées
                  </p>
                  <p className="text-[#5C4033] dark:text-[#F8F6F0]">
                    {selected.info_request_message}
                  </p>
                  <textarea
                    rows={3}
                    required
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Saisissez votre réponse…"
                    className="w-full px-3 py-2 border border-[#D9822B]/40 rounded-md bg-[#FFFFFF] dark:bg-[#111411]"
                  />
                  <button
                    type="submit"
                    disabled={replying}
                    className="px-4 py-2 bg-[#1B4332] text-[#F8F6F0] rounded-md font-medium cursor-pointer disabled:opacity-50"
                  >
                    {replying ? 'Envoi…' : 'Envoyer ma réponse'}
                  </button>
                </form>
              )}

              {/* Rendez-vous proposé */}
              {linkedAppt && selected.status === 'appointment_proposed' && (
                <div className="p-4 bg-[#1B4332]/10 border border-[#1B4332]/35 rounded-lg space-y-3">
                  <p className="font-semibold text-[#1B4332] dark:text-[#86C8A5] inline-flex items-center gap-1.5">
                    <Calendar className="w-4 h-4" />
                    Rendez-vous proposé
                  </p>
                  <p className="text-[#111411] dark:text-[#F8F6F0]">
                    {linkedAppt.consultation_mode === 'remote' ? 'À distance (visioconférence)' : 'En présentiel à Ntoum'}
                    {linkedAppt.preferred_date ? ` · ${formatGabonDateTime(linkedAppt.preferred_date)}` : ''}
                  </p>
                  {linkedAppt.responsible_note && (
                    <p className="text-[#5C4033] dark:text-[#C9C2B2]">{linkedAppt.responsible_note}</p>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleAppointmentDecision(linkedAppt.id, 'confirm')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#1B4332] text-[#F8F6F0] rounded-md font-medium cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Confirmer ce rendez-vous
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleAppointmentDecision(linkedAppt.id, 'decline')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#9B2C2C]/50 text-[#8B2626] dark:text-[#F5B7B1] rounded-md font-medium cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Décliner ce créneau
                    </button>
                  </div>
                </div>
              )}

              {/* Historique des étapes */}
              <div className="space-y-2 pt-2 border-t border-[#EFECE4] dark:border-[#253B2F]">
                <p className="font-semibold text-[#111411] dark:text-[#F8F6F0] inline-flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-[#A68438]" />
                  Historique de votre demande
                </p>
                {history.length === 0 ? (
                  <p className="text-[#78655A]">Aucune étape enregistrée.</p>
                ) : (
                  <ol className="space-y-2">
                    {history.map((h) => (
                      <li key={h.id} className="pl-3 border-l-2 border-[#A68438]/50">
                        <p className="text-[11px] text-[#78655A] tabular-nums">
                          {formatGabonDateTime(h.created_at)}
                          {h.new_status && PATIENT_REQUEST_STATUS_META[h.new_status]
                            ? ` · ${PATIENT_REQUEST_STATUS_META[h.new_status].label}`
                            : ''}
                        </p>
                        {h.public_message && (
                          <p className="text-[#111411] dark:text-[#F8F6F0] mt-0.5">{h.public_message}</p>
                        )}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </div>
          )}

          {/* Notifications internes non confidentielles */}
          <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 space-y-3">
            <h3 className="font-serif text-lg font-semibold inline-flex items-center gap-2 text-[#111411] dark:text-[#F8F6F0]">
              <Bell className="w-4 h-4 text-[#A68438]" />
              Mes notifications
            </h3>
            {notifications.length === 0 ? (
              <p className="text-[#78655A]">Aucune notification récente.</p>
            ) : (
              <div className="divide-y divide-[#EFECE4] dark:divide-[#253B2F]">
                {notifications.slice(0, 8).map((n) => (
                  <div
                    key={n.id}
                    className={`py-2.5 flex items-start justify-between gap-3 ${
                      n.is_read ? 'opacity-70' : ''
                    }`}
                  >
                    <div>
                      <p className="font-medium text-[#111411] dark:text-[#F8F6F0]">{n.title}</p>
                      <p className="text-[#5C4033] dark:text-[#C9C2B2]">{n.body}</p>
                      <p className="text-[11px] text-[#78655A] tabular-nums mt-0.5">
                        {formatGabonDateTime(n.created_at)}
                      </p>
                    </div>
                    {!n.is_read && (
                      <button
                        type="button"
                        onClick={() => void handleMarkRead(n.id)}
                        className="px-2.5 py-1 text-[11px] border border-[#A68438]/45 rounded-md shrink-0 cursor-pointer hover:bg-[#EFECE4] dark:hover:bg-[#222922]"
                      >
                        Lu
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
