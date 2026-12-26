import {
  DUES_DEADLINE_DAY,
  DUES_WINDOW_START_DAY,
  MONTHLY_DUES_FCFA,
  MONTH_LABELS_FR,
  MONTH_SHORT_FR,
  OFFICIAL_AIRTEL_MONEY_NUMBER,
  OFFICIAL_MOOV_MONEY_NUMBER,
  type AnnualFinancePoint,
  type DuesAllocationInput,
  type DuesPaymentMethod,
  type EventFinanceSummary,
  type FinanceDuesAllocation,
  type FinanceDuesPayment,
  type FinanceEvent,
  type FinanceEventContribution,
  type FinanceExpense,
  type FinanceMemberRef,
  type FinanceMonthlyClosing,
  type FinanceSettings,
  type MemberArrearsRow,
  type MemberMonthlyDuesRow,
  type MonthlyDashboardMetrics,
  type MonthlyDuesStatus,
  type ReconciliationStatus,
} from '../types/finance';

export const DEFAULT_FINANCE_SETTINGS: FinanceSettings = {
  id: 1,
  monthly_dues_fcfa: MONTHLY_DUES_FCFA,
  payment_window_start_day: DUES_WINDOW_START_DAY,
  payment_deadline_day: DUES_DEADLINE_DAY,
  airtel_money_number: OFFICIAL_AIRTEL_MONEY_NUMBER,
  moov_money_number: OFFICIAL_MOOV_MONEY_NUMBER,
  currency: 'XAF',
};

/**
 * Une opération n'est JAMAIS comptabilisée comme encaissée sur simple saisie :
 * elle doit être active ('recorded') ET explicitement vérifiée ('verified').
 */
export function isVerifiedFinanceRecord(record: {
  status: string;
  reconciliation_status?: ReconciliationStatus | null;
}): boolean {
  return record.status === 'recorded' && record.reconciliation_status === 'verified';
}

export function isPendingFinanceRecord(record: {
  status: string;
  reconciliation_status?: ReconciliationStatus | null;
}): boolean {
  return (
    record.status === 'recorded' &&
    (record.reconciliation_status ?? 'pending_verification') === 'pending_verification'
  );
}

export function getRecipientNumberForMethod(
  method: DuesPaymentMethod,
  settings?: Pick<FinanceSettings, 'airtel_money_number' | 'moov_money_number'>
): string | null {
  if (method === 'airtel_money') {
    return settings?.airtel_money_number || OFFICIAL_AIRTEL_MONEY_NUMBER;
  }
  if (method === 'moov_money') {
    return settings?.moov_money_number || OFFICIAL_MOOV_MONEY_NUMBER;
  }
  return null;
}

/**
 * Date courante en heure locale du Gabon (Africa/Libreville) au format YYYY-MM-DD.
 */
export function getGabonTodayIso(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Libreville',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function getCurrentGabonYearMonth(now: Date = new Date()): { year: number; month: number } {
  const iso = getGabonTodayIso(now);
  const [y, m] = iso.split('-').map(Number);
  return { year: y, month: m };
}

export function formatPeriodLabel(year: number, month: number): string {
  const name = MONTH_LABELS_FR[Math.max(0, Math.min(11, month - 1))];
  return `${name} ${year}`;
}

export function formatPeriodShort(year: number, month: number): string {
  const name = MONTH_SHORT_FR[Math.max(0, Math.min(11, month - 1))];
  return `${name} ${year}`;
}

