import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Printer, RefreshCw } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { fetchMyMemberFinanceData } from '../../services/financeService';
import {
  DUES_STATUS_META,
  INSTITUTIONAL_STATUS_LABELS,
  PAYMENT_METHOD_LABELS,
  RECONCILIATION_STATUS_META,
  type FinanceContributorReference,
  type FinanceDuesAllocation,
  type FinanceDuesPayment,
  type FinanceMemberRef,
  type FinanceSettings,
} from '../../types/finance';
import {
  DEFAULT_FINANCE_SETTINGS,
  buildMemberAnnualSheet,
  formatFcfa,
  formatPeriodLabel,
  getCurrentGabonYearMonth,
} from '../../utils/financeCalculations';
import { MemberFinanceSheetModal } from './MemberFinanceSheetModal';
import { OfficialPaymentChannelsCard } from './OfficialPaymentChannelsCard';

export const MemberDuesPanel: React.FC = () => {
  const { user, profile } = useAuth();
  const currentYm = useMemo(() => getCurrentGabonYearMonth(), []);
  const [selectedYear, setSelectedYear] = useState(currentYm.year);
  const [loading, setLoading] = useState(true);
  const [migrationPending, setMigrationPending] = useState(false);
  const [settings, setSettings] = useState<FinanceSettings>(DEFAULT_FINANCE_SETTINGS);
  const [contributorReference, setContributorReference] = useState<FinanceContributorReference | null>(null);
  const [payments, setPayments] = useState<FinanceDuesPayment[]>([]);
  const [allocations, setAllocations] = useState<FinanceDuesAllocation[]>([]);
  const [showSheet, setShowSheet] = useState(false);

  const loadData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const res = await fetchMyMemberFinanceData(user.id);
      setMigrationPending(res.migrationPending);
      setSettings(res.settings);
      setContributorReference(res.contributorReference);
      setPayments(res.payments);
      setAllocations(res.allocations);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const selfMember: FinanceMemberRef | null = user
    ? {
        id: user.id,
        full_name: profile?.full_name ?? null,
        email: profile?.email ?? user.email ?? null,
        member_number: profile?.member_number ?? null,
        account_status: profile?.account_status ?? 'active',
        created_at: profile?.created_at ?? new Date().toISOString(),
      }
    : null;

  const sheet = useMemo(() => {
    if (!selfMember) return null;
    return buildMemberAnnualSheet({
      member: selfMember,
      contributorReference,
      payments,
      allocations,
      year: selectedYear,
      settings,
    });
  }, [selfMember, contributorReference, payments, allocations, selectedYear, settings]);

  if (!user || !selfMember) return null;

  return (
    <div className="space-y-6">
      <div className="bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-xl p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs text-[var(--ws-text-subtle)]">
            Situation personnelle confidentielle · MUNE NDAHU MAHANG (C.I.T.R.A.B.)
          </p>
          <h2 className="font-serif text-2xl font-semibold text-[var(--ws-text)] mt-0.5">
            Mes cotisations mensuelles
          </h2>
          <p className="text-xs text-[var(--ws-text-muted)] mt-1">
            Cotisation mensuelle : <strong className="tabular-nums">{formatFcfa(settings.monthly_dues_fcfa)}</strong> · Période normale du {settings.payment_window_start_day} au {settings.payment_deadline_day} de chaque mois.
          </p>
          {contributorReference && (
            <p className="text-xs text-[var(--ws-text-subtle)] mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>
                Référence contributeur :{' '}
                <strong className="font-mono text-[#1B4332] dark:text-[#E2C374]">
                  {contributorReference.contributor_reference}
                </strong>
              </span>
              <span>
                · Statut :{' '}
                <strong className="text-[var(--ws-text)]">
                  {INSTITUTIONAL_STATUS_LABELS[contributorReference.institutional_status]}
                </strong>
              </span>
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Année"
            value={selectedYear}
            onChange={(e) => setSelectedYear(Number(e.target.value))}
            className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2 text-xs tabular-nums"
          >
            {[currentYm.year - 1, currentYm.year, currentYm.year + 1].map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg border border-[var(--ws-border)] hover:bg-[var(--ws-surface-muted)] cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualiser
          </button>
          <button
            type="button"
            onClick={() => setShowSheet(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#1B4332] text-[#F8F6F0] hover:bg-[#143326] cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Imprimer ma fiche
          </button>
        </div>
      </div>

      <OfficialPaymentChannelsCard settings={settings} compact />

      {migrationPending && (
        <div className="p-4 rounded-xl bg-[#FEF3C7] dark:bg-[#3A2A08] border border-[#D97706]/30 text-xs text-[#9A6700] dark:text-[#F2CC60] flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <p>
            Le suivi des cotisations sera visible dès activation de la migration SQL financière par l’administration.
          </p>
        </div>
      )}

      {sheet && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs tabular-nums">
            <div className="p-4 rounded-xl bg-[var(--ws-surface)] border border-[var(--ws-border)]">
              <p className="text-[var(--ws-text-subtle)]">Total attendu ({selectedYear})</p>
              <p className="font-serif text-2xl font-semibold text-[var(--ws-text)] mt-1">
                {formatFcfa(sheet.totalExpectedFcfa)}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-[var(--ws-surface)] border border-[var(--ws-border)]">
              <p className="text-[var(--ws-text-subtle)]">Total versé</p>
              <p className="font-serif text-2xl font-semibold text-[#1B4332] dark:text-[#6EE7B7] mt-1">
                {formatFcfa(sheet.totalPaidFcfa)}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-[var(--ws-surface)] border border-[var(--ws-border)]">
              <p className="text-[var(--ws-text-subtle)]">Reste à régler</p>
              <p className="font-serif text-2xl font-semibold text-[#8B261D] dark:text-[#FCA5A5] mt-1">
                {formatFcfa(sheet.totalRemainingFcfa)}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-[var(--ws-surface)] border border-[var(--ws-border)]">
              <p className="text-[var(--ws-text-subtle)]">Mois en retard</p>
              <p className="font-serif text-2xl font-semibold text-[#A68438] mt-1">
                {sheet.lateMonthsCount}
              </p>
            </div>
          </div>

          <div className="bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--ws-border)]">
              <h3 className="font-serif text-lg font-semibold text-[var(--ws-text)]">
                Calendrier de mes cotisations ({selectedYear})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[var(--ws-surface-muted)] text-[var(--ws-text-muted)]">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">Mois</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Attendu</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Versé</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Reste</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Dernier versement</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Statut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ws-border)] tabular-nums">
                  {sheet.rows.map((row) => {
                    const meta = DUES_STATUS_META[row.status];
                    return (
                      <tr key={row.month} className="hover:bg-[var(--ws-surface-muted)]/50">
                        <td className="px-4 py-2.5 font-medium">{formatPeriodLabel(row.year, row.month)}</td>
                        <td className="px-4 py-2.5 text-right">{formatFcfa(row.expectedFcfa)}</td>
                        <td className="px-4 py-2.5 text-right font-medium text-[#1B4332] dark:text-[#6EE7B7]">
                          {formatFcfa(row.paidFcfa)}
                          {row.pendingVerificationFcfa > 0 && (
                            <span className="block text-[10px] font-normal text-[#9A6700] dark:text-[#F2CC60]">
                              + {formatFcfa(row.pendingVerificationFcfa)} à vérifier
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          {row.remainingFcfa > 0 ? formatFcfa(row.remainingFcfa) : '—'}
                        </td>
                        <td className="px-4 py-2.5">{row.lastPaymentDate ?? '—'}</td>
                        <td className={`px-4 py-2.5 font-medium ${meta.textClass}`}>{meta.label}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--ws-border)]">
              <h3 className="font-serif text-lg font-semibold text-[var(--ws-text)]">
                Historique de mes versements ({payments.length})
              </h3>
            </div>
            {payments.length === 0 ? (
              <p className="p-5 text-xs text-[var(--ws-text-subtle)]">
                Aucun versement enregistré sur votre compte pour le moment.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[var(--ws-surface-muted)] text-[var(--ws-text-muted)]">
                    <tr>
                      <th className="text-left px-4 py-2.5 font-semibold">Reçu</th>
                      <th className="text-left px-4 py-2.5 font-semibold">Date</th>
                      <th className="text-right px-4 py-2.5 font-semibold">Montant</th>
                      <th className="text-left px-4 py-2.5 font-semibold">Mode</th>
                      <th className="text-left px-4 py-2.5 font-semibold">État</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--ws-border)] tabular-nums">
                    {payments.map((p) => {
                      const recStatus = p.reconciliation_status ?? 'pending_verification';
                      const recMeta = RECONCILIATION_STATUS_META[recStatus];
                      return (
                        <tr key={p.id} className={p.status === 'voided' ? 'opacity-55 line-through' : ''}>
                          <td className="px-4 py-2.5 font-mono text-[11px]">{p.receipt_number}</td>
                          <td className="px-4 py-2.5">{p.payment_date}</td>
                          <td className="px-4 py-2.5 text-right font-semibold">{formatFcfa(p.total_amount_fcfa)}</td>
                          <td className="px-4 py-2.5">
                            {PAYMENT_METHOD_LABELS[p.payment_method]}
                            {p.transaction_reference ? ` · ${p.transaction_reference}` : ''}
                          </td>
                          <td className={`px-4 py-2.5 font-medium ${p.status === 'voided' ? 'text-[var(--ws-text-subtle)]' : recMeta.textClass}`}>
                            {p.status === 'voided' ? 'Annulé' : recMeta.label}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {showSheet && (
        <MemberFinanceSheetModal
          member={selfMember}
          contributorReference={contributorReference}
          payments={payments}
          allocations={allocations}
          year={selectedYear}
          settings={settings}
          onClose={() => setShowSheet(false)}
        />
      )}
    </div>
  );
};
