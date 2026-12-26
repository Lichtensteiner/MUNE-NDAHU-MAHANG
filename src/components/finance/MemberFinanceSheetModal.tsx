import React, { useState } from 'react';
import { AlertCircle, Loader2, Pencil, Printer, X } from 'lucide-react';
import {
  DUES_STATUS_META,
  INSTITUTIONAL_STATUS_LABELS,
  INSTITUTIONAL_STATUS_LIST,
  PAYMENT_METHOD_LABELS,
  type FinanceContributorReference,
  type FinanceDuesAllocation,
  type FinanceDuesPayment,
  type FinanceMemberRef,
  type FinanceSettings,
  type InstitutionalStatus,
} from '../../types/finance';
import { updateContributorInstitutionalStatus } from '../../services/financeService';
import {
  buildMemberAnnualSheet,
  formatFcfa,
  formatPeriodLabel,
  getMemberDisplayName,
} from '../../utils/financeCalculations';
import { formatMemberNumber } from '../../utils/formatters';

interface MemberFinanceSheetModalProps {
  member: FinanceMemberRef;
  contributorReference?: FinanceContributorReference | null;
  payments: FinanceDuesPayment[];
  allocations: FinanceDuesAllocation[];
  year: number;
  settings: FinanceSettings;
  canWrite?: boolean;
  onStatusUpdated?: (message: string) => Promise<void> | void;
  onClose: () => void;
}

