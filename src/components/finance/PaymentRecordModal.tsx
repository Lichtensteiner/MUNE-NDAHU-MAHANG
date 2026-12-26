import React, { useMemo, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Paperclip, ShieldCheck, X } from 'lucide-react';
import {
  MONTH_LABELS_FR,
  PAYMENT_METHOD_LABELS,
  type DuesPaymentMethod,
  type FinanceDuesAllocation,
  type FinanceDuesPayment,
  type FinanceEvent,
  type FinanceMemberRef,
  type FinanceSettings,
} from '../../types/finance';
import {
  distributePaymentAcrossPeriods,
  formatFcfa,
  formatPeriodShort,
  generateIdempotencyKey,
  getGabonTodayIso,
  getMemberDisplayName,
  getRecipientNumberForMethod,
  isPaymentAfterDeadline,
} from '../../utils/financeCalculations';
import {
  recordDuesPayment,
  recordEventContribution,
  uploadFinanceReceipt,
} from '../../services/financeService';

type OperationType = 'dues' | 'event';

interface PaymentRecordModalProps {
  members: FinanceMemberRef[];
  payments: FinanceDuesPayment[];
  allocations: FinanceDuesAllocation[];
  events?: FinanceEvent[];
  settings: FinanceSettings;
  defaultYear: number;
  initialMemberId?: string;
  initialPeriods?: { year: number; month: number }[];
  onClose: () => void;
  onSuccess: (message: string) => Promise<void> | void;
}

const SELECTABLE_METHODS: DuesPaymentMethod[] = ['airtel_money', 'moov_money', 'cash', 'other'];

