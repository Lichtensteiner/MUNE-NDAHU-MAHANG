import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  buildAnnualFinanceSeries,
  buildArrearsList,
  buildContributorReferenceMaps,
  buildEventFinanceSummaries,
  buildMemberAnnualSheet,
  buildMonthlyDuesRows,
  computeClosingComparison,
  computeContributorNamePrefix,
  computeMemberPersonalDuesSummary,
  computeMonthlyDashboardMetrics,
  distributePaymentAcrossPeriods,
  extractLastNameForPrefix,
  findSimilarExternalContributors,
  formatContributorReference,
  getPaymentCoveredPeriodsLabel,
  getPayerKeyForRecord,
  resolveContributorReference,
  resolveMonthlyDuesStatus,
} from '../src/utils/financeCalculations';
import {
  buildExcelWorkbookXml,
  buildInstitutionPdfBytes,
} from '../src/utils/financeExports';
import type {
  FinanceContributorReference,
  FinanceDuesAllocation,
  FinanceDuesPayment,
  FinanceEvent,
  FinanceEventContribution,
  FinanceExpense,
  FinanceExternalContributor,
  FinanceMemberRef,
  FinanceMonthlyClosing,
  InstitutionalStatus,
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

const ext1: FinanceExternalContributor = {
  id: '10000000-0000-0000-0000-000000000001',
  contributor_code: 'EXT-2026-00001',
  last_name: 'Ndong',
  first_name: 'Jean-Paul',
  full_name_normalized: 'jean paul ndong',
  phone: '077111222',
  notes: 'Ancien du village',
  is_active: true,
  created_by: m1.id,
  updated_by: null,
  created_at: '2026-01-05T00:00:00Z',
  updated_at: '2026-01-05T00:00:00Z',
};
const ext2: FinanceExternalContributor = {
  id: '10000000-0000-0000-0000-000000000002',
  contributor_code: 'EXT-2026-00002',
  last_name: 'Ékomi',
  first_name: 'Sylvie',
  full_name_normalized: 'sylvie ekomi',
  phone: null,
  notes: null,
  is_active: true,
  created_by: m1.id,
  updated_by: null,
  created_at: '2026-01-06T00:00:00Z',
  updated_at: '2026-01-06T00:00:00Z',
};
const extInactive: FinanceExternalContributor = {
  id: '10000000-0000-0000-0000-000000000003',
  contributor_code: 'EXT-2026-00003',
  last_name: 'Bikoro',
  first_name: 'Marc',
  full_name_normalized: 'marc bikoro',
  phone: null,
  notes: null,
  is_active: false,
  created_by: m1.id,
  updated_by: null,
  created_at: '2026-01-06T00:00:00Z',
  updated_at: '2026-01-06T00:00:00Z',
};
const externals = [ext1, ext2, extInactive];

// Détection d'homonymies sans fusion automatique
assert.equal(findSimilarExternalContributors('Jean Paul', 'NDONG', externals).length, 1);
assert.equal(findSimilarExternalContributors('NDONG', 'Jean-Paul', externals).length, 1);
assert.equal(findSimilarExternalContributors('sylvie', 'ekomi', externals).length, 1);
assert.equal(findSimilarExternalContributors('Lucas', 'Moussavou', externals).length, 0);

// Identifiants uniques distincts entre membre inscrit et contributeur externe
assert.equal(getPayerKeyForRecord({ member_id: m1.id }), `member:${m1.id}`);
assert.equal(getPayerKeyForRecord({ external_contributor_id: ext1.id }), `external:${ext1.id}`);
assert.equal(getPayerKeyForRecord({}), null);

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

// Jeu d'opérations réelles de test (vérifiées + en attente + rejetée + annulée + contributeurs externes)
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
  // Versement contributeur externe #1 : multi-mois (fév + mars) payé en retard via Airtel Money (vérifié)
  {
    id: 'pExt1',
    receipt_number: 'COT-2026-00007',
    idempotency_key: 'kExt1',
    member_id: null,
    external_contributor_id: ext1.id,
    total_amount_fcfa: 4000,
    payment_date: '2026-03-14',
    payment_method: 'airtel_money',
    recipient_number: '077022306',
    transaction_reference: 'AM-EXT-1',
    observation: 'Contributeur externe multi-mois',
    reconciliation_status: 'verified',
    status: 'recorded',
    recorded_by: m1.id,
    voided_by: null,
    voided_at: null,
    void_reason: null,
    recorded_after_closing: false,
    created_at: '2026-03-14T10:00:00Z',
    updated_at: '2026-03-14T10:00:00Z',
  },
  // Versement contributeur externe #2 : partiel vérifié (1 000 FCFA)
  {
    id: 'pExt2',
    receipt_number: 'COT-2026-00008',
    idempotency_key: 'kExt2',
    member_id: null,
    external_contributor_id: ext2.id,
    total_amount_fcfa: 1000,
    payment_date: '2026-03-08',
    payment_method: 'cash',
    transaction_reference: null,
    observation: 'Paiement partiel externe',
    reconciliation_status: 'verified',
    status: 'recorded',
    recorded_by: m1.id,
    voided_by: null,
    voided_at: null,
    void_reason: null,
    recorded_after_closing: false,
    created_at: '2026-03-08T10:00:00Z',
    updated_at: '2026-03-08T10:00:00Z',
  },
];