export const MemberFinanceSheetModal: React.FC<MemberFinanceSheetModalProps> = ({
  member,
  contributorReference = null,
  payments,
  allocations,
  year,
  settings,
  canWrite = false,
  onStatusUpdated,
  onClose,
}) => {
  const sheet = buildMemberAnnualSheet({
    member,
    contributorReference,
    payments,
    allocations,
    year,
    settings,
  });

  const memberPayments = payments
    .filter((p) => p.member_id === member.id)
    .sort((a, b) => b.payment_date.localeCompare(a.payment_date));

  const [editingStatus, setEditingStatus] = useState(false);
  const [nextStatus, setNextStatus] = useState<InstitutionalStatus>(
    contributorReference?.institutional_status ?? 'MEMBRE'
  );
  const [statusReason, setStatusReason] = useState('');
  const [savingStatus, setSavingStatus] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const handlePrint = () => {
    window.print();
  };

  const handleUpdateStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!contributorReference || !canWrite) return;
    setStatusError(null);
    if (statusReason.trim().length < 10) {
      setStatusError('Indiquez un motif détaillé (au moins 10 caractères) pour la traçabilité.');
      return;
    }
    setSavingStatus(true);
    try {
      const res = await updateContributorInstitutionalStatus({
        referenceId: contributorReference.id,
        institutionalStatus: nextStatus,
        reason: statusReason.trim(),
      });
      setEditingStatus(false);
      setStatusReason('');
      if (onStatusUpdated) {
        await onStatusUpdated(
          `Statut institutionnel mis à jour (${INSTITUTIONAL_STATUS_LABELS[res.institutionalStatus]}). La référence ${res.contributorReference} reste inchangée.`
        );
      }
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Impossible de mettre à jour le statut.');
    } finally {
      setSavingStatus(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-start justify-center overflow-y-auto p-3 sm:p-6">
      <div className="finance-print-root w-full max-w-4xl bg-[#FFFFFF] dark:bg-[#1A1F25] text-[#111411] dark:text-[#F8F6F0] border border-[#DFDAD0] dark:border-[#2E3640] rounded-xl shadow-2xl my-4 overflow-hidden">
        {/* Barre d'actions (masquée à l'impression) */}
        <div className="print:hidden flex items-center justify-between gap-3 px-5 py-3.5 border-b border-[#DFDAD0] dark:border-[#2E3640] bg-[#F8F6F0] dark:bg-[#15191E]">
          <p className="text-xs font-medium text-[#5C4033] dark:text-[#B8C0CA]">
            Fiche financière individuelle · Exercice {year}
          </p>
          <div className="flex items-center gap-2">
            {canWrite && contributorReference && (
              <button
                type="button"
                onClick={() => {
                  setNextStatus(contributorReference.institutional_status);
                  setEditingStatus((v) => !v);
                  setStatusError(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#D2D8E0] dark:border-[#2E3640] text-[#49525E] dark:text-[#B8C0CA] hover:bg-[#EFECE4] dark:hover:bg-[#252B33] cursor-pointer whitespace-nowrap"
              >
                <Pencil className="w-3.5 h-3.5" />
                {editingStatus ? 'Fermer statut' : 'Statut institutionnel'}
              </button>
            )}
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#1B4332] text-[#F8F6F0] hover:bg-[#143326] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimer la fiche
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer la fiche"
              className="p-2 rounded-lg text-[#5C4033] dark:text-[#B8C0CA] hover:bg-[#EFECE4] dark:hover:bg-[#252B33] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Formulaire de mise à jour auditée du statut institutionnel (admin uniquement) */}
        {canWrite && contributorReference && editingStatus && (
          <form
            onSubmit={handleUpdateStatus}
            className="print:hidden p-5 border-b border-[#DFDAD0] dark:border-[#2E3640] bg-[#FAF8F2] dark:bg-[#15191E] space-y-3 text-xs"
          >
            <p className="font-serif text-base font-semibold text-[#111411] dark:text-[#F8F6F0]">
              Modifier le statut institutionnel (la référence reste stable)
            </p>
            <p className="text-[11px] text-[#5C4033] dark:text-[#B8C0CA]">
              Ce statut est purement institutionnel et ne modifie jamais les droits techniques d’accès. La référence{' '}
              <strong className="font-mono">{contributorReference.contributor_reference}</strong> reste définitivement inchangée.
            </p>
            {statusError && (
              <div
                role="alert"
                className="flex items-start gap-2 p-3 rounded-lg bg-[#FCE8E6] dark:bg-[#3A1614] border border-[#DC2626]/30 text-[#8B261D] dark:text-[#FCA5A5]"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{statusError}</span>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 block">
                <span className="font-medium">Nouveau statut institutionnel *</span>
                <select
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value as InstitutionalStatus)}
                  className="w-full rounded-lg border border-[#D2D8E0] dark:border-[#2E3640] bg-[#FFFFFF] dark:bg-[#121519] px-3 py-2 text-xs"
                >
                  {INSTITUTIONAL_STATUS_LIST.map((st) => (
                    <option key={st} value={st}>
                      {INSTITUTIONAL_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1 block">
                <span className="font-medium">Motif (≥ 10 caractères) *</span>
                <input
                  type="text"
                  required
                  minLength={10}
                  maxLength={300}
                  value={statusReason}
                  onChange={(e) => setStatusReason(e.target.value)}
                  placeholder="ex. Nomination comme trésorier lors de l'assemblée"
                  className="w-full rounded-lg border border-[#D2D8E0] dark:border-[#2E3640] bg-[#FFFFFF] dark:bg-[#121519] px-3 py-2 text-xs"
                />
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingStatus(false)}
                className="px-3.5 py-2 rounded-lg border border-[#D2D8E0] dark:border-[#2E3640] cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={savingStatus}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1B4332] text-[#F8F6F0] hover:bg-[#143326] disabled:opacity-50 cursor-pointer"
              >
                {savingStatus && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Mettre à jour le statut
              </button>
            </div>
          </form>
        )}

        {/* Contenu officiel imprimable */}
        <div className="p-6 sm:p-8 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b-2 border-[#1B4332]">
            <div>
              <p className="text-[11px] font-medium text-[#A68438]">
                MUNE NDAHU MAHANG · C.I.T.R.A.B. (Ntoum, Gabon)
              </p>
              <h2 className="font-serif text-2xl sm:text-3xl font-semibold mt-1">
                {getMemberDisplayName(member)}
              </h2>
              <p className="text-xs text-[#5C4033] dark:text-[#B8C0CA] mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                {contributorReference ? (
                  <>
                    <span className="font-mono font-semibold text-[#1B4332] dark:text-[#E2C374]">
                      {contributorReference.contributor_reference}
                    </span>
                    <span>
                      · {INSTITUTIONAL_STATUS_LABELS[contributorReference.institutional_status]}
                    </span>
                    <span>· {formatMemberNumber(member.member_number)}</span>
                  </>
                ) : (
                  <span>{formatMemberNumber(member.member_number)}</span>
                )}
                {member.email ? <span>· {member.email}</span> : null}
                <span>{`· Cotisation mensuelle : ${formatFcfa(settings.monthly_dues_fcfa)}`}</span>
              </p>
            </div>
            <div className="text-left sm:text-right text-xs text-[#5C4033] dark:text-[#B8C0CA] tabular-nums">
              <p>Exercice : <strong className="text-[#111411] dark:text-[#F8F6F0]">{year}</strong></p>
              <p>Édité le {new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' }).format(new Date())}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
            <div className="p-3.5 rounded-lg bg-[#F8F6F0] dark:bg-[#222830] border border-[#DFDAD0] dark:border-[#2E3640]">
              <p className="text-[#78655A] dark:text-[#8C96A3]">Attendu ({year})</p>
              <p className="font-serif text-xl font-semibold mt-1">{formatFcfa(sheet.totalExpectedFcfa)}</p>
            </div>
            <div className="p-3.5 rounded-lg bg-[#E6F4EC] dark:bg-[#132C20] border border-[#1B4332]/20">
              <p className="text-[#1B4332] dark:text-[#6EE7B7]">Total versé</p>
              <p className="font-serif text-xl font-semibold text-[#1B4332] dark:text-[#6EE7B7] mt-1">
                {formatFcfa(sheet.totalPaidFcfa)}
              </p>
            </div>
            <div className="p-3.5 rounded-lg bg-[#F8F6F0] dark:bg-[#222830] border border-[#DFDAD0] dark:border-[#2E3640]">
              <p className="text-[#78655A] dark:text-[#8C96A3]">Reste dû ({year})</p>
              <p className="font-serif text-xl font-semibold text-[#8B261D] dark:text-[#FCA5A5] mt-1">
                {formatFcfa(sheet.totalRemainingFcfa)}
              </p>
            </div>
            <div className="p-3.5 rounded-lg bg-[#F8F6F0] dark:bg-[#222830] border border-[#DFDAD0] dark:border-[#2E3640]">
              <p className="text-[#78655A] dark:text-[#8C96A3]">Retards · Régularisés</p>
              <p className="font-serif text-xl font-semibold mt-1">
                {sheet.lateMonthsCount} · {sheet.regularizationsCount}
              </p>
            </div>
          </div>

          {/* Tableau des 12 mois */}
          <div className="space-y-2">
            <h3 className="font-serif text-lg font-semibold">
              Suivi mensuel des cotisations ({year})
            </h3>
            <div className="overflow-x-auto border border-[#DFDAD0] dark:border-[#2E3640] rounded-lg">
              <table className="w-full text-xs">
                <thead className="bg-[#F8F6F0] dark:bg-[#222830] text-[#5C4033] dark:text-[#B8C0CA]">
                  <tr>
                    <th className="text-left px-3 py-2.5 font-semibold">Mois</th>
                    <th className="text-right px-3 py-2.5 font-semibold">Attendu</th>
                    <th className="text-right px-3 py-2.5 font-semibold">Versé</th>
                    <th className="text-right px-3 py-2.5 font-semibold">Reste</th>
                    <th className="text-left px-3 py-2.5 font-semibold">Dernier paiement</th>
                    <th className="text-left px-3 py-2.5 font-semibold">Statut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFECE4] dark:divide-[#2E3640] tabular-nums">
                  {sheet.rows.map((row) => {
                    const meta = DUES_STATUS_META[row.status];
                    return (
                      <tr key={row.month}>
                        <td className="px-3 py-2 font-medium">{formatPeriodLabel(row.year, row.month)}</td>
                        <td className="px-3 py-2 text-right">{formatFcfa(row.expectedFcfa)}</td>
                        <td className="px-3 py-2 text-right font-medium text-[#1B4332] dark:text-[#6EE7B7]">
                          {formatFcfa(row.paidFcfa)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          {row.remainingFcfa > 0 ? formatFcfa(row.remainingFcfa) : '—'}
                        </td>
                        <td className="px-3 py-2">{row.lastPaymentDate ?? '—'}</td>
                        <td className={`px-3 py-2 font-medium ${meta.textClass}`}>
                          {meta.label}
                          {row.hasPostClosingRegularization ? ' (post-clôture)' : ''}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Historique des versements */}
          <div className="space-y-2">
            <h3 className="font-serif text-lg font-semibold">
              Historique complet des versements ({memberPayments.length})
            </h3>
            {memberPayments.length === 0 ? (
              <p className="text-xs text-[#78655A] dark:text-[#8C96A3]">
                Aucun versement enregistré pour ce membre.
              </p>
            ) : (
              <div className="overflow-x-auto border border-[#DFDAD0] dark:border-[#2E3640] rounded-lg">
                <table className="w-full text-xs">
                  <thead className="bg-[#F8F6F0] dark:bg-[#222830] text-[#5C4033] dark:text-[#B8C0CA]">
                    <tr>
                      <th className="text-left px-3 py-2.5 font-semibold">Reçu</th>
                      <th className="text-left px-3 py-2.5 font-semibold">Date réelle</th>
                      <th className="text-right px-3 py-2.5 font-semibold">Montant</th>
                      <th className="text-left px-3 py-2.5 font-semibold">Mode</th>
                      <th className="text-left px-3 py-2.5 font-semibold">Référence</th>
                      <th className="text-left px-3 py-2.5 font-semibold">État</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE4] dark:divide-[#2E3640] tabular-nums">
                    {memberPayments.map((p) => (
                      <tr key={p.id} className={p.status === 'voided' ? 'opacity-55 line-through' : ''}>
                        <td className="px-3 py-2 font-mono text-[11px]">{p.receipt_number}</td>
                        <td className="px-3 py-2">{p.payment_date}</td>
                        <td className="px-3 py-2 text-right font-semibold">{formatFcfa(p.total_amount_fcfa)}</td>
                        <td className="px-3 py-2">{PAYMENT_METHOD_LABELS[p.payment_method]}</td>
                        <td className="px-3 py-2">{p.transaction_reference ?? '—'}</td>
                        <td className="px-3 py-2">
                          {p.status === 'voided'
                            ? `Annulé (${p.void_reason ?? 'motif tracé'})`
                            : p.recorded_after_closing
                            ? 'Régularisé après clôture'
                            : 'Validé'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
