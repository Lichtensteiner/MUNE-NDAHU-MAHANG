export const MONTHLY_DUES_FCFA = 2000;
export const DUES_WINDOW_START_DAY = 5;
export const DUES_DEADLINE_DAY = 10;

export const OFFICIAL_AIRTEL_MONEY_NUMBER = '077022306';
export const OFFICIAL_MOOV_MONEY_NUMBER = '062641120';

export type DuesPaymentMethod = 'airtel_money' | 'moov_money' | 'cash' | 'other' | 'mobile_money';

export type ReconciliationStatus = 'pending_verification' | 'verified' | 'rejected';

export type DuesRecordStatus = 'recorded' | 'voided';

export type MonthlyDuesStatus =
  | 'unpaid'
  | 'partial'
  | 'paid_on_time'
  | 'paid_late'
  | 'pending_regularization';

export type ExpenseCategory =
  | 'temple_ceremony'
  | 'traditional_event'
  | 'activity_organization'
  | 'supplies'
  | 'travel'
  | 'other';

export type FinanceEventStatus = 'planned' | 'active' | 'closed' | 'cancelled';

export type ClosingStatus = 'closed' | 'reopened';

export const MONTH_LABELS_FR = [
  'Janvier',
  'Février',
  'Mars',
  'Avril',
  'Mai',
  'Juin',
  'Juillet',
  'Août',
  'Septembre',
  'Octobre',
  'Novembre',
  'Décembre',
] as const;

export const MONTH_SHORT_FR = [
  'Janv.',
  'Févr.',
  'Mars',
  'Avr.',
  'Mai',
  'Juin',
  'Juil.',
  'Août',
  'Sept.',
  'Oct.',
  'Nov.',
  'Déc.',
] as const;

export const DUES_STATUS_META: Record<
  MonthlyDuesStatus,
  { label: string; textClass: string; dotClass: string; bgClass: string }
> = {
  unpaid: {
    label: 'Non payé',
    textClass: 'text-[#5C4033] dark:text-[#D5CFC2]',
    dotClass: 'bg-[#78655A]',
    bgClass: 'bg-[#EFECE4] dark:bg-[#252B33]',
  },
  partial: {
    label: 'Paiement partiel',
    textClass: 'text-[#9A6700] dark:text-[#F2CC60]',
    dotClass: 'bg-[#D97706]',
    bgClass: 'bg-[#FEF3C7] dark:bg-[#3A2A08]',
  },
  paid_on_time: {
    label: 'Payé dans les délais',
    textClass: 'text-[#1B4332] dark:text-[#6EE7B7]',
    dotClass: 'bg-[#16A34A]',
    bgClass: 'bg-[#E6F4EC] dark:bg-[#132C20]',
  },
  paid_late: {
    label: 'Payé en retard',
    textClass: 'text-[#7A5E1D] dark:text-[#E7CA7C]',
    dotClass: 'bg-[#A68438]',
    bgClass: 'bg-[#F8F1DC] dark:bg-[#2F2612]',
  },
  pending_regularization: {
    label: 'En attente de régularisation',
    textClass: 'text-[#8B261D] dark:text-[#FCA5A5]',
    dotClass: 'bg-[#DC2626]',
    bgClass: 'bg-[#FCE8E6] dark:bg-[#3A1614]',
  },
};

export const PAYMENT_METHOD_LABELS: Record<DuesPaymentMethod, string> = {
  airtel_money: `Airtel Money (${OFFICIAL_AIRTEL_MONEY_NUMBER})`,
  moov_money: `Moov Money (${OFFICIAL_MOOV_MONEY_NUMBER})`,
  cash: 'Espèces',
  other: 'Autre mode',
  mobile_money: 'Transfert mobile',
};

export const PAYMENT_METHOD_SHORT_LABELS: Record<DuesPaymentMethod, string> = {
  airtel_money: 'Airtel Money',
  moov_money: 'Moov Money',
  cash: 'Espèces',
  other: 'Autre',
  mobile_money: 'Mobile Money',
};

