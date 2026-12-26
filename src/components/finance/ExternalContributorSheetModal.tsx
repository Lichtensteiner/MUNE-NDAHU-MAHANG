import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Pencil,
  Phone,
  Printer,
  UserCheck,
  X,
} from 'lucide-react';
import {
  DUES_STATUS_META,
  INSTITUTIONAL_STATUS_LABELS,
  INSTITUTIONAL_STATUS_LIST,
  PAYMENT_METHOD_LABELS,
  RECONCILIATION_STATUS_META,
  type FinanceContributorReference,
  type FinanceDuesAllocation,
  type FinanceDuesPayment,
  type FinanceEvent,
  type FinanceEventContribution,
  type FinanceExternalContributor,
  type FinanceSettings,
  type InstitutionalStatus,
} from '../../types/finance';
import {
  buildMemberAnnualSheet,
  formatFcfa,
  formatPeriodLabel,
  getExternalContributorDisplayName,
} from '../../utils/financeCalculations';
import {
  updateContributorInstitutionalStatus,
  updateExternalContributor,
} from '../../services/financeService';

interface ExternalContributorSheetModalProps {
  externalContributor: FinanceExternalContributor;
  contributorReference?: FinanceContributorReference | null;
  payments: FinanceDuesPayment[];
  allocations: FinanceDuesAllocation[];
  events: FinanceEvent[];
  eventContributions: FinanceEventContribution[];
  year: number;
  settings: FinanceSettings;
  canWrite: boolean;
  onClose: () => void;
  onUpdated: (message: string) => Promise<void> | void;
  onRecordPayment?: () => void;
}

