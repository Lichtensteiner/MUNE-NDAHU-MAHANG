import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  MessageCircle,
  Mic,
  Phone,
  ShieldCheck,
  Video,
  Wifi,
} from 'lucide-react';
import { VideoConsultationRoom } from '../video/VideoConsultationRoom';
import {
  ONLINE_CONSULTATION_STATUS_META,
  canJoinVideoConsultation,
  fetchOpenAvailabilitySlots,
  requestOnlineConsultation,
  resolveConsultationStatus,
} from '../../services/patientWorkflowService';
import {
  formatConsultationModeShort,
  isRemoteConsultationMode,
  isWebRtcConsultationMode,
} from '../../utils/consultationSchedule';
import type { AppointmentAvailability, AppointmentItem } from '../../types/domain';
import { formatGabonDateTime } from '../../utils/formatters';

interface PatientOnlineConsultationsPanelProps {
  userId: string;
  appointments: AppointmentItem[];
  initialAppointmentId?: string | null;
  onRefreshParent: () => Promise<void>;
}

export const PatientOnlineConsultationsPanel: React.FC<PatientOnlineConsultationsPanelProps> = ({
  userId,
  appointments,
  initialAppointmentId = null,
  onRefreshParent,
}) => {
  const [slots, setSlots] = useState<AppointmentAvailability[]>([]);
  const [selectedSlotId, setSelectedSlotId] = useState('');
  const [motif, setMotif] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [activeRoom, setActiveRoom] = useState<{
    appointmentId: string;
    initialMode: 'video' | 'audio';
  } | null>(
    initialAppointmentId ? { appointmentId: initialAppointmentId, initialMode: 'video' } : null
  );
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadSlots = useCallback(async () => {
    const open = await fetchOpenAvailabilitySlots();
    setSlots(open.filter((s) => s.mode === 'remote' || s.mode === 'both'));
  }, []);

  useEffect(() => {
    void loadSlots();
  }, [loadSlots]);

  const remoteAppointments = appointments.filter((a) => isRemoteConsultationMode(a.consultation_mode));
  const activeOrUpcoming = remoteAppointments.filter((a) => {
    const st = resolveConsultationStatus(a);
    return st !== 'completed' && st !== 'cancelled' && st !== 'no_show';
  });
  const history = remoteAppointments.filter((a) => {
    const st = resolveConsultationStatus(a);
    return st === 'completed' || st === 'cancelled' || st === 'no_show';
  });

  const handleBookSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSlotId) return;
    setFeedback(null);
    setSubmitting(true);
    try {
      await requestOnlineConsultation({
        availabilityId: selectedSlotId,
        motifSummary: motif,
      });
      setSelectedSlotId('');
      setMotif('');
      await Promise.all([loadSlots(), onRefreshParent()]);
      setFeedback({
        type: 'success',
        text: 'Demande de consultation à distance enregistrée. En attente de confirmation par le Nima.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Réservation impossible.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (activeRoom) {
    return (
      <VideoConsultationRoom
        appointmentId={activeRoom.appointmentId}
        currentUserId={userId}
        initialCallMode={activeRoom.initialMode}
        onExit={() => {
          setActiveRoom(null);
          void onRefreshParent();
        }}
      />
    );
  }

  return (
    <div className="space-y-6 text-xs">
      {/* Note technique & confidentialité */}
      <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#A68438]/45 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] flex items-center gap-2">
            <Video className="w-5 h-5 text-[#1B4332] dark:text-[#A68438]" />
            Consultations à distance (Vidéo, Audio &amp; WhatsApp)
          </h2>
          <p className="text-[#5C4033] dark:text-[#C9C2B2]">
            Échanges privés en direct (WebRTC chiffré point-à-point), sans aucun enregistrement,
            avec possibilité de passer de la vidéo à l’audio seul à tout moment.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-[11px] shrink-0">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#EFECE4] dark:bg-[#111411] text-[#5C4033] dark:text-[#C9C2B2]">
            <Wifi className="w-3.5 h-3.5 text-[#1B4332] dark:text-[#A68438]" />
            Internet
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#EFECE4] dark:bg-[#111411] text-[#5C4033] dark:text-[#C9C2B2]">
            <Video className="w-3.5 h-3.5 text-[#1B4332] dark:text-[#A68438]" />
            Caméra (optionnelle)
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#EFECE4] dark:bg-[#111411] text-[#5C4033] dark:text-[#C9C2B2]">
            <Mic className="w-3.5 h-3.5 text-[#1B4332] dark:text-[#A68438]" />
            Microphone
          </span>
        </div>
      </div>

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
        {/* Demander une consultation sur créneau disponible */}
        <form
          onSubmit={handleBookSlot}
          className="lg:col-span-5 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 space-y-4"
        >
          <h3 className="text-lg font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#A68438]" />
            Créneaux ouverts par le Nima
          </h3>

          {slots.length === 0 ? (
            <div className="p-3.5 bg-[#EFECE4] dark:bg-[#111411] rounded-lg text-[#5C4033] dark:text-[#C9C2B2] flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
              <p>
                Aucun créneau ouvert pour le moment. Vous pouvez soumettre votre demande depuis
                l’onglet « Mes consultations ».
              </p>
            </div>
          ) : (
            <div className="space-y-2 max-h-56 overflow-y-auto">
              {slots.map((slot) => (
                <label
                  key={slot.id}
                  className={`flex items-start gap-2.5 p-3 rounded-lg border cursor-pointer ${
                    selectedSlotId === slot.id
                      ? 'border-[#1B4332] bg-[#1B4332]/5'
                      : 'border-[#DFDAD0] dark:border-[#2C3F33]'
                  }`}
                >
                  <input
                    type="radio"
                    name="slot"
                    checked={selectedSlotId === slot.id}
                    onChange={() => setSelectedSlotId(slot.id)}
                    className="mt-0.5 accent-[#1B4332]"
                  />
                  <div>
                    <p className="font-medium text-[#111411] dark:text-[#F8F6F0] tabular-nums">
                      {formatGabonDateTime(slot.start_at)}
                    </p>
                    <p className="text-[11px] text-[#78655A] tabular-nums">
                      Fin : {formatGabonDateTime(slot.end_at)} (Africa/Libreville)
                    </p>
                  </div>
                </label>
              ))}
            </div>
          )}

          <div>
            <label className="block font-medium mb-1">Objet bref de la consultation *</label>
            <textarea
              rows={3}
              required
              value={motif}
              onChange={(e) => setMotif(e.target.value)}
              placeholder="Indiquez brièvement le thème souhaité…"
              className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
            />
          </div>

          <button
            type="submit"
            disabled={submitting || !selectedSlotId}
            className="w-full py-2.5 bg-[#1B4332] hover:bg-[#143326] text-[#F8F6F0] rounded-md font-medium cursor-pointer disabled:opacity-50"
          >
            {submitting ? 'Réservation…' : 'Demander ce créneau'}
          </button>
        </form>

        {/* Consultations programmées & accès salle vidéo / audio */}
        <div className="lg:col-span-7 space-y-5">
          <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 space-y-3">
            <h3 className="text-lg font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
              Mes consultations programmées ({activeOrUpcoming.length})
            </h3>
            {activeOrUpcoming.length === 0 ? (
              <p className="text-[#78655A]">Aucune consultation à distance à venir.</p>
            ) : (
              <div className="space-y-3">
                {activeOrUpcoming.map((appt) => {
                  const st = resolveConsultationStatus(appt);
                  const meta = ONLINE_CONSULTATION_STATUS_META[st];
                  const isWebRtc = isWebRtcConsultationMode(appt.consultation_mode);
                  const canJoin = canJoinVideoConsultation(appt);
                  return (
                    <div
                      key={appt.id}
                      className="p-4 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className={`px-2.5 py-0.5 rounded-md border text-[11px] font-medium ${meta.badgeClass}`}>
                            {meta.label}
                          </span>
                          <span className="text-[11px] text-[#78655A]">
                            {formatConsultationModeShort(appt.consultation_mode)}
                          </span>
                        </div>
                        {isWebRtc && appt.video_room_code && (
                          <span className="font-mono text-[11px] text-[#A68438]">
                            Code salle : {appt.video_room_code}
                          </span>
                        )}
                      </div>
                      <p className="text-[#111411] dark:text-[#F8F6F0] font-medium tabular-nums">
                        {appt.preferred_date
                          ? `${formatGabonDateTime(appt.preferred_date)} (Africa/Libreville)`
                          : 'Date à confirmer'}
                      </p>
                      <p className="text-[#5C4033] dark:text-[#C9C2B2]">{appt.motif_summary}</p>
                      {appt.responsible_note && (
                        <p className="text-[11px] text-[#1B4332] dark:text-[#86C8A5]">
                          Message du Nima : {appt.responsible_note}
                        </p>
                      )}
                      {appt.consultation_mode === 'whatsapp' ? (
                        <p className="text-[11px] text-[#5C4033] dark:text-[#C9C2B2] inline-flex items-center gap-1.5">
                          <MessageCircle className="w-3.5 h-3.5 text-[#A68438]" />
                          Le Nima vous contactera sur votre numéro WhatsApp à l’heure convenue.
                        </p>
                      ) : canJoin ? (
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setActiveRoom({
                                appointmentId: appt.id,
                                initialMode: appt.consultation_mode === 'audio' ? 'audio' : 'video',
                              })
                            }
                            className="inline-flex items-center gap-2 px-4 py-2 bg-[#1B4332] hover:bg-[#143326] text-[#F8F6F0] rounded-lg font-medium cursor-pointer"
                          >
                            {appt.consultation_mode === 'audio' ? (
                              <Phone className="w-4 h-4" />
                            ) : (
                              <Video className="w-4 h-4" />
                            )}
                            Rejoindre la consultation
                          </button>
                          {appt.consultation_mode !== 'audio' && (
                            <button
                              type="button"
                              onClick={() =>
                                setActiveRoom({ appointmentId: appt.id, initialMode: 'audio' })
                              }
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#1B4332]/45 text-[#1B4332] dark:text-[#86C8A5] rounded-lg font-medium cursor-pointer"
                            >
                              <Phone className="w-3.5 h-3.5" />
                              Rejoindre en audio seul
                            </button>
                          )}
                        </div>
                      ) : (
                        <p className="text-[11px] text-[#78655A] inline-flex items-center gap-1.5">
                          <ShieldCheck className="w-3.5 h-3.5 text-[#A68438]" />
                          La salle s’ouvrira automatiquement dès confirmation du rendez-vous.
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 space-y-3">
            <h3 className="text-lg font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
              Historique des consultations ({history.length})
            </h3>
            {history.length === 0 ? (
              <p className="text-[#78655A]">Aucune consultation passée pour le moment.</p>
            ) : (
              <div className="divide-y divide-[#EFECE4] dark:divide-[#253B2F]">
                {history.map((appt) => {
                  const st = resolveConsultationStatus(appt);
                  const meta = ONLINE_CONSULTATION_STATUS_META[st];
                  return (
                    <div key={appt.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="font-medium text-[#111411] dark:text-[#F8F6F0] tabular-nums">
                          {appt.preferred_date ? formatGabonDateTime(appt.preferred_date) : '—'}
                        </p>
                        <p className="text-[11px] text-[#78655A] line-clamp-1">
                          {formatConsultationModeShort(appt.consultation_mode)} · {appt.motif_summary}
                        </p>
                      </div>
                      <span className={`px-2 py-0.5 rounded-md border text-[11px] font-medium ${meta.badgeClass}`}>
                        {meta.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