export const PaymentRecordModal: React.FC<PaymentRecordModalProps> = ({
  members,
  payments,
  allocations,
  events = [],
  settings,
  defaultYear,
  initialMemberId,
  initialPeriods,
  onClose,
  onSuccess,
}) => {
  const activeMembers = useMemo(
    () =>
      members
        .filter((m) => m.account_status !== 'archived')
        .sort((a, b) => getMemberDisplayName(a).localeCompare(getMemberDisplayName(b), 'fr')),
    [members]
  );

  const [operationType, setOperationType] = useState<OperationType>('dues');
  const [memberId, setMemberId] = useState<string>(
    initialMemberId || activeMembers[0]?.id || ''
  );
  const [contributorName, setContributorName] = useState<string>('');
  const [selectedEventId, setSelectedEventId] = useState<string>(events[0]?.id || '');

  const [periodYear, setPeriodYear] = useState<number>(
    initialPeriods?.[0]?.year ?? defaultYear
  );
  const [selectedKeys, setSelectedKeys] = useState<string[]>(() => {
    if (initialPeriods && initialPeriods.length > 0) {
      return initialPeriods.map((p) => `${p.year}-${String(p.month).padStart(2, '0')}`);
    }
    const today = getGabonTodayIso();
    const curMonth = Number(today.slice(5, 7));
    return [`${defaultYear}-${String(curMonth).padStart(2, '0')}`];
  });

  const [paymentDate, setPaymentDate] = useState<string>(getGabonTodayIso());
  const [paymentMethod, setPaymentMethod] = useState<DuesPaymentMethod>('airtel_money');
  const [transactionReference, setTransactionReference] = useState('');
  const [observation, setObservation] = useState('');
  const [proofFile, setProofFile] = useState<File | null>(null);
  // Jamais coché par défaut : une saisie reste "en attente de vérification" tant que non contrôlée sur le relevé réel.
  const [markVerified, setMarkVerified] = useState<boolean>(false);

  const [amountInput, setAmountInput] = useState<string>(() => {
    const count = initialPeriods?.length || 1;
    return String(count * settings.monthly_dues_fcfa);
  });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const idempotencyKeyRef = useRef<string>(generateIdempotencyKey('cot'));
  const inFlightRef = useRef(false);

  const recipientNumber = getRecipientNumberForMethod(paymentMethod, settings);

  // On bloque uniquement les paiements actifs non rejetés (évite les doubles saisies sur une période en attente)
  const nonRejectedPaymentIds = useMemo(() => {
    const set = new Set<string>();
    for (const p of payments) {
      if (p.status === 'recorded' && p.reconciliation_status !== 'rejected') {
        set.add(p.id);
      }
    }
    return set;
  }, [payments]);

  const paidByPeriod = useMemo(() => {
    const map = new Map<string, number>();
    if (!memberId) return map;
    for (const a of allocations) {
      if (a.status !== 'recorded' || a.member_id !== memberId) continue;
      if (!nonRejectedPaymentIds.has(a.payment_id)) continue;
      const key = `${a.period_year}-${String(a.period_month).padStart(2, '0')}`;
      map.set(key, (map.get(key) ?? 0) + Math.round(a.amount_fcfa));
    }
    return map;
  }, [allocations, nonRejectedPaymentIds, memberId]);

  const selectedPeriods = useMemo(() => {
    return [...selectedKeys]
      .sort()
      .map((key) => {
        const [y, m] = key.split('-').map(Number);
        const alreadyPaidFcfa = paidByPeriod.get(key) ?? 0;
        const remainingFcfa = Math.max(0, settings.monthly_dues_fcfa - alreadyPaidFcfa);
        return { key, year: y, month: m, alreadyPaidFcfa, remainingFcfa };
      });
  }, [selectedKeys, paidByPeriod, settings.monthly_dues_fcfa]);

  const maxAssignableFcfa = selectedPeriods.reduce((s, p) => s + p.remainingFcfa, 0);
  const parsedAmount = Number.parseInt(amountInput.replace(/\s+/g, ''), 10);
  const amountFcfa = Number.isFinite(parsedAmount) && parsedAmount > 0 ? parsedAmount : 0;

  const distribution = useMemo(
    () =>
      distributePaymentAcrossPeriods({
        totalAmountFcfa: amountFcfa,
        periods: selectedPeriods.map((p) => ({
          year: p.year,
          month: p.month,
          alreadyPaidFcfa: p.alreadyPaidFcfa,
        })),
        monthlyDuesFcfa: settings.monthly_dues_fcfa,
      }),
    [amountFcfa, selectedPeriods, settings.monthly_dues_fcfa]
  );

  const switchOperationType = (next: OperationType) => {
    setOperationType(next);
    setError(null);
    idempotencyKeyRef.current = generateIdempotencyKey(next === 'dues' ? 'cot' : 'evt');
    if (next === 'event' && memberId) {
      const m = activeMembers.find((item) => item.id === memberId);
      if (m && !contributorName) setContributorName(getMemberDisplayName(m));
    }
  };

  const togglePeriod = (month: number) => {
    const key = `${periodYear}-${String(month).padStart(2, '0')}`;
    const alreadyPaid = paidByPeriod.get(key) ?? 0;
    if (alreadyPaid >= settings.monthly_dues_fcfa) return;

    setSelectedKeys((prev) => {
      const next = prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key];
      const nextMax = next.reduce((s, k) => {
        const rem = Math.max(0, settings.monthly_dues_fcfa - (paidByPeriod.get(k) ?? 0));
        return s + rem;
      }, 0);
      setAmountInput(nextMax > 0 ? String(nextMax) : '');
      return next;
    });
    idempotencyKeyRef.current = generateIdempotencyKey('cot');
    setError(null);
  };

  const handleSelectFullYearRemaining = () => {
    const keys: string[] = [];
    let total = 0;
    for (let m = 1; m <= 12; m++) {
      const key = `${periodYear}-${String(m).padStart(2, '0')}`;
      const rem = Math.max(0, settings.monthly_dues_fcfa - (paidByPeriod.get(key) ?? 0));
      if (rem > 0) {
        keys.push(key);
        total += rem;
      }
    }
    setSelectedKeys(keys);
    setAmountInput(total > 0 ? String(total) : '');
    idempotencyKeyRef.current = generateIdempotencyKey('cot');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (inFlightRef.current) return;
    setError(null);

    if (amountFcfa <= 0) {
      setError('Saisissez un montant entier positif en FCFA.');
      return;
    }

    if (operationType === 'dues') {
      if (!memberId) {
        setError('Veuillez sélectionner un membre.');
        return;
      }
      if (selectedPeriods.length === 0) {
        setError('Sélectionnez au moins un mois à régler.');
        return;
      }
      if (distribution.unallocatedFcfa > 0) {
        setError(
          `Le montant dépasse le reste dû pour les mois sélectionnés (maximum : ${formatFcfa(maxAssignableFcfa)}).`
        );
        return;
      }
    } else {
      if (!selectedEventId) {
        setError('Sélectionnez un événement financier pour cette contribution exceptionnelle.');
        return;
      }
      const chosenMember = activeMembers.find((m) => m.id === memberId);
      const finalName = contributorName.trim() || (chosenMember ? getMemberDisplayName(chosenMember) : '');
      if (!finalName) {
        setError('Veuillez indiquer le nom du membre ou du contributeur.');
        return;
      }
    }

    inFlightRef.current = true;
    setSubmitting(true);
    try {
      let proofPath: string | null = null;
      if (proofFile) {
        proofPath = await uploadFinanceReceipt(proofFile);
      }

      if (operationType === 'dues') {
        const result = await recordDuesPayment({
          idempotencyKey: idempotencyKeyRef.current,
          memberId,
          totalAmountFcfa: amountFcfa,
          paymentDate,
          paymentMethod,
          recipientNumber,
          transactionReference,
          proofPath,
          observation,
          allocations: distribution.allocations,
          markVerified,
        });

        const statusSuffix = markVerified
          ? 'vérifié et comptabilisé.'
          : 'enregistré en attente de vérification (non comptabilisé dans les totaux avant rapprochement).';

        const notice = result.duplicate
          ? `Ce versement avait déjà été enregistré (reçu ${result.receiptNumber}).`
          : result.recordedAfterClosing
          ? `Régularisation post-clôture ${result.receiptNumber} — ${statusSuffix}`
          : `Versement ${result.receiptNumber} (${formatFcfa(amountFcfa)}) ${statusSuffix}`;

        await onSuccess(notice);
      } else {
        const chosenMember = activeMembers.find((m) => m.id === memberId);
        const finalName = contributorName.trim() || (chosenMember ? getMemberDisplayName(chosenMember) : 'Contributeur');
        const result = await recordEventContribution({
          idempotencyKey: idempotencyKeyRef.current,
          financeEventId: selectedEventId,
          memberId: memberId || null,
          contributorName: finalName,
          amountFcfa,
          contributionDate: paymentDate,
          paymentMethod,
          recipientNumber,
          transactionReference,
          proofPath,
          observation,
          markVerified,
        });

        const statusSuffix = markVerified
          ? 'vérifiée et comptabilisée.'
          : 'enregistrée en attente de vérification.';

        await onSuccess(
          result.duplicate
            ? `Cette contribution existait déjà (${result.referenceNumber}).`
            : `Contribution exceptionnelle ${result.referenceNumber} (${formatFcfa(amountFcfa)}) ${statusSuffix}`
        );
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible d’enregistrer l’opération.');
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const canSubmit =
    !submitting &&
    amountFcfa > 0 &&
    (operationType === 'dues'
      ? distribution.allocations.length > 0 && distribution.unallocatedFcfa === 0 && Boolean(memberId)
      : Boolean(selectedEventId) && Boolean(contributorName.trim() || memberId));

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-start justify-center overflow-y-auto p-3 sm:p-6">
      <div className="w-full max-w-2xl bg-[#FFFFFF] dark:bg-[#1A1F25] border border-[#DFDAD0] dark:border-[#2E3640] rounded-xl shadow-2xl my-4 overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#DFDAD0] dark:border-[#2E3640] bg-[#F8F6F0] dark:bg-[#15191E]">
          <div>
            <h2 className="font-serif text-xl font-semibold text-[#111411] dark:text-[#F8F6F0]">
              Espace de saisie du trésorier
            </h2>
            <p className="text-[11px] text-[#5C4033] dark:text-[#B8C0CA]">
              Enregistrement manuel des versements reçus sur Airtel Money / Moov Money ou en espèces
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer le formulaire"
            className="p-2 rounded-lg text-[#5C4033] dark:text-[#B8C0CA] hover:bg-[#EFECE4] dark:hover:bg-[#252B33] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-5 text-xs">
          {error && (
            <div role="alert" className="flex items-start gap-2.5 p-3 rounded-lg bg-[#FCE8E6] dark:bg-[#3A1614] border border-[#DC2626]/30 text-[#8B261D] dark:text-[#FCA5A5]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* Type d'opération */}
          <div className="space-y-1.5">
            <span className="font-medium text-[#1D2228] dark:text-[#EEF1F4] block">
              Type d’opération *
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => switchOperationType('dues')}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                  operationType === 'dues'
                    ? 'border-[#1B4332] bg-[#1B4332] text-[#F8F6F0]'
                    : 'border-[#D2D8E0] dark:border-[#2E3640] text-[#1D2228] dark:text-[#EEF1F4] hover:border-[#A68438]'
                }`}
              >
                <div className="font-semibold">Cotisation mensuelle</div>
                <div className={`text-[10px] mt-0.5 ${operationType === 'dues' ? 'text-[#E2C374]' : 'text-[#687380] dark:text-[#8C96A3]'}`}>
                  {formatFcfa(settings.monthly_dues_fcfa)} / mois · Comptes ordinaires
                </div>
              </button>
              <button
                type="button"
                onClick={() => switchOperationType('event')}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer ${
                  operationType === 'event'
                    ? 'border-[#1B4332] bg-[#1B4332] text-[#F8F6F0]'
                    : 'border-[#D2D8E0] dark:border-[#2E3640] text-[#1D2228] dark:text-[#EEF1F4] hover:border-[#A68438]'
                }`}
              >
                <div className="font-semibold">Contribution exceptionnelle</div>
                <div className={`text-[10px] mt-0.5 ${operationType === 'event' ? 'text-[#E2C374]' : 'text-[#687380] dark:text-[#8C96A3]'}`}>
                  Séparée des cotisations mensuelles
                </div>
              </button>
            </div>
          </div>

          {/* Sélection membre / événement & date réelle */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="space-y-1.5 block">
              <span className="font-medium text-[#1D2228] dark:text-[#EEF1F4]">
                {operationType === 'dues' ? 'Membre concerné *' : 'Membre (facultatif)'}
              </span>
              <select
                value={memberId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setMemberId(nextId);
                  if (operationType === 'dues') {
                    setSelectedKeys([]);
                    setAmountInput('');
                  } else {
                    const found = activeMembers.find((m) => m.id === nextId);
                    if (found) setContributorName(getMemberDisplayName(found));
                  }
                  idempotencyKeyRef.current = generateIdempotencyKey(operationType === 'dues' ? 'cot' : 'evt');
                }}
                required={operationType === 'dues'}
                className="w-full rounded-lg border border-[#D2D8E0] dark:border-[#2E3640] bg-[#FFFFFF] dark:bg-[#121519] px-3 py-2.5 text-xs text-[#1D2228] dark:text-[#EEF1F4] focus:outline-none focus:ring-2 focus:ring-[#1B4332]"
              >
                <option value="">
                  {operationType === 'dues' ? 'Sélectionner un membre…' : 'Contributeur externe ou libre'}
                </option>
                {activeMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {getMemberDisplayName(m)}
                    {m.member_number ? ` (N° ${String(m.member_number).padStart(3, '0')})` : ''}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1.5 block">
              <span className="font-medium text-[#1D2228] dark:text-[#EEF1F4]">Date réelle de réception *</span>
              <input
                type="date"
                value={paymentDate}
                onChange={(e) => {
                  setPaymentDate(e.target.value);
                  idempotencyKeyRef.current = generateIdempotencyKey(operationType === 'dues' ? 'cot' : 'evt');
                }}
                required
                className="w-full rounded-lg border border-[#D2D8E0] dark:border-[#2E3640] bg-[#FFFFFF] dark:bg-[#121519] px-3 py-2.5 text-xs text-[#1D2228] dark:text-[#EEF1F4] tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1B4332]"
              />
            </label>
          </div>

          {operationType === 'event' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="space-y-1.5 block">
                <span className="font-medium text-[#1D2228] dark:text-[#EEF1F4]">Événement / cérémonie *</span>
                <select
                  value={selectedEventId}
                  onChange={(e) => setSelectedEventId(e.target.value)}
                  required
                  className="w-full rounded-lg border border-[#D2D8E0] dark:border-[#2E3640] bg-[#FFFFFF] dark:bg-[#121519] px-3 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#1B4332]"
                >
                  {events.length === 0 && <option value="">Aucun événement créé</option>}
                  {events.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.title} ({ev.event_date})
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1.5 block">
                <span className="font-medium text-[#1D2228] dark:text-[#EEF1F4]">Nom du contributeur *</span>
                <input
                  type="text"
                  required
                  value={contributorName}
                  onChange={(e) => setContributorName(e.target.value)}
                  placeholder="Nom complet"
                  className="w-full rounded-lg border border-[#D2D8E0] dark:border-[#2E3640] bg-[#FFFFFF] dark:bg-[#121519] px-3 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#1B4332]"
                />
              </label>
            </div>
          ) : (
            /* Sélection des mois concernés */
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium text-[#1D2228] dark:text-[#EEF1F4]">
                  Mois ou périodes concernés *
                </span>
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Année des périodes"
                    value={periodYear}
                    onChange={(e) => setPeriodYear(Number(e.target.value))}
                    className="rounded-lg border border-[#D2D8E0] dark:border-[#2E3640] bg-[#FFFFFF] dark:bg-[#121519] px-2.5 py-1 text-xs tabular-nums"
                  >
                    {[defaultYear - 1, defaultYear, defaultYear + 1].map((y) => (
                      <option key={y} value={y}>{y}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleSelectFullYearRemaining}
                    className="text-[11px] font-medium text-[#1B4332] dark:text-[#6EE7B7] hover:underline cursor-pointer"
                  >
                    Tout ce qui reste ({periodYear})
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                {MONTH_LABELS_FR.map((label, idx) => {
                  const m = idx + 1;
                  const key = `${periodYear}-${String(m).padStart(2, '0')}`;
                  const paid = paidByPeriod.get(key) ?? 0;
                  const rem = Math.max(0, settings.monthly_dues_fcfa - paid);
                  const fullyPaid = rem === 0;
                  const selected = selectedKeys.includes(key);
                  const isLateDate = isPaymentAfterDeadline(paymentDate, periodYear, m, settings.payment_deadline_day);

                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={fullyPaid}
                      onClick={() => togglePeriod(m)}
                      className={`p-2 rounded-lg border text-left transition-colors tabular-nums ${
                        fullyPaid
                          ? 'border-[#DFDAD0] dark:border-[#2E3640] bg-[#E6F4EC]/70 dark:bg-[#132C20]/60 text-[#1B4332] dark:text-[#6EE7B7] opacity-70 cursor-not-allowed'
                          : selected
                          ? 'border-[#1B4332] bg-[#1B4332] text-[#F8F6F0] cursor-pointer'
                          : 'border-[#D2D8E0] dark:border-[#2E3640] bg-[#FFFFFF] dark:bg-[#121519] text-[#1D2228] dark:text-[#EEF1F4] hover:border-[#A68438] cursor-pointer'
                      }`}
                    >
                      <div className="font-medium truncate">{label}</div>
                      <div className={`text-[10px] mt-0.5 ${selected ? 'text-[#E2C374]' : 'text-[#687380] dark:text-[#8C96A3]'}`}>
                        {fullyPaid
                          ? 'Déjà saisi / soldé'
                          : paid > 0
                          ? `Reste ${formatFcfa(rem)}`
                          : isLateDate
                          ? 'Retard si réglé'
                          : formatFcfa(rem)}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Montant & canal de réception */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="space-y-1.5 block">
              <span className="font-medium text-[#1D2228] dark:text-[#EEF1F4]">
                Montant versé (FCFA) *
              </span>
              <input
                type="number"
                min={1}
                step={1}
                value={amountInput}
                onChange={(e) => {
                  setAmountInput(e.target.value);
                  idempotencyKeyRef.current = generateIdempotencyKey(operationType === 'dues' ? 'cot' : 'evt');
                }}
                placeholder="ex. 2000 ou 1000 (partiel)"
                required
                className="w-full rounded-lg border border-[#D2D8E0] dark:border-[#2E3640] bg-[#FFFFFF] dark:bg-[#121519] px-3 py-2.5 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1B4332]"
              />
              {operationType === 'dues' && maxAssignableFcfa > 0 && (
                <p className="text-[11px] text-[#687380] dark:text-[#8C96A3] tabular-nums">
                  Maximum assignable sur la sélection : {formatFcfa(maxAssignableFcfa)}
                </p>
              )}
            </label>

            <label className="space-y-1.5 block">
              <span className="font-medium text-[#1D2228] dark:text-[#EEF1F4]">
                Canal / numéro de réception *
              </span>
              <select
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value as DuesPaymentMethod)}
                className="w-full rounded-lg border border-[#D2D8E0] dark:border-[#2E3640] bg-[#FFFFFF] dark:bg-[#121519] px-3 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#1B4332]"
              >
                {SELECTABLE_METHODS.map((m) => (
                  <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>
                ))}
              </select>
              {recipientNumber && (
                <p className="text-[11px] font-mono text-[#1B4332] dark:text-[#E2C374]">
                  Numéro officiel : {recipientNumber}
                </p>
              )}
            </label>
          </div>

          {/* Référence & justificatif */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="space-y-1.5 block">
              <span className="font-medium text-[#1D2228] dark:text-[#EEF1F4]">
                Référence de transaction (facultatif)
              </span>
              <input
                type="text"
                maxLength={120}
                value={transactionReference}
                onChange={(e) => setTransactionReference(e.target.value)}
                placeholder={paymentMethod === 'moov_money' ? 'ex. MM-84210' : 'ex. AM-90412'}
                className="w-full rounded-lg border border-[#D2D8E0] dark:border-[#2E3640] bg-[#FFFFFF] dark:bg-[#121519] px-3 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#1B4332]"
              />
            </label>

            <label className="space-y-1.5 block">
              <span className="font-medium text-[#1D2228] dark:text-[#EEF1F4] inline-flex items-center gap-1.5">
                <Paperclip className="w-3.5 h-3.5" />
                Capture / justificatif (facultatif)
              </span>
              <input
                type="file"
                accept=".pdf,image/jpeg,image/png,image/webp"
                onChange={(e) => setProofFile(e.target.files?.[0] ?? null)}
                className="w-full text-[11px] rounded-lg border border-[#D2D8E0] dark:border-[#2E3640] bg-[#FFFFFF] dark:bg-[#121519] px-2.5 py-2 file:mr-2 file:rounded file:border-0 file:bg-[#F8F6F0] file:px-2 file:py-1 file:text-[11px] file:font-medium file:text-[#1B4332]"
              />
            </label>
          </div>

          <label className="space-y-1.5 block">
            <span className="font-medium text-[#1D2228] dark:text-[#EEF1F4]">
              Observation (facultatif)
            </span>
            <input
              type="text"
              maxLength={500}
              value={observation}
              onChange={(e) => setObservation(e.target.value)}
              placeholder="Précision, numéro expéditeur ou note de régularisation"
              className="w-full rounded-lg border border-[#D2D8E0] dark:border-[#2E3640] bg-[#FFFFFF] dark:bg-[#121519] px-3 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#1B4332]"
            />
          </label>

          {/* Aperçu précis de la répartition (cotisations) */}
          {operationType === 'dues' && distribution.allocations.length > 0 && (
            <div className="p-4 rounded-lg bg-[#F8F6F0] dark:bg-[#15191E] border border-[#DFDAD0] dark:border-[#2E3640] space-y-2">
              <p className="font-medium text-[#1B4332] dark:text-[#E2C374]">
                Répartition comptable ({distribution.allocations.length} période(s))
              </p>
              <div className="divide-y divide-[#DFDAD0] dark:divide-[#2E3640] tabular-nums">
                {distribution.allocations.map((alloc) => {
                  const late = isPaymentAfterDeadline(
                    paymentDate,
                    alloc.period_year,
                    alloc.period_month,
                    settings.payment_deadline_day
                  );
                  return (
                    <div key={`${alloc.period_year}-${alloc.period_month}`} className="py-1.5 flex items-center justify-between gap-2">
                      <span>
                        {formatPeriodShort(alloc.period_year, alloc.period_month)}
                        <span className={`ml-2 text-[10px] ${late ? 'text-[#A68438]' : 'text-[#1B4332] dark:text-[#6EE7B7]'}`}>
                          {late ? '· Après le 10 (en retard)' : '· Dans les délais'}
                        </span>
                      </span>
                      <strong>{formatFcfa(alloc.amount_fcfa)}</strong>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Confirmation explicite de rapprochement */}
          <label className="flex items-start gap-2.5 p-3.5 rounded-lg border border-[#A68438]/40 bg-[#F8F1DC]/60 dark:bg-[#2F2612]/50 cursor-pointer">
            <input
              type="checkbox"
              checked={markVerified}
              onChange={(e) => setMarkVerified(e.target.checked)}
              className="mt-0.5 rounded border-[#A68438] text-[#1B4332] focus:ring-[#1B4332]"
            />
            <span className="space-y-0.5">
              <span className="font-semibold text-[#111411] dark:text-[#F8F6F0] flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#1B4332] dark:text-[#E2C374]" />
                J’ai vérifié la réception effective de ce montant sur le relevé {paymentMethod === 'airtel_money' ? 'Airtel Money' : paymentMethod === 'moov_money' ? 'Moov Money' : 'de caisse'}
              </span>
              <span className="block text-[11px] text-[#5C4033] dark:text-[#D5CFC2]">
                {markVerified
                  ? 'Le versement sera immédiatement validé et inclus dans les totaux et le solde.'
                  : 'Par sécurité, tant que cette case n’est pas cochée, l’opération sera enregistrée « En attente de vérification » et ne comptera pas dans les encaissements.'}
              </span>
            </span>
          </label>

          <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2 border-t border-[#DFDAD0] dark:border-[#2E3640]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-medium rounded-lg border border-[#D2D8E0] dark:border-[#2E3640] text-[#49525E] dark:text-[#B8C0CA] hover:bg-[#F1F3F5] dark:hover:bg-[#222830] cursor-pointer"
            >
              Annuler
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="inline-flex items-center gap-2 px-5 py-2 text-xs font-medium rounded-lg bg-[#1B4332] text-[#F8F6F0] hover:bg-[#143326] disabled:opacity-50 cursor-pointer"
            >
              {submitting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5" />
              )}
              {markVerified ? 'Enregistrer & valider' : 'Enregistrer (à vérifier)'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
