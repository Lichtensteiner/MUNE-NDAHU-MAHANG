import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  buildAnnualFinanceSeries,
  buildArrearsList,
  buildEventFinanceSummaries,
  buildMemberAnnualSheet,
  buildMonthlyDuesRows,
  computeClosingComparison,
  computeMonthlyDashboardMetrics,
  distributePaymentAcrossPeriods,
  resolveMonthlyDuesStatus,
} from '../src/utils/financeCalculations';
import {
  buildExcelWorkbookXml,
  buildInstitutionPdfBytes,
} from '../src/utils/financeExports';
import type {
  FinanceDuesAllocation,
  FinanceDuesPayment,
  FinanceEvent,
  FinanceEventContribution,
  FinanceExpense,
  FinanceMemberRef,
  FinanceMonthlyClosing,
} from '../src/types/finance';

const m1: FinanceMemberRef = {
  id: '00000000-0000-0000-0000-000000000001',
  full_name: 'Jean Mba',
  email: 'jean@citrag.ga',
  member_number: 1,
  account_status: 'active',
  created_at: '2026-01-01T00:00:00Z',
};
const m2: FinanceMemberRef = {
  id: '00000000-0000-0000-0000-000000000002',
  full_name: 'Marie Nguema',
  email: 'marie@citrag.ga',
  member_number: 2,
  account_status: 'active',
  created_at: '2026-01-01T00:00:00Z',
};
const m3: FinanceMemberRef = {
  id: '00000000-0000-0000-0000-000000000003',
  full_name: 'Paul Obiang',
  email: 'paul@citrag.ga',
  member_number: 3,
  account_status: 'active',
  created_at: '2026-01-01T00:00:00Z',
};
const mArchived: FinanceMemberRef = {
  id: '00000000-0000-0000-0000-000000000004',
  full_name: 'Compte Archivé',
  email: 'archived@citrag.ga',
  member_number: 4,
  account_status: 'archived',
  created_at: '2026-01-01T00:00:00Z',
};
const members = [m1, m2, m3, mArchived];

// 1 & 2. Cotisation 2 000 FCFA payée dans les délais (le 08 du mois)
assert.equal(
  resolveMonthlyDuesStatus({
    paidFcfa: 2000,
    expectedFcfa: 2000,
    year: 2026,
    month: 3,
    hasLateAllocation: false,
    referenceDateIso: '2026-03-08',
  }),
  'paid_on_time'
);

// 3. Paiement effectué après le 10 => Payé en retard
assert.equal(
  resolveMonthlyDuesStatus({
    paidFcfa: 2000,
    expectedFcfa: 2000,
    year: 2026,
    month: 3,
    hasLateAllocation: true,
    referenceDateIso: '2026-03-15',
  }),
  'paid_late'
);

// Non payé avant le 10 vs En attente de régularisation après le 10
assert.equal(
  resolveMonthlyDuesStatus({
    paidFcfa: 0,
    expectedFcfa: 2000,
    year: 2026,
    month: 3,
    hasLateAllocation: false,
    referenceDateIso: '2026-03-09',
  }),
  'unpaid'
);
assert.equal(
  resolveMonthlyDuesStatus({
    paidFcfa: 0,
    expectedFcfa: 2000,
    year: 2026,
    month: 3,
    hasLateAllocation: false,
    referenceDateIso: '2026-03-11',
  }),
  'pending_regularization'
);

// 4. Paiement partiel (1 000 FCFA / 2 000 FCFA)
assert.equal(
  resolveMonthlyDuesStatus({
    paidFcfa: 1000,
    expectedFcfa: 2000,
    year: 2026,
    month: 3,
    hasLateAllocation: false,
    referenceDateIso: '2026-03-12',
  }),
  'partial'
);

