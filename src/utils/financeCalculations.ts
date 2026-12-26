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
  type FinanceContributorReference,
  type FinanceDuesAllocation,
  type FinanceDuesPayment,
  type FinanceEvent,
  type FinanceEventContribution,
  type FinanceExpense,
  type FinanceExternalContributor,
  type FinanceMemberRef,
  type FinanceMonthlyClosing,
  type FinanceSettings,
  type InstitutionalStatus,
  type MemberArrearsRow,
  type MemberMonthlyDuesRow,
  type MemberPersonalDuesSummary,
  type MemberPersonalEventContribution,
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

export function getActiveExternalContributors(
  externalContributors: FinanceExternalContributor[]
): FinanceExternalContributor[] {
  return externalContributors.filter((c) => c.is_active !== false);
}

export function getMemberDisplayName(member: FinanceMemberRef): string {
  const clean = (member.full_name ?? '').trim();
  if (clean) return clean;
  if (member.email) return member.email.split('@')[0];
  return 'Membre';
}

export function getExternalContributorDisplayName(
  ext: Pick<FinanceExternalContributor, 'first_name' | 'last_name'>
): string {
  return `${ext.first_name ?? ''} ${ext.last_name ?? ''}`.trim() || 'Contributeur externe';
}

export function getPayerKeyForRecord(record: {
  member_id?: string | null;
  external_contributor_id?: string | null;
}): string | null {
  if (record.member_id) return `member:${record.member_id}`;
  if (record.external_contributor_id) return `external:${record.external_contributor_id}`;
  return null;
}

export function normalizePersonName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Calcule les 3 premières lettres majuscules (sans accents ni ponctuation) du nom.
 * Complète avec 'X' si le nom comporte moins de 3 lettres.
 */
export function computeContributorNamePrefix(lastName: string): string {
  const clean = (lastName ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z]/g, '');
  if (!clean) return 'XXX';
  return clean.slice(0, 3).padEnd(3, 'X');
}

/**
 * Extrait le nom de famille depuis un nom complet (dernier mot) ou l'e-mail si absent.
 */
export function extractLastNameForPrefix(fullName?: string | null, fallbackEmail?: string | null): string {
  let clean = (fullName ?? '').trim().replace(/\s+/g, ' ');
  if (!clean && fallbackEmail) {
    clean = fallbackEmail.trim().split('@')[0] ?? '';
  }
  const parts = clean.split(' ').filter(Boolean);
  const lastWord = parts.length > 0 ? parts[parts.length - 1] : '';
  return computeContributorNamePrefix(lastWord);
}

/**
 * Formate la référence unique institutionnelle :
 * ex. computeContributorNamePrefix('Memiaghe') + 1 + 'MEMBRE' => 'MEM-001-MEMBRE'
 */
export function formatContributorReference(
  lastNameOrPrefix: string,
  seqNumber: number,
  institutionalStatus: InstitutionalStatus = 'MEMBRE'
): string {
  const prefix = computeContributorNamePrefix(lastNameOrPrefix);
  const safeSeq = Math.max(1, Math.floor(Number.isFinite(seqNumber) ? seqNumber : 1));
  const padded = String(safeSeq).padStart(Math.max(3, String(safeSeq).length), '0');
  return `${prefix}-${padded}-${institutionalStatus}`;
}

export interface ContributorReferenceMaps {
  byMemberId: Map<string, FinanceContributorReference>;
  byExternalId: Map<string, FinanceContributorReference>;
  byId: Map<string, FinanceContributorReference>;
}

export function buildContributorReferenceMaps(
  refs: FinanceContributorReference[] = []
): ContributorReferenceMaps {
  const byMemberId = new Map<string, FinanceContributorReference>();
  const byExternalId = new Map<string, FinanceContributorReference>();
  const byId = new Map<string, FinanceContributorReference>();
  for (const r of refs) {
    byId.set(r.id, r);
    if (r.member_id) byMemberId.set(r.member_id, r);
    if (r.external_contributor_id) byExternalId.set(r.external_contributor_id, r);
  }
  return { byMemberId, byExternalId, byId };
}

