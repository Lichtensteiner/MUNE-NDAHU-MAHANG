import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  CalendarDays,
  History,
  Mail,
  RefreshCw,
  Send,
  Video,
} from 'lucide-react';
import { ONLINE_CONSULTATION_STATUS_META, resolveConsultationStatus } from '../../services/patientWorkflowService';
import {
  REMINDER_OFFSET_LABELS,
  REMINDER_STATUS_META,
  fetchMyAppointmentReminders,
  fetchSpiritualAgenda,
  formatGabonDateParts,
  formatReminderReasonLabel,
  triggerDueRemindersDispatch,
  type AppointmentReminderItem,
  type SpiritualAgendaItem,
} from '../../services/reminderService';

interface SpiritualAgendaRemindersPanelProps {
  onOpenRemoteConsultation: (appointmentId: string) => void;
}

export const SpiritualAgendaRemindersPanel: React.FC<SpiritualAgendaRemindersPanelProps> = ({
  onOpenRemoteConsultation,
}) => {
  const [agenda, setAgenda] = useState<SpiritualAgendaItem[]>([]);
  const [reminders, setReminders] = useState<AppointmentReminderItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [migrationPending, setMigrationPending] = useState(false);
  const [dispatching, setDispatching] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const now = Date.now();
      const fromIso = new Date(now - 24 * 60 * 60_000).toISOString();
      const toIso = new Date(now + 30 * 24 * 60 * 60_000).toISOString();
      const [agRes, remRes] = await Promise.all([
        fetchSpiritualAgenda(fromIso, toIso),
        fetchMyAppointmentReminders(),
      ]);
      setAgenda(agRes.items);
      setReminders(remRes.items);
      setMigrationPending(agRes.migrationPending || remRes.migrationPending);
      if (agRes.error) setFeedback({ type: 'error', text: agRes.error });
      else if (remRes.error) setFeedback({ type: 'error', text: remRes.error });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const todayKey = formatGabonDateParts(new Date().toISOString()).dayKey;

  const todayAppointments = useMemo(
    () =>
      agenda.filter(
        (item) => formatGabonDateParts(item.preferred_date).dayKey === todayKey
      ),
    [agenda, todayKey]
  );

  const upcomingAppointments = useMemo(
    () =>
      agenda.filter(
        (item) => formatGabonDateParts(item.preferred_date).dayKey > todayKey
      ),
    [agenda, todayKey]
  );

  const handleDispatchNow = async () => {
    setFeedback(null);
    setDispatching(true);
    try {
      const result = await triggerDueRemindersDispatch();
      setFeedback({ type: result.ok ? 'success' : 'error', text: result.message });
      await loadAll();
    } finally {
      setDispatching(false);
    }
  };

  const renderAgendaCard = (item: SpiritualAgendaItem) => {
    const parts = formatGabonDateParts(item.preferred_date);
    const st = resolveConsultationStatus(item);
    const meta = ONLINE_CONSULTATION_STATUS_META[st];
    const isWebRtc =
      item.consultation_mode === 'remote' ||
      item.consultation_mode === 'video' ||
      item.consultation_mode === 'audio';
    const canJoin =
      isWebRtc &&
      (st === 'confirmed' || st === 'awaiting_consultation' || st === 'in_progress');
    const modeLabel =
      item.consultation_mode === 'video'
        ? 'Visioconférence'
        : item.consultation_mode === 'audio'
          ? 'Appel audio'
          : item.consultation_mode === 'whatsapp'
            ? 'WhatsApp'
            : item.consultation_mode === 'remote'
              ? 'À distance'
              : 'Présentiel à Ntoum';
    return (
      <div
        key={item.appointment_id}
        className="p-4 rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0]/60 dark:bg-[#111411] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
      >
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-[#111411] dark:text-[#F8F6F0] tabular-nums">
              {parts.timeLabel}
            </span>
            <span className="text-[#5C4033] dark:text-[#C9C2B2] capitalize">
              {parts.dateLabel}
            </span>
            <span className={`px-2 py-0.5 rounded-md border text-[10px] font-medium ${meta.badgeClass}`}>
              {meta.label}
            </span>
          </div>
          <p className="font-medium text-[#111411] dark:text-[#F8F6F0]">
            {item.patient_display_name}
            {item.linked_reference_code && (
              <span className="font-mono text-[#A68438] text-[11px] ml-2">
                {item.linked_reference_code}
              </span>
            )}
          </p>
          <p className="text-[11px] text-[#78655A]">
            {modeLabel}
            {isWebRtc && item.video_room_code ? ` · Salle ${item.video_room_code}` : ''}
            {' · '}Rappels : {item.reminders_pending_count} programmé(s), {item.reminders_sent_count} envoyé(s)
            {item.reminders_cancelled_count > 0
              ? `, ${item.reminders_cancelled_count} annulé(s)`
              : ''}
          </p>
        </div>

        {canJoin && (
          <button
            type="button"
            onClick={() => onOpenRemoteConsultation(item.appointment_id)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1B4332] text-[#F8F6F0] font-medium cursor-pointer shrink-0"
          >
            <Video className="w-3.5 h-3.5" />
            Salle vidéo
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5 text-xs">
      <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#A68438]/45 rounded-xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] inline-flex items-center gap-2">
            <CalendarDays className="w-5 h-5 text-[#1B4332] dark:text-[#A68438]" />
            Agenda et rappels
          </h2>
          <p className="text-[#5C4033] dark:text-[#C9C2B2]">
            Vue quotidienne et à venir en heure de Libreville (<span className="font-mono">Africa/Libreville</span>),
            sans affichage de contenu confidentiel. Rappels automatiques à 24 h, 1 h et 15 min pour
            chaque rendez-vous « Confirmé ».
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={dispatching || migrationPending}
            onClick={() => void handleDispatchNow()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1B4332] text-[#F8F6F0] font-medium cursor-pointer disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            {dispatching ? 'Vérification…' : 'Vérifier les rappels dus'}
          </button>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Actualiser
          </button>
        </div>
      </div>

      {migrationPending && (
        <div className="p-4 bg-[#EFECE4] dark:bg-[#161B16] border border-[#A68438]/55 rounded-xl flex items-start gap-3 text-[#5C4033] dark:text-[#C9C2B2]">
          <AlertTriangle className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
          <p>
            L’agenda et les rappels automatiques attendent l’exécution manuelle de{' '}
            <span className="font-mono">202612300001_appointment_reminders_and_cron.sql</span> dans
            Supabase SQL Editor.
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

      {/* Agenda du jour */}
      <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 space-y-3">
        <h3 className="text-lg font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
          Agenda du jour ({todayAppointments.length})
        </h3>
        {loading ? (
          <p className="text-[#78655A]">Chargement…</p>
        ) : todayAppointments.length === 0 ? (
          <p className="text-[#78655A]">Aucun rendez-vous programmé aujourd’hui.</p>
        ) : (
          <div className="space-y-2.5">{todayAppointments.map(renderAgendaCard)}</div>
        )}
      </div>

      {/* Rendez-vous à venir (30 jours) */}
      <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 space-y-3">
        <h3 className="text-lg font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
          Rendez-vous à venir (30 jours · {upcomingAppointments.length})
        </h3>
        {upcomingAppointments.length === 0 ? (
          <p className="text-[#78655A]">Aucun rendez-vous à venir sur les 30 prochains jours.</p>
        ) : (
          <div className="space-y-2.5">{upcomingAppointments.map(renderAgendaCard)}</div>
        )}
      </div>

      {/* Historique des rappels reçus / programmés */}
      <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 space-y-3">
        <h3 className="text-lg font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] inline-flex items-center gap-2">
          <History className="w-4 h-4 text-[#A68438]" />
          Mes rappels de direction ({reminders.length})
        </h3>
        {reminders.length === 0 ? (
          <p className="text-[#78655A] inline-flex items-center gap-1.5">
            <BellRing className="w-3.5 h-3.5 text-[#A68438]" />
            Aucun rappel enregistré pour votre agenda.
          </p>
        ) : (
          <div className="divide-y divide-[#EFECE4] dark:divide-[#253B2F] max-h-80 overflow-y-auto">
            {reminders.map((rem) => {
              const parts = formatGabonDateParts(rem.appointment_scheduled_for);
              const meta = REMINDER_STATUS_META[rem.status];
              return (
                <div key={rem.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-medium text-[#111411] dark:text-[#F8F6F0]">
                      {rem.consultation_type_label} · {REMINDER_OFFSET_LABELS[rem.reminder_offset_minutes]}
                    </p>
                    <p className="text-[11px] text-[#78655A] tabular-nums">
                      {parts.dateLabel} à {parts.timeLabel} ·{' '}
                      {rem.consultation_mode === 'remote' ? 'Visioconférence' : 'Présentiel'}
                      {rem.cancel_reason ? ` · ${formatReminderReasonLabel(rem.cancel_reason)}` : ''}
                    </p>
                    {rem.status === 'sent' && (
                      <p className="text-[11px] text-[#1B4332] dark:text-[#86C8A5] inline-flex items-center gap-1">
                        <Mail className="w-3 h-3" />
                        E-mail : {rem.channel_email_status === 'sent' ? 'envoyé' : rem.channel_email_status === 'skipped' ? 'non activé' : rem.channel_email_status}
                      </p>
                    )}
                  </div>
                  <span className={`px-2 py-0.5 rounded-full border text-[10px] font-medium ${meta.badgeClass}`}>
                    {meta.label}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