// 5. Répartition multi-mois sans dépassement du plafond de 2 000 FCFA
const multiDist = distributePaymentAcrossPeriods({
  totalAmountFcfa: 5000,
  periods: [
    { year: 2026, month: 1, alreadyPaidFcfa: 1000 }, // reste 1000
    { year: 2026, month: 2, alreadyPaidFcfa: 0 },    // reste 2000
    { year: 2026, month: 3, alreadyPaidFcfa: 0 },    // reste 2000
  ],
  monthlyDuesFcfa: 2000,
});
assert.deepEqual(multiDist.allocations, [
  { period_year: 2026, period_month: 1, amount_fcfa: 1000 },
  { period_year: 2026, period_month: 2, amount_fcfa: 2000 },
  { period_year: 2026, period_month: 3, amount_fcfa: 2000 },
]);
assert.equal(multiDist.unallocatedFcfa, 0);

// Dépassement détecté si montant > reste dû total
const overDist = distributePaymentAcrossPeriods({
  totalAmountFcfa: 4500,
  periods: [
    { year: 2026, month: 1, alreadyPaidFcfa: 0 },
    { year: 2026, month: 2, alreadyPaidFcfa: 0 },
  ],
});
assert.equal(overDist.unallocatedFcfa, 500);

// Jeu d'opérations réelles de test (vérifiées + en attente + rejetée + annulée)
const payments: FinanceDuesPayment[] = [
  {
    id: 'p1',
    receipt_number: 'COT-2026-00001',
    idempotency_key: 'k1',
    member_id: m1.id,
    total_amount_fcfa: 2000,
    payment_date: '2026-03-07',
    payment_method: 'airtel_money',
    recipient_number: '077022306',
    transaction_reference: 'AM-001',
    observation: null,
    reconciliation_status: 'verified',
    status: 'recorded',
    recorded_by: m1.id,
    voided_by: null,
    voided_at: null,
    void_reason: null,
    recorded_after_closing: false,
    created_at: '2026-03-07T10:00:00Z',
    updated_at: '2026-03-07T10:00:00Z',
  },
  {
    id: 'p2',
    receipt_number: 'COT-2026-00002',
    idempotency_key: 'k2',
    member_id: m2.id,
    total_amount_fcfa: 1000,
    payment_date: '2026-03-09',
    payment_method: 'moov_money',
    recipient_number: '062641120',
    transaction_reference: 'MM-123',
    observation: 'Partiel',
    reconciliation_status: 'verified',
    status: 'recorded',
    recorded_by: m1.id,
    voided_by: null,
    voided_at: null,
    void_reason: null,
    recorded_after_closing: false,
    created_at: '2026-03-09T10:00:00Z',
    updated_at: '2026-03-09T10:00:00Z',
  },
  {
    id: 'p3',
    receipt_number: 'COT-2026-00003',
    idempotency_key: 'k3',
    member_id: m3.id,
    total_amount_fcfa: 2000,
    payment_date: '2026-03-18',
    payment_method: 'cash',
    transaction_reference: null,
    observation: 'Régularisation post-clôture',
    reconciliation_status: 'verified',
    status: 'recorded',
    recorded_by: m1.id,
    voided_by: null,
    voided_at: null,
    void_reason: null,
    recorded_after_closing: true,
    created_at: '2026-03-18T10:00:00Z',
    updated_at: '2026-03-18T10:00:00Z',
  },
  // Versement en attente de vérification (ne doit JAMAIS être comptabilisé comme encaissé)
  {
    id: 'pPending',
    receipt_number: 'COT-2026-00005',
    idempotency_key: 'kPending',
    member_id: m2.id,
    total_amount_fcfa: 1000,
    payment_date: '2026-03-20',
    payment_method: 'airtel_money',
    recipient_number: '077022306',
    transaction_reference: 'AM-WAIT',
    observation: 'En attente de relevé',
    reconciliation_status: 'pending_verification',
    status: 'recorded',
    recorded_by: m1.id,
    voided_by: null,
    voided_at: null,
    void_reason: null,
    recorded_after_closing: false,
    created_at: '2026-03-20T10:00:00Z',
    updated_at: '2026-03-20T10:00:00Z',
  },
  // Versement rejeté (ne doit JAMAIS être comptabilisé)
  {
    id: 'pRejected',
    receipt_number: 'COT-2026-00006',
    idempotency_key: 'kRejected',
    member_id: m2.id,
    total_amount_fcfa: 1000,
    payment_date: '2026-03-21',
    payment_method: 'moov_money',
    recipient_number: '062641120',
    transaction_reference: 'MM-FAKE',
    observation: 'Introuvable sur le relevé',
    reconciliation_status: 'rejected',
    status: 'recorded',
    recorded_by: m1.id,
    voided_by: null,
    voided_at: null,
    void_reason: null,
    recorded_after_closing: false,
    created_at: '2026-03-21T10:00:00Z',
    updated_at: '2026-03-21T10:00:00Z',
  },
  // Versement annulé (ne doit jamais compter dans les totaux)
  {
    id: 'pVoid',
    receipt_number: 'COT-2026-00004',
    idempotency_key: 'kVoid',
    member_id: m2.id,
    total_amount_fcfa: 1000,
    payment_date: '2026-03-09',
    payment_method: 'cash',
    transaction_reference: null,
    observation: 'Doublon saisi par erreur',
    reconciliation_status: 'verified',
    status: 'voided',
    recorded_by: m1.id,
    voided_by: m1.id,
    voided_at: '2026-03-09T12:00:00Z',
    void_reason: 'Annulation comptable pour erreur de saisie',
    recorded_after_closing: false,
    created_at: '2026-03-09T11:00:00Z',
    updated_at: '2026-03-09T12:00:00Z',
  },
];