export const RECONCILIATION_STATUS_META: Record<
  ReconciliationStatus,
  { label: string; textClass: string }
> = {
  pending_verification: {
    label: 'En attente de vérification',
    textClass: 'text-[#9A6700] dark:text-[#F2CC60]',
  },
  verified: {
    label: 'Vérifié & rapproché',
    textClass: 'text-[#1B4332] dark:text-[#6EE7B7]',
  },
  rejected: {
    label: 'Rejeté / non reçu',
    textClass: 'text-[#8B261D] dark:text-[#FCA5A5]',
  },
};

export const EXPENSE_CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  temple_ceremony: 'Cérémonies du temple',
  traditional_event: 'Événements traditionnels',
  activity_organization: 'Organisation des activités',
  supplies: 'Achats et fournitures',
  travel: 'Déplacements',
  other: 'Autres besoins institutionnels',
};

export const FINANCE_EVENT_STATUS_LABELS: Record<FinanceEventStatus, string> = {
  planned: 'Planifié',
  active: 'En cours',
  closed: 'Clôturé',
  cancelled: 'Annulé',
};

export interface FinanceSettings {
  id: number;
  monthly_dues_fcfa: number;
  payment_window_start_day: number;
  payment_deadline_day: number;
  airtel_money_number?: string;
  moov_money_number?: string;
  currency: 'XAF';
  updated_by?: string | null;
  updated_at?: string | null;
}

export interface FinanceMemberRef {
  id: string;
  full_name: string | null;
  email: string | null;
  member_number: number | null;
  account_status: string;
  created_at: string;
}

export type FinancePayerType = 'registered_member' | 'external_contributor';

export type InstitutionalStatus =
  | 'MEMBRE'
  | 'RESPONSABLE'
  | 'TRESORIER'
  | 'SECRETAIRE_GENERAL'
  | 'PRESIDENT'
  | 'AUTRE';

export const INSTITUTIONAL_STATUS_LIST: readonly InstitutionalStatus[] = [
  'MEMBRE',
  'RESPONSABLE',
  'TRESORIER',
  'SECRETAIRE_GENERAL',
  'PRESIDENT',
  'AUTRE',
] as const;

export const INSTITUTIONAL_STATUS_LABELS: Record<InstitutionalStatus, string> = {
  MEMBRE: 'Membre',
  RESPONSABLE: 'Responsable',
  TRESORIER: 'Trésorier',
  SECRETAIRE_GENERAL: 'Secrétaire général',
  PRESIDENT: 'Président',
  AUTRE: 'Autre',
};

/**
 * Référence institutionnelle unifiée (membres inscrits ET contributeurs externes).
 * Strictement indépendante des rôles techniques RBAC (administrator, member, spiritual_responsible...).
 */
export interface FinanceContributorReference {
  id: string;
  member_id: string | null;
  external_contributor_id: string | null;
  seq_number: number;
  contributor_reference: string;
  institutional_status: InstitutionalStatus;
  created_at: string;
  updated_at: string;
  updated_by?: string | null;
}