export function resolveContributorReference(
  maps: ContributorReferenceMaps,
  target: { memberId?: string | null; externalContributorId?: string | null }
): FinanceContributorReference | null {
  if (target.memberId) return maps.byMemberId.get(target.memberId) ?? null;
  if (target.externalContributorId) return maps.byExternalId.get(target.externalContributorId) ?? null;
  return null;
}

/**
 * Détecte les homonymies ou ressemblances fortes avant création d'un contributeur externe.
 * Ne fusionne jamais automatiquement : renvoie simplement les profils existants à vérifier.
 */
export function findSimilarExternalContributors(
  firstName: string,
  lastName: string,
  existing: FinanceExternalContributor[]
): FinanceExternalContributor[] {
  const normFirst = normalizePersonName(firstName);
  const normLast = normalizePersonName(lastName);
  if (!normFirst && !normLast) return [];

  const targetFull = normalizePersonName(`${firstName} ${lastName}`);
  const targetRev = normalizePersonName(`${lastName} ${firstName}`);
  const targetTokens = new Set(`${normFirst} ${normLast}`.split(' ').filter((t) => t.length >= 2));

  return existing.filter((ext) => {
    const extFull = normalizePersonName(`${ext.first_name} ${ext.last_name}`);
    const extRev = normalizePersonName(`${ext.last_name} ${ext.first_name}`);
    if (extFull === targetFull || extFull === targetRev || extRev === targetFull) {
      return true;
    }
    if (normLast.length >= 3 && normalizePersonName(ext.last_name) === normLast) {
      const extFirst = normalizePersonName(ext.first_name);
      if (!normFirst || extFirst.startsWith(normFirst.slice(0, 3)) || normFirst.startsWith(extFirst.slice(0, 3))) {
        return true;
      }
    }
    if (targetTokens.size >= 2) {
      const extTokens = new Set(extFull.split(' ').filter((t) => t.length >= 2));
      let overlap = 0;
      for (const tok of targetTokens) {
        if (extTokens.has(tok)) overlap += 1;
      }
      if (overlap >= 2) return true;
    }
    return false;
  });
}

/**
 * Construit le tableau complet des cotisations mensuelles (membres inscrits + contributeurs externes).
 */