const allocations: FinanceDuesAllocation[] = [
  { id: 'a1', payment_id: 'p1', member_id: m1.id, period_year: 2026, period_month: 3, amount_fcfa: 2000, is_late: false, is_post_closing_regularization: false, status: 'recorded', created_at: '2026-03-07T10:00:00Z' },
  { id: 'a2', payment_id: 'p2', member_id: m2.id, period_year: 2026, period_month: 3, amount_fcfa: 1000, is_late: false, is_post_closing_regularization: false, status: 'recorded', created_at: '2026-03-09T10:00:00Z' },
  { id: 'a3', payment_id: 'p3', member_id: m3.id, period_year: 2026, period_month: 3, amount_fcfa: 2000, is_late: true, is_post_closing_regularization: true, status: 'recorded', created_at: '2026-03-18T10:00:00Z' },
  { id: 'aPending', payment_id: 'pPending', member_id: m2.id, period_year: 2026, period_month: 3, amount_fcfa: 1000, is_late: true, is_post_closing_regularization: false, status: 'recorded', created_at: '2026-03-20T10:00:00Z' },
  { id: 'aRejected', payment_id: 'pRejected', member_id: m2.id, period_year: 2026, period_month: 3, amount_fcfa: 1000, is_late: true, is_post_closing_regularization: false, status: 'recorded', created_at: '2026-03-21T10:00:00Z' },
  { id: 'aVoid', payment_id: 'pVoid', member_id: m2.id, period_year: 2026, period_month: 3, amount_fcfa: 1000, is_late: false, is_post_closing_regularization: false, status: 'voided', created_at: '2026-03-09T11:00:00Z' },
];

const events: FinanceEvent[] = [
  {
    id: 'ev1',
    temple_event_id: null,
    title: 'Veillée annuelle du temple',
    description: 'Cérémonie traditionnelle',
    event_date: '2026-03-22',
    budget_fcfa: 50000,
    status: 'active',
    created_by: m1.id,
    updated_by: null,
    created_at: '2026-03-01T00:00:00Z',
    updated_at: '2026-03-01T00:00:00Z',
  },
];

