import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  Calendar,
  Clock,
  History,
  Mail,
  RefreshCw,
  Video,
} from 'lucide-react';
import {
  REMINDER_OFFSET_LABELS,
  REMINDER_STATUS_META,
  fetchMyAppointmentReminders,
  formatGabonDateParts,
  formatReminderReasonLabel,
  type AppointmentReminderItem,
} from '../../services/reminderService';
import {
  formatConsultationModeShort,
  isWebRtcConsultationMode,
} from '../../utils/consultationSchedule';

interface PatientRemindersPanelProps {
  onOpenRemoteConsultation: (appointmentId: string) => void;
}

export const PatientRemindersPanel: React.FC<PatientRemindersPanelProps> = ({
  onOpenRemoteConsultation,
}) => {
  const [reminders, setReminders] = useState<AppointmentReminderItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [migrationPending, setMigrationPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadReminders = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchMyAppointmentReminders();
      setReminders(res.items);
      setMigrationPending(res.migrationPending);
      setError(res.error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReminders();
  }, [loadReminders]);

  const upcoming = reminders.filter((r) => r.status === 'pending');
  const history = reminders.filter((r) => r.status !== 'pending');

  return (
    <div className="space-y-5 text-xs">
      <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#A68438]/45 rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] inline-flex items-center gap-2">
            <BellRing className="w-5 h-5 text-[#1B4332] dark:text-[#A68438]" />
            Mes rappels automatiques
          </h2>
          <p className="text-[#5C4033] dark:text-[#C9C2B2]">
            Pour chaque rendez-vous <strong>Confirmé</strong>, trois rappels sont programmés (24 h,
            1 h et 15 min avant) en heure de Libreville (<span className="font-mono">Africa/Libreville</span>),
            sans jamais exposer de détail confidentiel.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadReminders()}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] cursor-pointer hover:border-[#A68438]"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Actualiser
        </button>
      </div>

      {migrationPending && (
        <div className="p-4 bg-[#EFECE4] dark:bg-[#161B16] border border-[#A68438]/55 rounded-xl flex items-start gap-3 text-[#5C4033] dark:text-[#C9C2B2]">
          <AlertTriangle className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
          <p>
            Les rappels automatiques attendent l’exécution manuelle des migrations{' '}
            <span className="font-mono">202612300001_appointment_reminders_and_cron.sql</span> et{' '}
            <span className="font-mono">202701090001_spiritual_consultation_upgrade.sql</span> dans
            Supabase SQL Editor.
          </p>
        </div>
      )}

      {error && (
        <div className="p-3.5 bg-[#FFF5F5] dark:bg-[#231414] border border-[#9B2C2C]/45 rounded-lg text-[#742A2A] dark:text-[#F5B7B1]">
          {error}
        </div>
      )}

      {/* Rappels programmés */}
      <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 space-y-3">
        <h3 className="text-lg font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] inline-flex items-center gap-2">
          <Calendar className="w-4 h-4 text-[#A68438]" />
          Rappels programmés ({upcoming.length})
        </h3>

        {loading ? (
          <p className="text-[#78655A]">Chargement…</p>
        ) : upcoming.length === 0 ? (
          <p className="text-[#78655A] dark:text-[#C9C2B2]">
            Aucun rappel programmé pour le moment. Les rappels s’activent automatiquement dès
            qu’un rendez-vous passe au statut « Confirmé ».
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {upcoming.map((rem) => {
              const apptParts = formatGabonDateParts(rem.appointment_scheduled_for);
              const sendParts = formatGabonDateParts(rem.scheduled_for);
              const meta = REMINDER_STATUS_META[rem.status];
              return (
                <div
                  key={rem.id}
                  className="p-4 rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0]/60 dark:bg-[#111411] space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#1B4332] dark:text-[#A68438]">
                      {REMINDER_OFFSET_LABELS[rem.reminder_offset_minutes]}
                    </span>
                    <span className={`px-2 py-0.5 rounded-full border text-[10px] font-medium ${meta.badgeClass}`}>
                      {meta.label}
                    </span>
                  </div>

                  <div className="space-y-1 text-[#111411] dark:text-[#F8F6F0]">
                    <p className="font-medium">{rem.consultation_type_label}</p>
                    <p className="capitalize">
                      <strong>Date :</strong> {apptParts.dateLabel}
                    </p>
                    <p className="tabular-nums">
                      <strong>Heure :</strong> {apptParts.timeLabel} (Libreville)
                    </p>
                    <p>
                      <strong>Mode :</strong>{' '}
                      {formatConsultationModeShort(rem.consultation_mode)}
                    </p>
                    <p className="text-[11px] text-[#78655A] inline-flex items-center gap-1 tabular-nums">
                      <Clock className="w-3 h-3" />
                      Envoi prévu : {sendParts.dateLabel} à {sendParts.timeLabel}
                    </p>
                  </div>

                  {isWebRtcConsultationMode(rem.consultation_mode) && (
                    <button
                      type="button"
                      onClick={() => onOpenRemoteConsultation(rem.appointment_id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1B4332] hover:bg-[#143326] text-[#F8F6F0] font-medium cursor-pointer"
                    >
                      <Video className="w-3.5 h-3.5" />
                      Accéder à la consultation en ligne
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Historique des notifications de rappel */}
      <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 space-y-3">
        <h3 className="text-lg font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] inline-flex items-center gap-2">
          <History className="w-4 h-4 text-[#A68438]" />
          Historique des rappels ({history.length})
        </h3>

        {history.length === 0 ? (
          <p className="text-[#78655A]">Aucun rappel envoyé ou annulé pour le moment.</p>
        ) : (
          <div className="divide-y divide-[#EFECE4] dark:divide-[#253B2F]">
            {history.map((rem) => {
              const apptParts = formatGabonDateParts(rem.appointment_scheduled_for);
              const meta = REMINDER_STATUS_META[rem.status];
              return (
                <div
                  key={rem.id}
                  className="py-3 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="space-y-0.5">
                    <p className="font-medium text-[#111411] dark:text-[#F8F6F0]">
                      {rem.consultation_type_label} · {REMINDER_OFFSET_LABELS[rem.reminder_offset_minutes]}
                    </p>
                    <p className="text-[11px] text-[#78655A] tabular-nums">
                      RDV : {apptParts.dateLabel} à {apptParts.timeLabel} ·{' '}
                      {formatConsultationModeShort(rem.consultation_mode)}
                    </p>
                    {rem.status === 'cancelled' && rem.cancel_reason && (
                      <p className="text-[11px] text-[#78655A] italic">
                        {formatReminderReasonLabel(rem.cancel_reason)}
                      </p>
                    )}
                    {rem.status === 'sent' && (
                      <p className="text-[11px] text-[#1B4332] dark:text-[#86C8A5] inline-flex items-center gap-1.5">
                        <Mail className="w-3 h-3" />
                        Interne envoyé · E-mail :{' '}
                        {rem.channel_email_status === 'sent'
                          ? 'envoyé'
                          : rem.channel_email_status === 'skipped'
                            ? 'non activé'
                            : rem.channel_email_status === 'failed'
                              ? 'échec'
                              : 'en attente'}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`px-2 py-0.5 rounded-full border text-[10px] font-medium ${meta.badgeClass}`}>
                      {meta.label}
                    </span>
                    {isWebRtcConsultationMode(rem.consultation_mode) && rem.status === 'sent' && (
                      <button
                        type="button"
                        onClick={() => onOpenRemoteConsultation(rem.appointment_id)}
                        className="px-2.5 py-1 rounded-md border border-[#1B4332]/45 text-[#1B4332] dark:text-[#86C8A5] font-medium cursor-pointer"
                      >
                        Ouvrir
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