export function buildMonthlyDuesRows(params: {
  members: FinanceMemberRef[];
  externalContributors?: FinanceExternalContributor[];
  contributorReferences?: FinanceContributorReference[];
  payments: FinanceDuesPayment[];
  allocations: FinanceDuesAllocation[];
  year: number;
  month: number;
  settings?: FinanceSettings;
  referenceDateIso?: string;
}): MemberMonthlyDuesRow[] {
  const {
    members,
    externalContributors = [],
    contributorReferences = [],
    payments,
    allocations,
    year,
    month,
    settings = DEFAULT_FINANCE_SETTINGS,
    referenceDateIso = getGabonTodayIso(),
  } = params;

  const refMaps = buildContributorReferenceMaps(contributorReferences);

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

  const byPayer = new Map<
    string,
    (FinanceDuesAllocation & {
      paymentDate: string;
      receiptNumber: string;
      paymentMethod: FinanceDuesPayment['payment_method'];
    })[]
  >();
  const pendingByPayer = new Map<string, number>();

  for (const alloc of allocations) {
    if (alloc.status !== 'recorded') continue;
    if (alloc.period_year !== year || alloc.period_month !== month) continue;

    const payerKey = getPayerKeyForRecord(alloc);
    if (!payerKey) continue;

    const pendingParent = pendingPaymentMap.get(alloc.payment_id);
    if (pendingParent) {
      pendingByPayer.set(
        payerKey,
        (pendingByPayer.get(payerKey) ?? 0) + Math.round(alloc.amount_fcfa)
      );
      continue;
    }

    const parent = verifiedPaymentMap.get(alloc.payment_id);
    if (!parent) continue;

    const list = byPayer.get(payerKey) ?? [];
    list.push({
      ...alloc,
      paymentDate: parent.payment_date,
      receiptNumber: parent.receipt_number,
      paymentMethod: parent.payment_method,
    });
    byPayer.set(payerKey, list);
  }

  const pastDeadline = isPeriodPastDeadline(year, month, referenceDateIso, deadlineDay);

  const buildRow = (opts: {
    payerType: MemberMonthlyDuesRow['payerType'];
    payerKey: string;
    memberId: string;
    externalContributorId?: string | null;
    contributorCode?: string | null;
    contributorReference?: string | null;
    institutionalStatus?: InstitutionalStatus | null;
    phone?: string | null;
    memberNumber: number | null;
    memberName: string;
    memberEmail: string;
  }): MemberMonthlyDuesRow => {
    const memAllocs = (byPayer.get(opts.payerKey) ?? []).sort((a, b) =>
      b.paymentDate.localeCompare(a.paymentDate)
    );
    const paidFcfa = memAllocs.reduce((sum, a) => sum + Math.round(a.amount_fcfa), 0);
    const pendingVerificationFcfa = pendingByPayer.get(opts.payerKey) ?? 0;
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
      ...opts,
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
  };

  const memberRows = getActiveMembersForFinance(members).map((member) => {
    const ref = refMaps.byMemberId.get(member.id) ?? null;
    return buildRow({
      payerType: 'registered_member',
      payerKey: `member:${member.id}`,
      memberId: member.id,
      contributorReference: ref?.contributor_reference ?? null,
      institutionalStatus: ref?.institutional_status ?? null,
      memberNumber: member.member_number,
      memberName: getMemberDisplayName(member),
      memberEmail: member.email ?? '',
    });
  });

  const externalRows = getActiveExternalContributors(externalContributors).map((ext) => {
    const ref = refMaps.byExternalId.get(ext.id) ?? null;
    return buildRow({
      payerType: 'external_contributor',
      payerKey: `external:${ext.id}`,
      memberId: ext.id,
      externalContributorId: ext.id,
      contributorCode: ext.contributor_code,
      contributorReference: ref?.contributor_reference ?? null,
      institutionalStatus: ref?.institutional_status ?? null,
      phone: ext.phone,
      memberNumber: null,
      memberName: getExternalContributorDisplayName(ext),
      memberEmail: '',
    });
  });

  return [...memberRows, ...externalRows].sort((a, b) => {
    if (a.payerType !== b.payerType) {
      return a.payerType === 'registered_member' ? -1 : 1;
    }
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
  externalContributors?: FinanceExternalContributor[];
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
    externalContributors = [],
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
    externalContributors,
    payments,
    allocations,
    year,
    month,
    settings,
    referenceDateIso,
  });

  const registeredRows = rows.filter((r) => r.payerType === 'registered_member');
  const externalRows = rows.filter((r) => r.payerType === 'external_contributor');

  const paidOnTimeCount = rows.filter((r) => r.status === 'paid_on_time').length;
  const paidLateCount = rows.filter((r) => r.status === 'paid_late').length;
  const partialCount = rows.filter((r) => r.status === 'partial').length;
  const unpaidCount = rows.filter(
    (r) => r.status === 'unpaid' || r.status === 'pending_regularization'
  ).length;
  const lateMembersCount = rows.filter((r) => r.isLateNow).length;

  const expectedDuesFcfa = rows.reduce((s, r) => s + r.expectedFcfa, 0);
  const collectedDuesFcfa = rows.reduce((s, r) => s + r.paidFcfa, 0);
  const monthRegisteredCollectedFcfa = registeredRows.reduce((s, r) => s + r.paidFcfa, 0);
  const monthExternalCollectedFcfa = externalRows.reduce((s, r) => s + r.paidFcfa, 0);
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
  const registeredDuesAllTimeFcfa = verifiedPayments
    .filter((p) => Boolean(p.member_id))
    .reduce((s, p) => s + Math.round(p.total_amount_fcfa), 0);
  const externalDuesAllTimeFcfa = verifiedPayments
    .filter((p) => Boolean(p.external_contributor_id))
    .reduce((s, p) => s + Math.round(p.total_amount_fcfa), 0);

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
    registeredMembersCount: registeredRows.length,
    externalContributorsCount: externalRows.length,
    paidCount: paidOnTimeCount + paidLateCount,
    paidOnTimeCount,
    paidLateCount,
    partialCount,
    unpaidCount,
    lateMembersCount,
    expectedDuesFcfa,
    collectedDuesFcfa,
    monthRegisteredCollectedFcfa,
    monthExternalCollectedFcfa,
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
    registeredDuesAllTimeFcfa,
    externalDuesAllTimeFcfa,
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
  externalContributors?: FinanceExternalContributor[];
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
    externalContributors = [],
    payments,
    allocations,
    expenses,
    eventContributions,
    year,
    settings = DEFAULT_FINANCE_SETTINGS,
    referenceDateIso = getGabonTodayIso(),
  } = params;

  const activeCount =
    getActiveMembersForFinance(members).length +
    getActiveExternalContributors(externalContributors).length;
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
      externalContributors,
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
 * Identifie automatiquement tous les membres inscrits ET contributeurs externes en retard
 * sur les mois passés (après le 10) de l'année en cours.
 */