const eventContribs: FinanceEventContribution[] = [
  {
    id: 'ec1',
    reference_number: 'EVT-2026-00001',
    idempotency_key: 'kec1',
    finance_event_id: 'ev1',
    member_id: m1.id,
    contributor_name: 'Jean Mba',
    amount_fcfa: 25000,
    contribution_date: '2026-03-15',
    payment_method: 'moov_money',
    recipient_number: '062641120',
    transaction_reference: 'MM-77',
    observation: null,
    reconciliation_status: 'verified',
    status: 'recorded',
    recorded_by: m1.id,
    voided_by: null,
    voided_at: null,
    void_reason: null,
    created_at: '2026-03-15T10:00:00Z',
  },
  // Contribution en attente (ne doit pas être incluse dans le bilan événement ni le solde)
  {
    id: 'ecPending',
    reference_number: 'EVT-2026-00002',
    idempotency_key: 'kecPending',
    finance_event_id: 'ev1',
    member_id: m3.id,
    contributor_name: 'Paul Obiang',
    amount_fcfa: 5000,
    contribution_date: '2026-03-22',
    payment_method: 'airtel_money',
    recipient_number: '077022306',
    transaction_reference: 'AM-EVT-WAIT',
    observation: null,
    reconciliation_status: 'pending_verification',
    status: 'recorded',
    recorded_by: m1.id,
    voided_by: null,
    voided_at: null,
    void_reason: null,
    created_at: '2026-03-22T10:00:00Z',
  },
];

const expenses: FinanceExpense[] = [
  {
    id: 'ex1',
    reference_number: 'DEP-2026-00001',
    idempotency_key: 'kex1',
    title: 'Fournitures de cérémonie',
    category: 'temple_ceremony',
    amount_fcfa: 10000,
    expense_date: '2026-03-20',
    beneficiary: 'Fournisseur Ntoum',
    description: 'Bougies et encens',
    receipt_path: null,
    finance_event_id: 'ev1',
    status: 'recorded',
    recorded_by: m1.id,
    voided_by: null,
    voided_at: null,
    void_reason: null,
    created_at: '2026-03-20T10:00:00Z',
  },
];

// 6 & 7. Clôture mensuelle & régularisation après clôture (photographie initiale préservée)
const closing: FinanceMonthlyClosing = {
  id: 'c1',
  period_year: 2026,
  period_month: 3,
  status: 'closed',
  closed_by: m1.id,
  closed_at: '2026-03-11T12:00:00Z',
  initial_members_total: 3,
  initial_paid_count: 1,
  initial_unpaid_count: 1,
  initial_partial_count: 1,
  initial_expected_fcfa: 6000,
  initial_collected_fcfa: 3000,
  initial_remaining_fcfa: 3000,
  snapshot_json: {},
  notes: null,
  reopened_by: null,
  reopened_at: null,
  reopen_reason: null,
};

const marchRows = buildMonthlyDuesRows({
  members,
  payments,
  allocations,
  year: 2026,
  month: 3,
  referenceDateIso: '2026-03-25',
});
assert.equal(marchRows.length, 3); // membre archivé exclu
assert.equal(marchRows.find((r) => r.memberId === m1.id)?.status, 'paid_on_time');
assert.equal(marchRows.find((r) => r.memberId === m2.id)?.status, 'partial');
assert.equal(marchRows.find((r) => r.memberId === m2.id)?.paidFcfa, 1000); // pPending et pRejected exclus
assert.equal(marchRows.find((r) => r.memberId === m2.id)?.pendingVerificationFcfa, 1000);
assert.equal(marchRows.find((r) => r.memberId === m3.id)?.status, 'paid_late');

const closingComp = computeClosingComparison({ closing, liveRows: marchRows });
assert.equal(closing.initial_collected_fcfa, 3000); // bilan initial intact
assert.equal(closingComp.postClosingCollectedFcfa, 2000);
assert.equal(closingComp.postClosingRegularizationsCount, 1);
assert.equal(closingComp.liveCollectedFcfa, 5000);
assert.equal(closingComp.liveRemainingFcfa, 1000);

