import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  ShieldCheck,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  INSTITUTIONAL_STATUS_LABELS,
  INSTITUTIONAL_STATUS_LIST,
  MONTH_LABELS_FR,
  PAYMENT_METHOD_LABELS,
  type DuesPaymentMethod,
  type FinanceContributorReference,
  type FinanceDuesAllocation,
  type FinanceDuesPayment,
  type FinanceEvent,
  type FinanceExternalContributor,
  type FinanceMemberRef,
  type FinancePayerType,
  type FinanceSettings,
  type InstitutionalStatus,
} from '../../types/finance';
import {
  buildContributorReferenceMaps,
  computeContributorNamePrefix,
  distributePaymentAcrossPeriods,
  findSimilarExternalContributors,
  formatFcfa,
  formatPeriodShort,
  generateIdempotencyKey,
  getActiveExternalContributors,
  getExternalContributorDisplayName,
  getGabonTodayIso,
  getMemberDisplayName,
  getRecipientNumberForMethod,
  isPaymentAfterDeadline,
} from '../../utils/financeCalculations';
import {
  createExternalContributor,
  recordDuesPayment,
  recordEventContribution,
} from '../../services/financeService';

type OperationType = 'dues' | 'event';
type ExternalMode = 'existing' | 'new';

interface PaymentRecordModalProps {
  members: FinanceMemberRef[];
  externalContributors?: FinanceExternalContributor[];
  contributorReferences?: FinanceContributorReference[];
  payments: FinanceDuesPayment[];
  allocations: FinanceDuesAllocation[];
  events?: FinanceEvent[];
  settings: FinanceSettings;
  defaultYear: number;
  initialPayerType?: FinancePayerType;
  initialMemberId?: string;
  initialExternalContributorId?: string;
  initialPeriods?: { year: number; month: number }[];
  onClose: () => void;
  onSuccess: (message: string) => Promise<void> | void;
}

const SELECTABLE_METHODS: DuesPaymentMethod[] = ['airtel_money', 'moov_money', 'cash', 'other'];

