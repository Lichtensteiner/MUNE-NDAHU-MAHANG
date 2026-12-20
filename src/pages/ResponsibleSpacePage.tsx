import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CalendarCheck,
  MapPin,
  MessageSquare,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { fetchActiveSharesForResponsible } from '../services/geolocationService';
import {
  fetchResponsibleQueue,
  sendConfidentialMessage,
  updateAppointmentDecision,
} from '../services/platformService';
import type {
  AppointmentItem,
  AppointmentStatus,
  LocationShare,
  PrivateMessage,
} from '../types/domain';
import { MfaSecurityCard } from '../components/MfaSecurityCard';
import { formatGabonDateTime } from '../utils/formatters';

export const ResponsibleSpacePage: React.FC = () => {
  const { user, profile } = useAuth();
  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [messages, setMessages] = useState<PrivateMessage[]>([]);
  const [locationShares, setLocationShares] = useState<LocationShare[]>([]);
  const [migrationPending, setMigrationPending] = useState(false);
  const [replyTarget, setReplyTarget] = useState<string>('');
  const [replyText, setReplyText] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [queue, shares] = await Promise.all([
      fetchResponsibleQueue(),
      fetchActiveSharesForResponsible(),
    ]);
    setAppointments(queue.appointments);
    setMessages(queue.messages);
    setLocationShares(shares);
    setMigrationPending(queue.migrationPending);
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  if (!user) return null;

  const handleDecision = async (apptId: string, status: AppointmentStatus) => {
    setFeedback(null);
    try {
      await updateAppointmentDecision({
        appointmentId: apptId,
        responsibleId: user.id,
        status,
      });
      await loadAll();
      setFeedback(`Statut du rendez-vous mis à jour : ${status}.`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Action impossible.');
    }
  };

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyTarget) return;
    setFeedback(null);
    try {
      await sendConfidentialMessage({
        patientId: replyTarget,
        senderId: user.id,
        senderRole: 'responsible',
        body: replyText,
      });
      setReplyText('');
      await loadAll();
      setFeedback('Réponse confidentielle transmise au patient.');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Envoi impossible.');
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-8 py-8 sm:py-12 space-y-6">
      <section className="bg-[#111411] text-[#F8F6F0] border border-[#253B2F] rounded-xl p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-[11px] uppercase tracking-widest text-[#A68438] flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5" />
            Espace Responsable Spirituel (Papa Eli) · MUNE NDAHU MAHANG
          </p>
          <h1 className="text-2xl sm:text-3xl font-serif font-semibold">
            Accompagnement, validations et rendez-vous
          </h1>
          <p className="text-xs text-[#F8F6F0]/75">
            Connecté : {profile?.full_name || profile?.email}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link
            to="/espace-client?tab=securite"
            className="px-4 py-2 text-xs font-medium border border-[#F8F6F0]/25 rounded-md hover:bg-[#FFFFFF]/10"
          >
            Sécurité &amp; mot de passe
          </Link>
          <Link
            to="/administration"
            className="px-4 py-2 text-xs font-medium bg-[#1B4332] border border-[#A68438]/50 rounded-md hover:bg-[#143326]"
          >
            Validations éditoriales
          </Link>
        </div>
      </section>

      {migrationPending && (
        <div className="p-4 bg-[#EFECE4] dark:bg-[#161B16] border border-[#A68438]/50 rounded-xl flex items-start gap-3 text-xs text-[#5C4033] dark:text-[#C9C2B2]">
          <AlertTriangle className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
          <p>
            Les tables d’accompagnement spirituel attendent l’exécution de la migration{' '}
            <span className="font-mono">202612180001</span> dans Supabase.
          </p>
        </div>
      )}

      {feedback && (
        <div className="p-3 rounded-lg bg-[#FFFFFF] dark:bg-[#161B16] border border-[#1B4332]/40 text-xs text-[#1B4332] dark:text-[#A68438]">
          {feedback}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 text-xs">
        <div className="lg:col-span-7 bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-4">
          <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] flex items-center gap-2">
            <CalendarCheck className="w-4 h-4 text-[#1B4332] dark:text-[#A68438]" />
            Demandes de rendez-vous patients ({appointments.length})
          </h2>
          {appointments.length === 0 ? (
            <p className="text-[#5C4033] dark:text-[#C9C2B2]">
              Aucune demande de rendez-vous en file.
            </p>
          ) : (
            <div className="divide-y divide-[#EFECE4] dark:divide-[#253B2F]">
              {appointments.map((a) => (
                <div key={a.id} className="py-3.5 space-y-2">
                  <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                    Patient {a.patient_id.slice(0, 8)}… · {a.consultation_mode} ·{' '}
                    <span className="text-[#A68438]">{a.status}</span>
                  </p>
                  <p className="text-[#5C4033] dark:text-[#C9C2B2]">{a.motif_summary}</p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => void handleDecision(a.id, 'accepted')}
                      className="px-2.5 py-1 bg-[#1B4332] text-[#F8F6F0] rounded cursor-pointer"
                    >
                      Accepter
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDecision(a.id, 'postponed')}
                      className="px-2.5 py-1 border border-[#DFDAD0] dark:border-[#2C3F33] rounded cursor-pointer"
                    >
                      Reporter
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDecision(a.id, 'refused')}
                      className="px-2.5 py-1 border border-[#8B261D]/30 text-[#8B261D] rounded cursor-pointer"
                    >
                      Refuser
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 space-y-6">
          <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-3">
            <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#A68438]" />
              Partages de position reçus ({locationShares.length})
            </h2>
            {locationShares.length === 0 ? (
              <p className="text-[#5C4033] dark:text-[#C9C2B2]">
                Aucun partage de géolocalisation volontaire actif.
              </p>
            ) : (
              locationShares.map((s) => (
                <div
                  key={s.id}
                  className="p-3 rounded-lg bg-[#F8F6F0] dark:bg-[#111411] border border-[#DFDAD0] dark:border-[#2C3F33] space-y-1"
                >
                  <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">{s.purpose}</p>
                  <p className="font-mono text-[11px] tabular-nums">
                    {s.latitude}, {s.longitude}
                  </p>
                  <p className="text-[11px] text-[#78655A] tabular-nums">
                    Expire le {formatGabonDateTime(s.expires_at)}
                  </p>
                </div>
              ))
            )}
          </div>

          <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 space-y-3">
            <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-[#1B4332] dark:text-[#A68438]" />
              Réponse messagerie privée
            </h2>
            <form onSubmit={handleReply} className="space-y-2.5">
              <select
                value={replyTarget}
                onChange={(e) => setReplyTarget(e.target.value)}
                required
                className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
              >
                <option value="">Sélectionner un patient…</option>
                {Array.from(
                  new Set([
                    ...appointments.map((a) => a.patient_id),
                    ...messages.map((m) => m.patient_id),
                  ])
                ).map((pid) => (
                  <option key={pid} value={pid}>
                    Patient {pid.slice(0, 8)}…
                  </option>
                ))}
              </select>
              <textarea
                rows={3}
                required
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="Votre réponse confidentielle…"
                className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411]"
              />
              <button
                type="submit"
                disabled={migrationPending}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#1B4332] text-[#F8F6F0] rounded-md font-medium cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                Envoyer
              </button>
            </form>
          </div>
        </div>
      </div>

      <MfaSecurityCard />
    </div>
  );
};