// 8 & 11. Dépenses, ventilation Airtel Money / Moov Money & strictement vérifié
const marchMetrics = computeMonthlyDashboardMetrics({
  members,
  payments,
  allocations,
  expenses,
  eventContributions: eventContribs,
  year: 2026,
  month: 3,
  referenceDateIso: '2026-03-25',
});
assert.equal(marchMetrics.expectedDuesFcfa, 6000);
assert.equal(marchMetrics.collectedDuesFcfa, 5000); // pPending & pRejected exclus
assert.equal(marchMetrics.remainingDuesFcfa, 1000);
assert.equal(marchMetrics.monthAirtelMoneyFcfa, 2000); // uniquement p1 vérifié (pPending & ecPending exclus)
assert.equal(marchMetrics.monthMoovMoneyFcfa, 26000); // p2 (1000) + ec1 (25000), pRejected exclu
assert.equal(marchMetrics.monthOtherChannelFcfa, 2000); // p3 espèces
assert.equal(marchMetrics.pendingVerificationCount, 2); // pPending + ecPending
assert.equal(marchMetrics.pendingVerificationFcfa, 6000); // 1000 + 5000
assert.equal(marchMetrics.totalDuesCollectedAllTimeFcfa, 5000);
assert.equal(marchMetrics.totalEventContributionsAllTimeFcfa, 25000);
assert.equal(marchMetrics.totalExpensesAllTimeFcfa, 10000);
assert.equal(marchMetrics.treasuryBalanceFcfa, 20000); // 5000 + 25000 - 10000
assert.equal(marchMetrics.lateMembersCount, 1); // m2 (partiel après le 10)

// 9. Bilan financier distinct d'un événement (séparé des cotisations ordinaires)
const [evSum] = buildEventFinanceSummaries({
  events,
  contributions: eventContribs,
  expenses,
});
assert.equal(evSum.contributionsCount, 1);
assert.equal(evSum.pendingContributionsCount, 1);
assert.equal(evSum.contributionsFcfa, 25000);
assert.equal(evSum.expensesFcfa, 10000);
assert.equal(evSum.balanceFcfa, 15000);
assert.equal(evSum.budgetGapFcfa, 40000);

// Série annuelle 12 mois + retards + fiche membre
const series = buildAnnualFinanceSeries({
  members,
  payments,
  allocations,
  expenses,
  eventContributions: eventContribs,
  year: 2026,
  referenceDateIso: '2026-03-25',
});
assert.equal(series.length, 12);
assert.equal(series[2].cumulativeBalanceFcfa, 20000);

const arrears = buildArrearsList({
  members,
  payments,
  allocations,
  year: 2026,
  referenceDateIso: '2026-03-25',
});
assert.ok(arrears.some((a) => a.memberId === m2.id && a.overdueMonthCount === 3));

const m1Sheet = buildMemberAnnualSheet({
  member: m1,
  payments,
  allocations,
  year: 2026,
  referenceDateIso: '2026-03-25',
});
assert.equal(m1Sheet.rows.length, 12);
assert.equal(m1Sheet.totalPaidFcfa, 2000);

// Exports PDF & Excel (sans dépendance externe ni window.open)
const sampleExport = {
  title: 'Rapport mensuel des cotisations',
  periodLabel: 'Mars 2026',
  generatedAtLabel: '26 mars 2026',
  headers: ['Membre', 'Versé (FCFA)', 'Statut'],
  rows: [['Jean Mba', 2000, 'Payé dans les délais'], ['Marie Nguema', 1000, 'Paiement partiel']],
  totals: [{ label: 'Total encaissé', value: '3 000 FCFA' }],
};
const excelXml = buildExcelWorkbookXml(sampleExport);
assert.ok(excelXml.includes('MUNE NDAHU MAHANG'));
assert.ok(excelXml.includes('Excel.Sheet'));
assert.ok(excelXml.includes('2000'));
const pdfBytes = buildInstitutionPdfBytes(sampleExport);
const pdfHeader = new TextDecoder().decode(pdfBytes.slice(0, 8));
assert.ok(pdfHeader.startsWith('%PDF-1.4'));