export const PaymentRecordModal: React.FC<PaymentRecordModalProps> = ({
  members,
  externalContributors = [],
  contributorReferences = [],
  payments,
  allocations,
  events = [],
  settings,
  defaultYear,
  initialPayerType,
  initialMemberId,
  initialExternalContributorId,
  initialPeriods,
  onClose,
  onSuccess,
}) => {
  const refMaps = useMemo(
    () => buildContributorReferenceMaps(contributorReferences),
    [contributorReferences]
  );

  const activeMembers = useMemo(
    () =>
      members
        .filter((m) => m.account_status !== 'archived')
        .sort((a, b) => getMemberDisplayName(a).localeCompare(getMemberDisplayName(b), 'fr')),
    [members]
  );

  const activeExternals = useMemo(
    () =>
      getActiveExternalContributors(externalContributors).sort((a, b) =>
        getExternalContributorDisplayName(a).localeCompare(
          getExternalContributorDisplayName(b),
          'fr'
        )
      ),
    [externalContributors]
  );

  const [operationType, setOperationType] = useState<OperationType>('dues');
  const [payerType, setPayerType] = useState<FinancePayerType>(
    initialPayerType ?? (initialExternalContributorId ? 'external_contributor' : 'registered_member')
  );
  const [memberId, setMemberId] = useState<string>(
    initialMemberId || activeMembers[0]?.id || ''
  );

  const [externalMode, setExternalMode] = useState<ExternalMode>(() =>
    initialExternalContributorId || activeExternals.length > 0 ? 'existing' : 'new'
  );
  const [externalContributorId, setExternalContributorId] = useState<string>(
    initialExternalContributorId || activeExternals[0]?.id || ''
  );
  const [newLastName, setNewLastName] = useState('');
  const [newFirstName, setNewFirstName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newInstitutionalStatus, setNewInstitutionalStatus] = useState<InstitutionalStatus>('MEMBRE');
  const [confirmDistinct, setConfirmDistinct] = useState(false);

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

  // Détection d'homonymies avant création d'un nouveau contributeur externe (jamais de fusion automatique).
  const similarExternals = useMemo(() => {
    if (payerType !== 'external_contributor' || externalMode !== 'new') return [];
    if (!newLastName.trim() && !newFirstName.trim()) return [];
    return findSimilarExternalContributors(newFirstName, newLastName, externalContributors);
  }, [payerType, externalMode, newFirstName, newLastName, externalContributors]);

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
    const activeRegisteredId = payerType === 'registered_member' ? memberId : '';
    const activeExternalId =
      payerType === 'external_contributor' && externalMode === 'existing'
        ? externalContributorId
        : '';

    if (!activeRegisteredId && !activeExternalId) return map;

    for (const a of allocations) {
      if (a.status !== 'recorded') continue;
      if (!nonRejectedPaymentIds.has(a.payment_id)) continue;
      if (activeRegisteredId && a.member_id !== activeRegisteredId) continue;
      if (activeExternalId && a.external_contributor_id !== activeExternalId) continue;
      const key = `${a.period_year}-${String(a.period_month).padStart(2, '0')}`;
      map.set(key, (map.get(key) ?? 0) + Math.round(a.amount_fcfa));
    }
    return map;
  }, [allocations, nonRejectedPaymentIds, payerType, memberId, externalMode, externalContributorId]);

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
    if (next === 'event') {
      if (payerType === 'registered_member' && memberId) {
        const m = activeMembers.find((item) => item.id === memberId);
        if (m) setContributorName(getMemberDisplayName(m));
      } else if (payerType === 'external_contributor' && externalMode === 'existing' && externalContributorId) {
        const ext = activeExternals.find((item) => item.id === externalContributorId);
        if (ext) setContributorName(getExternalContributorDisplayName(ext));
      }
    }
  };

  const switchPayerType = (next: FinancePayerType) => {
    setPayerType(next);
    setError(null);
    setConfirmDistinct(false);
    idempotencyKeyRef.current = generateIdempotencyKey(operationType === 'dues' ? 'cot' : 'evt');
    if (operationType === 'event') {
      if (next === 'registered_member') {
        const m = activeMembers.find((item) => item.id === memberId);
        setContributorName(m ? getMemberDisplayName(m) : '');
      } else if (externalMode === 'existing') {
        const ext = activeExternals.find((item) => item.id === externalContributorId);
        setContributorName(ext ? getExternalContributorDisplayName(ext) : '');
      } else {
        setContributorName(`${newFirstName} ${newLastName}`.trim());
      }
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

    if (payerType === 'registered_member') {
      if (operationType === 'dues' && !memberId) {
        setError('Veuillez sélectionner un membre inscrit.');
        return;
      }
    } else if (externalMode === 'existing') {
      if (!externalContributorId) {
        setError('Veuillez sélectionner un contributeur externe ou créer une nouvelle fiche.');
        return;
      }
    } else {
      if (!newLastName.trim() || !newFirstName.trim()) {
        setError('Veuillez saisir le nom et le prénom du contributeur externe.');
        return;
      }
      if (similarExternals.length > 0 && !confirmDistinct) {
        setError(
          'Un nom similaire existe déjà : sélectionnez la fiche existante ou confirmez explicitement qu’il s’agit d’une personne distincte.'
        );
        return;
      }
    }

    if (operationType === 'dues') {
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
    } else if (payerType === 'registered_member') {
      if (!selectedEventId) {
        setError('Sélectionnez un événement financier pour cette contribution exceptionnelle.');
        return;
      }
    }

    inFlightRef.current = true;
    setSubmitting(true);
    try {
      let resolvedMemberId: string | null = null;
      let resolvedExternalId: string | null = null;
      let resolvedLabel = '';
      let createdExtCode: string | null = null;
      let createdRefLabel: string | null = null;

      if (payerType === 'registered_member') {
        resolvedMemberId = memberId || null;
        const chosenMember = activeMembers.find((m) => m.id === memberId);
        resolvedLabel = chosenMember ? getMemberDisplayName(chosenMember) : contributorName.trim();
      } else if (externalMode === 'existing') {
        resolvedExternalId = externalContributorId;
        const chosenExt = activeExternals.find((x) => x.id === externalContributorId);
        resolvedLabel = chosenExt ? getExternalContributorDisplayName(chosenExt) : 'Contributeur externe';
      } else {
        const created = await createExternalContributor({
          lastName: newLastName.trim(),
          firstName: newFirstName.trim(),
          phone: newPhone.trim(),
          confirmDistinct,
          institutionalStatus: newInstitutionalStatus,
        });
        resolvedExternalId = created.id;
        createdExtCode = created.contributorReference || created.contributorCode;
        createdRefLabel = created.contributorReference || null;
        resolvedLabel = `${newFirstName.trim()} ${newLastName.trim()}`.trim();
      }

      const extTag = createdExtCode
        ? createdRefLabel
          ? ` (référence automatique ${createdRefLabel})`
          : ` (fiche externe ${createdExtCode} créée — référence automatique en attente de migration SQL)`
        : '';

      if (operationType === 'dues') {
        const result = await recordDuesPayment({
          idempotencyKey: idempotencyKeyRef.current,
          memberId: resolvedMemberId,
          externalContributorId: resolvedExternalId,
          totalAmountFcfa: amountFcfa,
          paymentDate,
          paymentMethod,
          recipientNumber,
          transactionReference,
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
          ? `Régularisation post-clôture ${result.receiptNumber}${extTag} — ${statusSuffix}`
          : `Versement ${result.receiptNumber} (${formatFcfa(amountFcfa)})${extTag} ${statusSuffix}`;

        await onSuccess(notice);
      } else {
        const finalName =
          (payerType === 'external_contributor' ? resolvedLabel : contributorName.trim()) ||
          resolvedLabel ||
          'Contributeur';

        const result = await recordEventContribution({
          idempotencyKey: idempotencyKeyRef.current,
          financeEventId: payerType === 'external_contributor' ? null : selectedEventId,
          memberId: resolvedMemberId,
          externalContributorId: resolvedExternalId,
          contributorName: finalName,
          amountFcfa,
          contributionDate: paymentDate,
          paymentMethod,
          recipientNumber,
          transactionReference,
          observation,
          markVerified,
        });

        const statusSuffix = markVerified
          ? 'vérifiée et comptabilisée.'
          : 'enregistrée en attente de vérification.';

        await onSuccess(
          result.duplicate
            ? `Cette contribution existait déjà (${result.referenceNumber}).`
            : `Contribution exceptionnelle ${result.referenceNumber} (${formatFcfa(amountFcfa)})${extTag} ${statusSuffix}`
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

  const payerValid =
    payerType === 'registered_member'
      ? operationType === 'dues'
        ? Boolean(memberId)
        : Boolean(contributorName.trim() || memberId)
      : externalMode === 'existing'
      ? Boolean(externalContributorId)
      : Boolean(newLastName.trim() && newFirstName.trim()) &&
        (similarExternals.length === 0 || confirmDistinct);

  const canSubmit =
    !submitting &&
    amountFcfa > 0 &&
    payerValid &&
    (operationType === 'dues'
      ? distribution.allocations.length > 0 && distribution.unallocatedFcfa === 0
      : payerType === 'external_contributor' || Boolean(selectedEventId));

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-start justify-center overflow-y-auto p-3 sm:p-6">
      <div className="w-full max-w-2xl bg-[#FFFFFF] dark:bg-[#1A1F25] border border-[#DFDAD0] dark:border-[#2E3640] rounded-xl shadow-2xl my-4 overflow-hidden">
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#DFDAD0] dark:border-[#2E3640] bg-[#F8F6F0] dark:bg-[#15191E]">
          <div>
            <h2 className="font-serif text-xl font-semibold text-[#111411] dark:text-[#F8F6F0]">
              Espace de saisie du trésorier
            </h2>
            <p className="text-[11px] text-[#5C4033] dark:text-[#B8C0CA]">
              Enregistrement manuel pour un membre inscrit ou un contributeur externe (sans création de compte)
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

          {/* Deux modes d'enregistrement : Option A / Option B */}
          <div className="space-y-2.5 p-4 rounded-xl bg-[#FAF8F2] dark:bg-[#15191E] border border-[#DFDAD0] dark:border-[#2E3640]">
            <span className="font-medium text-[#1D2228] dark:text-[#EEF1F4] block">
              Personne concernée *
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => switchPayerType('registered_member')}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer flex items-start gap-2.5 ${
                  payerType === 'registered_member'
                    ? 'border-[#1B4332] bg-[#E6F4EC] dark:bg-[#132C20] text-[#111411] dark:text-[#F8F6F0]'
                    : 'border-[#D2D8E0] dark:border-[#2E3640] bg-[#FFFFFF] dark:bg-[#121519] text-[#49525E] dark:text-[#B8C0CA] hover:border-[#A68438]'
                }`}
              >
                <UserCheck className="w-4 h-4 shrink-0 mt-0.5 text-[#1B4332] dark:text-[#6EE7B7]" />
                <div>
                  <div className="font-semibold">Option A : Membre inscrit</div>
                  <div className="text-[10px] text-[#687380] dark:text-[#8C96A3] mt-0.5">
                    Compte existant sur la plateforme
                  </div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => switchPayerType('external_contributor')}
                className={`p-3 rounded-lg border text-left transition-colors cursor-pointer flex items-start gap-2.5 ${
                  payerType === 'external_contributor'
                    ? 'border-[#A68438] bg-[#F8F1DC] dark:bg-[#2F2612] text-[#111411] dark:text-[#F8F6F0]'
                    : 'border-[#D2D8E0] dark:border-[#2E3640] bg-[#FFFFFF] dark:bg-[#121519] text-[#49525E] dark:text-[#B8C0CA] hover:border-[#A68438]'
                }`}
              >
                <UserPlus className="w-4 h-4 shrink-0 mt-0.5 text-[#A68438] dark:text-[#E2C374]" />
                <div>
                  <div className="font-semibold">Option B : Contributeur externe</div>
                  <div className="text-[10px] text-[#687380] dark:text-[#8C96A3] mt-0.5">
                    Non inscrit · Aucun compte créé
                  </div>
                </div>
              </button>
            </div>

            {payerType === 'registered_member' ? (
              <label className="space-y-1.5 block pt-1">
                <span className="font-medium text-[#1D2228] dark:text-[#EEF1F4]">
                  {operationType === 'dues' ? 'Membre inscrit *' : 'Membre inscrit (facultatif)'}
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
                    {operationType === 'dues' ? 'Sélectionner un membre…' : 'Nom libre ci-dessous'}
                  </option>
                  {activeMembers.map((m) => {
                    const ref = refMaps.byMemberId.get(m.id);
                    const tag = ref
                      ? ` · ${ref.contributor_reference} (${INSTITUTIONAL_STATUS_LABELS[ref.institutional_status]})`
                      : m.member_number
                      ? ` (N° ${String(m.member_number).padStart(3, '0')})`
                      : '';
                    return (
                      <option key={m.id} value={m.id}>
                        {getMemberDisplayName(m)}
                        {tag}
                      </option>
                    );
                  })}
                </select>
                {memberId && refMaps.byMemberId.get(memberId) && (
                  <span className="text-[11px] text-[#5C4033] dark:text-[#B8C0CA] block">
                    Référence :{' '}
                    <strong className="font-mono text-[#1B4332] dark:text-[#E2C374]">
                      {refMaps.byMemberId.get(memberId)!.contributor_reference}
                    </strong>{' '}
                    · Statut :{' '}
                    <strong>
                      {INSTITUTIONAL_STATUS_LABELS[refMaps.byMemberId.get(memberId)!.institutional_status]}
                    </strong>
                  </span>
                )}
              </label>
            ) : (
              <div className="space-y-3 pt-1">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setExternalMode('existing');
                      setConfirmDistinct(false);
                      setError(null);
                    }}
                    className={`px-3 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer ${
                      externalMode === 'existing'
                        ? 'border-[#1B4332] bg-[#1B4332] text-[#F8F6F0]'
                        : 'border-[#D2D8E0] dark:border-[#2E3640] bg-[#FFFFFF] dark:bg-[#121519] text-[#49525E] dark:text-[#B8C0CA]'
                    }`}
                  >
                    Déjà enregistré ({activeExternals.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setExternalMode('new');
                      setSelectedKeys([]);
                      setConfirmDistinct(false);
                      setError(null);
                    }}
                    className={`px-3 py-1.5 rounded-lg border text-[11px] font-medium cursor-pointer ${
                      externalMode === 'new'
                        ? 'border-[#1B4332] bg-[#1B4332] text-[#F8F6F0]'
                        : 'border-[#D2D8E0] dark:border-[#2E3640] bg-[#FFFFFF] dark:bg-[#121519] text-[#49525E] dark:text-[#B8C0CA]'
                    }`}
                  >
                    + Nouveau contributeur externe
                  </button>
                </div>

                {externalMode === 'existing' ? (
                  <label className="space-y-1.5 block">
                    <span className="font-medium text-[#1D2228] dark:text-[#EEF1F4]">
                      Contributeur externe existant *
                    </span>
                    <select
                      value={externalContributorId}
                      onChange={(e) => {
                        setExternalContributorId(e.target.value);
                        if (operationType === 'dues') {
                          setSelectedKeys([]);
                          setAmountInput('');
                        }
                        idempotencyKeyRef.current = generateIdempotencyKey(
                          operationType === 'dues' ? 'cot' : 'evt'
                        );
                      }}
                      required
                      className="w-full rounded-lg border border-[#D2D8E0] dark:border-[#2E3640] bg-[#FFFFFF] dark:bg-[#121519] px-3 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#1B4332]"
                    >
                      <option value="">Sélectionner un contributeur externe…</option>
                      {activeExternals.map((ext) => {
                        const ref = refMaps.byExternalId.get(ext.id);
                        return (
                          <option key={ext.id} value={ext.id}>
                            {getExternalContributorDisplayName(ext)} ·{' '}
                            {ref ? ref.contributor_reference : ext.contributor_code}
                            {ref ? ` (${INSTITUTIONAL_STATUS_LABELS[ref.institutional_status]})` : ''}
                            {ext.phone ? ` (${ext.phone})` : ''}
                          </option>
                        );
                      })}
                    </select>
                    {externalContributorId && refMaps.byExternalId.get(externalContributorId) && (
                      <span className="text-[11px] text-[#5C4033] dark:text-[#B8C0CA] block">
                        Référence :{' '}
                        <strong className="font-mono text-[#1B4332] dark:text-[#E2C374]">
                          {refMaps.byExternalId.get(externalContributorId)!.contributor_reference}
                        </strong>{' '}
                        · Statut :{' '}
                        <strong>
                          {
                            INSTITUTIONAL_STATUS_LABELS[
                              refMaps.byExternalId.get(externalContributorId)!.institutional_status
                            ]
                          }
                        </strong>
                      </span>
                    )}
                  </label>
                ) : (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <label className="space-y-1 block">
                        <span className="font-medium text-[#1D2228] dark:text-[#EEF1F4]">Nom *</span>
                        <input
                          type="text"
                          required
                          maxLength={100}
                          value={newLastName}
                          onChange={(e) => {
                            setNewLastName(e.target.value);
                            setConfirmDistinct(false);
                          }}
                          placeholder="ex. NDONG"
                          className="w-full rounded-lg border border-[#D2D8E0] dark:border-[#2E3640] bg-[#FFFFFF] dark:bg-[#121519] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#1B4332]"
                        />
                      </label>
                      <label className="space-y-1 block">
                        <span className="font-medium text-[#1D2228] dark:text-[#EEF1F4]">Prénom *</span>
                        <input
                          type="text"
                          required
                          maxLength={100}
                          value={newFirstName}
                          onChange={(e) => {
                            setNewFirstName(e.target.value);
                            setConfirmDistinct(false);
                          }}
                          placeholder="ex. Jean-Paul"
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
                          value={newPhone}
                          onChange={(e) => setNewPhone(e.target.value)}
                          placeholder="ex. 077000000"
                          className="w-full rounded-lg border border-[#D2D8E0] dark:border-[#2E3640] bg-[#FFFFFF] dark:bg-[#121519] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#1B4332]"
                        />
                      </label>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                      <label className="space-y-1 block">
                        <span className="font-medium text-[#1D2228] dark:text-[#EEF1F4]">
                          Statut institutionnel *
                        </span>
                        <select
                          value={newInstitutionalStatus}
                          onChange={(e) =>
                            setNewInstitutionalStatus(e.target.value as InstitutionalStatus)
                          }
                          className="w-full rounded-lg border border-[#D2D8E0] dark:border-[#2E3640] bg-[#FFFFFF] dark:bg-[#121519] px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-[#1B4332]"
                        >
                          {INSTITUTIONAL_STATUS_LIST.map((st) => (
                            <option key={st} value={st}>
                              {INSTITUTIONAL_STATUS_LABELS[st]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <p className="text-[11px] text-[#5C4033] dark:text-[#B8C0CA] pb-2">
                        Format de référence attribué automatiquement :{' '}
                        <strong className="font-mono text-[#1B4332] dark:text-[#E2C374]">
                          {newLastName.trim()
                            ? `${computeContributorNamePrefix(newLastName)}-XXX-${newInstitutionalStatus}`
                            : `XXX-XXX-${newInstitutionalStatus}`}
                        </strong>
                      </p>
                    </div>

                    {similarExternals.length > 0 && (
                      <div className="p-3.5 rounded-lg border border-[#D97706]/50 bg-[#FEF3C7] dark:bg-[#3A2A08] space-y-2.5 text-[#7A4D00] dark:text-[#F2CC60]">
                        <div className="flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                          <div className="space-y-1">
                            <p className="font-semibold">
                              Doublon potentiel détecté ({similarExternals.length} fiche(s) similaire(s))
                            </p>
                            <p className="text-[11px]">
                              Aucune fusion automatique n’est effectuée. Sélectionnez une fiche existante si c’est la même personne, ou confirmez qu’il s’agit d’un homonyme distinct.
                            </p>
                          </div>
                        </div>
                        <div className="space-y-1.5">
                          {similarExternals.map((match) => (
                            <div
                              key={match.id}
                              className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#FFFFFF]/80 dark:bg-[#1A1F25] text-[#111411] dark:text-[#F8F6F0]"
                            >
                              <span>
                                <strong>{getExternalContributorDisplayName(match)}</strong>{' '}
                                <span className="font-mono text-[10px] text-[#687380]">
                                  {refMaps.byExternalId.get(match.id)?.contributor_reference ?? match.contributor_code}
                                </span>
                                {match.phone ? ` · ${match.phone}` : ''}
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setExternalMode('existing');
                                  setExternalContributorId(match.id);
                                  setConfirmDistinct(false);
                                  setError(null);
                                }}
                                className="text-[11px] font-semibold text-[#1B4332] dark:text-[#6EE7B7] hover:underline cursor-pointer"
                              >
                                Utiliser cette fiche
                              </button>
                            </div>
                          ))}
                        </div>
                        <label className="flex items-start gap-2 pt-1 cursor-pointer text-[#111411] dark:text-[#F8F6F0]">
                          <input
                            type="checkbox"
                            checked={confirmDistinct}
                            onChange={(e) => setConfirmDistinct(e.target.checked)}
                            className="mt-0.5 rounded border-[#A68438] text-[#1B4332] focus:ring-[#1B4332]"
                          />
                          <span className="text-[11px] font-medium">
                            Je confirme qu’il s’agit d’une personne distincte et je souhaite créer une nouvelle fiche « Contributeur externe ».
                          </span>
                        </label>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Date réelle de réception */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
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
            <div className="flex items-end pb-1">
              <p className="text-[11px] text-[#687380] dark:text-[#8C96A3]">
                {payerType === 'external_contributor'
                  ? 'Identifié clairement comme « Contributeur externe » dans le suivi et les rapports, sans compte Auth ni rôle.'
                  : 'Lié automatiquement au profil membre inscrit sélectionné.'}
              </p>
            </div>
          </div>

          {operationType === 'event' ? (
            payerType === 'registered_member' ? (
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
                  <span className="font-medium text-[#1D2228] dark:text-[#EEF1F4]">Nom affiché sur le reçu *</span>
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
            ) : null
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

          {/* Référence de transaction (texte facultatif) */}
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