export const ExternalContributorSheetModal: React.FC<ExternalContributorSheetModalProps> = ({
  externalContributor,
  contributorReference = null,
  payments,
  allocations,
  events,
  eventContributions,
  year,
  settings,
  canWrite,
  onClose,
  onUpdated,
  onRecordPayment,
}) => {
  const sheet = buildMemberAnnualSheet({
    externalContributor,
    contributorReference,
    payments,
    allocations,
    year,
    settings,
  });

  const extPayments = payments
    .filter((p) => p.external_contributor_id === externalContributor.id)
    .sort((a, b) => b.payment_date.localeCompare(a.payment_date));

  const extEventContribs = eventContributions
    .filter((c) => c.external_contributor_id === externalContributor.id)
    .sort((a, b) => b.contribution_date.localeCompare(a.contribution_date));

  const eventMap = new Map(events.map((e) => [e.id, e]));

  const pendingDuesFcfa = extPayments
    .filter(
      (p) =>
        p.status === 'recorded' &&
        (p.reconciliation_status ?? 'pending_verification') === 'pending_verification'
    )
    .reduce((s, p) => s + Math.round(p.total_amount_fcfa), 0);

  const verifiedEventTotalFcfa = extEventContribs
    .filter((c) => c.status === 'recorded' && c.reconciliation_status === 'verified')
    .reduce((s, c) => s + Math.round(c.amount_fcfa), 0);

  const [editing, setEditing] = useState(false);
  const [lastName, setLastName] = useState(externalContributor.last_name);
  const [firstName, setFirstName] = useState(externalContributor.first_name);
  const [phone, setPhone] = useState(externalContributor.phone ?? '');
  const [notes, setNotes] = useState(externalContributor.notes ?? '');
  const [institutionalStatus, setInstitutionalStatus] = useState<InstitutionalStatus>(
    contributorReference?.institutional_status ?? 'MEMBRE'
  );
  const [isActive, setIsActive] = useState(externalContributor.is_active !== false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handlePrint = () => {
    window.print();
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!lastName.trim() || !firstName.trim()) {
      setError('Le nom et le prénom sont obligatoires.');
      return;
    }
    if (reason.trim().length < 10) {
      setError('Indiquez un motif de modification d’au moins 10 caractères pour la traçabilité.');
      return;
    }
    setSaving(true);
    try {
      await updateExternalContributor({
        id: externalContributor.id,
        lastName: lastName.trim(),
        firstName: firstName.trim(),
        phone: phone.trim(),
        notes: notes.trim(),
        isActive,
        reason: reason.trim(),
      });
      if (
        contributorReference &&
        institutionalStatus !== contributorReference.institutional_status
      ) {
        await updateContributorInstitutionalStatus({
          referenceId: contributorReference.id,
          institutionalStatus,
          reason: reason.trim(),
        });
      }
      setEditing(false);
      setReason('');
      const displayRef =
        contributorReference?.contributor_reference ?? externalContributor.contributor_code;
      await onUpdated(
        `Fiche de ${firstName.trim()} ${lastName.trim()} (${displayRef}) mise à jour avec traçabilité. La référence reste inchangée.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de mettre à jour la fiche.');
    } finally {
      setSaving(false);
    }
  };

  const createdDateLabel = externalContributor.created_at
    ? new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' }).format(
        new Date(externalContributor.created_at)
      )
    : '—';

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-start justify-center overflow-y-auto p-3 sm:p-6">
      <div className="finance-print-root w-full max-w-4xl bg-[#FFFFFF] dark:bg-[#1A1F25] text-[#111411] dark:text-[#F8F6F0] border border-[#DFDAD0] dark:border-[#2E3640] rounded-xl shadow-2xl my-4 overflow-hidden">
        {/* Barre d'actions (masquée à l'impression) */}
        <div className="print:hidden flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 border-b border-[#DFDAD0] dark:border-[#2E3640] bg-[#F8F6F0] dark:bg-[#15191E]">
          <p className="text-xs font-medium text-[#5C4033] dark:text-[#B8C0CA]">
            Fiche contributeur externe · Exercice {year}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {canWrite && onRecordPayment && externalContributor.is_active !== false && (
              <button
                type="button"
                onClick={onRecordPayment}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#1B4332] text-[#1B4332] dark:text-[#6EE7B7] dark:border-[#6EE7B7]/40 hover:bg-[#E6F4EC] dark:hover:bg-[#132C20] cursor-pointer whitespace-nowrap"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Encaisser
              </button>
            )}
            {canWrite && (
              <button
                type="button"
                onClick={() => {
                  setEditing((v) => !v);
                  setError(null);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#D2D8E0] dark:border-[#2E3640] text-[#49525E] dark:text-[#B8C0CA] hover:bg-[#EFECE4] dark:hover:bg-[#252B33] cursor-pointer whitespace-nowrap"
              >
                <Pencil className="w-3.5 h-3.5" />
                {editing ? 'Fermer l’édition' : 'Modifier'}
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

        {/* Formulaire d'édition traçable (admin uniquement) */}
        {canWrite && editing && (
          <form
            onSubmit={handleSave}
            className="print:hidden p-5 border-b border-[#DFDAD0] dark:border-[#2E3640] bg-[#FAF8F2] dark:bg-[#15191E] space-y-4 text-xs"
          >
            <p className="font-serif text-base font-semibold text-[#111411] dark:text-[#F8F6F0]">
              Corriger les informations du contributeur externe
            </p>
            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 p-3 rounded-lg bg-[#FCE8E6] dark:bg-[#3A1614] border border-[#DC2626]/30 text-[#8B261D] dark:text-[#FCA5A5]"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="space-y-1 block">
                <span className="font-medium text-[#1D2228] dark:text-[#EEF1F4]">Nom *</span>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  className="w-full rounded-lg border border-[#D2D8E0] dark:border-[#2E3640] bg-[#FFFFFF] dark:bg-[#121519] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#1B4332]"
                />
              </label>
              <label className="space-y-1 block">
                <span className="font-medium text-[#1D2228] dark:text-[#EEF1F4]">Prénom *</span>
                <input
                  type="text"
                  required
                  maxLength={100}
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  className="w-full rounded-lg border border-[#D2D8E0] dark:border-[#2E3640] bg-[#FFFFFF] dark:bg-[#121519] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#1B4332]"
                />
              </label>
              <label className="space-y-1 block">
                <span className="font-medium text-[#1D2228] dark:text-[#EEF1F4]">
                  Téléphone (facultatif)
                </span>
                <input
                  type="tel"
                  maxLength={40}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="ex. 077000000"
                  className="w-full rounded-lg border border-[#D2D8E0] dark:border-[#2E3640] bg-[#FFFFFF] dark:bg-[#121519] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#1B4332]"
                />
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {contributorReference && (
                <label className="space-y-1 block">
                  <span className="font-medium text-[#1D2228] dark:text-[#EEF1F4]">
                    Statut institutionnel (référence figée :{' '}
                    <span className="font-mono">{contributorReference.contributor_reference}</span>)
                  </span>
                  <select
                    value={institutionalStatus}
                    onChange={(e) => setInstitutionalStatus(e.target.value as InstitutionalStatus)}
                    className="w-full rounded-lg border border-[#D2D8E0] dark:border-[#2E3640] bg-[#FFFFFF] dark:bg-[#121519] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#1B4332]"
                  >
                    {INSTITUTIONAL_STATUS_LIST.map((st) => (
                      <option key={st} value={st}>
                        {INSTITUTIONAL_STATUS_LABELS[st]}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="space-y-1 block">
                <span className="font-medium text-[#1D2228] dark:text-[#EEF1F4]">
                  Note administrative (facultatif)
                </span>
                <input
                  type="text"
                  maxLength={400}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Précision utile pour le trésorier"
                  className="w-full rounded-lg border border-[#D2D8E0] dark:border-[#2E3640] bg-[#FFFFFF] dark:bg-[#121519] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#1B4332]"
                />
              </label>
            </div>
            <div className="grid grid-cols-1 gap-3">
              <label className="space-y-1 block">
                <span className="font-medium text-[#1D2228] dark:text-[#EEF1F4]">
                  Motif de la modification (≥ 10 caractères) *
                </span>
                <input
                  type="text"
                  required
                  minLength={10}
                  maxLength={300}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="ex. Correction orthographique du nom et ajout du numéro"
                  className="w-full rounded-lg border border-[#D2D8E0] dark:border-[#2E3640] bg-[#FFFFFF] dark:bg-[#121519] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#1B4332]"
                />
              </label>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isActive}
                  onChange={(e) => setIsActive(e.target.checked)}
                  className="rounded border-[#A68438] text-[#1B4332] focus:ring-[#1B4332]"
                />
                <span className="text-[#1D2228] dark:text-[#EEF1F4]">
                  Contributeur actif dans le suivi mensuel des cotisations
                </span>
              </label>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="px-3.5 py-2 rounded-lg border border-[#D2D8E0] dark:border-[#2E3640] text-[#49525E] dark:text-[#B8C0CA] hover:bg-[#EFECE4] dark:hover:bg-[#252B33] cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1B4332] text-[#F8F6F0] hover:bg-[#143326] disabled:opacity-50 cursor-pointer"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Enregistrer la correction
                </button>
              </div>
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
                {getExternalContributorDisplayName(externalContributor)}
              </h2>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#5C4033] dark:text-[#B8C0CA] mt-1.5">
                <span className="inline-flex items-center gap-1 font-medium text-[#7A5E1D] dark:text-[#E7CA7C]">
                  <UserCheck className="w-3.5 h-3.5" />
                  Contributeur externe (sans compte plateforme)
                </span>
                {contributorReference ? (
                  <>
                    <span className="font-mono font-semibold text-[#1B4332] dark:text-[#E2C374] text-[11px]">
                      {contributorReference.contributor_reference}
                    </span>
                    <span className="font-medium text-[#111411] dark:text-[#F8F6F0]">
                      Statut : {INSTITUTIONAL_STATUS_LABELS[contributorReference.institutional_status]}
                    </span>
                  </>
                ) : (
                  <span className="font-mono text-[11px]">{externalContributor.contributor_code}</span>
                )}
                {externalContributor.phone && (
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Phone className="w-3 h-3" />
                    {externalContributor.phone}
                  </span>
                )}
                <span>Enregistré le {createdDateLabel}</span>
                {externalContributor.is_active === false && (
                  <span className="font-medium text-[#8B261D] dark:text-[#FCA5A5]">Inactif</span>
                )}
              </div>
              {externalContributor.notes && (
                <p className="text-xs text-[#687380] dark:text-[#8C96A3] mt-1">
                  Note : {externalContributor.notes}
                </p>
              )}
            </div>
            <div className="text-left sm:text-right text-xs text-[#5C4033] dark:text-[#B8C0CA] tabular-nums">
              <p>
                Exercice : <strong className="text-[#111411] dark:text-[#F8F6F0]">{year}</strong>
              </p>
              <p>
                Cotisation mensuelle : {formatFcfa(settings.monthly_dues_fcfa)}
              </p>
              <p>
                Édité le {new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' }).format(new Date())}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
            <div className="p-3.5 rounded-lg bg-[#F8F6F0] dark:bg-[#222830] border border-[#DFDAD0] dark:border-[#2E3640]">
              <p className="text-[#78655A] dark:text-[#8C96A3]">Attendu ({year})</p>
              <p className="font-serif text-xl font-semibold mt-1">
                {formatFcfa(sheet.totalExpectedFcfa)}
              </p>
            </div>
            <div className="p-3.5 rounded-lg bg-[#E6F4EC] dark:bg-[#132C20] border border-[#1B4332]/20">
              <p className="text-[#1B4332] dark:text-[#6EE7B7]">Total versé vérifié</p>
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
              <p className="text-[#78655A] dark:text-[#8C96A3]">
                {pendingDuesFcfa > 0 ? 'À vérifier' : 'Contributions evt.'}
              </p>
              <p className="font-serif text-xl font-semibold mt-1">
                {pendingDuesFcfa > 0
                  ? formatFcfa(pendingDuesFcfa)
                  : formatFcfa(verifiedEventTotalFcfa)}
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
                        <td className="px-3 py-2 font-medium">
                          {formatPeriodLabel(row.year, row.month)}
                        </td>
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
                          {row.pendingVerificationFcfa > 0
                            ? ` · ${formatFcfa(row.pendingVerificationFcfa)} en attente`
                            : ''}
                          {row.hasPostClosingRegularization ? ' (post-clôture)' : ''}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Historique des versements de cotisations */}
          <div className="space-y-2">
            <h3 className="font-serif text-lg font-semibold">
              Historique complet des versements de cotisations ({extPayments.length})
            </h3>
            {extPayments.length === 0 ? (
              <p className="text-xs text-[#78655A] dark:text-[#8C96A3]">
                Aucun versement de cotisation enregistré pour ce contributeur externe.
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
                    {extPayments.map((p) => {
                      const recStatus = p.reconciliation_status ?? 'pending_verification';
                      const recMeta = RECONCILIATION_STATUS_META[recStatus];
                      return (
                        <tr
                          key={p.id}
                          className={p.status === 'voided' ? 'opacity-55 line-through' : ''}
                        >
                          <td className="px-3 py-2 font-mono text-[11px]">{p.receipt_number}</td>
                          <td className="px-3 py-2">{p.payment_date}</td>
                          <td className="px-3 py-2 text-right font-semibold">
                            {formatFcfa(p.total_amount_fcfa)}
                          </td>
                          <td className="px-3 py-2">{PAYMENT_METHOD_LABELS[p.payment_method]}</td>
                          <td className="px-3 py-2">{p.transaction_reference ?? '—'}</td>
                          <td className="px-3 py-2">
                            {p.status === 'voided' ? (
                              `Annulé (${p.void_reason ?? 'motif tracé'})`
                            ) : (
                              <span className={recMeta.textClass}>{recMeta.label}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Historique des contributions exceptionnelles */}
          <div className="space-y-2">
            <h3 className="font-serif text-lg font-semibold">
              Contributions exceptionnelles ({extEventContribs.length})
            </h3>
            {extEventContribs.length === 0 ? (
              <p className="text-xs text-[#78655A] dark:text-[#8C96A3]">
                Aucune contribution exceptionnelle enregistrée pour ce contributeur externe.
              </p>
            ) : (
              <div className="overflow-x-auto border border-[#DFDAD0] dark:border-[#2E3640] rounded-lg">
                <table className="w-full text-xs">
                  <thead className="bg-[#F8F6F0] dark:bg-[#222830] text-[#5C4033] dark:text-[#B8C0CA]">
                    <tr>
                      <th className="text-left px-3 py-2.5 font-semibold">Réf.</th>
                      <th className="text-left px-3 py-2.5 font-semibold">Date</th>
                      <th className="text-left px-3 py-2.5 font-semibold">Événement</th>
                      <th className="text-right px-3 py-2.5 font-semibold">Montant</th>
                      <th className="text-left px-3 py-2.5 font-semibold">Mode</th>
                      <th className="text-left px-3 py-2.5 font-semibold">État</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#EFECE4] dark:divide-[#2E3640] tabular-nums">
                    {extEventContribs.map((c) => {
                      const recStatus = c.reconciliation_status ?? 'pending_verification';
                      const recMeta = RECONCILIATION_STATUS_META[recStatus];
                      return (
                        <tr
                          key={c.id}
                          className={c.status === 'voided' ? 'opacity-55 line-through' : ''}
                        >
                          <td className="px-3 py-2 font-mono text-[11px]">{c.reference_number}</td>
                          <td className="px-3 py-2">{c.contribution_date}</td>
                          <td className="px-3 py-2">
                            {c.finance_event_id
                              ? eventMap.get(c.finance_event_id)?.title ?? 'Événement'
                              : 'Contribution libre'}
                          </td>
                          <td className="px-3 py-2 text-right font-semibold">
                            {formatFcfa(c.amount_fcfa)}
                          </td>
                          <td className="px-3 py-2">{PAYMENT_METHOD_LABELS[c.payment_method]}</td>
                          <td className="px-3 py-2">
                            {c.status === 'voided' ? (
                              `Annulé (${c.void_reason ?? 'motif tracé'})`
                            ) : (
                              <span className={recMeta.textClass}>{recMeta.label}</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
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