// 10 & 12. Audit statique des autorisations RBAC, RLS SQL et intégrations pages
const sql = fs.readFileSync('supabase/migrations/202701030001_financial_management_and_treasury.sql', 'utf8');
assert.ok(sql.includes('CREATE OR REPLACE FUNCTION public.is_finance_admin'));
assert.ok(sql.includes("ur.role = 'administrator'"));
assert.ok(sql.includes("ur.role IN ('administrator', 'spiritual_responsible')"));
assert.ok(sql.includes('idempotency_key text NOT NULL UNIQUE'));
assert.ok(sql.includes('ENABLE ROW LEVEL SECURITY'));
assert.ok(sql.includes('REVOKE INSERT, UPDATE, DELETE ON public.finance_dues_payments'));
assert.ok(sql.includes('REVOKE INSERT, UPDATE, DELETE ON public.finance_expenses'));
assert.ok(sql.includes('REVOKE INSERT, UPDATE, DELETE ON public.finance_audit_logs'));
assert.ok(sql.includes('member_id = auth.uid()'));
assert.ok(sql.includes('finance-receipts'));
assert.ok(sql.includes('void_finance_dues_payment'));
assert.ok(sql.includes('void_finance_expense'));
assert.ok(sql.includes('077022306'));
assert.ok(sql.includes('062641120'));
assert.ok(sql.includes('reconciliation_status'));
assert.ok(sql.includes('pending_verification'));
assert.ok(sql.includes('verify_finance_dues_payment'));
assert.ok(sql.includes('verify_finance_event_contribution'));

const adminSrc = fs.readFileSync('src/pages/AdminDashboardPage.tsx', 'utf8');
assert.ok(adminSrc.includes("label: 'Gestion financière & Cotisations'"));
assert.ok(adminSrc.includes("mode={roles.includes('administrator') ? 'admin' : 'readonly'}"));

const respSrc = fs.readFileSync('src/pages/ResponsibleSpacePage.tsx', 'utf8');
assert.ok(respSrc.includes("tab === 'finance' && <FinanceWorkspace mode=\"readonly\" />"));

const memberSrc = fs.readFileSync('src/pages/MemberSpacePage.tsx', 'utf8');
assert.ok(memberSrc.includes("activeTab === 'cotisations' && <MemberDuesPanel />"));

const channelsSrc = fs.readFileSync('src/components/finance/OfficialPaymentChannelsCard.tsx', 'utf8');
assert.ok(channelsSrc.includes('Informations de versement'));
assert.ok(channelsSrc.includes('OFFICIAL_AIRTEL_MONEY_NUMBER'));
assert.ok(channelsSrc.includes('OFFICIAL_MOOV_MONEY_NUMBER'));

const financeWsSrc = fs.readFileSync('src/components/finance/FinanceWorkspace.tsx', 'utf8');
assert.ok(financeWsSrc.includes("const canWrite = mode === 'admin' && roles.includes('administrator')"));
assert.ok(financeWsSrc.includes('Compte rendu mensuel'));
assert.ok(financeWsSrc.includes('OfficialPaymentChannelsCard'));
assert.ok(!financeWsSrc.includes('window.open'));
assert.ok(!financeWsSrc.includes('window.alert'));

console.log('ALL FINANCIAL MANAGEMENT, MOBILE MONEY RECONCILIATION, AIRTEL/MOOV, REPORTS, RBAC & SQL RLS TESTS PASSED (15/15)');