export function getDeadlineIsoForPeriod(
  year: number,
  month: number,
  deadlineDay: number = DUES_DEADLINE_DAY
): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(deadlineDay).padStart(2, '0')}`;
}

export function isPaymentAfterDeadline(
  paymentDateIso: string,
  year: number,
  month: number,
  deadlineDay: number = DUES_DEADLINE_DAY
): boolean {
  const deadline = getDeadlineIsoForPeriod(year, month, deadlineDay);
  return paymentDateIso.slice(0, 10) > deadline;
}

export function isPeriodPastDeadline(
  year: number,
  month: number,
  referenceDateIso: string = getGabonTodayIso(),
  deadlineDay: number = DUES_DEADLINE_DAY
): boolean {
  const deadline = getDeadlineIsoForPeriod(year, month, deadlineDay);
  return referenceDateIso.slice(0, 10) > deadline;
}

export function formatFcfa(amount: number): string {
  const safe = Math.round(Number.isFinite(amount) ? amount : 0);
  return `${new Intl.NumberFormat('fr-FR').format(safe)} FCFA`;
}

export function computeDaysBetweenIso(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso.slice(0, 10)}T00:00:00Z`);
  const b = Date.parse(`${toIso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.round((b - a) / (24 * 60 * 60 * 1000)));
}

/**
 * Calcule le statut mensuel officiel parmi les 5 statuts requis :
 *  - Payé dans les délais
 *  - Payé en retard
 *  - Paiement partiel
 *  - En attente de régularisation (impayé après le 10)
 *  - Non payé (impayé avant ou pendant la période normale du 5 au 10)
 */
export function resolveMonthlyDuesStatus(params: {
  paidFcfa: number;
  expectedFcfa: number;
  year: number;
  month: number;
  hasLateAllocation: boolean;
  referenceDateIso?: string;
  deadlineDay?: number;
}): MonthlyDuesStatus {
  const {
    paidFcfa,
    expectedFcfa,
    year,
    month,
    hasLateAllocation,
    referenceDateIso = getGabonTodayIso(),
    deadlineDay = DUES_DEADLINE_DAY,
  } = params;

  if (paidFcfa >= expectedFcfa && expectedFcfa > 0) {
    return hasLateAllocation ? 'paid_late' : 'paid_on_time';
  }
  if (paidFcfa > 0) {
    return 'partial';
  }
  return isPeriodPastDeadline(year, month, referenceDateIso, deadlineDay)
    ? 'pending_regularization'
    : 'unpaid';
}

export function getActiveMembersForFinance(members: FinanceMemberRef[]): FinanceMemberRef[] {
  return members.filter((m) => m.account_status !== 'archived');
}

export function getMemberDisplayName(member: FinanceMemberRef): string {
  const clean = (member.full_name ?? '').trim();
  if (clean) return clean;
  if (member.email) return member.email.split('@')[0];
  return 'Membre';
}

/**
 * Construit le tableau complet des cotisations mensuelles pour une période (mois/année).
 */
export function buildMonthlyDuesRows(params: {
  members: FinanceMemberRef[];
  payments: FinanceDuesPayment[];
  allocations: FinanceDuesAllocation[];
  year: number;
  month: number;
  settings?: FinanceSettings;
  referenceDateIso?: string;
}): MemberMonthlyDuesRow[] {
  const {
    members,
    payments,
    allocations,
    year,
    month,
    settings = DEFAULT_FINANCE_SETTINGS,
    referenceDateIso = getGabonTodayIso(),
  } = params;

  const expectedFcfa = settings.monthly_dues_fcfa;
  const deadlineDay = settings.payment_deadline_day;
  const verifiedPaymentMap = new Map<string, FinanceDuesPayment>();
  const pendingPaymentMap = new Map<string, FinanceDuesPayment>();
  for (const p of payments) {
    if (isVerifiedFinanceRecord(p)) {
      verifiedPaymentMap.set(p.id, p);
    } else if (isPendingFinanceRecord(p)) {
      pendingPaymentMap.set(p.id, p);
    }
  }

  const byMember = new Map<
    string,
    (FinanceDuesAllocation & {
      paymentDate: string;
      receiptNumber: string;
      paymentMethod: FinanceDuesPayment['payment_method'];
    })[]
  >();
  const pendingByMember = new Map<string, number>();

  for (const alloc of allocations) {
    if (alloc.status !== 'recorded') continue;
    if (alloc.period_year !== year || alloc.period_month !== month) continue;

    const pendingParent = pendingPaymentMap.get(alloc.payment_id);
    if (pendingParent) {
      pendingByMember.set(
        alloc.member_id,
        (pendingByMember.get(alloc.member_id) ?? 0) + Math.round(alloc.amount_fcfa)
      );
      continue;
    }

    const parent = verifiedPaymentMap.get(alloc.payment_id);
    if (!parent) continue;

    const list = byMember.get(alloc.member_id) ?? [];
    list.push({
      ...alloc,
      paymentDate: parent.payment_date,
      receiptNumber: parent.receipt_number,
      paymentMethod: parent.payment_method,
    });
    byMember.set(alloc.member_id, list);
  }

  const pastDeadline = isPeriodPastDeadline(year, month, referenceDateIso, deadlineDay);

  return getActiveMembersForFinance(members)
    .map((member) => {
      const memAllocs = (byMember.get(member.id) ?? []).sort((a, b) =>
        b.paymentDate.localeCompare(a.paymentDate)
      );
      const paidFcfa = memAllocs.reduce((sum, a) => sum + Math.round(a.amount_fcfa), 0);
      const pendingVerificationFcfa = pendingByMember.get(member.id) ?? 0;
      const remainingFcfa = Math.max(0, expectedFcfa - paidFcfa);
      const lastPaymentDate = memAllocs.length > 0 ? memAllocs[0].paymentDate : null;
      const hasLateAllocation = memAllocs.some(
        (a) => a.is_late || isPaymentAfterDeadline(a.paymentDate, year, month, deadlineDay)
      );
      const hasPostClosingRegularization = memAllocs.some((a) => a.is_post_closing_regularization);

      const status = resolveMonthlyDuesStatus({
        paidFcfa,
        expectedFcfa,
        year,
        month,
        hasLateAllocation,
        referenceDateIso,
        deadlineDay,
      });

      return {
        memberId: member.id,
        memberNumber: member.member_number,
        memberName: getMemberDisplayName(member),
        memberEmail: member.email ?? '',
        year,
        month,
        expectedFcfa,
        paidFcfa,
        remainingFcfa,
        lastPaymentDate,
        status,
        isLateNow: pastDeadline && remainingFcfa > 0,
        hasLatePayment: hasLateAllocation,
        hasPostClosingRegularization,
        pendingVerificationFcfa,
        allocations: memAllocs,
      };
    })
    .sort((a, b) => {
      if (a.memberNumber && b.memberNumber) return a.memberNumber - b.memberNumber;
      return a.memberName.localeCompare(b.memberName, 'fr');
    });
}

/**
 * Calcule automatiquement les indicateurs du tableau de bord financier pour un mois donné.
 * Aucune donnée fictive : tout provient strictement des enregistrements réels.
 */
export function computeMonthlyDashboardMetrics(params: {
  members: FinanceMemberRef[];
  payments: FinanceDuesPayment[];
  allocations: FinanceDuesAllocation[];
  expenses: FinanceExpense[];
  eventContributions: FinanceEventContribution[];
  year: number;
  month: number;
  settings?: FinanceSettings;
  referenceDateIso?: string;
}): MonthlyDashboardMetrics {
  const {
    members,
    payments,
    allocations,
    expenses,
    eventContributions,
    year,
    month,
    settings = DEFAULT_FINANCE_SETTINGS,
    referenceDateIso = getGabonTodayIso(),
  } = params;

  const rows = buildMonthlyDuesRows({
    members,
    payments,
    allocations,
    year,
    month,
    settings,
    referenceDateIso,
  });

  const paidOnTimeCount = rows.filter((r) => r.status === 'paid_on_time').length;
  const paidLateCount = rows.filter((r) => r.status === 'paid_late').length;
  const partialCount = rows.filter((r) => r.status === 'partial').length;
  const unpaidCount = rows.filter(
    (r) => r.status === 'unpaid' || r.status === 'pending_regularization'
  ).length;
  const lateMembersCount = rows.filter((r) => r.isLateNow).length;

  const expectedDuesFcfa = rows.reduce((s, r) => s + r.expectedFcfa, 0);
  const collectedDuesFcfa = rows.reduce((s, r) => s + r.paidFcfa, 0);
  const remainingDuesFcfa = Math.max(0, expectedDuesFcfa - collectedDuesFcfa);

  const periodPrefix = `${year}-${String(month).padStart(2, '0')}`;

  const verifiedPayments = payments.filter(isVerifiedFinanceRecord);
  const verifiedContribs = eventContributions.filter(isVerifiedFinanceRecord);
  const pendingPayments = payments.filter(isPendingFinanceRecord);
  const pendingContribs = eventContributions.filter(isPendingFinanceRecord);

  const monthVerifiedPayments = verifiedPayments.filter((p) =>
    p.payment_date.startsWith(periodPrefix)
  );
  const monthVerifiedContribs = verifiedContribs.filter((c) =>
    c.contribution_date.startsWith(periodPrefix)
  );

  const monthExpensesFcfa = expenses
    .filter((e) => e.status === 'recorded' && e.expense_date.startsWith(periodPrefix))
    .reduce((s, e) => s + Math.round(e.amount_fcfa), 0);

  const monthEventContributionsFcfa = monthVerifiedContribs.reduce(
    (s, c) => s + Math.round(c.amount_fcfa),
    0
  );

  const monthAirtelMoneyFcfa =
    monthVerifiedPayments
      .filter((p) => p.payment_method === 'airtel_money')
      .reduce((s, p) => s + Math.round(p.total_amount_fcfa), 0) +
    monthVerifiedContribs
      .filter((c) => c.payment_method === 'airtel_money')
      .reduce((s, c) => s + Math.round(c.amount_fcfa), 0);

  const monthMoovMoneyFcfa =
    monthVerifiedPayments
      .filter((p) => p.payment_method === 'moov_money')
      .reduce((s, p) => s + Math.round(p.total_amount_fcfa), 0) +
    monthVerifiedContribs
      .filter((c) => c.payment_method === 'moov_money')
      .reduce((s, c) => s + Math.round(c.amount_fcfa), 0);

  const monthOtherChannelFcfa =
    monthVerifiedPayments
      .filter((p) => p.payment_method !== 'airtel_money' && p.payment_method !== 'moov_money')
      .reduce((s, p) => s + Math.round(p.total_amount_fcfa), 0) +
    monthVerifiedContribs
      .filter((c) => c.payment_method !== 'airtel_money' && c.payment_method !== 'moov_money')
      .reduce((s, c) => s + Math.round(c.amount_fcfa), 0);

  const totalAirtelMoneyAllTimeFcfa =
    verifiedPayments
      .filter((p) => p.payment_method === 'airtel_money')
      .reduce((s, p) => s + Math.round(p.total_amount_fcfa), 0) +
    verifiedContribs
      .filter((c) => c.payment_method === 'airtel_money')
      .reduce((s, c) => s + Math.round(c.amount_fcfa), 0);

  const totalMoovMoneyAllTimeFcfa =
    verifiedPayments
      .filter((p) => p.payment_method === 'moov_money')
      .reduce((s, p) => s + Math.round(p.total_amount_fcfa), 0) +
    verifiedContribs
      .filter((c) => c.payment_method === 'moov_money')
      .reduce((s, c) => s + Math.round(c.amount_fcfa), 0);

  const pendingVerificationCount = pendingPayments.length + pendingContribs.length;
  const pendingVerificationFcfa =
    pendingPayments.reduce((s, p) => s + Math.round(p.total_amount_fcfa), 0) +
    pendingContribs.reduce((s, c) => s + Math.round(c.amount_fcfa), 0);

  const totalDuesCollectedAllTimeFcfa = verifiedPayments.reduce(
    (s, p) => s + Math.round(p.total_amount_fcfa),
    0
  );

  const totalEventContributionsAllTimeFcfa = verifiedContribs.reduce(
    (s, c) => s + Math.round(c.amount_fcfa),
    0
  );

  const totalExpensesAllTimeFcfa = expenses
    .filter((e) => e.status === 'recorded')
    .reduce((s, e) => s + Math.round(e.amount_fcfa), 0);

  const treasuryBalanceFcfa =
    totalDuesCollectedAllTimeFcfa + totalEventContributionsAllTimeFcfa - totalExpensesAllTimeFcfa;

  return {
    year,
    month,
    totalMembers: rows.length,
    paidCount: paidOnTimeCount + paidLateCount,
    paidOnTimeCount,
    paidLateCount,
    partialCount,
    unpaidCount,
    lateMembersCount,
    expectedDuesFcfa,
    collectedDuesFcfa,
    remainingDuesFcfa,
    monthExpensesFcfa,
    monthEventContributionsFcfa,
    monthAirtelMoneyFcfa,
    monthMoovMoneyFcfa,
    monthOtherChannelFcfa,
    pendingVerificationCount,
    pendingVerificationFcfa,
    totalAirtelMoneyAllTimeFcfa,
    totalMoovMoneyAllTimeFcfa,
    totalDuesCollectedAllTimeFcfa,
    totalEventContributionsAllTimeFcfa,
    totalExpensesAllTimeFcfa,
    treasuryBalanceFcfa,
  };
}

/**
 * Construit les 12 points mensuels d'une année pour les graphiques financiers.
 */
export function buildAnnualFinanceSeries(params: {
  members: FinanceMemberRef[];
  payments: FinanceDuesPayment[];
  allocations: FinanceDuesAllocation[];
  expenses: FinanceExpense[];
  eventContributions: FinanceEventContribution[];
  year: number;
  settings?: FinanceSettings;
  referenceDateIso?: string;
}): AnnualFinancePoint[] {
  const {
    members,
    payments,
    allocations,
    expenses,
    eventContributions,
    year,
    settings = DEFAULT_FINANCE_SETTINGS,
    referenceDateIso = getGabonTodayIso(),
  } = params;

  const activeCount = getActiveMembersForFinance(members).length;
  const expectedFcfa = activeCount * settings.monthly_dues_fcfa;

  // Solde d'ouverture avant le 1er janvier de l'année choisie (strictement vérifié)
  const yearStart = `${year}-01-01`;
  let runningBalance =
    payments
      .filter((p) => isVerifiedFinanceRecord(p) && p.payment_date < yearStart)
      .reduce((s, p) => s + Math.round(p.total_amount_fcfa), 0) +
    eventContributions
      .filter((c) => isVerifiedFinanceRecord(c) && c.contribution_date < yearStart)
      .reduce((s, c) => s + Math.round(c.amount_fcfa), 0) -
    expenses
      .filter((e) => e.status === 'recorded' && e.expense_date < yearStart)
      .reduce((s, e) => s + Math.round(e.amount_fcfa), 0);

  const series: AnnualFinancePoint[] = [];

  for (let m = 1; m <= 12; m++) {
    const prefix = `${year}-${String(m).padStart(2, '0')}`;
    const rows = buildMonthlyDuesRows({
      members,
      payments,
      allocations,
      year,
      month: m,
      settings,
      referenceDateIso,
    });

    const collectedDuesByPeriod = rows.reduce((s, r) => s + r.paidFcfa, 0);
    const lateCount = rows.filter((r) => r.isLateNow).length;

    const cashInDues = payments
      .filter((p) => isVerifiedFinanceRecord(p) && p.payment_date.startsWith(prefix))
      .reduce((s, p) => s + Math.round(p.total_amount_fcfa), 0);

    const eventContributionsFcfa = eventContributions
      .filter((c) => isVerifiedFinanceRecord(c) && c.contribution_date.startsWith(prefix))
      .reduce((s, c) => s + Math.round(c.amount_fcfa), 0);

    const expensesFcfa = expenses
      .filter((e) => e.status === 'recorded' && e.expense_date.startsWith(prefix))
      .reduce((s, e) => s + Math.round(e.amount_fcfa), 0);

    const totalIncomeFcfa = cashInDues + eventContributionsFcfa;
    runningBalance += totalIncomeFcfa - expensesFcfa;

    series.push({
      month: m,
      label: MONTH_SHORT_FR[m - 1],
      expectedFcfa,
      collectedDuesFcfa: collectedDuesByPeriod,
      eventContributionsFcfa,
      totalIncomeFcfa,
      expensesFcfa,
      lateCount,
      cumulativeBalanceFcfa: runningBalance,
    });
  }

  return series;
}

/**
 * Identifie automatiquement tous les membres en retard sur les mois passés (après le 10)
 * de l'année en cours jusqu'au mois de référence.
 */
export function buildArrearsList(params: {
  members: FinanceMemberRef[];
  payments: FinanceDuesPayment[];
  allocations: FinanceDuesAllocation[];
  year: number;
  settings?: FinanceSettings;
  referenceDateIso?: string;
}): MemberArrearsRow[] {
  const {
    members,
    payments,
    allocations,
    year,
    settings = DEFAULT_FINANCE_SETTINGS,
    referenceDateIso = getGabonTodayIso(),
  } = params;

  const deadlineDay = settings.payment_deadline_day;
  const dueMonths: number[] = [];
  for (let m = 1; m <= 12; m++) {
    if (isPeriodPastDeadline(year, m, referenceDateIso, deadlineDay)) {
      dueMonths.push(m);
    }
  }

  const activeMembers = getActiveMembersForFinance(members);
  const paymentMap = new Map<string, FinanceDuesPayment>();
  for (const p of payments) {
    if (isVerifiedFinanceRecord(p)) paymentMap.set(p.id, p);
  }

  const results: MemberArrearsRow[] = [];

  for (const member of activeMembers) {
    const overdueMonths: MemberArrearsRow['overdueMonths'] = [];
    let totalExpectedFcfa = 0;
    let totalPaidFcfa = 0;
    let totalRemainingFcfa = 0;

    for (const m of dueMonths) {
      const paid = allocations
        .filter(
          (a) =>
            a.status === 'recorded' &&
            a.member_id === member.id &&
            a.period_year === year &&
            a.period_month === m &&
            paymentMap.has(a.payment_id)
        )
        .reduce((s, a) => s + Math.round(a.amount_fcfa), 0);

      const expected = settings.monthly_dues_fcfa;
      const remaining = Math.max(0, expected - paid);

      if (remaining > 0) {
        overdueMonths.push({
          year,
          month: m,
          expectedFcfa: expected,
          paidFcfa: paid,
          remainingFcfa: remaining,
        });
        totalExpectedFcfa += expected;
        totalPaidFcfa += paid;
        totalRemainingFcfa += remaining;
      }
    }

    if (overdueMonths.length > 0) {
      const oldest = overdueMonths[0];
      const oldestDeadline = getDeadlineIsoForPeriod(oldest.year, oldest.month, deadlineDay);
      const regularizationCount = allocations.filter(
        (a) =>
          a.status === 'recorded' &&
          a.member_id === member.id &&
          paymentMap.has(a.payment_id) &&
          (a.is_late || a.is_post_closing_regularization)
      ).length;

      results.push({
        memberId: member.id,
        memberNumber: member.member_number,
        memberName: getMemberDisplayName(member),
        memberEmail: member.email ?? '',
        overdueMonths,
        overdueMonthCount: overdueMonths.length,
        totalExpectedFcfa,
        totalPaidFcfa,
        totalRemainingFcfa,
        oldestPeriodLabel: formatPeriodLabel(oldest.year, oldest.month),
        oldestAgeDays: computeDaysBetweenIso(oldestDeadline, referenceDateIso),
        regularizationCount,
      });
    }
  }

  return results.sort(
    (a, b) => b.totalRemainingFcfa - a.totalRemainingFcfa || b.oldestAgeDays - a.oldestAgeDays
  );
}

/**
 * Répartit automatiquement un montant total versé sur une liste ordonnée de périodes mensuelles,
 * sans jamais dépasser le reste dû par mois (2 000 FCFA - déjà payé).
 */
export function distributePaymentAcrossPeriods(params: {
  totalAmountFcfa: number;
  periods: { year: number; month: number; alreadyPaidFcfa: number }[];
  monthlyDuesFcfa?: number;
}): { allocations: DuesAllocationInput[]; unallocatedFcfa: number } {
  const { totalAmountFcfa, periods, monthlyDuesFcfa = MONTHLY_DUES_FCFA } = params;
  let remaining = Math.max(0, Math.round(totalAmountFcfa));
  const allocations: DuesAllocationInput[] = [];

  for (const period of periods) {
    if (remaining <= 0) break;
    const periodCap = Math.max(0, monthlyDuesFcfa - Math.round(period.alreadyPaidFcfa));
    if (periodCap <= 0) continue;
    const allocated = Math.min(remaining, periodCap);
    allocations.push({
      period_year: period.year,
      period_month: period.month,
      amount_fcfa: allocated,
    });
    remaining -= allocated;
  }

  return { allocations, unallocatedFcfa: remaining };
}

/**
 * Calcule le bilan financier distinct de chaque événement / cérémonie
 * (contributions exceptionnelles - dépenses liées à l'événement).
 */
export function buildEventFinanceSummaries(params: {
  events: FinanceEvent[];
  contributions: FinanceEventContribution[];
  expenses: FinanceExpense[];
}): EventFinanceSummary[] {
  const { events, contributions, expenses } = params;

  return events
    .map((event) => {
      const evContribs = contributions.filter(
        (c) => isVerifiedFinanceRecord(c) && c.finance_event_id === event.id
      );
      const pendingContributionsCount = contributions.filter(
        (c) => isPendingFinanceRecord(c) && c.finance_event_id === event.id
      ).length;
      const evExpenses = expenses.filter(
        (e) => e.status === 'recorded' && e.finance_event_id === event.id
      );
      const contributionsFcfa = evContribs.reduce((s, c) => s + Math.round(c.amount_fcfa), 0);
      const expensesFcfa = evExpenses.reduce((s, e) => s + Math.round(e.amount_fcfa), 0);
      const balanceFcfa = contributionsFcfa - expensesFcfa;
      const budgetGapFcfa = event.budget_fcfa - expensesFcfa;

      return {
        event,
        contributionsCount: evContribs.length,
        contributionsFcfa,
        pendingContributionsCount,
        expensesCount: evExpenses.length,
        expensesFcfa,
        balanceFcfa,
        budgetGapFcfa,
      };
    })
    .sort((a, b) => b.event.event_date.localeCompare(a.event.event_date));
}

/**
 * Compare la photographie initiale d'une clôture mensuelle avec l'état en direct
 * afin de faire ressortir les régularisations tardives post-clôture.
 */
export function computeClosingComparison(params: {
  closing: FinanceMonthlyClosing;
  liveRows: MemberMonthlyDuesRow[];
}): {
  postClosingCollectedFcfa: number;
  postClosingRegularizationsCount: number;
  liveCollectedFcfa: number;
  liveRemainingFcfa: number;
  livePaidCount: number;
  livePartialCount: number;
  liveUnpaidCount: number;
} {
  const { closing, liveRows } = params;
  const liveCollectedFcfa = liveRows.reduce((s, r) => s + r.paidFcfa, 0);
  const liveRemainingFcfa = liveRows.reduce((s, r) => s + r.remainingFcfa, 0);
  const livePaidCount = liveRows.filter(
    (r) => r.status === 'paid_on_time' || r.status === 'paid_late'
  ).length;
  const livePartialCount = liveRows.filter((r) => r.status === 'partial').length;
  const liveUnpaidCount = liveRows.filter(
    (r) => r.status === 'unpaid' || r.status === 'pending_regularization'
  ).length;
  const postClosingRegularizationsCount = liveRows.filter(
    (r) => r.hasPostClosingRegularization
  ).length;
  const postClosingCollectedFcfa = Math.max(0, liveCollectedFcfa - closing.initial_collected_fcfa);

  return {
    postClosingCollectedFcfa,
    postClosingRegularizationsCount,
    liveCollectedFcfa,
    liveRemainingFcfa,
    livePaidCount,
    livePartialCount,
    liveUnpaidCount,
  };
}

/**
 * Génère une fiche annuelle complète pour un seul membre (12 mois).
 */
export function buildMemberAnnualSheet(params: {
  member: FinanceMemberRef;
  payments: FinanceDuesPayment[];
  allocations: FinanceDuesAllocation[];
  year: number;
  settings?: FinanceSettings;
  referenceDateIso?: string;
}): {
  rows: MemberMonthlyDuesRow[];
  totalExpectedFcfa: number;
  totalPaidFcfa: number;
  totalRemainingFcfa: number;
  lateMonthsCount: number;
  regularizationsCount: number;
} {
  const {
    member,
    payments,
    allocations,
    year,
    settings = DEFAULT_FINANCE_SETTINGS,
    referenceDateIso = getGabonTodayIso(),
  } = params;

  const rows: MemberMonthlyDuesRow[] = [];
  for (let m = 1; m <= 12; m++) {
    const [row] = buildMonthlyDuesRows({
      members: [member],
      payments,
      allocations,
      year,
      month: m,
      settings,
      referenceDateIso,
    });
    if (row) rows.push(row);
  }

  return {
    rows,
    totalExpectedFcfa: rows.reduce((s, r) => s + r.expectedFcfa, 0),
    totalPaidFcfa: rows.reduce((s, r) => s + r.paidFcfa, 0),
    totalRemainingFcfa: rows.reduce((s, r) => s + r.remainingFcfa, 0),
    lateMonthsCount: rows.filter((r) => r.isLateNow).length,
    regularizationsCount: rows.filter((r) => r.status === 'paid_late').length,
  };
}

export function generateIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}-${rand}`;
}