export interface FinanceExternalContributor {
  id: string;
  contributor_code: string;
  last_name: string;
  first_name: string;
  full_name_normalized: string;
  phone: string | null;
  notes: string | null;
  is_active: boolean;
  created_by: string;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface FinanceDuesPayment {
  id: string;
  receipt_number: string;
  idempotency_key: string;
  member_id: string | null;
  external_contributor_id?: string | null;
  total_amount_fcfa: number;
  payment_date: string; // YYYY-MM-DD
  payment_method: DuesPaymentMethod;
  recipient_number?: string | null;
  transaction_reference: string | null;
  observation: string | null;
  reconciliation_status?: ReconciliationStatus;
  verified_by?: string | null;
  verified_at?: string | null;
  reconciliation_note?: string | null;
  status: DuesRecordStatus;
  recorded_by: string;
  voided_by: string | null;
  voided_at: string | null;
  void_reason: string | null;
  recorded_after_closing: boolean;
  created_at: string;
  updated_at: string;
}

export interface FinanceDuesAllocation {
  id: string;
  payment_id: string;
  member_id: string | null;
  external_contributor_id?: string | null;
  period_year: number;
  period_month: number; // 1..12
  amount_fcfa: number;
  is_late: boolean;
  is_post_closing_regularization: boolean;
  status: DuesRecordStatus;
  created_at: string;
}

export interface FinanceMonthlyClosing {
  id: string;
  period_year: number;
  period_month: number;
  status: ClosingStatus;
  closed_by: string;
  closed_at: string;
  initial_members_total: number;
  initial_paid_count: number;
  initial_unpaid_count: number;
  initial_partial_count: number;
  initial_expected_fcfa: number;
  initial_collected_fcfa: number;
  initial_remaining_fcfa: number;
  snapshot_json: Record<string, unknown>;
  notes: string | null;
  reopened_by: string | null;
  reopened_at: string | null;
  reopen_reason: string | null;
}

export interface FinanceEvent {
  id: string;
  temple_event_id: string | null;
  title: string;
  description: string;
  event_date: string; // YYYY-MM-DD
  budget_fcfa: number;
  status: FinanceEventStatus;
  created_by: string;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface FinanceEventContribution {
  id: string;
  reference_number: string;
  idempotency_key: string;
  finance_event_id: string | null;
  member_id: string | null;
  external_contributor_id?: string | null;
  contributor_name: string;
  amount_fcfa: number;
  contribution_date: string;
  payment_method: DuesPaymentMethod;
  recipient_number?: string | null;
  transaction_reference: string | null;
  observation: string | null;
  reconciliation_status?: ReconciliationStatus;
  verified_by?: string | null;
  verified_at?: string | null;
  reconciliation_note?: string | null;
  status: DuesRecordStatus;
  recorded_by: string;
  voided_by: string | null;
  voided_at: string | null;
  void_reason: string | null;
  created_at: string;
}

export interface FinanceExpense {
  id: string;
  reference_number: string;
  idempotency_key: string;
  title: string;
  category: ExpenseCategory;
  amount_fcfa: number;
  expense_date: string;
  beneficiary: string | null;
  description: string;
  finance_event_id: string | null;
  status: DuesRecordStatus;
  recorded_by: string;
  voided_by: string | null;
  voided_at: string | null;
  void_reason: string | null;
  created_at: string;
}

export interface FinanceAuditLog {
  id: string;
  actor_id: string | null;
  operation_type: string;
  entity_type: string;
  entity_id: string;
  previous_value: Record<string, unknown> | null;
  new_value: Record<string, unknown> | null;
  reason: string | null;
  created_at: string;
}

export interface DuesAllocationInput {
  period_year: number;
  period_month: number;
  amount_fcfa: number;
}

export interface MemberMonthlyDuesRow {
  payerType: FinancePayerType;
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
  year: number;
  month: number;
  expectedFcfa: number;
  paidFcfa: number;
  remainingFcfa: number;
  lastPaymentDate: string | null;
  status: MonthlyDuesStatus;
  isLateNow: boolean;
  hasLatePayment: boolean;
  hasPostClosingRegularization: boolean;
  pendingVerificationFcfa: number;
  allocations: (FinanceDuesAllocation & {
    paymentDate: string;
    receiptNumber: string;
    paymentMethod: DuesPaymentMethod;
  })[];
}

export interface MemberArrearsRow {
  payerType: FinancePayerType;
  payerKey: string;
  memberId: string;
  externalContributorId?: string | null;
  contributorCode?: string | null;
  contributorReference?: string | null;
  institutionalStatus?: InstitutionalStatus | null;
  memberNumber: number | null;
  memberName: string;
  memberEmail: string;
  overdueMonths: { year: number; month: number; expectedFcfa: number; paidFcfa: number; remainingFcfa: number }[];
  overdueMonthCount: number;
  totalExpectedFcfa: number;
  totalPaidFcfa: number;
  totalRemainingFcfa: number;
  oldestPeriodLabel: string;
  oldestAgeDays: number;
  regularizationCount: number;
}

export interface MonthlyDashboardMetrics {
  year: number;
  month: number;
  totalMembers: number;
  registeredMembersCount: number;
  externalContributorsCount: number;
  paidCount: number;
  paidOnTimeCount: number;
  paidLateCount: number;
  partialCount: number;
  unpaidCount: number;
  lateMembersCount: number;
  expectedDuesFcfa: number;
  collectedDuesFcfa: number;
  monthRegisteredCollectedFcfa: number;
  monthExternalCollectedFcfa: number;
  remainingDuesFcfa: number;
  monthExpensesFcfa: number;
  monthEventContributionsFcfa: number;
  monthAirtelMoneyFcfa: number;
  monthMoovMoneyFcfa: number;
  monthOtherChannelFcfa: number;
  pendingVerificationCount: number;
  pendingVerificationFcfa: number;
  totalAirtelMoneyAllTimeFcfa: number;
  totalMoovMoneyAllTimeFcfa: number;
  totalDuesCollectedAllTimeFcfa: number;
  registeredDuesAllTimeFcfa: number;
  externalDuesAllTimeFcfa: number;
  totalEventContributionsAllTimeFcfa: number;
  totalExpensesAllTimeFcfa: number;
  treasuryBalanceFcfa: number;
}

export interface AnnualFinancePoint {
  month: number;
  label: string;
  expectedFcfa: number;
  collectedDuesFcfa: number;
  eventContributionsFcfa: number;
  totalIncomeFcfa: number;
  expensesFcfa: number;
  lateCount: number;
  cumulativeBalanceFcfa: number;
}

export interface EventFinanceSummary {
  event: FinanceEvent;
  contributionsCount: number;
  contributionsFcfa: number;
  pendingContributionsCount: number;
  expensesCount: number;
  expensesFcfa: number;
  balanceFcfa: number;
  budgetGapFcfa: number;
}

export interface FinanceWorkspaceBundle {
  migrationPending: boolean;
  contributorReferencesPending?: boolean;
  settings: FinanceSettings;
  members: FinanceMemberRef[];
  externalContributors: FinanceExternalContributor[];
  contributorReferences: FinanceContributorReference[];
  payments: FinanceDuesPayment[];
  allocations: FinanceDuesAllocation[];
  closings: FinanceMonthlyClosing[];
  events: FinanceEvent[];
  eventContributions: FinanceEventContribution[];
  expenses: FinanceExpense[];
  auditLogs: FinanceAuditLog[];
  templeEvents: { id: string; title: string; event_date: string }[];
}

export type FinanceReportType =
  | 'monthly_dues'
  | 'monthly_statement'
  | 'annual_summary'
  | 'up_to_date_members'
  | 'arrears_report'
  | 'income_report'
  | 'expenses_report'
  | 'events_balance'
  | 'treasury_statement';

export interface MemberPersonalEventContribution extends FinanceEventContribution {
  event_title?: string | null;
  event_date?: string | null;
}

export interface MemberPersonalDuesSummary {
  startYear: number;
  startMonth: number;
  currentYear: number;
  currentMonth: number;
  totalMonthsElapsed: number;
  totalExpectedFcfa: number;
  totalPaidFcfa: number;
  totalPendingVerificationFcfa: number;
  totalRemainingFcfa: number;
  fullyPaidMonthsCount: number;
  paidOnTimeMonthsCount: number;
  paidLateMonthsCount: number;
  partialMonthsCount: number;
  lateMonthsCount: number;
  unpaidMonthsCount: number;
  progressPercent: number;
  lastPayment: {
    id: string;
    paymentDate: string;
    amountFcfa: number;
    receiptNumber: string;
    paymentMethod: DuesPaymentMethod;
  } | null;
  totalEventContributionsFcfa: number;
  pendingEventContributionsFcfa: number;
  monthlyRows: MemberMonthlyDuesRow[];
  availableYears: number[];
}
