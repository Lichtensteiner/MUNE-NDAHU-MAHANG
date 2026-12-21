import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileWarning,
  Lock,
  MessageCircle,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  fetchMessageAccessAuditLogs,
  fetchMessageReports,
  fetchMessagingSupervisionStats,
  requestExceptionalMessageAccess,
  updateMessageReportStatus,
} from '../../services/messagingService';
import type {
  MessageAccessAuditLog,
  MessageReportItem,
  MessagingSupervisionStats,
  ReportStatus,
} from '../../types/messaging';
import { formatGabonDateTime } from '../../utils/formatters';

interface MessagingSupervisionSectionProps {
  isAdministrator: boolean;
  onFeedback: (msg: { type: 'ok' | 'err'; text: string } | null) => void;
}

const REASON_LABELS: Record<string, string> = {
  spam: 'Spam',
  harassment: 'Harcèlement',
  inappropriate: 'Contenu inapproprié',
  fraud: 'Fraude / usurpation',
  other: 'Autre motif',
};

const STATUS_LABELS: Record<ReportStatus, string> = {
  open: 'Ouvert',
  reviewing: 'En revue',
  resolved: 'Résolu',
  dismissed: 'Rejeté',
};

export const MessagingSupervisionSection: React.FC<MessagingSupervisionSectionProps> = ({
  isAdministrator,
  onFeedback,
}) => {
  const { user } = useAuth();
  const [stats, setStats] = useState<MessagingSupervisionStats | null>(null);
  const [reports, setReports] = useState<MessageReportItem[]>([]);
  const [auditLogs, setAuditLogs] = useState<MessageAccessAuditLog[]>([]);
  const [migrationPending, setMigrationPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | ReportStatus>('all');

  const [selectedReport, setSelectedReport] = useState<MessageReportItem | null>(null);
  const [adminNote, setAdminNote] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  const [accessModal, setAccessModal] = useState<MessageReportItem | null>(null);
  const [justification, setJustification] = useState('');
  const [submittingAccess, setSubmittingAccess] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [statsRes, reportsData, auditData] = await Promise.all([
        fetchMessagingSupervisionStats(),
        fetchMessageReports(80),
        isAdministrator ? fetchMessageAccessAuditLogs(40) : Promise.resolve([]),
      ]);
      setStats(statsRes.stats);
      setMigrationPending(statsRes.migrationPending);
      setReports(reportsData);
      setAuditLogs(auditData);
    } finally {
      setLoading(false);
    }
  }, [isAdministrator]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const filteredReports = useMemo(() => {
    if (statusFilter === 'all') return reports;
    return reports.filter((r) => r.status === statusFilter);
  }, [reports, statusFilter]);

  const handleUpdateReport = async (report: MessageReportItem, nextStatus: ReportStatus) => {
    if (!user) return;
    setBusyId(report.id);
    onFeedback(null);
    try {
      await updateMessageReportStatus({
        reportId: report.id,
        status: nextStatus,
        adminNote: selectedReport?.id === report.id ? adminNote : report.admin_note ?? '',
        resolvedBy: user.id,
      });
      setSelectedReport(null);
      setAdminNote('');
      await loadAll();
      onFeedback({ type: 'ok', text: `Signalement marqué « ${STATUS_LABELS[nextStatus]} ».` });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Mise à jour impossible.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleRequestAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!accessModal) return;
    setSubmittingAccess(true);
    onFeedback(null);
    try {
      await requestExceptionalMessageAccess({
        reportId: accessModal.id,
        conversationId: accessModal.conversation_id,
        justification,
      });
      setAccessModal(null);
      setJustification('');
      await loadAll();
      onFeedback({
        type: 'ok',
        text: 'Demande d’accès exceptionnel enregistrée dans le journal d’audit (aucun contenu ouvert automatiquement).',
      });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible d’enregistrer la demande.',
      });
    } finally {
      setSubmittingAccess(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Garantie de confidentialité */}
      <div className="rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] p-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="flex items-start gap-3">
          <Lock className="w-5 h-5 text-[#A68438] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h3 className="font-serif text-lg font-semibold text-[#111411] dark:text-[#F8F6F0]">
              Supervision de la messagerie privée
            </h3>
            <p className="text-xs text-[#5C4033] dark:text-[#C9C2B2] leading-relaxed max-w-3xl">
              Conformément aux règles de confidentialité de MUNE NDAHU MAHANG – C.I.T.R.A.B., les
              administrateurs ne disposent <strong>d’aucun accès automatique</strong> au contenu des
              conversations privées. Seules les statistiques agrégées et les signalements sont
              visibles ici. Toute demande d’accès exceptionnel exige une justification écrite
              horodatée et auditée.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] text-xs font-medium text-[#111411] dark:text-[#F8F6F0] hover:bg-[#EFECE4] dark:hover:bg-[#1E261E] cursor-pointer shrink-0 disabled:opacity-60"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Actualiser</span>
        </button>
      </div>

      {migrationPending && (
        <div className="rounded-xl border border-[#A68438]/45 bg-[#A68438]/10 p-4 text-xs text-[#5C4033] dark:text-[#E2C275] flex items-center gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 text-[#A68438]" />
          <span>
            Exécutez <code className="font-mono">supabase/migrations/202612260001_instant_messaging.sql</code>{' '}
            pour activer les statistiques agrégées et la modération des signalements.
          </span>
        </div>
      )}

      {/* KPI agrégés (sans aucun contenu privé) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: 'Conversations',
            value: stats?.total_conversations ?? 0,
            icon: <MessageCircle className="w-4 h-4 text-[#1B4332] dark:text-[#A3D9B1]" />,
          },
          {
            label: 'Messages échangés',
            value: stats?.total_messages ?? 0,
            icon: <CheckCircle2 className="w-4 h-4 text-[#A68438]" />,
          },
          {
            label: 'Utilisateurs actifs (30 j.)',
            value: stats?.active_users_30d ?? 0,
            icon: <Users className="w-4 h-4 text-[#1B4332] dark:text-[#A3D9B1]" />,
          },
          {
            label: 'Signalements ouverts',
            value: stats?.open_reports ?? 0,
            icon: <ShieldAlert className="w-4 h-4 text-[#8B261D] dark:text-[#F4A79E]" />,
          },
        ].map((kpi) => (
          <div
            key={kpi.label}
            className="rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] p-4"
          >
            <div className="flex items-center justify-between text-xs text-[#5C4033] dark:text-[#C9C2B2]">
              <span>{kpi.label}</span>
              {kpi.icon}
            </div>
            <p className="font-serif text-3xl font-semibold text-[#111411] dark:text-[#F8F6F0] mt-1 tabular-nums">
              {kpi.value}
            </p>
          </div>
        ))}
      </div>

      {/* Signalements & gestion des abus */}
      <div className="rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileWarning className="w-4 h-4 text-[#A68438]" />
            <h4 className="font-serif text-base font-semibold text-[#111411] dark:text-[#F8F6F0]">
              Signalements &amp; gestion des abus ({filteredReports.length})
            </h4>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {(['all', 'open', 'reviewing', 'resolved', 'dismissed'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                  statusFilter === st
                    ? 'bg-[#1B4332] text-[#F8F6F0] border-[#1B4332]'
                    : 'border-[#DFDAD0] dark:border-[#2C3F33] text-[#5C4033] dark:text-[#C9C2B2] hover:bg-[#EFECE4] dark:hover:bg-[#1E261E]'
                }`}
              >
                {st === 'all' ? 'Tous' : STATUS_LABELS[st]}
              </button>
            ))}
          </div>
        </div>

        {loading ? (
          <p className="text-xs text-[#78655A] py-6 text-center">Chargement…</p>
        ) : filteredReports.length === 0 ? (
          <div className="text-xs text-[#5C4033] dark:text-[#C9C2B2] py-8 text-center border border-dashed border-[#DFDAD0] dark:border-[#2C3F33] rounded-lg">
            Aucun signalement à afficher.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#DFDAD0] dark:border-[#2C3F33] text-[#5C4033] dark:text-[#C9C2B2]">
                  <th className="py-2.5 pr-3 font-semibold whitespace-nowrap">Date</th>
                  <th className="py-2.5 pr-3 font-semibold whitespace-nowrap">Motif</th>
                  <th className="py-2.5 pr-3 font-semibold">Détails fournis</th>
                  <th className="py-2.5 pr-3 font-semibold whitespace-nowrap">Statut</th>
                  <th className="py-2.5 font-semibold">Actions de modération</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE4] dark:divide-[#243028]">
                {filteredReports.map((rep) => (
                  <tr key={rep.id} className="align-top">
                    <td className="py-2.5 pr-3 whitespace-nowrap text-[#5C4033] dark:text-[#C9C2B2] tabular-nums">
                      {formatGabonDateTime(rep.created_at)}
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap font-medium text-[#111411] dark:text-[#F8F6F0]">
                      {REASON_LABELS[rep.reason] ?? rep.reason}
                    </td>
                    <td className="py-2.5 pr-3 text-[#5C4033] dark:text-[#C9C2B2] max-w-xs">
                      <p>{rep.details || 'Aucune précision ajoutée.'}</p>
                      {rep.admin_note && (
                        <p className="mt-1 text-[11px] text-[#1B4332] dark:text-[#A3D9B1]">
                          Note : {rep.admin_note}
                        </p>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap text-[#111411] dark:text-[#F8F6F0] font-medium">
                      {STATUS_LABELS[rep.status]}
                    </td>
                    <td className="py-2.5 space-y-1.5">
                      <div className="flex flex-wrap gap-1.5">
                        {rep.status !== 'reviewing' && (
                          <button
                            type="button"
                            disabled={busyId === rep.id}
                            onClick={() => void handleUpdateReport(rep, 'reviewing')}
                            className="px-2 py-1 rounded border border-[#DFDAD0] dark:border-[#2C3F33] text-[11px] hover:bg-[#EFECE4] dark:hover:bg-[#1E261E] cursor-pointer"
                          >
                            En revue
                          </button>
                        )}
                        {rep.status !== 'resolved' && (
                          <button
                            type="button"
                            disabled={busyId === rep.id}
                            onClick={() => {
                              setSelectedReport(rep);
                              setAdminNote(rep.admin_note ?? '');
                            }}
                            className="px-2 py-1 rounded bg-[#1B4332] text-[#F8F6F0] text-[11px] cursor-pointer"
                          >
                            Résoudre
                          </button>
                        )}
                        {rep.status !== 'dismissed' && (
                          <button
                            type="button"
                            disabled={busyId === rep.id}
                            onClick={() => void handleUpdateReport(rep, 'dismissed')}
                            className="px-2 py-1 rounded border border-[#8B261D]/35 text-[#8B261D] dark:text-[#F4A79E] text-[11px] cursor-pointer"
                          >
                            Rejeter
                          </button>
                        )}
                        {isAdministrator && rep.conversation_id && (
                          <button
                            type="button"
                            onClick={() => {
                              setAccessModal(rep);
                              setJustification('');
                            }}
                            className="px-2 py-1 rounded border border-[#A68438]/60 text-[#7A5D1F] dark:text-[#E2C275] text-[11px] cursor-pointer"
                          >
                            Accès audité
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Journal d'audit des demandes d'accès exceptionnel */}
      {isAdministrator && (
        <div className="rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] p-5 space-y-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#A68438]" />
            <h4 className="font-serif text-base font-semibold text-[#111411] dark:text-[#F8F6F0]">
              Journal d’audit des accès exceptionnels ({auditLogs.length})
            </h4>
          </div>
          {auditLogs.length === 0 ? (
            <p className="text-xs text-[#5C4033] dark:text-[#C9C2B2]">
              Aucune demande d’accès exceptionnel enregistrée.
            </p>
          ) : (
            <div className="divide-y divide-[#EFECE4] dark:divide-[#243028] text-xs">
              {auditLogs.map((log) => (
                <div key={log.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <p className="text-[#111411] dark:text-[#F8F6F0]">{log.justification}</p>
                    <p className="text-[11px] text-[#78655A] dark:text-[#A8A093] tabular-nums">
                      Statut : {log.status} · Signalement : {log.report_id?.slice(0, 8) ?? '—'}
                    </p>
                  </div>
                  <span className="text-[11px] text-[#78655A] tabular-nums shrink-0">
                    {formatGabonDateTime(log.created_at)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Modale résolution avec note */}
      {selectedReport && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] overflow-hidden shadow-xl">
            <div className="px-4 py-3 bg-[#111411] text-[#F8F6F0] flex items-center justify-between">
              <h3 className="font-serif text-base font-semibold">Clôturer le signalement</h3>
              <button
                type="button"
                onClick={() => setSelectedReport(null)}
                className="p-1 text-[#F8F6F0]/75 hover:text-[#F8F6F0] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="font-medium">Note de modération</span>
                <textarea
                  rows={3}
                  value={adminNote}
                  onChange={(e) => setAdminNote(e.target.value)}
                  placeholder="Mesure prise ou commentaire interne…"
                  className="w-full px-3 py-2 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
                />
              </label>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedReport(null)}
                  className="px-3.5 py-2 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="button"
                  onClick={() => void handleUpdateReport(selectedReport, 'resolved')}
                  className="px-4 py-2 rounded-lg bg-[#1B4332] text-[#F8F6F0] font-medium cursor-pointer"
                >
                  Marquer comme résolu
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modale demande d'accès exceptionnel audité */}
      {accessModal && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void handleRequestAccess(e)}
            className="w-full max-w-md rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] overflow-hidden shadow-xl"
          >
            <div className="px-4 py-3 bg-[#111411] text-[#F8F6F0] flex items-center justify-between">
              <h3 className="font-serif text-base font-semibold">
                Demande d’accès exceptionnel audité
              </h3>
              <button
                type="button"
                onClick={() => setAccessModal(null)}
                className="p-1 text-[#F8F6F0]/75 hover:text-[#F8F6F0] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <p className="text-[#5C4033] dark:text-[#C9C2B2] leading-relaxed">
                Cette action <strong>n’ouvre pas</strong> la conversation automatiquement. Elle
                enregistre une demande formelle, horodatée et limitée dans le journal d’audit.
              </p>
              <label className="block space-y-1">
                <span className="font-medium">Justification légale ou opérationnelle (min. 20 car.)</span>
                <textarea
                  required
                  minLength={20}
                  maxLength={1500}
                  rows={4}
                  value={justification}
                  onChange={(e) => setJustification(e.target.value)}
                  placeholder="Expliquez la nécessité impérieuse et la référence du signalement…"
                  className="w-full px-3 py-2 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
                />
              </label>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setAccessModal(null)}
                  className="px-3.5 py-2 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={submittingAccess || justification.trim().length < 20}
                  className="px-4 py-2 rounded-lg bg-[#A68438] text-[#111411] font-semibold cursor-pointer disabled:opacity-50"
                >
                  {submittingAccess ? 'Enregistrement…' : 'Enregistrer la demande'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