export function buildArrearsList(params: {
  members: FinanceMemberRef[];
  externalContributors?: FinanceExternalContributor[];
  contributorReferences?: FinanceContributorReference[];
  payments: FinanceDuesPayment[];
  allocations: FinanceDuesAllocation[];
  year: number;
  settings?: FinanceSettings;
  referenceDateIso?: string;
}): MemberArrearsRow[] {
  const {
    members,
    externalContributors = [],
    contributorReferences = [],
    payments,
    allocations,
    year,
    settings = DEFAULT_FINANCE_SETTINGS,
    referenceDateIso = getGabonTodayIso(),
  } = params;

  const refMaps = buildContributorReferenceMaps(contributorReferences);
  const deadlineDay = settings.payment_deadline_day;
  const dueMonths: number[] = [];
  for (let m = 1; m <= 12; m++) {
    if (isPeriodPastDeadline(year, m, referenceDateIso, deadlineDay)) {
      dueMonths.push(m);
    }
  }

  const paymentMap = new Map<string, FinanceDuesPayment>();
  for (const p of payments) {
    if (isVerifiedFinanceRecord(p)) paymentMap.set(p.id, p);
  }

  const payers: {
    payerType: MemberArrearsRow['payerType'];
    payerKey: string;
    memberId: string;
    externalContributorId?: string | null;
    contributorCode?: string | null;
    contributorReference?: string | null;
    institutionalStatus?: InstitutionalStatus | null;
    memberNumber: number | null;
    memberName: string;
    memberEmail: string;
  }[] = [
    ...getActiveMembersForFinance(members).map((member) => {
      const ref = refMaps.byMemberId.get(member.id) ?? null;
      return {
        payerType: 'registered_member' as const,
        payerKey: `member:${member.id}`,
        memberId: member.id,
        contributorReference: ref?.contributor_reference ?? null,
        institutionalStatus: ref?.institutional_status ?? null,
        memberNumber: member.member_number,
        memberName: getMemberDisplayName(member),
        memberEmail: member.email ?? '',
      };
    }),
    ...getActiveExternalContributors(externalContributors).map((ext) => {
      const ref = refMaps.byExternalId.get(ext.id) ?? null;
      return {
        payerType: 'external_contributor' as const,
        payerKey: `external:${ext.id}`,
        memberId: ext.id,
        externalContributorId: ext.id,
        contributorCode: ext.contributor_code,
        contributorReference: ref?.contributor_reference ?? null,
        institutionalStatus: ref?.institutional_status ?? null,
        memberNumber: null,
        memberName: getExternalContributorDisplayName(ext),
        memberEmail: '',
      };
    }),
  ];

  const results: MemberArrearsRow[] = [];

  for (const payer of payers) {
    const overdueMonths: MemberArrearsRow['overdueMonths'] = [];
    let totalExpectedFcfa = 0;
    let totalPaidFcfa = 0;
    let totalRemainingFcfa = 0;

    for (const m of dueMonths) {
      const paid = allocations
        .filter(
          (a) =>
            a.status === 'recorded' &&
            getPayerKeyForRecord(a) === payer.payerKey &&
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
          getPayerKeyForRecord(a) === payer.payerKey &&
          paymentMap.has(a.payment_id) &&
          (a.is_late || a.is_post_closing_regularization)
      ).length;

      results.push({
        payerType: payer.payerType,
        payerKey: payer.payerKey,
        memberId: payer.memberId,
        externalContributorId: payer.externalContributorId,
        contributorCode: payer.contributorCode,
        contributorReference: payer.contributorReference,
        institutionalStatus: payer.institutionalStatus,
        memberNumber: payer.memberNumber,
        memberName: payer.memberName,
        memberEmail: payer.memberEmail,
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
 * Génère une fiche annuelle complète pour un membre inscrit OU un contributeur externe (12 mois).
 */
export function buildMemberAnnualSheet(params: {
  member?: FinanceMemberRef | null;
  externalContributor?: FinanceExternalContributor | null;
  contributorReference?: FinanceContributorReference | null;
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
    externalContributor,
    contributorReference,
    payments,
    allocations,
    year,
    settings = DEFAULT_FINANCE_SETTINGS,
    referenceDateIso = getGabonTodayIso(),
  } = params;

  const rows: MemberMonthlyDuesRow[] = [];
  for (let m = 1; m <= 12; m++) {
    const [row] = buildMonthlyDuesRows({
      members: member ? [member] : [],
      externalContributors: externalContributor ? [externalContributor] : [],
      contributorReferences: contributorReference ? [contributorReference] : [],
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

/**
 * Retourne la liste lisible des périodes couvertes par un versement donné
 * (ex. « Mars 2026 », « Février 2026, Mars 2026 »).
 */
export function getPaymentCoveredPeriodsLabel(
  paymentId: string,
  allocations: FinanceDuesAllocation[]
): string {
  const matched = allocations
    .filter((a) => a.payment_id === paymentId)
    .sort((a, b) => a.period_year - b.period_year || a.period_month - b.period_month);
  if (matched.length === 0) return '—';
  return matched
    .map((a) => formatPeriodLabel(a.period_year, a.period_month))
    .join(', ');
}

function getYearMonthFromIso(isoDate: string): { year: number; month: number } | null {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return null;
  const local = getGabonTodayIso(date);
  const [y, m] = local.split('-').map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || m < 1 || m > 12) return null;
  return { year: y, month: m };
}

/**
 * Calcule le tableau de bord personnel complet d'un membre inscrit STRICTEMENT
 * à partir de ses données financières réelles depuis son mois d'inscription.
 * Isole explicitement les enregistrements appartenant à member.id.
 */
export function computeMemberPersonalDuesSummary(params: {
  member: FinanceMemberRef;
  contributorReference?: FinanceContributorReference | null;
  payments: FinanceDuesPayment[];
  allocations: FinanceDuesAllocation[];
  eventContributions?: MemberPersonalEventContribution[];
  settings?: FinanceSettings;
  referenceDateIso?: string;
}): MemberPersonalDuesSummary {
  const {
    member,
    contributorReference = null,
    payments,
    allocations,
    eventContributions = [],
    settings = DEFAULT_FINANCE_SETTINGS,
    referenceDateIso = getGabonTodayIso(),
  } = params;

  // Isolation défensive côté calcul : uniquement les lignes du membre concerné
  const ownPayments = payments.filter((p) => p.member_id === member.id);
  const ownAllocations = allocations.filter((a) => a.member_id === member.id);
  const ownEventContribs = eventContributions.filter((c) => c.member_id === member.id);

  const [curYear, curMonth] = referenceDateIso.split('-').map(Number);
  const regYm = getYearMonthFromIso(member.created_at) ?? { year: curYear, month: curMonth };

  let startYear = regYm.year;
  let startMonth = regYm.month;

  // Ne pas dépasser la date courante si l'inscription est horodatée dans le futur
  if (startYear > curYear || (startYear === curYear && startMonth > curMonth)) {
    startYear = curYear;
    startMonth = curMonth;
  }

  // Inclure toute période antérieure déjà allouée pour ce membre (ex. rattrapage historique)
  for (const alloc of ownAllocations) {
    if (alloc.status !== 'recorded') continue;
    if (
      alloc.period_year < startYear ||
      (alloc.period_year === startYear && alloc.period_month < startMonth)
    ) {
      startYear = alloc.period_year;
      startMonth = alloc.period_month;
    }
  }

  const monthlyRows: MemberMonthlyDuesRow[] = [];
  let y = startYear;
  let m = startMonth;
  let safety = 0;
  while ((y < curYear || (y === curYear && m <= curMonth)) && safety < 240) {
    const [row] = buildMonthlyDuesRows({
      members: [member],
      contributorReferences: contributorReference ? [contributorReference] : [],
      payments: ownPayments,
      allocations: ownAllocations,
      year: y,
      month: m,
      settings,
      referenceDateIso,
    });
    if (row) monthlyRows.push(row);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    safety += 1;
  }

  const totalExpectedFcfa = monthlyRows.reduce((s, r) => s + r.expectedFcfa, 0);
  const totalPaidFcfa = monthlyRows.reduce((s, r) => s + r.paidFcfa, 0);
  const totalPendingVerificationFcfa = monthlyRows.reduce(
    (s, r) => s + r.pendingVerificationFcfa,
    0
  );
  const totalRemainingFcfa = Math.max(0, totalExpectedFcfa - totalPaidFcfa);

  const paidOnTimeMonthsCount = monthlyRows.filter((r) => r.status === 'paid_on_time').length;
  const paidLateMonthsCount = monthlyRows.filter((r) => r.status === 'paid_late').length;
  const fullyPaidMonthsCount = paidOnTimeMonthsCount + paidLateMonthsCount;
  const partialMonthsCount = monthlyRows.filter((r) => r.status === 'partial').length;
  const lateMonthsCount = monthlyRows.filter((r) => r.isLateNow).length;
  const unpaidMonthsCount = monthlyRows.filter(
    (r) => r.status === 'unpaid' || r.status === 'pending_regularization'
  ).length;

  const progressPercent =
    totalExpectedFcfa > 0
      ? Math.min(100, Math.round((totalPaidFcfa / totalExpectedFcfa) * 100))
      : 0;

  const verifiedActivePayments = ownPayments
    .filter(isVerifiedFinanceRecord)
    .sort(
      (a, b) =>
        b.payment_date.localeCompare(a.payment_date) ||
        b.created_at.localeCompare(a.created_at)
    );

  const latest = verifiedActivePayments[0] ?? null;
  const lastPayment = latest
    ? {
        id: latest.id,
        paymentDate: latest.payment_date,
        amountFcfa: Math.round(latest.total_amount_fcfa),
        receiptNumber: latest.receipt_number,
        paymentMethod: latest.payment_method,
      }
    : null;

  const totalEventContributionsFcfa = ownEventContribs
    .filter(isVerifiedFinanceRecord)
    .reduce((s, c) => s + Math.round(c.amount_fcfa), 0);
  const pendingEventContributionsFcfa = ownEventContribs
    .filter(isPendingFinanceRecord)
    .reduce((s, c) => s + Math.round(c.amount_fcfa), 0);

  const yearsSet = new Set<number>([curYear, curYear + 1]);
  for (let yr = startYear; yr <= curYear; yr += 1) {
    yearsSet.add(yr);
  }
  for (const a of ownAllocations) {
    if (a.period_year >= 2020 && a.period_year <= 2100) yearsSet.add(a.period_year);
  }
  const availableYears = Array.from(yearsSet).sort((a, b) => b - a);

  return {
    startYear,
    startMonth,
    currentYear: curYear,
    currentMonth: curMonth,
    totalMonthsElapsed: monthlyRows.length,
    totalExpectedFcfa,
    totalPaidFcfa,
    totalPendingVerificationFcfa,
    totalRemainingFcfa,
    fullyPaidMonthsCount,
    paidOnTimeMonthsCount,
    paidLateMonthsCount,
    partialMonthsCount,
    lateMonthsCount,
    unpaidMonthsCount,
    progressPercent,
    lastPayment,
    totalEventContributionsFcfa,
    pendingEventContributionsFcfa,
    monthlyRows,
    availableYears,
  };
}

export function generateIdempotencyKey(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  return `${prefix}-${rand}`;
}