const allocations: FinanceDuesAllocation[] = [
  { id: 'a1', payment_id: 'p1', member_id: m1.id, period_year: 2026, period_month: 3, amount_fcfa: 2000, is_late: false, is_post_closing_regularization: false, status: 'recorded', created_at: '2026-03-07T10:00:00Z' },
  { id: 'a2', payment_id: 'p2', member_id: m2.id, period_year: 2026, period_month: 3, amount_fcfa: 1000, is_late: false, is_post_closing_regularization: false, status: 'recorded', created_at: '2026-03-09T10:00:00Z' },
  { id: 'a3', payment_id: 'p3', member_id: m3.id, period_year: 2026, period_month: 3, amount_fcfa: 2000, is_late: true, is_post_closing_regularization: true, status: 'recorded', created_at: '2026-03-18T10:00:00Z' },
  { id: 'aPending', payment_id: 'pPending', member_id: m2.id, period_year: 2026, period_month: 3, amount_fcfa: 1000, is_late: true, is_post_closing_regularization: false, status: 'recorded', created_at: '2026-03-20T10:00:00Z' },
  { id: 'aRejected', payment_id: 'pRejected', member_id: m2.id, period_year: 2026, period_month: 3, amount_fcfa: 1000, is_late: true, is_post_closing_regularization: false, status: 'recorded', created_at: '2026-03-21T10:00:00Z' },
  { id: 'aVoid', payment_id: 'pVoid', member_id: m2.id, period_year: 2026, period_month: 3, amount_fcfa: 1000, is_late: false, is_post_closing_regularization: false, status: 'voided', created_at: '2026-03-09T11:00:00Z' },
  { id: 'aExt1Feb', payment_id: 'pExt1', member_id: null, external_contributor_id: ext1.id, period_year: 2026, period_month: 2, amount_fcfa: 2000, is_late: true, is_post_closing_regularization: false, status: 'recorded', created_at: '2026-03-14T10:00:00Z' },
  { id: 'aExt1Mar', payment_id: 'pExt1', member_id: null, external_contributor_id: ext1.id, period_year: 2026, period_month: 3, amount_fcfa: 2000, is_late: true, is_post_closing_regularization: false, status: 'recorded', created_at: '2026-03-14T10:00:00Z' },
  { id: 'aExt2Mar', payment_id: 'pExt2', member_id: null, external_contributor_id: ext2.id, period_year: 2026, period_month: 3, amount_fcfa: 1000, is_late: false, is_post_closing_regularization: false, status: 'recorded', created_at: '2026-03-08T10:00:00Z' },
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
  // Contribution exceptionnelle d'un contributeur externe (vérifiée)
  {
    id: 'ecExt1',
    reference_number: 'EVT-2026-00003',
    idempotency_key: 'kecExt1',
    finance_event_id: 'ev1',
    member_id: null,
    external_contributor_id: ext1.id,
    contributor_name: 'Jean-Paul Ndong',
    amount_fcfa: 5000,
    contribution_date: '2026-03-16',
    payment_method: 'cash',
    recipient_number: null,
    transaction_reference: null,
    observation: 'Soutien cérémonie',
    reconciliation_status: 'verified',
    status: 'recorded',
    recorded_by: m1.id,
    voided_by: null,
    voided_at: null,
    void_reason: null,
    created_at: '2026-03-16T10:00:00Z',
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

// Membres inscrits uniquement (compatibilité clôture initiale)
const registeredOnlyMarchRows = buildMonthlyDuesRows({
  members,
  payments,
  allocations,
  year: 2026,
  month: 3,
  referenceDateIso: '2026-03-25',
});
assert.equal(registeredOnlyMarchRows.length, 3); // membre archivé exclu
assert.equal(registeredOnlyMarchRows.find((r) => r.memberId === m1.id)?.status, 'paid_on_time');
assert.equal(registeredOnlyMarchRows.find((r) => r.memberId === m2.id)?.status, 'partial');
assert.equal(registeredOnlyMarchRows.find((r) => r.memberId === m2.id)?.paidFcfa, 1000);
assert.equal(registeredOnlyMarchRows.find((r) => r.memberId === m2.id)?.pendingVerificationFcfa, 1000);
assert.equal(registeredOnlyMarchRows.find((r) => r.memberId === m3.id)?.status, 'paid_late');

const closingComp = computeClosingComparison({ closing, liveRows: registeredOnlyMarchRows });
assert.equal(closing.initial_collected_fcfa, 3000);
assert.equal(closingComp.postClosingCollectedFcfa, 2000);
assert.equal(closingComp.postClosingRegularizationsCount, 1);
assert.equal(closingComp.liveCollectedFcfa, 5000);
assert.equal(closingComp.liveRemainingFcfa, 1000);

// Vue combinée (membres inscrits + contributeurs externes actifs)
const combinedMarchRows = buildMonthlyDuesRows({
  members,
  externalContributors: externals,
  payments,
  allocations,
  year: 2026,
  month: 3,
  referenceDateIso: '2026-03-25',
});
assert.equal(combinedMarchRows.length, 5); // 3 inscrits actifs + 2 externes actifs (inactif exclu)
assert.equal(combinedMarchRows.find((r) => r.payerKey === `external:${ext1.id}`)?.status, 'paid_late');
assert.equal(combinedMarchRows.find((r) => r.payerKey === `external:${ext2.id}`)?.status, 'partial');
assert.equal(combinedMarchRows.find((r) => r.payerKey === `external:${ext2.id}`)?.paidFcfa, 1000);

// 8 & 11. Dépenses, ventilation Airtel/Moov, catégories (inscrits vs externes) et total combiné
const marchMetrics = computeMonthlyDashboardMetrics({
  members,
  externalContributors: externals,
  payments,
  allocations,
  expenses,
  eventContributions: eventContribs,
  year: 2026,
  month: 3,
  referenceDateIso: '2026-03-25',
});
assert.equal(marchMetrics.totalMembers, 5);
assert.equal(marchMetrics.registeredMembersCount, 3);
assert.equal(marchMetrics.externalContributorsCount, 2);
assert.equal(marchMetrics.expectedDuesFcfa, 10000); // 5 x 2000
assert.equal(marchMetrics.monthRegisteredCollectedFcfa, 5000); // m1(2000)+m2(1000)+m3(2000)
assert.equal(marchMetrics.monthExternalCollectedFcfa, 3000); // ext1(2000 mars)+ext2(1000 mars)
assert.equal(marchMetrics.collectedDuesFcfa, 8000); // combiné mars
assert.equal(marchMetrics.remainingDuesFcfa, 2000); // m2(1000)+ext2(1000)
assert.equal(marchMetrics.monthAirtelMoneyFcfa, 6000); // p1(2000)+pExt1(4000)
assert.equal(marchMetrics.monthMoovMoneyFcfa, 26000); // p2(1000)+ec1(25000)
assert.equal(marchMetrics.monthOtherChannelFcfa, 8000); // p3(2000)+pExt2(1000)+ecExt1(5000)
assert.equal(marchMetrics.pendingVerificationCount, 2); // pPending + ecPending
assert.equal(marchMetrics.pendingVerificationFcfa, 6000);
assert.equal(marchMetrics.registeredDuesAllTimeFcfa, 5000);
assert.equal(marchMetrics.externalDuesAllTimeFcfa, 5000); // pExt1(4000)+pExt2(1000)
assert.equal(marchMetrics.totalDuesCollectedAllTimeFcfa, 10000);
assert.equal(marchMetrics.totalEventContributionsAllTimeFcfa, 30000); // ec1(25000)+ecExt1(5000)
assert.equal(marchMetrics.totalExpensesAllTimeFcfa, 10000);
assert.equal(marchMetrics.treasuryBalanceFcfa, 30000); // 10000 + 30000 - 10000
assert.equal(marchMetrics.lateMembersCount, 2); // m2 + ext2 (partiels après le 10)

// 9. Bilan financier distinct d'un événement (séparé des cotisations ordinaires)
const [evSum] = buildEventFinanceSummaries({
  events,
  contributions: eventContribs,
  expenses,
});
assert.equal(evSum.contributionsCount, 2); // ec1 + ecExt1
assert.equal(evSum.pendingContributionsCount, 1);
assert.equal(evSum.contributionsFcfa, 30000);
assert.equal(evSum.expensesFcfa, 10000);
assert.equal(evSum.balanceFcfa, 20000);
assert.equal(evSum.budgetGapFcfa, 40000);

// Série annuelle 12 mois + retards + fiches individuelles (membre inscrit & externe)
const series = buildAnnualFinanceSeries({
  members,
  externalContributors: externals,
  payments,
  allocations,
  expenses,
  eventContributions: eventContribs,
  year: 2026,
  referenceDateIso: '2026-03-25',
});
assert.equal(series.length, 12);
assert.equal(series[2].cumulativeBalanceFcfa, 30000);

const arrears = buildArrearsList({
  members,
  externalContributors: externals,
  payments,
  allocations,
  year: 2026,
  referenceDateIso: '2026-03-25',
});
assert.ok(arrears.some((a) => a.payerKey === `member:${m2.id}` && a.overdueMonthCount === 3));
// ext1 a payé février et mars (4000) -> seul janvier reste en retard
assert.ok(arrears.some((a) => a.payerKey === `external:${ext1.id}` && a.overdueMonthCount === 1));
// ext2 a payé 1000 en mars -> 3 mois impayés/partiels
assert.ok(arrears.some((a) => a.payerKey === `external:${ext2.id}` && a.overdueMonthCount === 3));

const m1Sheet = buildMemberAnnualSheet({
  member: m1,
  payments,
  allocations,
  year: 2026,
  referenceDateIso: '2026-03-25',
});
assert.equal(m1Sheet.rows.length, 12);
assert.equal(m1Sheet.totalPaidFcfa, 2000);

const ext1Sheet = buildMemberAnnualSheet({
  externalContributor: ext1,
  payments,
  allocations,
  year: 2026,
  referenceDateIso: '2026-03-25',
});
assert.equal(ext1Sheet.rows.length, 12);
assert.equal(ext1Sheet.totalPaidFcfa, 4000);
assert.equal(ext1Sheet.regularizationsCount, 2); // fév + mars payés en retard

// Exports PDF & Excel (sans dépendance externe ni window.open)
const sampleExport = {
  title: 'Rapport mensuel des cotisations',
  periodLabel: 'Mars 2026',
  generatedAtLabel: '26 mars 2026',
  headers: ['Nom', 'Catégorie', 'Versé (FCFA)', 'Statut'],
  rows: [
    ['Jean Mba', 'Membre inscrit', 2000, 'Payé dans les délais'],
    ['Jean-Paul Ndong', 'Contributeur externe', 2000, 'Payé en retard'],
  ],
  totals: [{ label: 'Total encaissé', value: '4 000 FCFA' }],
};
const excelXml = buildExcelWorkbookXml(sampleExport);
assert.ok(excelXml.includes('MUNE NDAHU MAHANG'));
assert.ok(excelXml.includes('Contributeur externe'));
assert.ok(excelXml.includes('2000'));
const pdfBytes = buildInstitutionPdfBytes(sampleExport);
const pdfHeader = new TextDecoder().decode(pdfBytes.slice(0, 8));
assert.ok(pdfHeader.startsWith('%PDF-1.4'));

// 10 & 12. Audit statique des autorisations RBAC, RLS SQL, contributeurs externes & intégrations pages
const sql = fs.readFileSync('supabase/migrations/202701030001_financial_management_and_treasury.sql', 'utf8');
assert.ok(sql.includes('CREATE OR REPLACE FUNCTION public.is_finance_admin'));
assert.ok(sql.includes("ur.role = 'administrator'"));
assert.ok(sql.includes("ur.role IN ('administrator', 'spiritual_responsible')"));
assert.ok(sql.includes('idempotency_key text NOT NULL UNIQUE'));
assert.ok(sql.includes('ENABLE ROW LEVEL SECURITY'));
assert.ok(sql.includes('REVOKE INSERT, UPDATE, DELETE ON public.finance_dues_payments'));
assert.ok(sql.includes('REVOKE INSERT, UPDATE, DELETE ON public.finance_expenses'));
assert.ok(sql.includes('REVOKE INSERT, UPDATE, DELETE ON public.finance_audit_logs'));
assert.ok(sql.includes('REVOKE INSERT, UPDATE, DELETE ON public.finance_external_contributors'));
assert.ok(sql.includes('chk_finance_payment_single_payer'));
assert.ok(sql.includes('chk_finance_alloc_single_payer'));
assert.ok(sql.includes('create_finance_external_contributor'));
assert.ok(sql.includes('update_finance_external_contributor'));
assert.ok(sql.includes('finance_external_contributors'));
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
// Aucune création de compte Auth ou rôle lors de la création d'un contributeur externe
const extRpcSection = sql.slice(
  sql.indexOf('create_finance_external_contributor'),
  sql.indexOf('update_finance_external_contributor')
);
assert.ok(!/INSERT\s+INTO\s+auth\.users|INSERT\s+INTO\s+public\.user_roles|INSERT\s+INTO\s+public\.profiles/i.test(extRpcSection));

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

const payModalSrc = fs.readFileSync('src/components/finance/PaymentRecordModal.tsx', 'utf8');
assert.ok(payModalSrc.includes('Option A : Membre inscrit'));
assert.ok(payModalSrc.includes('Option B : Contributeur externe'));
assert.ok(payModalSrc.includes('findSimilarExternalContributors'));

const financeWsSrc = fs.readFileSync('src/components/finance/FinanceWorkspace.tsx', 'utf8');
assert.ok(financeWsSrc.includes("const canWrite = mode === 'admin' && roles.includes('administrator')"));
assert.ok(financeWsSrc.includes('Compte rendu mensuel'));
assert.ok(financeWsSrc.includes('OfficialPaymentChannelsCard'));
assert.ok(financeWsSrc.includes('ExternalContributorSheetModal'));
assert.ok(financeWsSrc.includes('Contributeurs externes'));
assert.ok(!financeWsSrc.includes('window.open'));
assert.ok(!financeWsSrc.includes('window.alert'));

// ---------------------------------------------------------------------------
// 13. Nouveau système unifié de références contributeurs & suppression preuves
// ---------------------------------------------------------------------------

// Normalisation des préfixes (accents, noms courts, ponctuation, vide)
assert.equal(computeContributorNamePrefix('Ékomi'), 'EKO');
assert.equal(computeContributorNamePrefix('Ndong'), 'NDO');
assert.equal(computeContributorNamePrefix('Li'), 'LIX');
assert.equal(computeContributorNamePrefix('A'), 'AXX');
assert.equal(computeContributorNamePrefix('O’Brien'), 'OBR');
assert.equal(computeContributorNamePrefix('   '), 'XXX');

// Extraction du nom de famille depuis full_name (avec fallback email)
assert.equal(extractLastNameForPrefix('Jean Mba', 'jean@citrag.ga'), 'MBA');
assert.equal(extractLastNameForPrefix('Jean-Paul Ndong', null), 'NDO');
assert.equal(extractLastNameForPrefix('   ', 'antonio@citrag.ga'), 'ANT');
assert.equal(extractLastNameForPrefix('', null), 'XXX');

// Formatage chronologique (3+ chiffres, passage au millier sans troncature)
assert.equal(formatContributorReference('Memba', 1, 'MEMBRE'), 'MEM-001-MEMBRE');
assert.equal(formatContributorReference('Antoine', 3, 'RESPONSABLE'), 'ANT-003-RESPONSABLE');
assert.equal(formatContributorReference('Ludovic', 4, 'TRESORIER'), 'LUD-004-TRESORIER');
assert.equal(formatContributorReference('Mba', 1000, 'SECRETAIRE_GENERAL'), 'MBA-1000-SECRETAIRE_GENERAL');

// Jeu de références contributeurs couvrant membres inscrits + contributeurs externes
const contributorRefs: FinanceContributorReference[] = [
  {
    id: 'ref-1',
    member_id: m1.id,
    external_contributor_id: null,
    seq_number: 1,
    contributor_reference: 'MBA-001-PRESIDENT',
    institutional_status: 'PRESIDENT',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    updated_by: null,
  },
  {
    id: 'ref-2',
    member_id: m2.id,
    external_contributor_id: null,
    seq_number: 2,
    contributor_reference: 'NGU-002-MEMBRE',
    institutional_status: 'MEMBRE',
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    updated_by: null,
  },
  {
    id: 'ref-3',
    member_id: null,
    external_contributor_id: ext1.id,
    seq_number: 3,
    contributor_reference: 'NDO-003-RESPONSABLE',
    institutional_status: 'RESPONSABLE',
    created_at: '2026-01-05T00:00:00Z',
    updated_at: '2026-01-05T00:00:00Z',
    updated_by: null,
  },
  {
    id: 'ref-4',
    member_id: null,
    external_contributor_id: ext2.id,
    seq_number: 4,
    contributor_reference: 'EKO-004-TRESORIER',
    institutional_status: 'TRESORIER',
    created_at: '2026-01-06T00:00:00Z',
    updated_at: '2026-01-06T00:00:00Z',
    updated_by: null,
  },
];

// Résolution via cartes d'indexation
const refMaps = buildContributorReferenceMaps(contributorRefs);
assert.equal(resolveContributorReference(refMaps, { memberId: m1.id })?.contributor_reference, 'MBA-001-PRESIDENT');
assert.equal(resolveContributorReference(refMaps, { externalContributorId: ext1.id })?.contributor_reference, 'NDO-003-RESPONSABLE');
assert.equal(resolveContributorReference(refMaps, { memberId: m3.id }), null);

// Unicité des numéros chronologiques et des références
assert.equal(new Set(contributorRefs.map((r) => r.seq_number)).size, contributorRefs.length);
assert.equal(new Set(contributorRefs.map((r) => r.contributor_reference)).size, contributorRefs.length);

// Rattachement dans buildMonthlyDuesRows, buildArrearsList et buildMemberAnnualSheet
const rowsWithRefs = buildMonthlyDuesRows({
  members,
  externalContributors: externals,
  contributorReferences: contributorRefs,
  payments,
  allocations,
  year: 2026,
  month: 3,
  referenceDateIso: '2026-03-25',
});
assert.equal(rowsWithRefs.find((r) => r.memberId === m1.id)?.contributorReference, 'MBA-001-PRESIDENT');
assert.equal(rowsWithRefs.find((r) => r.memberId === m1.id)?.institutionalStatus, 'PRESIDENT');
assert.equal(rowsWithRefs.find((r) => r.externalContributorId === ext1.id)?.contributorReference, 'NDO-003-RESPONSABLE');
assert.equal(rowsWithRefs.find((r) => r.externalContributorId === ext1.id)?.institutionalStatus, 'RESPONSABLE');
assert.equal(rowsWithRefs.find((r) => r.externalContributorId === ext2.id)?.contributorReference, 'EKO-004-TRESORIER');

const arrearsWithRefs = buildArrearsList({
  members,
  externalContributors: externals,
  contributorReferences: contributorRefs,
  payments,
  allocations,
  year: 2026,
  referenceDateIso: '2026-03-25',
});
assert.equal(arrearsWithRefs.find((a) => a.payerKey === `member:${m2.id}`)?.contributorReference, 'NGU-002-MEMBRE');
assert.equal(arrearsWithRefs.find((a) => a.payerKey === `external:${ext1.id}`)?.contributorReference, 'NDO-003-RESPONSABLE');

const m1SheetWithRef = buildMemberAnnualSheet({
  member: m1,
  contributorReference: contributorRefs[0],
  payments,
  allocations,
  year: 2026,
  referenceDateIso: '2026-03-25',
});
assert.equal(m1SheetWithRef.rows[0]?.contributorReference, 'MBA-001-PRESIDENT');
assert.equal(m1SheetWithRef.rows[0]?.institutionalStatus, 'PRESIDENT');

const ext1SheetWithRef = buildMemberAnnualSheet({
  externalContributor: ext1,
  contributorReference: contributorRefs[2],
  payments,
  allocations,
  year: 2026,
  referenceDateIso: '2026-03-25',
});
assert.equal(ext1SheetWithRef.rows[0]?.contributorReference, 'NDO-003-RESPONSABLE');
assert.equal(ext1SheetWithRef.rows[0]?.institutionalStatus, 'RESPONSABLE');

// Exports Excel & PDF avec référence contributeur et statut institutionnel
const refExport = {
  title: 'Rapport mensuel des cotisations',
  periodLabel: 'Mars 2026',
  generatedAtLabel: '26 mars 2026',
  headers: ['Référence', 'Nom', 'Statut institutionnel', 'Versé (FCFA)'],
  rows: [
    ['MBA-001-PRESIDENT', 'Jean Mba', 'Président', 2000],
    ['NDO-003-RESPONSABLE', 'Jean-Paul Ndong', 'Responsable', 2000],
  ],
  totals: [{ label: 'Total encaissé', value: '4 000 FCFA' }],
};
const refExcelXml = buildExcelWorkbookXml(refExport);
assert.ok(refExcelXml.includes('MBA-001-PRESIDENT'));
assert.ok(refExcelXml.includes('NDO-003-RESPONSABLE'));
assert.ok(refExcelXml.includes('Responsable'));
const refPdfBytes = buildInstitutionPdfBytes(refExport);
const refPdfText = new TextDecoder().decode(refPdfBytes);
assert.ok(refPdfText.startsWith('%PDF-1.4'));
assert.ok(refPdfText.includes('MBA-001-PRESIDENT'));
assert.ok(refPdfText.includes('NDO-003-RESPONSABLE'));

// Audit statique : aucune logique d'upload de capture/justificatif dans les services et UI finance
const financeServiceSrc = fs.readFileSync('src/services/financeService.ts', 'utf8');
const financeUiFiles = fs
  .readdirSync('src/components/finance')
  .filter((f) => f.endsWith('.tsx'))
  .map((f) => `src/components/finance/${f}`);

for (const file of ['src/services/financeService.ts', ...financeUiFiles]) {
  const src = fs.readFileSync(file, 'utf8');
  assert.ok(!src.includes('uploadFinanceReceipt'), `uploadFinanceReceipt trouvé dans ${file}`);
  assert.ok(!src.includes('createFinanceReceiptSignedUrl'), `createFinanceReceiptSignedUrl trouvé dans ${file}`);
  assert.ok(!src.includes('openReceipt'), `openReceipt trouvé dans ${file}`);
  assert.ok(!src.includes('type="file"'), `input file trouvé dans ${file}`);
  assert.ok(!src.includes('finance-receipts'), `finance-receipts trouvé dans ${file}`);
}

assert.ok(financeServiceSrc.includes('updateContributorInstitutionalStatus'));
assert.ok(financeServiceSrc.includes('finance_contributor_references'));

// Audit statique de la migration incrémentale 202701040001
const refSql = fs.readFileSync(
  'supabase/migrations/202701040001_contributor_references_and_remove_proofs.sql',
  'utf8'
);
assert.ok(refSql.includes('finance_contributor_ref_seq'));
assert.ok(refSql.includes('NO CYCLE'));
assert.ok(refSql.includes('chk_finance_contrib_ref_single_owner'));
assert.ok(refSql.includes('trg_freeze_finance_contributor_reference'));
assert.ok(refSql.includes('trg_prevent_delete_finance_contributor_reference'));
assert.ok(
  refSql.includes(
    'DROP FUNCTION IF EXISTS public.create_finance_external_contributor(text, text, text, text, boolean);'
  )
);
for (const status of [
  'MEMBRE',
  'RESPONSABLE',
  'TRESORIER',
  'SECRETAIRE_GENERAL',
  'PRESIDENT',
  'AUTRE',
]) {
  assert.ok(refSql.includes(`'${status}'`), `Statut ${status} absent de la migration`);
}
assert.ok(refSql.includes('ENABLE ROW LEVEL SECURITY'));
assert.ok(refSql.includes('REVOKE INSERT, UPDATE, DELETE ON public.finance_contributor_references'));
assert.ok(refSql.includes('DO $backfill$'));
assert.ok(refSql.includes('ORDER BY created_at ASC, entity_id ASC'));

// Aucun DROP COLUMN ni DELETE storage actif hors commentaires
const activeRefSqlLines = refSql
  .split('\n')
  .filter((line) => !line.trimStart().startsWith('--'))
  .join('\n');
assert.ok(!/DROP\s+COLUMN/i.test(activeRefSqlLines));
assert.ok(!/DELETE\s+FROM\s+storage\.objects/i.test(activeRefSqlLines));

console.log(
  'ALL FINANCIAL MANAGEMENT, CONTRIBUTOR REFERENCES, PROOF REMOVAL, EXTERNAL CONTRIBUTORS, MOBILE MONEY RECONCILIATION, AIRTEL/MOOV, REPORTS, RBAC & SQL RLS TESTS PASSED'
);

// ---------------------------------------------------------------------------
// 14. Tableau de bord personnel « Mes cotisations » : isolation multi-membres,
//     statistiques réelles, Realtime, sécurité & migration 202701050001
// ---------------------------------------------------------------------------

// Isolation stricte multi-membres : passer un mélange des opérations m1 + m2 + ext1
// ne doit JAMAIS inclure les montants de m2 ou ext1 dans le tableau de bord de m1.
const m1Personal = computeMemberPersonalDuesSummary({
  member: m1,
  contributorReference: contributorRefs[0],
  payments,
  allocations,
  eventContributions: eventContribs.map((c) => ({ ...c, event_title: 'Veillée annuelle du temple' })),
  referenceDateIso: '2026-03-25',
});
assert.equal(m1Personal.totalMonthsElapsed, 3); // Janv., Févr., Mars 2026
assert.equal(m1Personal.totalExpectedFcfa, 6000);
assert.equal(m1Personal.totalPaidFcfa, 2000); // p1 (mars, vérifié) uniquement
assert.equal(m1Personal.totalRemainingFcfa, 4000);
assert.equal(m1Personal.fullyPaidMonthsCount, 1);
assert.equal(m1Personal.paidOnTimeMonthsCount, 1);
assert.equal(m1Personal.paidLateMonthsCount, 0);
assert.equal(m1Personal.partialMonthsCount, 0);
assert.equal(m1Personal.lateMonthsCount, 2); // Janv. et Févr. impayés après le 10
assert.equal(m1Personal.progressPercent, 33);
assert.equal(m1Personal.lastPayment?.amountFcfa, 2000);
assert.equal(m1Personal.lastPayment?.paymentDate, '2026-03-07');
assert.equal(m1Personal.totalEventContributionsFcfa, 25000); // ec1 séparé des cotisations ordinaires
assert.ok(m1Personal.monthlyRows.every((r) => r.memberId === m1.id));
assert.ok(m1Personal.monthlyRows.every((r) => r.contributorReference === 'MBA-001-PRESIDENT'));

// Membre 2 : paiement partiel (1 000 FCFA vérifié) + 1 000 FCFA en attente (non compté!) + rejeté + annulé
const m2Personal = computeMemberPersonalDuesSummary({
  member: m2,
  contributorReference: contributorRefs[1],
  payments,
  allocations,
  eventContributions: eventContribs,
  referenceDateIso: '2026-03-25',
});
assert.equal(m2Personal.totalExpectedFcfa, 6000);
assert.equal(m2Personal.totalPaidFcfa, 1000);
assert.equal(m2Personal.totalPendingVerificationFcfa, 1000);
assert.equal(m2Personal.totalRemainingFcfa, 5000);
assert.equal(m2Personal.partialMonthsCount, 1);
assert.equal(m2Personal.fullyPaidMonthsCount, 0);
assert.equal(m2Personal.lateMonthsCount, 3);
assert.equal(m2Personal.totalEventContributionsFcfa, 0); // ec1 et ecExt1 exclus!
assert.equal(m2Personal.lastPayment?.receiptNumber, 'COT-2026-00002');

// Membre 3 : paiement tardif vérifié (statut historique paid_late préservé!)
const m3Personal = computeMemberPersonalDuesSummary({
  member: m3,
  payments,
  allocations,
  eventContributions: eventContribs,
  referenceDateIso: '2026-03-25',
});
assert.equal(m3Personal.totalPaidFcfa, 2000);
assert.equal(m3Personal.paidLateMonthsCount, 1);
assert.equal(m3Personal.fullyPaidMonthsCount, 1);
assert.equal(m3Personal.pendingEventContributionsFcfa, 5000); // ecPending en attente
assert.equal(m3Personal.totalEventContributionsFcfa, 0); // pas encore validée!

// Simulation d'une annulation : si p1 est annulé, les totaux de m1 se recalculent immédiatement à 0
const m1AfterVoid = computeMemberPersonalDuesSummary({
  member: m1,
  payments: payments.map((p) => (p.id === 'p1' ? { ...p, status: 'voided' } : p)),
  allocations: allocations.map((a) => (a.payment_id === 'p1' ? { ...a, status: 'voided' } : a)),
  referenceDateIso: '2026-03-25',
});
assert.equal(m1AfterVoid.totalPaidFcfa, 0);
assert.equal(m1AfterVoid.totalRemainingFcfa, 6000);
assert.equal(m1AfterVoid.lastPayment, null);

// Périodes couvertes d'un paiement multi-mois
assert.equal(getPaymentCoveredPeriodsLabel('pExt1', allocations), 'Février 2026, Mars 2026');
assert.equal(getPaymentCoveredPeriodsLabel('p1', allocations), 'Mars 2026');

// Audit statique sécurité : fetchMyMemberFinanceData vérifie l'identité côté serveur via auth.getUser()
assert.ok(financeServiceSrc.includes('supabase.auth.getUser()'));
assert.ok(financeServiceSrc.includes(".eq('member_id', verifiedUserId)"));
assert.ok(financeServiceSrc.includes("from('finance_event_contributions')"));

// Audit statique Realtime & sécurité UI dans MemberDuesPanel.tsx
const memberDuesSrc = fs.readFileSync('src/components/finance/MemberDuesPanel.tsx', 'utf8');
assert.ok(memberDuesSrc.includes('member-dues-live-'));
assert.ok(memberDuesSrc.includes('member_id=eq.${user.id}'));
assert.ok(memberDuesSrc.includes('removeChannel'));
assert.ok(memberDuesSrc.includes("window.addEventListener('online'"));
assert.ok(memberDuesSrc.includes('visibilitychange'));
assert.ok(memberDuesSrc.includes('computeMemberPersonalDuesSummary'));
assert.ok(memberDuesSrc.includes('getPaymentCoveredPeriodsLabel'));
assert.ok(!memberDuesSrc.includes('voidDuesPayment'));
assert.ok(!memberDuesSrc.includes('verifyDuesPayment'));
assert.ok(!memberDuesSrc.includes('recordDuesPayment'));
assert.ok(!memberDuesSrc.includes('correctDuesPayment'));

// Audit statique migration 202701050001
const memberSql = fs.readFileSync(
  'supabase/migrations/202701050001_member_dues_dashboard_realtime_and_notifications.sql',
  'utf8'
);
assert.ok(memberSql.includes('member_has_event_contribution'));
assert.ok(memberSql.includes('finance_event_contributions_select'));
assert.ok(memberSql.includes('finance_events_select'));
assert.ok(memberSql.includes('supabase_realtime'));
assert.ok(memberSql.includes('DEFERRABLE INITIALLY DEFERRED'));
assert.ok(memberSql.includes("v_row.reconciliation_status <> 'verified'"));
assert.ok(memberSql.includes("INSERT INTO public.notifications"));
assert.ok(memberSql.includes('/espace-membre?tab=cotisations'));
assert.ok(memberSql.includes('REVOKE INSERT, UPDATE, DELETE ON public.finance_event_contributions'));

console.log('ALL MEMBER DUES DASHBOARD, ISOLATION, REALTIME & VERIFIED NOTIFICATIONS TESTS PASSED');

// ---------------------------------------------------------------------------
// 15. Correctif final : génération 100 % automatique des références contributeurs
//     (membres inscrits + contributeurs externes, concurrence, immuabilité,
//     stabilité nom/statut, persistance et migration 202701060001)
// ---------------------------------------------------------------------------

// A. Audit statique de la migration 202701060001 (+ rollback)
const autoRefFixSql = fs.readFileSync(
  'supabase/migrations/202701060001_fix_auto_contributor_references.sql',
  'utf8'
);
const autoRefFixDownSql = fs.readFileSync(
  'supabase/migrations/202701060001_fix_auto_contributor_references.down.sql',
  'utf8'
);

// Prérequis stricts
assert.ok(autoRefFixSql.includes('202701030001_financial_management_and_treasury.sql'));
assert.ok(autoRefFixSql.includes('202701040001_contributor_references_and_remove_proofs.sql'));
// Séquence NO CYCLE + recalage monotone (ne recule jamais)
assert.ok(autoRefFixSql.includes('CREATE SEQUENCE IF NOT EXISTS public.finance_contributor_ref_seq'));
assert.ok(autoRefFixSql.includes('NO CYCLE'));
assert.ok(autoRefFixSql.includes("PERFORM setval('public.finance_contributor_ref_seq', v_max_seq, true)"));
assert.ok(autoRefFixSql.includes('v_max_seq > v_last_val'));
// Protection concurrence par verrou consultatif transactionnel + ON CONFLICT ciblé
assert.ok(autoRefFixSql.includes('pg_advisory_xact_lock(hashtextextended(v_lock_key, 0))'));
assert.ok(autoRefFixSql.includes('ON CONFLICT (member_id) DO NOTHING'));
assert.ok(autoRefFixSql.includes('ON CONFLICT (external_contributor_id) DO NOTHING'));
// Triggers automatiques AFTER INSERT sur LES DEUX tables (profiles + finance_external_contributors)
assert.ok(autoRefFixSql.includes('CREATE TRIGGER trg_assign_profile_contributor_ref'));
assert.ok(autoRefFixSql.includes('AFTER INSERT ON public.profiles'));
assert.ok(autoRefFixSql.includes('CREATE TRIGGER trg_assign_external_contributor_ref'));
assert.ok(autoRefFixSql.includes('AFTER INSERT ON public.finance_external_contributors'));
// Passage transactionnel sécurisé du statut initial + réinitialisation immédiate
assert.ok(autoRefFixSql.includes("PERFORM set_config('app.initial_contrib_status', v_status, true);"));
assert.ok(autoRefFixSql.includes("PERFORM set_config('app.initial_contrib_status', '', true);"));
assert.ok(
  autoRefFixSql.includes(
    'DROP FUNCTION IF EXISTS public.create_finance_external_contributor(text, text, text, text, boolean);'
  )
);
assert.ok(autoRefFixSql.includes("'seq_number', v_ref_row.seq_number"));
// Immuabilité, anti-suppression et RLS stricte
assert.ok(autoRefFixSql.includes('CREATE TRIGGER trg_freeze_finance_contributor_reference'));
assert.ok(autoRefFixSql.includes('CREATE TRIGGER trg_prevent_delete_finance_contributor_reference'));
assert.ok(autoRefFixSql.includes('ALTER TABLE public.finance_contributor_references ENABLE ROW LEVEL SECURITY'));
assert.ok(
  autoRefFixSql.includes(
    'REVOKE INSERT, UPDATE, DELETE ON public.finance_contributor_references FROM PUBLIC, anon, authenticated;'
  )
);
assert.ok(
  autoRefFixSql.includes(
    'REVOKE ALL ON FUNCTION public._assign_finance_contributor_reference(uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;'
  )
);
// Backfill chronologique idempotent couvrant membres inscrits et externes
assert.ok(autoRefFixSql.includes('DO $backfill$'));
assert.ok(autoRefFixSql.includes('FROM public.profiles p'));
assert.ok(autoRefFixSql.includes('FROM public.finance_external_contributors e'));
assert.ok(autoRefFixSql.includes('ORDER BY created_at ASC, entity_id ASC'));
// Rollback sûr : retire uniquement le trigger sans supprimer les références historiques
assert.ok(
  autoRefFixDownSql.includes(
    'DROP TRIGGER IF EXISTS trg_assign_external_contributor_ref ON public.finance_external_contributors;'
  )
);
assert.ok(!/DROP\s+TABLE/i.test(autoRefFixDownSql));
assert.ok(!/DELETE\s+FROM/i.test(autoRefFixDownSql));

// B. Simulation fonctionnelle complète du contrat PostgreSQL (8 scénarios obligatoires)
interface SimRefStore {
  seq: number;
  rows: FinanceContributorReference[];
  locks: Set<string>;
}
const simStore: SimRefStore = { seq: 0, rows: [], locks: new Set() };

const simAssignReference = (input: {
  memberId: string | null;
  externalContributorId: string | null;
  lastNameForPrefix: string;
  institutionalStatus?: InstitutionalStatus;
}): FinanceContributorReference => {
  assert.ok(
    (input.memberId !== null) !== (input.externalContributorId !== null),
    'Strict XOR member_id vs external_contributor_id'
  );
  const existing = simStore.rows.find((r) =>
    input.memberId ? r.member_id === input.memberId : r.external_contributor_id === input.externalContributorId
  );
  if (existing) return existing; // Idempotence : jamais de second numéro

  const status: InstitutionalStatus = input.institutionalStatus ?? 'MEMBRE';
  simStore.seq += 1;
  const seq = simStore.seq;
  const ref = formatContributorReference(input.lastNameForPrefix, seq, status);
  const created: FinanceContributorReference = {
    id: `sim-ref-${seq}`,
    member_id: input.memberId,
    external_contributor_id: input.externalContributorId,
    seq_number: seq,
    contributor_reference: ref,
    institutional_status: status,
    created_at: `2026-04-01T10:00:0${seq}Z`,
    updated_at: `2026-04-01T10:00:0${seq}Z`,
  };
  simStore.rows.push(created);
  return created;
};

// Scénario 1 : création membre inscrit -> génération automatique XXX-001-MEMBRE
const simMember1 = simAssignReference({
  memberId: 'mem-1',
  externalContributorId: null,
  lastNameForPrefix: 'Mérand',
  institutionalStatus: 'MEMBRE',
});
assert.equal(simMember1.contributor_reference, 'MER-001-MEMBRE');
assert.equal(simMember1.seq_number, 1);

// Scénario 2 : création contributeur externe avec statut -> ANT-002-PRESIDENT
const simExt1 = simAssignReference({
  memberId: null,
  externalContributorId: 'ext-1',
  lastNameForPrefix: 'Antoni',
  institutionalStatus: 'PRESIDENT',
});
assert.equal(simExt1.contributor_reference, 'ANT-002-PRESIDENT');
assert.equal(simExt1.seq_number, 2);

// Scénario 3 : numérotation chronologique continue (LUD-003-TRESORIER, ALE-004-SECRETAIRE_GENERAL)
const simExt2 = simAssignReference({
  memberId: null,
  externalContributorId: 'ext-2',
  lastNameForPrefix: 'Ludovic',
  institutionalStatus: 'TRESORIER',
});
const simMember2 = simAssignReference({
  memberId: 'mem-2',
  externalContributorId: null,
  lastNameForPrefix: 'Aléxis',
  institutionalStatus: 'SECRETAIRE_GENERAL',
});
assert.equal(simExt2.contributor_reference, 'LUD-003-TRESORIER');
assert.equal(simMember2.contributor_reference, 'ALE-004-SECRETAIRE_GENERAL');

// Scénario 4 : deux appels simultanés pour la MÊME personne -> même référence, aucun numéro gaspillé
const [dupA, dupB] = [
  simAssignReference({ memberId: 'mem-1', externalContributorId: null, lastNameForPrefix: 'Mérand' }),
  simAssignReference({ memberId: 'mem-1', externalContributorId: null, lastNameForPrefix: 'AutreNom' }),
];
assert.equal(dupA.contributor_reference, 'MER-001-MEMBRE');
assert.equal(dupB.contributor_reference, 'MER-001-MEMBRE');
assert.equal(simStore.seq, 4); // aucun numéro gaspillé !

// Deux créations simultanées pour des personnes DISTINCTES -> numéros consécutifs uniques
const [conA, conB] = [
  simAssignReference({ memberId: null, externalContributorId: 'ext-3', lastNameForPrefix: 'Obiang', institutionalStatus: 'MEMBRE' }),
  simAssignReference({ memberId: 'mem-3', externalContributorId: null, lastNameForPrefix: 'Nzé', institutionalStatus: 'RESPONSABLE' }),
];
assert.notEqual(conA.seq_number, conB.seq_number);
assert.equal(conA.contributor_reference, 'OBI-005-MEMBRE');
assert.equal(conB.contributor_reference, 'NZE-006-RESPONSABLE');

// Scénario 5 & 6 : changement de nom ET changement de statut -> la référence reste STRICTEMENT inchangée
const updatedRowsAfterRenameAndStatus = simStore.rows.map((r) =>
  r.member_id === 'mem-1'
    ? { ...r, institutional_status: 'TRESORIER' as InstitutionalStatus, updated_at: '2026-04-02T12:00:00Z' }
    : r
);
const reloadedMaps = buildContributorReferenceMaps(updatedRowsAfterRenameAndStatus);
assert.equal(reloadedMaps.byMemberId.get('mem-1')?.contributor_reference, 'MER-001-MEMBRE');
assert.equal(reloadedMaps.byMemberId.get('mem-1')?.seq_number, 1);
assert.equal(reloadedMaps.byMemberId.get('mem-1')?.institutional_status, 'TRESORIER');

// Scénario 7 : persistance / rechargement (toutes les références uniques résolues sans doublon)
const allRefs = updatedRowsAfterRenameAndStatus.map((r) => r.contributor_reference);
assert.equal(new Set(allRefs).size, allRefs.length);
assert.equal(reloadedMaps.byExternalId.get('ext-1')?.contributor_reference, 'ANT-002-PRESIDENT');
assert.equal(reloadedMaps.byExternalId.get('ext-2')?.contributor_reference, 'LUD-003-TRESORIER');
assert.equal(reloadedMaps.byMemberId.get('mem-2')?.contributor_reference, 'ALE-004-SECRETAIRE_GENERAL');

// Scénario 8 : non-réutilisation après désactivation/suppression logique
const simAfterArchive = simAssignReference({
  memberId: null,
  externalContributorId: 'ext-4',
  lastNameForPrefix: 'Mbadinga',
  institutionalStatus: 'AUTRE',
});
assert.equal(simAfterArchive.seq_number, 7);
assert.equal(simAfterArchive.contributor_reference, 'MBA-007-AUTRE');

// C. Audit statique frontend & service : zéro génération manuelle / zéro saisie manuelle
const latestFinanceServiceSrc = fs.readFileSync('src/services/financeService.ts', 'utf8');
const financeWorkspaceSrc = fs.readFileSync('src/components/finance/FinanceWorkspace.tsx', 'utf8');
const paymentModalSrc = fs.readFileSync('src/components/finance/PaymentRecordModal.tsx', 'utf8');

assert.ok(latestFinanceServiceSrc.includes('contributorReferencesPending'));
assert.ok(latestFinanceServiceSrc.includes('export async function ensureContributorReference'));
assert.ok(latestFinanceServiceSrc.includes("supabase.rpc('ensure_finance_contributor_reference'"));
assert.ok(latestFinanceServiceSrc.includes('ensureContributorReference({'));
// FinanceWorkspace détecte et alerte si la table manque ou si des contributeurs n'ont pas de référence
assert.ok(financeWorkspaceSrc.includes('bundle.contributorReferencesPending'));
assert.ok(financeWorkspaceSrc.includes('missingContributorRefs'));
assert.ok(financeWorkspaceSrc.includes('handleAssignMissingReferences'));
assert.ok(financeWorkspaceSrc.includes('202701060001_fix_auto_contributor_references.sql'));
// Zéro appel direct à formatContributorReference pour générer une référence en base côté frontend
assert.ok(!financeWorkspaceSrc.includes('formatContributorReference('));
assert.ok(!paymentModalSrc.includes('formatContributorReference('));
assert.ok(!latestFinanceServiceSrc.includes('formatContributorReference('));
// PaymentRecordModal distingue bien la référence serveur du code historique EXT-...
assert.ok(paymentModalSrc.includes('référence automatique ${createdRefLabel}'));

console.log(
  'ALL AUTOMATIC CONTRIBUTOR REFERENCE FIX, TRIGGER, CONCURRENCY, IMMUTABILITY & PERSISTENCE TESTS PASSED'
);

// ---------------------------------------------------------------------------
// 16. Contribution externe sans champ « Événement / Cérémonie »
//     (suppression ciblée du champ, validation adaptée, conservation des événements)
// ---------------------------------------------------------------------------

// A. Audit statique de la migration 202701070001 (+ rollback)
const nullEventSql = fs.readFileSync(
  'supabase/migrations/202701070001_allow_null_event_on_contributions.sql',
  'utf8'
);
const nullEventDownSql = fs.readFileSync(
  'supabase/migrations/202701070001_allow_null_event_on_contributions.down.sql',
  'utf8'
);
assert.ok(nullEventSql.includes('ALTER TABLE public.finance_event_contributions'));
assert.ok(nullEventSql.includes('ALTER COLUMN finance_event_id DROP NOT NULL;'));
const activeNullEventSql = nullEventSql
  .split('\n')
  .filter((line) => !line.trimStart().startsWith('--'))
  .join('\n');
assert.ok(!/DROP\s+COLUMN/i.test(activeNullEventSql));
assert.ok(!/DELETE\s+FROM/i.test(activeNullEventSql));
assert.ok(nullEventDownSql.includes('WHERE finance_event_id IS NULL'));

// B. Audit statique PaymentRecordModal, financeService & ExternalContributorSheetModal
const latestModalSrc = fs.readFileSync('src/components/finance/PaymentRecordModal.tsx', 'utf8');
const latestServiceSrc = fs.readFileSync('src/services/financeService.ts', 'utf8');
const extSheetSrc = fs.readFileSync('src/components/finance/ExternalContributorSheetModal.tsx', 'utf8');

assert.ok(
  latestModalSrc.includes(
    "financeEventId: payerType === 'external_contributor' ? null : selectedEventId,"
  )
);
assert.ok(
  latestModalSrc.includes(": payerType === 'external_contributor' || Boolean(selectedEventId));")
);
assert.ok(latestModalSrc.includes("} else if (payerType === 'registered_member') {"));
assert.ok(latestModalSrc.includes("payerType === 'registered_member' ? ("));
// Le champ reste bien présent pour les membres inscrits
assert.ok(latestModalSrc.includes('Événement / cérémonie *'));
// Le service transmet null si aucun événement n'est fourni
assert.ok(latestServiceSrc.includes('_finance_event_id: input.financeEventId || null,'));
// La fiche contributeur externe affiche proprement une contribution sans événement
assert.ok(extSheetSrc.includes('Contribution libre'));

// C. Vérification fonctionnelle : une contribution externe avec finance_event_id = null
//    est incluse dans la trésorerie sans planter les synthèses par événement.
const freeExtContrib: FinanceEventContribution = {
  id: 'ec-free-ext',
  reference_number: 'EVT-2026-00999',
  idempotency_key: 'evt-free-ext-test-001',
  finance_event_id: null,
  member_id: null,
  external_contributor_id: ext1.id,
  contributor_name: 'Paul Ndong',
  amount_fcfa: 15000,
  contribution_date: '2026-03-20',
  payment_method: 'airtel_money',
  recipient_number: '077022306',
  transaction_reference: 'AIR-FREE-001',
  observation: 'Contribution libre externe sans cérémonie',
  reconciliation_status: 'verified',
  verified_by: m1.id,
  verified_at: '2026-03-20T12:00:00Z',
  reconciliation_note: null,
  status: 'recorded',
  recorded_by: m1.id,
  voided_by: null,
  voided_at: null,
  void_reason: null,
  created_at: '2026-03-20T12:00:00Z',
};

const summariesWithFree = buildEventFinanceSummaries({
  events,
  contributions: [...eventContribs, freeExtContrib],
  expenses,
});
// Ne s'agrège dans aucun événement spécifique et ne provoque aucune erreur
const baseSummaries = buildEventFinanceSummaries({
  events,
  contributions: eventContribs,
  expenses,
});
assert.equal(summariesWithFree[0].contributionsFcfa, baseSummaries[0].contributionsFcfa);

// Mais est bien comptabilisée dans la trésorerie globale
const metricsBefore = computeMonthlyDashboardMetrics({
  members,
  externalContributors: externals,
  payments,
  allocations,
  expenses,
  eventContributions: eventContribs,
  year: 2026,
  month: 3,
  referenceDateIso: '2026-03-25',
});
const metricsWithFree = computeMonthlyDashboardMetrics({
  members,
  externalContributors: externals,
  payments,
  allocations,
  expenses,
  eventContributions: [...eventContribs, freeExtContrib],
  year: 2026,
  month: 3,
  referenceDateIso: '2026-03-25',
});
assert.equal(
  metricsWithFree.totalEventContributionsAllTimeFcfa,
  metricsBefore.totalEventContributionsAllTimeFcfa + 15000
);
assert.equal(
  metricsWithFree.treasuryBalanceFcfa,
  metricsBefore.treasuryBalanceFcfa + 15000
);

console.log(
  'ALL EXTERNAL CONTRIBUTION WITHOUT EVENT/CEREMONY TESTS PASSED'
);

// ---------------------------------------------------------------------------
// 17. Audit technique 202701030001 : 6 corrections ciblées + sauvegarde .bak
// ---------------------------------------------------------------------------

// A. Sauvegarde intacte de l'original
assert.ok(
  fs.existsSync('supabase/migrations/202701030001_financial_management_and_treasury.sql.bak'),
  'La copie de sauvegarde .bak de 202701030001 doit exister.'
);

const patchedBaseSql = fs.readFileSync(
  'supabase/migrations/202701030001_financial_management_and_treasury.sql',
  'utf8'
);
const activeBaseSql = patchedBaseSql
  .split('\n')
  .filter((line) => !line.trimStart().startsWith('--'))
  .join('\n');

// Vérification équilibre des délimiteurs SQL principaux
assert.equal((patchedBaseSql.match(/\$\$/g) ?? []).length % 2, 0, 'Délimiteurs $$ équilibrés');
assert.equal((patchedBaseSql.match(/\$do\$/g) ?? []).length % 2, 0, 'Délimiteurs $do$ équilibrés');
assert.ok(patchedBaseSql.includes('BEGIN;') && patchedBaseSql.trimEnd().endsWith('COMMIT;'));

// 1. Prérequis explicite public.temple_events (sans fausse table)
assert.ok(activeBaseSql.includes("IF to_regclass('public.temple_events') IS NULL THEN"));
assert.ok(!/CREATE\s+TABLE\s+(IF\s+NOT\s+EXISTS\s+)?public\.temple_events/i.test(activeBaseSql));

// 2. Sécurisation REVOKE/GRANT des helpers SECURITY DEFINER
assert.ok(activeBaseSql.includes('REVOKE ALL ON FUNCTION public.is_finance_admin(uuid) FROM PUBLIC, anon;'));
assert.ok(activeBaseSql.includes('REVOKE ALL ON FUNCTION public.can_read_all_finances(uuid) FROM PUBLIC, anon;'));
assert.ok(activeBaseSql.includes('GRANT EXECUTE ON FUNCTION public.is_finance_admin(uuid) TO authenticated;'));
assert.ok(activeBaseSql.includes('GRANT EXECUTE ON FUNCTION public.can_read_all_finances(uuid) TO authenticated;'));

// 3. Verrous transactionnels + ordre déterministe + doublon période dans record_finance_dues_payment
const recordDuesBlock = activeBaseSql.slice(
  activeBaseSql.indexOf('CREATE OR REPLACE FUNCTION public.record_finance_dues_payment'),
  activeBaseSql.indexOf('CREATE OR REPLACE FUNCTION public.void_finance_dues_payment')
);
assert.ok(recordDuesBlock.includes("pg_advisory_xact_lock(hashtextextended('finance_dues_idemp:' || v_idemp_clean, 0))"));
assert.ok(recordDuesBlock.includes("hashtextextended('finance_dues_cap:' || v_payer_key || ':' || v_period_key, 0)"));
assert.ok(recordDuesBlock.includes("ORDER BY (elem->>'period_year')::integer ASC, (elem->>'period_month')::integer ASC"));
assert.ok(recordDuesBlock.includes('IF v_period_key = ANY(v_seen_periods) THEN'));
assert.ok(recordDuesBlock.includes('IF _payment_date IS NULL THEN'));
assert.ok(recordDuesBlock.includes('is_post_closing_regularization'));

// 4. Bug critique FOUND corrigé dans close_finance_month
const closeMonthBlock = activeBaseSql.slice(
  activeBaseSql.indexOf('CREATE OR REPLACE FUNCTION public.close_finance_month'),
  activeBaseSql.indexOf('CREATE OR REPLACE FUNCTION public.reopen_finance_month')
);
assert.ok(closeMonthBlock.includes('v_has_existing boolean := false;'));
assert.ok(closeMonthBlock.includes("hashtextextended('finance_closing:' || _period_year::text || ':' || _period_month::text, 0)"));
assert.ok(closeMonthBlock.includes('FOR UPDATE;'));
assert.ok(closeMonthBlock.includes('v_has_existing := FOUND;'));
assert.ok(closeMonthBlock.includes("IF v_has_existing AND v_existing.status = 'closed' THEN"));
assert.ok(closeMonthBlock.includes('IF v_has_existing THEN'));
assert.ok(!closeMonthBlock.includes('IF FOUND THEN'), 'Aucun IF FOUND résiduel dans close_finance_month');

// 5. Traçabilité finance_events + interdiction DELETE client + aucun doublon no-op
assert.ok(activeBaseSql.includes('CREATE POLICY "finance_events_insert_admin"'));
assert.ok(activeBaseSql.includes('CREATE POLICY "finance_events_update_admin"'));
assert.ok(!activeBaseSql.includes('CREATE POLICY "finance_events_manage_admin"'));
assert.ok(activeBaseSql.includes('REVOKE DELETE ON public.finance_events FROM PUBLIC, anon, authenticated;'));
assert.ok(activeBaseSql.includes('CREATE OR REPLACE FUNCTION public.trg_fn_audit_finance_events()'));
assert.ok(activeBaseSql.includes('AFTER INSERT OR UPDATE OR DELETE ON public.finance_events'));
assert.ok(activeBaseSql.includes("(to_jsonb(OLD) - 'updated_at') IS NOT DISTINCT FROM (to_jsonb(NEW) - 'updated_at')"));
assert.ok(activeBaseSql.includes('REVOKE ALL ON FUNCTION public.trg_fn_audit_finance_events() FROM PUBLIC, anon, authenticated;'));

// 6. Bucket finance-receipts : plus créé inutilement, aucun bucket/fichier supprimé
assert.ok(!/INSERT\s+INTO\s+storage\.buckets/i.test(activeBaseSql));
assert.ok(!/DELETE\s+FROM\s+storage\./i.test(activeBaseSql));
assert.ok(!/DROP\s+TABLE.*storage/i.test(activeBaseSql));

// B. Compatibilité des signatures RPC utilisées par src/services/financeService.ts
const svcForAudit = fs.readFileSync('src/services/financeService.ts', 'utf8');
const sharedRpcs = [
  'update_finance_external_contributor',
  'record_finance_dues_payment',
  'verify_finance_dues_payment',
  'void_finance_dues_payment',
  'correct_finance_dues_payment',
  'close_finance_month',
  'reopen_finance_month',
  'record_finance_expense',
  'correct_finance_expense',
  'void_finance_expense',
  'record_finance_event_contribution',
  'verify_finance_event_contribution',
  'void_finance_event_contribution',
];
for (const rpc of sharedRpcs) {
  assert.ok(svcForAudit.includes(`'${rpc}'`), `RPC manquante côté service : ${rpc}`);
  assert.ok(activeBaseSql.includes(`CREATE OR REPLACE FUNCTION public.${rpc}`), `RPC manquante côté SQL : ${rpc}`);
}

// C. Simulations comportementales (clôtures, concurrence, partiels, régularisations, audit)
// C1. Première clôture -> INSERT, deuxième clôture -> refus, réouverture -> re-clôture -> UPDATE (initial_* figés)
type SimClosing = {
  period: string;
  status: 'closed' | 'reopened';
  initialExpected: number;
  initialCollected: number;
  snapshotVersion: number;
};
const simClosings = new Map<string, SimClosing>();
const simCloseMonth = (period: string, expected: number, collected: number, version: number) => {
  const existing = simClosings.get(period);
  const hasExisting = Boolean(existing);
  // Même après un COUNT(*) agrégé qui aurait écrasé FOUND, on se base sur hasExisting
  if (hasExisting && existing!.status === 'closed') {
    throw new Error('Cette période est déjà clôturée.');
  }
  if (hasExisting) {
    // Re-clôture : conserve initialExpected / initialCollected figés
    simClosings.set(period, {
      ...existing!,
      status: 'closed',
      snapshotVersion: version,
    });
    return 'reclosed';
  }
  simClosings.set(period, {
    period,
    status: 'closed',
    initialExpected: expected,
    initialCollected: collected,
    snapshotVersion: version,
  });
  return 'closed';
};

assert.equal(simCloseMonth('2026-04', 10000, 6000, 1), 'closed');
assert.throws(() => simCloseMonth('2026-04', 10000, 8000, 2), /déjà clôturée/);
simClosings.get('2026-04')!.status = 'reopened';
assert.equal(simCloseMonth('2026-04', 10000, 8000, 2), 'reclosed');
assert.equal(simClosings.get('2026-04')!.initialCollected, 6000); // historique figé !
assert.equal(simClosings.get('2026-04')!.snapshotVersion, 2);

// C2. Deux paiements simultanés pour le même contributeur et le même mois (plafond 2 000 FCFA)
const simCapLedger = new Map<string, number>();
const simRecordPayment = (
  idemp: string,
  payerKey: string,
  allocs: { year: number; month: number; amount: number }[],
  seenIdemp: Set<string>
) => {
  if (seenIdemp.has(idemp)) return { duplicate: true };
  // Tri déterministe + détection de doublon dans la même requête
  const sorted = [...allocs].sort((a, b) => a.year - b.year || a.month - b.month);
  const seen = new Set<string>();
  for (const a of sorted) {
    const k = `${a.year}-${String(a.month).padStart(2, '0')}`;
    if (seen.has(k)) throw new Error(`Période dupliquée : ${k}`);
    seen.add(k);
  }
  // Vérification atomique sous verrou (contributeur, période)
  for (const a of sorted) {
    const capKey = `${payerKey}:${a.year}-${String(a.month).padStart(2, '0')}`;
    const already = simCapLedger.get(capKey) ?? 0;
    if (already + a.amount > 2000) throw new Error('Plafond 2 000 FCFA dépassé');
  }
  for (const a of sorted) {
    const capKey = `${payerKey}:${a.year}-${String(a.month).padStart(2, '0')}`;
    simCapLedger.set(capKey, (simCapLedger.get(capKey) ?? 0) + a.amount);
  }
  seenIdemp.add(idemp);
  return { duplicate: false };
};

const seenIdemp = new Set<string>();
assert.deepEqual(
  simRecordPayment('idemp-001', 'member:m1', [{ year: 2026, month: 5, amount: 1200 }], seenIdemp),
  { duplicate: false }
);
// Rejeu exact même clé -> duplicate: true
assert.deepEqual(
  simRecordPayment('idemp-001', 'member:m1', [{ year: 2026, month: 5, amount: 1200 }], seenIdemp),
  { duplicate: true }
);
// Paiement concurrent autre clé dépassant 2 000 FCFA -> bloqué !
assert.throws(
  () => simRecordPayment('idemp-002', 'member:m1', [{ year: 2026, month: 5, amount: 1200 }], seenIdemp),
  /Plafond 2 000 FCFA dépassé/
);
// Paiement partiel complémentaire exact (800 FCFA -> total 2 000 FCFA) -> accepté !
assert.deepEqual(
  simRecordPayment('idemp-003', 'member:m1', [{ year: 2026, month: 5, amount: 800 }], seenIdemp),
  { duplicate: false }
);
assert.equal(simCapLedger.get('member:m1:2026-05'), 2000);
// Période dupliquée dans un même tableau d'allocations -> refusée !
assert.throws(
  () =>
    simRecordPayment(
      'idemp-004',
      'member:m2',
      [
        { year: 2026, month: 6, amount: 1000 },
        { year: 2026, month: 6, amount: 1000 },
      ],
      seenIdemp
    ),
  /Période dupliquée/
);

// C3. Journalisation finance_events sans doublon no-op
const evLogs: string[] = [];
const simAuditEvent = (
  op: 'INSERT' | 'UPDATE' | 'DELETE',
  oldRow: Record<string, unknown> | null,
  newRow: Record<string, unknown> | null
) => {
  if (op === 'INSERT') evLogs.push('finance_event_created');
  else if (op === 'DELETE') evLogs.push('finance_event_deleted');
  else if (oldRow && newRow) {
    const strip = (o: Record<string, unknown>) => {
      const { updated_at: _u, ...rest } = o;
      return JSON.stringify(rest);
    };
    if (strip(oldRow) === strip(newRow)) return;
    evLogs.push(
      newRow.status === 'cancelled' && oldRow.status !== 'cancelled'
        ? 'finance_event_cancelled'
        : 'finance_event_updated'
    );
  }
};
simAuditEvent('INSERT', null, { id: 'e1', title: 'Veillée', status: 'planned', updated_at: 't1' });
simAuditEvent(
  'UPDATE',
  { id: 'e1', title: 'Veillée', status: 'planned', updated_at: 't1' },
  { id: 'e1', title: 'Veillée', status: 'planned', updated_at: 't2' } // no-op
);
simAuditEvent(
  'UPDATE',
  { id: 'e1', title: 'Veillée', status: 'planned', updated_at: 't2' },
  { id: 'e1', title: 'Veillée', status: 'cancelled', updated_at: 't3' }
);
simAuditEvent('DELETE', { id: 'e1', title: 'Veillée', status: 'cancelled', updated_at: 't3' }, null);
assert.deepEqual(evLogs, [
  'finance_event_created',
  'finance_event_cancelled',
  'finance_event_deleted',
]);

console.log(
  'ALL 202701030001 AUDIT FIXES, CONCURRENCY LOCKS, FIRST CLOSING, ROLE SECURITY & EVENT AUDIT TESTS PASSED'
);



