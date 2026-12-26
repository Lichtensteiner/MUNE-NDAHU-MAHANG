import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  Clock,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  FileText,
  History,
  Loader2,
  Lock,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Unlock,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  closeFinanceMonth,
  correctDuesPayment,
  correctFinanceExpense,
  createFinanceReceiptSignedUrl,
  fetchFinanceWorkspaceBundle,
  recordEventContribution,
  recordFinanceExpense,
  reopenFinanceMonth,
  saveFinanceEvent,
  uploadFinanceReceipt,
  verifyDuesPayment,
  verifyEventContribution,
  voidDuesPayment,
  voidEventContribution,
  voidFinanceExpense,
} from '../../services/financeService';
import {
  DUES_STATUS_META,
  EXPENSE_CATEGORY_LABELS,
  FINANCE_EVENT_STATUS_LABELS,
  MONTH_LABELS_FR,
  OFFICIAL_AIRTEL_MONEY_NUMBER,
  OFFICIAL_MOOV_MONEY_NUMBER,
  PAYMENT_METHOD_LABELS,
  PAYMENT_METHOD_SHORT_LABELS,
  RECONCILIATION_STATUS_META,
  type DuesPaymentMethod,
  type ExpenseCategory,
  type FinanceDuesPayment,
  type FinanceEvent,
  type FinanceEventStatus,
  type FinanceExpense,
  type FinanceMemberRef,
  type FinanceReportType,
  type FinanceWorkspaceBundle,
  type MonthlyDuesStatus,
  type ReconciliationStatus,
} from '../../types/finance';
import {
  DEFAULT_FINANCE_SETTINGS,
  buildAnnualFinanceSeries,
  buildArrearsList,
  buildEventFinanceSummaries,
  buildMonthlyDuesRows,
  computeClosingComparison,
  computeMonthlyDashboardMetrics,
  formatFcfa,
  formatPeriodLabel,
  generateIdempotencyKey,
  getCurrentGabonYearMonth,
  getGabonTodayIso,
  getMemberDisplayName,
  getRecipientNumberForMethod,
  isPeriodPastDeadline,
  isVerifiedFinanceRecord,
} from '../../utils/financeCalculations';
import {
  downloadFinanceExcel,
  downloadFinancePdf,
  type FinanceExportTable,
} from '../../utils/financeExports';
import { formatGabonDateTime } from '../../utils/formatters';
import {
  IncomeExpenseAreaChart,
  LateCountBarChart,
  MonthlyDuesBarChart,
  TreasuryBalanceLineChart,
} from './FinanceCharts';
import { MemberFinanceSheetModal } from './MemberFinanceSheetModal';
import { OfficialPaymentChannelsCard } from './OfficialPaymentChannelsCard';
import { PaymentRecordModal } from './PaymentRecordModal';

type FinanceTab =
  | 'dashboard'
  | 'reconciliation'
  | 'dues'
  | 'arrears'
  | 'closings'
  | 'expenses'
  | 'events'
  | 'reports'
  | 'audit';

interface FinanceWorkspaceProps {
  mode?: 'admin' | 'readonly';
}

const REPORT_OPTIONS: { id: FinanceReportType; label: string; description: string }[] = [
  { id: 'monthly_statement', label: 'Compte rendu mensuel', description: 'Synthèse complète : payés, retards, partiels, non payés, totaux Airtel & Moov Money' },
  { id: 'monthly_dues', label: 'Rapport mensuel des cotisations', description: 'Situation détaillée des membres sur le mois sélectionné' },
  { id: 'annual_summary', label: 'Rapport annuel', description: 'Synthèse des 12 mois : attendu, encaissé, dépenses et solde' },
  { id: 'up_to_date_members', label: 'État des membres à jour', description: 'Membres ayant réglé la totalité de leur cotisation du mois' },
  { id: 'arrears_report', label: 'État des retards', description: 'Membres ayant des mois non soldés après le 10' },
  { id: 'income_report', label: 'Rapport des recettes vérifiées', description: 'Cotisations et contributions rapprochées par canal' },
  { id: 'expenses_report', label: 'Rapport des dépenses', description: 'Dépenses validées par catégorie et bénéficiaire' },
  { id: 'events_balance', label: 'Bilan financier par événement', description: 'Contributions dédiées vs dépenses liées à chaque événement' },
  { id: 'treasury_statement', label: 'État général de la trésorerie', description: 'Vue consolidée Airtel Money, Moov Money, cotisations, contributions et solde' },
];

const EMPTY_BUNDLE: FinanceWorkspaceBundle = {
  migrationPending: false,
  settings: DEFAULT_FINANCE_SETTINGS,
  members: [],
  payments: [],
  allocations: [],
  closings: [],
  events: [],
  eventContributions: [],
  expenses: [],
  auditLogs: [],
  templeEvents: [],
};

const PAGE_SIZE = 15;

export const FinanceWorkspace: React.FC<FinanceWorkspaceProps> = ({ mode = 'admin' }) => {
  const { user, roles } = useAuth();
  const canWrite = mode === 'admin' && roles.includes('administrator');
  const currentYm = useMemo(() => getCurrentGabonYearMonth(), []);

  const [tab, setTab] = useState<FinanceTab>('dashboard');
  const [selectedYear, setSelectedYear] = useState<number>(currentYm.year);
  const [selectedMonth, setSelectedMonth] = useState<number>(currentYm.month);
  const [bundle, setBundle] = useState<FinanceWorkspaceBundle>(EMPTY_BUNDLE);
  const [loading, setLoading] = useState<boolean>(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Filtres cotisations
  const [duesSearch, setDuesSearch] = useState('');
  const [duesStatusFilter, setDuesStatusFilter] = useState<'all' | MonthlyDuesStatus>('all');
  const [duesDateFilter, setDuesDateFilter] = useState('');
  const [duesPage, setDuesPage] = useState(1);

  // Filtres dépenses
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState<'all' | ExpenseCategory>('all');
  const [expensePage, setExpensePage] = useState(1);

  // Filtres rapprochement
  const [reconStatusFilter, setReconStatusFilter] = useState<'all' | ReconciliationStatus>('pending_verification');
  const [reconChannelFilter, setReconChannelFilter] = useState<'all' | DuesPaymentMethod>('all');

  // Filtre rapports
  const [selectedReport, setSelectedReport] = useState<FinanceReportType>('monthly_statement');

  // Modales
  const [paymentModalState, setPaymentModalState] = useState<{
    open: boolean;
    memberId?: string;
    periods?: { year: number; month: number }[];
  }>({ open: false });
  const [sheetMember, setSheetMember] = useState<FinanceMemberRef | null>(null);

  // Formulaire dépense
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [expEditTarget, setExpEditTarget] = useState<FinanceExpense | null>(null);
  const [expTitle, setExpTitle] = useState('');
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('temple_ceremony');
  const [expAmount, setExpAmount] = useState('');
  const [expDate, setExpDate] = useState(getGabonTodayIso());
  const [expBeneficiary, setExpBeneficiary] = useState('');
  const [expDescription, setExpDescription] = useState('');
  const [expEventId, setExpEventId] = useState('');
  const [expFile, setExpFile] = useState<File | null>(null);
  const [expReason, setExpReason] = useState('');
  const expIdempRef = useRef(generateIdempotencyKey('dep'));
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Formulaire événement financier
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<FinanceEvent | null>(null);
  const [evTitle, setEvTitle] = useState('');
  const [evDesc, setEvDesc] = useState('');
  const [evDate, setEvDate] = useState(getGabonTodayIso());
  const [evBudget, setEvBudget] = useState('0');
  const [evStatus, setEvStatus] = useState<FinanceEventStatus>('planned');
  const [evTempleLink, setEvTempleLink] = useState('');

  // Formulaire contribution événement
  const [contribEvent, setContribEvent] = useState<FinanceEvent | null>(null);
  const [cMemberId, setCMemberId] = useState('');
  const [cName, setCName] = useState('');
  const [cAmount, setCAmount] = useState('');
  const [cDate, setCDate] = useState(getGabonTodayIso());
  const [cMethod, setCMethod] = useState<DuesPaymentMethod>('airtel_money');
  const [cRef, setCRef] = useState('');
  const [cObs, setCObs] = useState('');
  const [cProofFile, setCProofFile] = useState<File | null>(null);
  const [cMarkVerified, setCMarkVerified] = useState(false);
  const cIdempRef = useRef(generateIdempotencyKey('evt'));

  // Modale justification (annulation / réouverture / correction)
  const [reasonModal, setReasonModal] = useState<{
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: (reason: string) => Promise<void>;
  } | null>(null);
  const [reasonInput, setReasonInput] = useState('');

  // Modale correction versement
  const [editPaymentTarget, setEditPaymentTarget] = useState<FinanceDuesPayment | null>(null);
  const [epDate, setEpDate] = useState('');
  const [epMethod, setEpMethod] = useState<DuesPaymentMethod>('cash');
  const [epRef, setEpRef] = useState('');
  const [epObs, setEpObs] = useState('');
  const [epReason, setEpReason] = useState('');

  // Notes de clôture
  const [closingNotes, setClosingNotes] = useState('');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchFinanceWorkspaceBundle();
      setBundle(data);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Chargement des finances impossible.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const memberNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of bundle.members) map.set(m.id, getMemberDisplayName(m));
    return map;
  }, [bundle.members]);

  const monthlyRows = useMemo(
    () =>
      buildMonthlyDuesRows({
        members: bundle.members,
        payments: bundle.payments,
        allocations: bundle.allocations,
        year: selectedYear,
        month: selectedMonth,
        settings: bundle.settings,
      }),
    [bundle.members, bundle.payments, bundle.allocations, selectedYear, selectedMonth, bundle.settings]
  );

  const metrics = useMemo(
    () =>
      computeMonthlyDashboardMetrics({
        members: bundle.members,
        payments: bundle.payments,
        allocations: bundle.allocations,
        expenses: bundle.expenses,
        eventContributions: bundle.eventContributions,
        year: selectedYear,
        month: selectedMonth,
        settings: bundle.settings,
      }),
    [bundle, selectedYear, selectedMonth]
  );

  const annualSeries = useMemo(
    () =>
      buildAnnualFinanceSeries({
        members: bundle.members,
        payments: bundle.payments,
        allocations: bundle.allocations,
        expenses: bundle.expenses,
        eventContributions: bundle.eventContributions,
        year: selectedYear,
        settings: bundle.settings,
      }),
    [bundle, selectedYear]
  );

  const arrearsList = useMemo(
    () =>
      buildArrearsList({
        members: bundle.members,
        payments: bundle.payments,
        allocations: bundle.allocations,
        year: selectedYear,
        settings: bundle.settings,
      }),
    [bundle.members, bundle.payments, bundle.allocations, selectedYear, bundle.settings]
  );

  const eventSummaries = useMemo(
    () =>
      buildEventFinanceSummaries({
        events: bundle.events,
        contributions: bundle.eventContributions,
        expenses: bundle.expenses,
      }),
    [bundle.events, bundle.eventContributions, bundle.expenses]
  );

  const currentClosing = useMemo(
    () =>
      bundle.closings.find(
        (c) => c.period_year === selectedYear && c.period_month === selectedMonth
      ) ?? null,
    [bundle.closings, selectedYear, selectedMonth]
  );

  const filteredDuesRows = useMemo(() => {
    const q = duesSearch.trim().toLowerCase();
    return monthlyRows.filter((row) => {
      if (duesStatusFilter !== 'all' && row.status !== duesStatusFilter) return false;
      if (duesDateFilter && row.lastPaymentDate !== duesDateFilter) return false;
      if (q) {
        const num = row.memberNumber ? String(row.memberNumber) : '';
        const match =
          row.memberName.toLowerCase().includes(q) ||
          row.memberEmail.toLowerCase().includes(q) ||
          num.includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [monthlyRows, duesSearch, duesStatusFilter, duesDateFilter]);

  const duesTotalPages = Math.max(1, Math.ceil(filteredDuesRows.length / PAGE_SIZE));
  const pagedDuesRows = filteredDuesRows.slice((duesPage - 1) * PAGE_SIZE, duesPage * PAGE_SIZE);

  const filteredExpenses = useMemo(() => {
    return bundle.expenses.filter((exp) => {
      if (expenseCategoryFilter !== 'all' && exp.category !== expenseCategoryFilter) return false;
      return true;
    });
  }, [bundle.expenses, expenseCategoryFilter]);

  const expenseTotalPages = Math.max(1, Math.ceil(filteredExpenses.length / PAGE_SIZE));
  const pagedExpenses = filteredExpenses.slice((expensePage - 1) * PAGE_SIZE, expensePage * PAGE_SIZE);

  const activePeriodCanBeClosed = isPeriodPastDeadline(
    selectedYear,
    selectedMonth,
    getGabonTodayIso(),
    bundle.settings.payment_deadline_day
  );

  // Liste unifiée des opérations à rapprocher / vérifier (cotisations + contributions exceptionnelles)
  const reconciliationItems = useMemo(() => {
    const duesItems = bundle.payments
      .filter((p) => p.status === 'recorded')
      .map((p) => ({
        id: p.id,
        kind: 'dues' as const,
        reference: p.receipt_number,
        partyName: memberNameMap.get(p.member_id) ?? 'Membre',
        date: p.payment_date,
        amountFcfa: p.total_amount_fcfa,
        method: p.payment_method,
        recipientNumber:
          p.recipient_number ?? getRecipientNumberForMethod(p.payment_method, bundle.settings),
        transactionRef: p.transaction_reference,
        proofPath: p.proof_path ?? null,
        observation: p.observation,
        reconciliationStatus: (p.reconciliation_status ?? 'pending_verification') as ReconciliationStatus,
        reconciliationNote: p.reconciliation_note ?? null,
        verifiedAt: p.verified_at ?? null,
      }));

    const contribItems = bundle.eventContributions
      .filter((c) => c.status === 'recorded')
      .map((c) => ({
        id: c.id,
        kind: 'event' as const,
        reference: c.reference_number,
        partyName: c.contributor_name,
        date: c.contribution_date,
        amountFcfa: c.amount_fcfa,
        method: c.payment_method,
        recipientNumber:
          c.recipient_number ?? getRecipientNumberForMethod(c.payment_method, bundle.settings),
        transactionRef: c.transaction_reference,
        proofPath: c.proof_path ?? null,
        observation: c.observation,
        reconciliationStatus: (c.reconciliation_status ?? 'pending_verification') as ReconciliationStatus,
        reconciliationNote: c.reconciliation_note ?? null,
        verifiedAt: c.verified_at ?? null,
      }));

    return [...duesItems, ...contribItems]
      .filter((item) => {
        if (reconStatusFilter !== 'all' && item.reconciliationStatus !== reconStatusFilter) return false;
        if (reconChannelFilter !== 'all' && item.method !== reconChannelFilter) return false;
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [bundle.payments, bundle.eventContributions, bundle.settings, memberNameMap, reconStatusFilter, reconChannelFilter]);

  const airtelNum = bundle.settings.airtel_money_number || OFFICIAL_AIRTEL_MONEY_NUMBER;
  const moovNum = bundle.settings.moov_money_number || OFFICIAL_MOOV_MONEY_NUMBER;

  // Construction des rapports exportables (PDF & Excel)
  const buildReportTable = useCallback(
    (type: FinanceReportType): FinanceExportTable => {
      const periodLabel =
        type === 'annual_summary' || type === 'arrears_report'
          ? `Année ${selectedYear}`
          : formatPeriodLabel(selectedYear, selectedMonth);
      const generatedAtLabel = formatGabonDateTime(new Date().toISOString());

      switch (type) {
        case 'monthly_statement':
          return {
            title: 'Compte rendu mensuel de trésorerie',
            periodLabel,
            generatedAtLabel,
            headers: ['N°', 'Membre', 'Attendu (FCFA)', 'Vérifié (FCFA)', 'À vérifier (FCFA)', 'Reste (FCFA)', 'Statut'],
            rows: monthlyRows.map((r, i) => [
              r.memberNumber ?? i + 1,
              r.memberName,
              r.expectedFcfa,
              r.paidFcfa,
              r.pendingVerificationFcfa,
              r.remainingFcfa,
              DUES_STATUS_META[r.status].label,
            ]),
            totals: [
              { label: `Total Airtel Money (${airtelNum})`, value: formatFcfa(metrics.monthAirtelMoneyFcfa) },
              { label: `Total Moov Money (${moovNum})`, value: formatFcfa(metrics.monthMoovMoneyFcfa) },
              { label: 'Total encaissé (vérifié)', value: formatFcfa(metrics.collectedDuesFcfa) },
              { label: 'Total attendu', value: formatFcfa(metrics.expectedDuesFcfa) },
              { label: 'Reste à percevoir', value: formatFcfa(metrics.remainingDuesFcfa) },
              {
                label: 'Effectif',
                value: `${metrics.paidCount} payés · ${metrics.lateMembersCount} en retard · ${metrics.partialCount} partiels · ${metrics.unpaidCount} non payés`,
              },
            ],
          };
        case 'monthly_dues':
          return {
            title: 'Rapport mensuel des cotisations',
            periodLabel,
            generatedAtLabel,
            headers: ['N°', 'Membre', 'Attendu (FCFA)', 'Versé (FCFA)', 'Reste (FCFA)', 'Dernier versement', 'Statut'],
            rows: monthlyRows.map((r, i) => [
              r.memberNumber ?? i + 1,
              r.memberName,
              r.expectedFcfa,
              r.paidFcfa,
              r.remainingFcfa,
              r.lastPaymentDate ?? '—',
              DUES_STATUS_META[r.status].label,
            ]),
            totals: [
              { label: 'Total attendu', value: formatFcfa(metrics.expectedDuesFcfa) },
              { label: 'Total encaissé', value: formatFcfa(metrics.collectedDuesFcfa) },
              { label: 'Total restant à percevoir', value: formatFcfa(metrics.remainingDuesFcfa) },
            ],
          };
        case 'annual_summary':
          return {
            title: 'Rapport annuel de trésorerie',
            periodLabel,
            generatedAtLabel,
            headers: ['Mois', 'Attendu (FCFA)', 'Cotisations (FCFA)', 'Contrib. évén. (FCFA)', 'Dépenses (FCFA)', 'En retard', 'Solde cumulé (FCFA)'],
            rows: annualSeries.map((pt) => [
              `${MONTH_LABELS_FR[pt.month - 1]} ${selectedYear}`,
              pt.expectedFcfa,
              pt.collectedDuesFcfa,
              pt.eventContributionsFcfa,
              pt.expensesFcfa,
              pt.lateCount,
              pt.cumulativeBalanceFcfa,
            ]),
            totals: [
              { label: 'Cotisations encaissées (année)', value: formatFcfa(annualSeries.reduce((s, p) => s + p.collectedDuesFcfa, 0)) },
              { label: 'Dépenses (année)', value: formatFcfa(annualSeries.reduce((s, p) => s + p.expensesFcfa, 0)) },
              { label: 'Solde actuel global', value: formatFcfa(metrics.treasuryBalanceFcfa) },
            ],
          };
        case 'up_to_date_members': {
          const rows = monthlyRows.filter((r) => r.status === 'paid_on_time' || r.status === 'paid_late');
          return {
            title: 'État des membres à jour',
            periodLabel,
            generatedAtLabel,
            headers: ['N°', 'Membre', 'Versé (FCFA)', 'Dernier versement', 'Statut'],
            rows: rows.map((r, i) => [
              r.memberNumber ?? i + 1,
              r.memberName,
              r.paidFcfa,
              r.lastPaymentDate ?? '—',
              DUES_STATUS_META[r.status].label,
            ]),
            totals: [
              { label: 'Membres à jour', value: `${rows.length} / ${monthlyRows.length}` },
              { label: 'Montant encaissé', value: formatFcfa(rows.reduce((s, r) => s + r.paidFcfa, 0)) },
            ],
          };
        }
        case 'arrears_report':
          return {
            title: 'État des retards et impayés',
            periodLabel,
            generatedAtLabel,
            headers: ['Membre', 'Mois en retard', 'Attendu (FCFA)', 'Déjà payé (FCFA)', 'Reste dû (FCFA)', 'Plus ancien', 'Ancienneté (j)'],
            rows: arrearsList.map((a) => [
              a.memberName,
              a.overdueMonthCount,
              a.totalExpectedFcfa,
              a.totalPaidFcfa,
              a.totalRemainingFcfa,
              a.oldestPeriodLabel,
              a.oldestAgeDays,
            ]),
            totals: [
              { label: 'Nombre de membres en retard', value: String(arrearsList.length) },
              { label: 'Total restant dû', value: formatFcfa(arrearsList.reduce((s, a) => s + a.totalRemainingFcfa, 0)) },
            ],
          };
        case 'income_report': {
          const pPrefix = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;
          const duesRows = bundle.payments
            .filter((p) => isVerifiedFinanceRecord(p) && p.payment_date.startsWith(pPrefix))
            .map((p) => [
              p.receipt_number,
              'Cotisation mensuelle',
              memberNameMap.get(p.member_id) ?? 'Membre',
              p.payment_date,
              PAYMENT_METHOD_LABELS[p.payment_method],
              p.total_amount_fcfa,
            ]);
          const evRows = bundle.eventContributions
            .filter((c) => isVerifiedFinanceRecord(c) && c.contribution_date.startsWith(pPrefix))
            .map((c) => [
              c.reference_number,
              'Contribution exceptionnelle',
              c.contributor_name,
              c.contribution_date,
              PAYMENT_METHOD_LABELS[c.payment_method],
              c.amount_fcfa,
            ]);
          const allRows = [...duesRows, ...evRows];
          return {
            title: 'Rapport des recettes vérifiées',
            periodLabel,
            generatedAtLabel,
            headers: ['Référence', 'Type', 'Membre / Contributeur', 'Date', 'Canal', 'Montant (FCFA)'],
            rows: allRows,
            totals: [
              { label: `Airtel Money (${airtelNum})`, value: formatFcfa(metrics.monthAirtelMoneyFcfa) },
              { label: `Moov Money (${moovNum})`, value: formatFcfa(metrics.monthMoovMoneyFcfa) },
              { label: 'Total recettes vérifiées du mois', value: formatFcfa(allRows.reduce((s, r) => s + Number(r[5]), 0)) },
            ],
          };
        }
        case 'expenses_report': {
          const pPrefix = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;
          const expRows = bundle.expenses.filter(
            (e) => e.status === 'recorded' && e.expense_date.startsWith(pPrefix)
          );
          return {
            title: 'Rapport des dépenses',
            periodLabel,
            generatedAtLabel,
            headers: ['Référence', 'Intitulé', 'Catégorie', 'Bénéficiaire', 'Date', 'Montant (FCFA)'],
            rows: expRows.map((e) => [
              e.reference_number,
              e.title,
              EXPENSE_CATEGORY_LABELS[e.category],
              e.beneficiary ?? '—',
              e.expense_date,
              e.amount_fcfa,
            ]),
            totals: [
              { label: 'Total dépenses du mois', value: formatFcfa(expRows.reduce((s, e) => s + e.amount_fcfa, 0)) },
            ],
          };
        }
        case 'events_balance':
          return {
            title: 'Bilan financier par événement',
            periodLabel: `Situation au ${getGabonTodayIso()}`,
            generatedAtLabel,
            headers: ['Événement', 'Date', 'Budget (FCFA)', 'Contributions (FCFA)', 'Dépenses (FCFA)', 'Solde (FCFA)'],
            rows: eventSummaries.map((s) => [
              s.event.title,
              s.event.event_date,
              s.event.budget_fcfa,
              s.contributionsFcfa,
              s.expensesFcfa,
              s.balanceFcfa,
            ]),
            totals: [
              { label: 'Total contributions événements', value: formatFcfa(eventSummaries.reduce((s, e) => s + e.contributionsFcfa, 0)) },
              { label: 'Total dépenses événements', value: formatFcfa(eventSummaries.reduce((s, e) => s + e.expensesFcfa, 0)) },
            ],
          };
        case 'treasury_statement':
          return {
            title: 'État général de la trésorerie',
            periodLabel: `Situation cumulée vérifiée au ${getGabonTodayIso()}`,
            generatedAtLabel,
            headers: ['Rubrique financière', 'Montant (FCFA)'],
            rows: [
              [`Total encaissé via Airtel Money (${airtelNum})`, metrics.totalAirtelMoneyAllTimeFcfa],
              [`Total encaissé via Moov Money (${moovNum})`, metrics.totalMoovMoneyAllTimeFcfa],
              ['Total cotisations mensuelles ordinaires (vérifiées)', metrics.totalDuesCollectedAllTimeFcfa],
              ['Total contributions exceptionnelles (vérifiées, séparées)', metrics.totalEventContributionsAllTimeFcfa],
              ['Total général des recettes vérifiées', metrics.totalDuesCollectedAllTimeFcfa + metrics.totalEventContributionsAllTimeFcfa],
              ['Total des dépenses enregistrées (cumulé)', metrics.totalExpensesAllTimeFcfa],
              ['Solde comptable disponible', metrics.treasuryBalanceFcfa],
            ],
            totals: [
              { label: 'Solde comptable disponible', value: formatFcfa(metrics.treasuryBalanceFcfa) },
            ],
          };
      }
    },
    [selectedYear, selectedMonth, monthlyRows, metrics, annualSeries, arrearsList, bundle, memberNameMap, eventSummaries, airtelNum, moovNum]
  );

  const previewTable = useMemo(() => buildReportTable(selectedReport), [buildReportTable, selectedReport]);

  // Handlers écriture (strictement administrator)
  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    setFeedback(null);
    setBusyKey('expense');
    try {
      if (expEditTarget) {
        await correctFinanceExpense({
          expenseId: expEditTarget.id,
          title: expTitle,
          category: expCategory,
          expenseDate: expDate,
          beneficiary: expBeneficiary,
          description: expDescription,
          reason: expReason,
        });
        setFeedback({ type: 'ok', text: 'Dépense corrigée et journalisée.' });
      } else {
        const parsed = Number.parseInt(expAmount.replace(/\s+/g, ''), 10);
        if (!Number.isFinite(parsed) || parsed <= 0) {
          throw new Error('Montant entier positif requis en FCFA.');
        }
        let receiptPath: string | null = null;
        if (expFile) {
          receiptPath = await uploadFinanceReceipt(expFile);
        }
        const res = await recordFinanceExpense({
          idempotencyKey: expIdempRef.current,
          title: expTitle,
          category: expCategory,
          amountFcfa: parsed,
          expenseDate: expDate,
          beneficiary: expBeneficiary,
          description: expDescription,
          receiptPath,
          financeEventId: expEventId || null,
        });
        setFeedback({
          type: 'ok',
          text: res.duplicate
            ? `Cette dépense existait déjà (${res.referenceNumber}).`
            : `Dépense ${res.referenceNumber} enregistrée.`,
        });
      }
      setExpenseModalOpen(false);
      setExpEditTarget(null);
      setExpFile(null);
      setExpReason('');
      expIdempRef.current = generateIdempotencyKey('dep');
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erreur lors de l’enregistrement.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite || !user) return;
    setBusyKey('event');
    try {
      await saveFinanceEvent({
        id: editingEvent?.id,
        actorId: user.id,
        templeEventId: evTempleLink || null,
        title: evTitle,
        description: evDesc,
        eventDate: evDate,
        budgetFcfa: Number.parseInt(evBudget || '0', 10) || 0,
        status: evStatus,
      });
      setEventModalOpen(false);
      setEditingEvent(null);
      setFeedback({ type: 'ok', text: 'Événement financier enregistré.' });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erreur.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRecordContribution = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite || !contribEvent) return;
    setBusyKey('contrib');
    try {
      const parsed = Number.parseInt(cAmount.replace(/\s+/g, ''), 10);
      if (!Number.isFinite(parsed) || parsed <= 0) throw new Error('Montant entier positif requis.');
      let proofPath: string | null = null;
      if (cProofFile) {
        proofPath = await uploadFinanceReceipt(cProofFile);
      }
      const res = await recordEventContribution({
        idempotencyKey: cIdempRef.current,
        financeEventId: contribEvent.id,
        memberId: cMemberId || null,
        contributorName: cName || memberNameMap.get(cMemberId) || 'Contributeur',
        amountFcfa: parsed,
        contributionDate: cDate,
        paymentMethod: cMethod,
        recipientNumber: getRecipientNumberForMethod(cMethod, bundle.settings),
        transactionReference: cRef,
        proofPath,
        observation: cObs,
        markVerified: cMarkVerified,
      });
      setContribEvent(null);
      setCAmount('');
      setCName('');
      setCRef('');
      setCObs('');
      setCProofFile(null);
      setCMarkVerified(false);
      cIdempRef.current = generateIdempotencyKey('evt');
      setFeedback({
        type: 'ok',
        text: cMarkVerified
          ? `Contribution ${res.referenceNumber} enregistrée et vérifiée.`
          : `Contribution ${res.referenceNumber} enregistrée en attente de vérification.`,
      });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erreur.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleCloseMonth = async () => {
    if (!canWrite) return;
    setBusyKey('close_month');
    setFeedback(null);
    try {
      await closeFinanceMonth({
        year: selectedYear,
        month: selectedMonth,
        notes: closingNotes,
        snapshotJson: {
          captured_at: new Date().toISOString(),
          period: formatPeriodLabel(selectedYear, selectedMonth),
          metrics: {
            totalMembers: metrics.totalMembers,
            paidCount: metrics.paidCount,
            partialCount: metrics.partialCount,
            unpaidCount: metrics.unpaidCount,
            expectedDuesFcfa: metrics.expectedDuesFcfa,
            collectedDuesFcfa: metrics.collectedDuesFcfa,
            remainingDuesFcfa: metrics.remainingDuesFcfa,
          },
        },
      });
      setClosingNotes('');
      setFeedback({ type: 'ok', text: `Clôture mensuelle de ${formatPeriodLabel(selectedYear, selectedMonth)} établie.` });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Clôture impossible.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleCorrectPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite || !editPaymentTarget) return;
    setBusyKey('edit_payment');
    try {
      await correctDuesPayment({
        paymentId: editPaymentTarget.id,
        paymentDate: epDate,
        paymentMethod: epMethod,
        transactionReference: epRef,
        observation: epObs,
        reason: epReason,
      });
      setEditPaymentTarget(null);
      setEpReason('');
      setFeedback({ type: 'ok', text: 'Versement corrigé et tracé dans le journal.' });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Correction impossible.' });
    } finally {
      setBusyKey(null);
    }
  };

  const openReceipt = async (path: string) => {
    const url = await createFinanceReceiptSignedUrl(path);
    if (!url) {
      setFeedback({ type: 'err', text: 'Impossible de générer le lien du justificatif.' });
      return;
    }
    const a = document.createElement('a');
    a.href = url;
    a.download = path.split('/').pop() || 'justificatif';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const tabItems: { id: FinanceTab; label: string; icon: React.ReactNode; count?: number }[] = [
    { id: 'dashboard', label: 'Tableau de bord', icon: <BarChart3 className="w-4 h-4" /> },
    { id: 'reconciliation', label: 'Rapprochement', icon: <ShieldCheck className="w-4 h-4" />, count: metrics.pendingVerificationCount || undefined },
    { id: 'dues', label: 'Cotisations mensuelles', icon: <Wallet className="w-4 h-4" /> },
    { id: 'arrears', label: 'Retards et impayés', icon: <AlertTriangle className="w-4 h-4" />, count: arrearsList.length || undefined },
    { id: 'closings', label: 'Clôture mensuelle', icon: <Lock className="w-4 h-4" /> },
    { id: 'expenses', label: 'Dépenses', icon: <Receipt className="w-4 h-4" /> },
    { id: 'events', label: 'Événements', icon: <CalendarDays className="w-4 h-4" /> },
    { id: 'reports', label: 'Rapports financiers', icon: <FileSpreadsheet className="w-4 h-4" /> },
    { id: 'audit', label: 'Traçabilité', icon: <History className="w-4 h-4" /> },
  ];

  return (
    <div className="space-y-6">
      {/* En-tête & contrôles de période */}
      <div className="bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <p className="text-xs text-[var(--ws-text-subtle)]">
            MUNE NDAHU MAHANG · C.I.T.R.A.B.
            {!canWrite && ' · Consultation en lecture seule'}
          </p>
          <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-[var(--ws-text)] mt-0.5">
            Gestion financière &amp; Cotisations
          </h1>
          <p className="text-xs text-[var(--ws-text-muted)] mt-1">
            Cotisation mensuelle : <strong className="tabular-nums">{formatFcfa(bundle.settings.monthly_dues_fcfa)}</strong> · Période normale du {bundle.settings.payment_window_start_day} au {bundle.settings.payment_deadline_day} de chaque mois.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Mois sélectionné"
            value={selectedMonth}
            onChange={(e) => {
              setSelectedMonth(Number(e.target.value));
              setDuesPage(1);
            }}
            className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2 text-xs text-[var(--ws-text)]"
          >
            {MONTH_LABELS_FR.map((label, idx) => (
              <option key={label} value={idx + 1}>{label}</option>
            ))}
          </select>

          <select
            aria-label="Année sélectionnée"
            value={selectedYear}
            onChange={(e) => {
              setSelectedYear(Number(e.target.value));
              setDuesPage(1);
            }}
            className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2 text-xs text-[var(--ws-text)] tabular-nums"
          >
            {[currentYm.year - 2, currentYm.year - 1, currentYm.year, currentYm.year + 1].map((y) => (
              <option key={y} value={y}>{y}</option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg border border-[var(--ws-border)] text-[var(--ws-text-muted)] hover:bg-[var(--ws-surface-muted)] cursor-pointer whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualiser
          </button>

          {canWrite && (
            <button
              type="button"
              onClick={() =>
                setPaymentModalState({
                  open: true,
                  periods: [{ year: selectedYear, month: selectedMonth }],
                })
              }
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#1B4332] text-[#F8F6F0] hover:bg-[#143326] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Enregistrer un versement
            </button>
          )}
        </div>
      </div>

      {/* Informations officielles de versement (Airtel Money / Moov Money) */}
      <OfficialPaymentChannelsCard settings={bundle.settings} />

      {/* Bannière migration SQL en attente */}
      {bundle.migrationPending && (
        <div className="p-4 rounded-xl bg-[#FEF3C7] dark:bg-[#3A2A08] border border-[#D97706]/40 text-xs text-[#9A6700] dark:text-[#F2CC60] flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">Migration SQL en attente de validation</p>
            <p>
              Le fichier <span className="font-mono">supabase/migrations/202701030001_financial_management_and_treasury.sql</span> est prêt pour revue et exécution manuelle sur Supabase. Aucune donnée fictive n’est affichée.
            </p>
          </div>
        </div>
      )}

      {/* Alerte retour utilisateur */}
      {feedback && (
        <div
          role={feedback.type === 'err' ? 'alert' : 'status'}
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl text-xs border ${
            feedback.type === 'ok'
              ? 'bg-[#E6F4EC] dark:bg-[#132C20] border-[#1B4332]/25 text-[#1B4332] dark:text-[#6EE7B7]'
              : 'bg-[#FCE8E6] dark:bg-[#3A1614] border-[#DC2626]/30 text-[#8B261D] dark:text-[#FCA5A5]'
          }`}
        >
          <span className="flex items-center gap-2">
            {feedback.type === 'ok' ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            {feedback.text}
          </span>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Navigation par rubriques */}
      <div className="flex items-center gap-1 p-1 rounded-xl bg-[var(--ws-surface-muted)] overflow-x-auto">
        {tabItems.map((item) => {
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                active
                  ? 'bg-[var(--ws-surface)] text-[#1B4332] dark:text-[#E2C374] shadow-xs'
                  : 'text-[var(--ws-text-muted)] hover:text-[var(--ws-text)]'
              }`}
            >
              {item.icon}
              <span>{item.label}</span>
              {typeof item.count === 'number' && item.count > 0 && (
                <span className="ml-0.5 text-[11px] font-semibold text-[#8B261D] dark:text-[#FCA5A5] tabular-nums">
                  ({item.count})
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* 1. TABLEAU DE BORD */}
      {tab === 'dashboard' && (
        <div className="space-y-6">
          {metrics.pendingVerificationCount > 0 && (
            <div className="p-4 rounded-xl bg-[#FEF3C7] dark:bg-[#3A2A08] border border-[#D97706]/35 flex flex-wrap items-center justify-between gap-3 text-xs text-[#9A6700] dark:text-[#F2CC60]">
              <div className="flex items-start gap-2.5">
                <Clock className="w-4 h-4 shrink-0 mt-0.5" />
                <p>
                  <strong>{metrics.pendingVerificationCount} opération(s)</strong> ({formatFcfa(metrics.pendingVerificationFcfa)}) en attente de vérification. Elles ne sont <strong>pas incluses</strong> dans les totaux ni dans le solde tant qu’elles n’ont pas été rapprochées.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setReconStatusFilter('pending_verification');
                  setTab('reconciliation');
                }}
                className="px-3 py-1.5 rounded-lg bg-[#9A6700] text-white font-medium hover:bg-[#7A5200] cursor-pointer whitespace-nowrap"
              >
                Vérifier maintenant
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 tabular-nums">
            <div className="p-5 rounded-xl bg-[#1B4332] text-[#F8F6F0] border border-[#A68438]/40">
              <p className="text-xs text-[#F8F6F0]/75">Solde comptable disponible (vérifié)</p>
              <p className="font-serif text-3xl font-semibold mt-1">{formatFcfa(metrics.treasuryBalanceFcfa)}</p>
              <p className="text-[11px] text-[#E2C374] mt-2">
                Cotisations : {formatFcfa(metrics.totalDuesCollectedAllTimeFcfa)} · Contributions : {formatFcfa(metrics.totalEventContributionsAllTimeFcfa)}
              </p>
            </div>

            <div className="p-5 rounded-xl bg-[var(--ws-surface)] border border-[#DC2626]/25">
              <p className="text-xs text-[#991B1B] dark:text-[#FCA5A5] font-medium">
                Airtel Money ({airtelNum})
              </p>
              <p className="font-serif text-3xl font-semibold text-[var(--ws-text)] mt-1">
                {formatFcfa(metrics.monthAirtelMoneyFcfa)}
              </p>
              <p className="text-[11px] text-[var(--ws-text-subtle)] mt-2">
                {formatPeriodLabel(selectedYear, selectedMonth)} · Cumul vérifié : {formatFcfa(metrics.totalAirtelMoneyAllTimeFcfa)}
              </p>
            </div>

            <div className="p-5 rounded-xl bg-[var(--ws-surface)] border border-[#1D4ED8]/25">
              <p className="text-xs text-[#1E40AF] dark:text-[#93C5FD] font-medium">
                Moov Money ({moovNum})
              </p>
              <p className="font-serif text-3xl font-semibold text-[var(--ws-text)] mt-1">
                {formatFcfa(metrics.monthMoovMoneyFcfa)}
              </p>
              <p className="text-[11px] text-[var(--ws-text-subtle)] mt-2">
                {formatPeriodLabel(selectedYear, selectedMonth)} · Cumul vérifié : {formatFcfa(metrics.totalMoovMoneyAllTimeFcfa)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs tabular-nums">
            <div className="p-4 rounded-xl bg-[var(--ws-surface)] border border-[var(--ws-border)]">
              <p className="text-[11px] text-[var(--ws-text-subtle)]">Cotisations mensuelles ({formatPeriodLabel(selectedYear, selectedMonth)})</p>
              <p className="font-serif text-2xl font-semibold text-[#1B4332] dark:text-[#6EE7B7] mt-1">
                {formatFcfa(metrics.collectedDuesFcfa)}
              </p>
              <p className="text-[10px] text-[var(--ws-text-muted)] mt-1">
                Attendu : {formatFcfa(metrics.expectedDuesFcfa)} · Reste : {formatFcfa(metrics.remainingDuesFcfa)}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-[var(--ws-surface)] border border-[var(--ws-border)]">
              <p className="text-[11px] text-[var(--ws-text-subtle)]">Contributions exceptionnelles (séparées)</p>
              <p className="font-serif text-2xl font-semibold text-[#A68438] mt-1">
                {formatFcfa(metrics.monthEventContributionsFcfa)}
              </p>
              <p className="text-[10px] text-[var(--ws-text-muted)] mt-1">
                Cumul vérifié : {formatFcfa(metrics.totalEventContributionsAllTimeFcfa)}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-[var(--ws-surface)] border border-[var(--ws-border)]">
              <p className="text-[11px] text-[var(--ws-text-subtle)]">Dépenses enregistrées</p>
              <p className="font-serif text-2xl font-semibold text-[#8B261D] dark:text-[#FCA5A5] mt-1">
                {formatFcfa(metrics.monthExpensesFcfa)}
              </p>
              <p className="text-[10px] text-[var(--ws-text-muted)] mt-1">
                Cumul : {formatFcfa(metrics.totalExpensesAllTimeFcfa)}
              </p>
            </div>
            <div className="p-4 rounded-xl bg-[var(--ws-surface)] border border-[var(--ws-border)]">
              <p className="text-[11px] text-[var(--ws-text-subtle)]">Situation des membres ({formatPeriodLabel(selectedYear, selectedMonth)})</p>
              <p className="font-serif text-2xl font-semibold text-[var(--ws-text)] mt-1">
                {metrics.paidCount} / {metrics.totalMembers}
              </p>
              <p className="text-[10px] text-[var(--ws-text-muted)] mt-1">
                {metrics.lateMembersCount} en retard · {metrics.partialCount} partiels · {metrics.unpaidCount} non payés
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <MonthlyDuesBarChart year={selectedYear} series={annualSeries} />
            <IncomeExpenseAreaChart year={selectedYear} series={annualSeries} />
            <LateCountBarChart year={selectedYear} series={annualSeries} />
            <TreasuryBalanceLineChart year={selectedYear} series={annualSeries} />
          </div>
        </div>
      )}

      {/* 1b. RAPPROCHEMENT & VALIDATION MANUELLE */}
      {tab === 'reconciliation' && (
        <div className="space-y-4">
          <div className="bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Filtrer par statut de vérification"
                value={reconStatusFilter}
                onChange={(e) => setReconStatusFilter(e.target.value as 'all' | ReconciliationStatus)}
                className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2 text-xs"
              >
                <option value="pending_verification">En attente de vérification</option>
                <option value="verified">Vérifiés &amp; rapprochés</option>
                <option value="rejected">Rejetés / non reçus</option>
                <option value="all">Tous les statuts</option>
              </select>

              <select
                aria-label="Filtrer par canal"
                value={reconChannelFilter}
                onChange={(e) => setReconChannelFilter(e.target.value as 'all' | DuesPaymentMethod)}
                className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2 text-xs"
              >
                <option value="all">Tous les canaux</option>
                <option value="airtel_money">Airtel Money ({airtelNum})</option>
                <option value="moov_money">Moov Money ({moovNum})</option>
                <option value="cash">Espèces</option>
                <option value="other">Autre mode</option>
              </select>
            </div>

            <p className="text-[11px] text-[var(--ws-text-muted)]">
              Comparez chaque ligne avec le relevé réel Airtel Money / Moov Money avant de valider.
            </p>
          </div>

          <div className="bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs tabular-nums">
                <thead className="bg-[var(--ws-surface-muted)] text-[var(--ws-text-muted)]">
                  <tr>
                    <th className="text-left px-4 py-3 font-semibold">Réf. / Type</th>
                    <th className="text-left px-4 py-3 font-semibold">Membre / Contributeur</th>
                    <th className="text-left px-4 py-3 font-semibold">Date réelle</th>
                    <th className="text-right px-4 py-3 font-semibold">Montant</th>
                    <th className="text-left px-4 py-3 font-semibold">Canal / Réf. transaction</th>
                    <th className="text-left px-4 py-3 font-semibold">Preuve</th>
                    <th className="text-left px-4 py-3 font-semibold">Statut</th>
                    {canWrite && <th className="text-right px-4 py-3 font-semibold">Rapprochement</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ws-border)]">
                  {reconciliationItems.map((item) => {
                    const recMeta = RECONCILIATION_STATUS_META[item.reconciliationStatus];
                    return (
                      <tr key={`${item.kind}-${item.id}`} className="hover:bg-[var(--ws-surface-muted)]/40">
                        <td className="px-4 py-3">
                          <span className="font-mono text-[11px] block">{item.reference}</span>
                          <span className="text-[10px] text-[var(--ws-text-subtle)]">
                            {item.kind === 'dues' ? 'Cotisation mensuelle' : 'Contribution exceptionnelle'}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-medium">{item.partyName}</td>
                        <td className="px-4 py-3 whitespace-nowrap">{item.date}</td>
                        <td className="px-4 py-3 text-right font-semibold">{formatFcfa(item.amountFcfa)}</td>
                        <td className="px-4 py-3">
                          <span className="block font-medium">
                            {PAYMENT_METHOD_SHORT_LABELS[item.method]}
                            {item.recipientNumber ? ` (${item.recipientNumber})` : ''}
                          </span>
                          {item.transactionRef && (
                            <span className="text-[10px] font-mono text-[var(--ws-text-subtle)]">
                              Réf : {item.transactionRef}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {item.proofPath ? (
                            <button
                              type="button"
                              onClick={() => void openReceipt(item.proofPath!)}
                              className="inline-flex items-center gap-1 text-[#1B4332] dark:text-[#6EE7B7] hover:underline cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                              Voir
                            </button>
                          ) : (
                            <span className="text-[var(--ws-text-subtle)]">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span className={`font-medium ${recMeta.textClass}`}>{recMeta.label}</span>
                          {item.reconciliationNote && (
                            <span className="block text-[10px] text-[var(--ws-text-subtle)] mt-0.5 max-w-[200px]">
                              {item.reconciliationNote}
                            </span>
                          )}
                        </td>
                        {canWrite && (
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            {item.reconciliationStatus !== 'verified' && (
                              <button
                                type="button"
                                disabled={busyKey === `verify-${item.id}`}
                                onClick={async () => {
                                  setBusyKey(`verify-${item.id}`);
                                  setFeedback(null);
                                  try {
                                    if (item.kind === 'dues') {
                                      await verifyDuesPayment(item.id, 'verified', 'Confirmé après contrôle du relevé');
                                    } else {
                                      await verifyEventContribution(item.id, 'verified', 'Confirmé après contrôle du relevé');
                                    }
                                    setFeedback({ type: 'ok', text: `Opération ${item.reference} validée et intégrée aux totaux.` });
                                    await loadAll();
                                  } catch (err) {
                                    setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Validation impossible.' });
                                  } finally {
                                    setBusyKey(null);
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#1B4332] text-[#F8F6F0] hover:bg-[#143326] disabled:opacity-50 cursor-pointer mr-1.5"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                Valider
                              </button>
                            )}
                            {item.reconciliationStatus !== 'rejected' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setReasonInput('');
                                  setReasonModal({
                                    title: `Rejeter ${item.reference}`,
                                    description: 'L’opération sera exclue des encaissements et du solde. Indiquez le motif (ex. transfert introuvable sur le relevé).',
                                    confirmLabel: 'Confirmer le rejet',
                                    onConfirm: async (reason) => {
                                      if (item.kind === 'dues') {
                                        await verifyDuesPayment(item.id, 'rejected', reason);
                                      } else {
                                        await verifyEventContribution(item.id, 'rejected', reason);
                                      }
                                      setFeedback({ type: 'ok', text: `Opération ${item.reference} marquée comme rejetée / non reçue.` });
                                      await loadAll();
                                    },
                                  });
                                }}
                                className="px-2.5 py-1.5 rounded-lg border border-[#DC2626]/30 text-[#8B261D] dark:text-[#FCA5A5] hover:bg-[#FCE8E6] cursor-pointer"
                              >
                                Rejeter
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                  {reconciliationItems.length === 0 && (
                    <tr>
                      <td colSpan={canWrite ? 8 : 7} className="px-4 py-10 text-center text-[var(--ws-text-subtle)]">
                        Aucune opération correspondant aux filtres de rapprochement.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 2. COTISATIONS MENSUELLES */}
      {tab === 'dues' && (
        <div className="space-y-4">
          <div className="bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-xl p-4 flex flex-wrap items-center gap-3 text-xs">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-[var(--ws-text-subtle)] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={duesSearch}
                onChange={(e) => { setDuesSearch(e.target.value); setDuesPage(1); }}
                placeholder="Rechercher par nom, e-mail ou numéro…"
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] text-xs"
              />
            </div>

            <select
              aria-label="Filtrer par statut"
              value={duesStatusFilter}
              onChange={(e) => { setDuesStatusFilter(e.target.value as 'all' | MonthlyDuesStatus); setDuesPage(1); }}
              className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2 text-xs"
            >
              <option value="all">Tous les statuts</option>
              {(Object.keys(DUES_STATUS_META) as MonthlyDuesStatus[]).map((s) => (
                <option key={s} value={s}>{DUES_STATUS_META[s].label}</option>
              ))}
            </select>

            <input
              type="date"
              aria-label="Filtrer par date de paiement"
              value={duesDateFilter}
              onChange={(e) => { setDuesDateFilter(e.target.value); setDuesPage(1); }}
              className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2 text-xs tabular-nums"
            />
            {duesDateFilter && (
              <button
                type="button"
                onClick={() => setDuesDateFilter('')}
                className="text-[#8B261D] dark:text-[#FCA5A5] hover:underline cursor-pointer"
              >
                Effacer date
              </button>
            )}
          </div>

          <div className="bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[var(--ws-surface-muted)] text-[var(--ws-text-muted)]">
                  <tr>
                    <th className="text-left px-4 py-3 font-semibold">N°</th>
                    <th className="text-left px-4 py-3 font-semibold">Membre</th>
                    <th className="text-left px-4 py-3 font-semibold">Mois</th>
                    <th className="text-right px-4 py-3 font-semibold">Attendu</th>
                    <th className="text-right px-4 py-3 font-semibold">Versé</th>
                    <th className="text-right px-4 py-3 font-semibold">Reste</th>
                    <th className="text-left px-4 py-3 font-semibold">Dernier versement</th>
                    <th className="text-left px-4 py-3 font-semibold">Statut</th>
                    <th className="text-right px-4 py-3 font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ws-border)] tabular-nums">
                  {pagedDuesRows.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-4 py-10 text-center text-[var(--ws-text-subtle)]">
                        Aucun membre ne correspond aux critères sélectionnés.
                      </td>
                    </tr>
                  ) : (
                    pagedDuesRows.map((row, idx) => {
                      const meta = DUES_STATUS_META[row.status];
                      const memberRef = bundle.members.find((m) => m.id === row.memberId) ?? null;
                      return (
                        <tr key={row.memberId} className="hover:bg-[var(--ws-surface-muted)]/40">
                          <td className="px-4 py-3 text-[var(--ws-text-subtle)]">
                            {row.memberNumber ? String(row.memberNumber).padStart(3, '0') : (duesPage - 1) * PAGE_SIZE + idx + 1}
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-medium text-[var(--ws-text)]">{row.memberName}</p>
                            {row.memberEmail && (
                              <p className="text-[11px] text-[var(--ws-text-subtle)]">{row.memberEmail}</p>
                            )}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">{formatPeriodLabel(row.year, row.month)}</td>
                          <td className="px-4 py-3 text-right">{formatFcfa(row.expectedFcfa)}</td>
                          <td className="px-4 py-3 text-right font-medium text-[#1B4332] dark:text-[#6EE7B7]">
                            {formatFcfa(row.paidFcfa)}
                            {row.pendingVerificationFcfa > 0 && (
                              <span className="block text-[10px] font-normal text-[#9A6700] dark:text-[#F2CC60]">
                                + {formatFcfa(row.pendingVerificationFcfa)} à vérifier
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-medium text-[#8B261D] dark:text-[#FCA5A5]">
                            {row.remainingFcfa > 0 ? formatFcfa(row.remainingFcfa) : '—'}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">{row.lastPaymentDate ?? '—'}</td>
                          <td className={`px-4 py-3 font-medium whitespace-nowrap ${meta.textClass}`}>
                            {meta.label}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex items-center justify-end gap-1.5">
                              {memberRef && (
                                <button
                                  type="button"
                                  onClick={() => setSheetMember(memberRef)}
                                  title="Consulter et imprimer la fiche financière"
                                  className="px-2.5 py-1.5 rounded-lg border border-[var(--ws-border)] hover:bg-[var(--ws-surface-muted)] cursor-pointer whitespace-nowrap"
                                >
                                  <Eye className="w-3.5 h-3.5 inline mr-1" />
                                  Fiche
                                </button>
                              )}
                              {canWrite && row.remainingFcfa > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPaymentModalState({
                                      open: true,
                                      memberId: row.memberId,
                                      periods: [{ year: row.year, month: row.month }],
                                    })
                                  }
                                  className="px-2.5 py-1.5 rounded-lg bg-[#1B4332] text-[#F8F6F0] hover:bg-[#143326] cursor-pointer whitespace-nowrap"
                                >
                                  Encaisser
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {duesTotalPages > 1 && (
              <div className="flex items-center justify-between px-4 py-3 border-t border-[var(--ws-border)] text-xs">
                <span className="text-[var(--ws-text-subtle)] tabular-nums">
                  Page {duesPage} / {duesTotalPages} · {filteredDuesRows.length} membre(s)
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={duesPage <= 1}
                    onClick={() => setDuesPage((p) => p - 1)}
                    className="px-3 py-1 rounded-lg border border-[var(--ws-border)] disabled:opacity-40 cursor-pointer"
                  >
                    Précédent
                  </button>
                  <button
                    type="button"
                    disabled={duesPage >= duesTotalPages}
                    onClick={() => setDuesPage((p) => p + 1)}
                    className="px-3 py-1 rounded-lg border border-[var(--ws-border)] disabled:opacity-40 cursor-pointer"
                  >
                    Suivant
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Historique des versements récents avec correction / annulation tracée */}
          <div className="bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--ws-border)] flex items-center justify-between">
              <h3 className="font-serif text-lg font-semibold text-[var(--ws-text)]">
                Historique des versements ({bundle.payments.length})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[var(--ws-surface-muted)] text-[var(--ws-text-muted)]">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">Reçu</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Membre</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Date réelle</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Montant</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Mode / Réf.</th>
                    <th className="text-left px-4 py-2.5 font-semibold">État</th>
                    {canWrite && <th className="text-right px-4 py-2.5 font-semibold">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ws-border)] tabular-nums">
                  {bundle.payments.slice(0, 20).map((p) => (
                    <tr key={p.id} className={p.status === 'voided' ? 'opacity-55' : ''}>
                      <td className="px-4 py-2.5 font-mono text-[11px]">{p.receipt_number}</td>
                      <td className="px-4 py-2.5">{memberNameMap.get(p.member_id) ?? 'Membre'}</td>
                      <td className="px-4 py-2.5">{p.payment_date}</td>
                      <td className="px-4 py-2.5 text-right font-semibold">{formatFcfa(p.total_amount_fcfa)}</td>
                      <td className="px-4 py-2.5">
                        {PAYMENT_METHOD_LABELS[p.payment_method]}
                        {p.transaction_reference ? ` · ${p.transaction_reference}` : ''}
                        {p.proof_path && (
                          <button
                            type="button"
                            onClick={() => void openReceipt(p.proof_path!)}
                            className="ml-2 inline-flex items-center gap-0.5 text-[10px] text-[#1B4332] dark:text-[#6EE7B7] hover:underline cursor-pointer"
                          >
                            <Download className="w-3 h-3" />
                            Preuve
                          </button>
                        )}
                      </td>
                      <td className="px-4 py-2.5">
                        {p.status === 'voided' ? (
                          `Annulé (${p.void_reason ?? ''})`
                        ) : (
                          <span className={`font-medium ${RECONCILIATION_STATUS_META[p.reconciliation_status ?? 'pending_verification'].textClass}`}>
                            {RECONCILIATION_STATUS_META[p.reconciliation_status ?? 'pending_verification'].label}
                            {p.recorded_after_closing ? ' · Après clôture' : ''}
                          </span>
                        )}
                      </td>
                      {canWrite && (
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          {p.status === 'recorded' && (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditPaymentTarget(p);
                                  setEpDate(p.payment_date);
                                  setEpMethod(p.payment_method);
                                  setEpRef(p.transaction_reference ?? '');
                                  setEpObs(p.observation ?? '');
                                  setEpReason('');
                                }}
                                title="Corriger avec justification"
                                className="p-1.5 rounded-lg border border-[var(--ws-border)] hover:bg-[var(--ws-surface-muted)] cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setReasonInput('');
                                  setReasonModal({
                                    title: `Annuler le versement ${p.receipt_number}`,
                                    description: 'L’annulation comptable conserve l’historique complet et actualise automatiquement le solde.',
                                    confirmLabel: 'Confirmer l’annulation',
                                    onConfirm: async (reason) => {
                                      await voidDuesPayment(p.id, reason);
                                      setFeedback({ type: 'ok', text: `Versement ${p.receipt_number} annulé avec traçabilité.` });
                                      await loadAll();
                                    },
                                  });
                                }}
                                title="Annuler comptablement"
                                className="p-1.5 rounded-lg border border-[#DC2626]/30 text-[#8B261D] dark:text-[#FCA5A5] hover:bg-[#FCE8E6] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                  {bundle.payments.length === 0 && (
                    <tr>
                      <td colSpan={canWrite ? 7 : 6} className="px-4 py-8 text-center text-[var(--ws-text-subtle)]">
                        Aucun versement enregistré pour le moment.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 3. RETARDS ET IMPAYÉS */}
      {tab === 'arrears' && (
        <div className="bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[var(--ws-border)] flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-serif text-xl font-semibold text-[var(--ws-text)]">
                Retards et impayés — {selectedYear}
              </h2>
              <p className="text-xs text-[var(--ws-text-subtle)]">
                Membres disposant d’au moins une cotisation non soldée après le {bundle.settings.payment_deadline_day} du mois. Les régularisations restent autorisées à tout moment.
              </p>
            </div>
            <span className="text-xs font-semibold text-[#8B261D] dark:text-[#FCA5A5] tabular-nums">
              Total restant : {formatFcfa(arrearsList.reduce((s, a) => s + a.totalRemainingFcfa, 0))}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-[var(--ws-surface-muted)] text-[var(--ws-text-muted)]">
                <tr>
                  <th className="text-left px-4 py-3 font-semibold">Membre</th>
                  <th className="text-center px-4 py-3 font-semibold">Mois en retard</th>
                  <th className="text-right px-4 py-3 font-semibold">Total attendu</th>
                  <th className="text-right px-4 py-3 font-semibold">Déjà payé</th>
                  <th className="text-right px-4 py-3 font-semibold">Reste dû</th>
                  <th className="text-left px-4 py-3 font-semibold">Ancienneté</th>
                  <th className="text-center px-4 py-3 font-semibold">Régularisations</th>
                  <th className="text-right px-4 py-3 font-semibold">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--ws-border)] tabular-nums">
                {arrearsList.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-[#1B4332] dark:text-[#6EE7B7]">
                      Aucun retard détecté sur l’exercice {selectedYear}.
                    </td>
                  </tr>
                ) : (
                  arrearsList.map((row) => (
                    <tr key={row.memberId} className="hover:bg-[var(--ws-surface-muted)]/40">
                      <td className="px-4 py-3 font-medium text-[var(--ws-text)]">{row.memberName}</td>
                      <td className="px-4 py-3 text-center font-semibold text-[#8B261D] dark:text-[#FCA5A5]">
                        {row.overdueMonthCount}
                      </td>
                      <td className="px-4 py-3 text-right">{formatFcfa(row.totalExpectedFcfa)}</td>
                      <td className="px-4 py-3 text-right">{formatFcfa(row.totalPaidFcfa)}</td>
                      <td className="px-4 py-3 text-right font-semibold text-[#8B261D] dark:text-[#FCA5A5]">
                        {formatFcfa(row.totalRemainingFcfa)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {row.oldestPeriodLabel} · {row.oldestAgeDays} j
                      </td>
                      <td className="px-4 py-3 text-center">{row.regularizationCount}</td>
                      <td className="px-4 py-3 text-right">
                        {canWrite && (
                          <button
                            type="button"
                            onClick={() =>
                              setPaymentModalState({
                                open: true,
                                memberId: row.memberId,
                                periods: row.overdueMonths.map((o) => ({ year: o.year, month: o.month })),
                              })
                            }
                            className="px-3 py-1.5 rounded-lg bg-[#1B4332] text-[#F8F6F0] hover:bg-[#143326] cursor-pointer whitespace-nowrap"
                          >
                            Régulariser ({row.overdueMonthCount})
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. CLÔTURE MENSUELLE */}
      {tab === 'closings' && (
        <div className="space-y-5">
          <div className="bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-xl p-5 sm:p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <h2 className="font-serif text-xl font-semibold text-[var(--ws-text)]">
                  Bilan &amp; clôture de {formatPeriodLabel(selectedYear, selectedMonth)}
                </h2>
                <p className="text-xs text-[var(--ws-text-subtle)] mt-1">
                  La clôture conserve la photographie exacte de la période sans jamais empêcher l’enregistrement de paiements tardifs ultérieurs.
                </p>
              </div>
              {currentClosing && (
                <span className={`text-xs font-semibold ${currentClosing.status === 'closed' ? 'text-[#1B4332] dark:text-[#6EE7B7]' : 'text-[#A68438]'}`}>
                  {currentClosing.status === 'closed' ? 'Période clôturée' : 'Clôture rouverte'}
                </span>
              )}
            </div>

            {(() => {
              const comp = currentClosing
                ? computeClosingComparison({ closing: currentClosing, liveRows: monthlyRows })
                : null;
              return (
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs tabular-nums">
                  <div className="p-4 rounded-xl bg-[var(--ws-surface-muted)]/60 border border-[var(--ws-border)] space-y-2">
                    <h3 className="font-semibold text-[var(--ws-text)]">
                      {currentClosing ? 'Photographie initiale conservée' : 'Bilan prévisionnel en direct'}
                    </h3>
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <p>Payés : <strong>{currentClosing ? currentClosing.initial_paid_count : metrics.paidCount}</strong></p>
                      <p>Non payés : <strong>{currentClosing ? currentClosing.initial_unpaid_count : metrics.unpaidCount}</strong></p>
                      <p>Partiels : <strong>{currentClosing ? currentClosing.initial_partial_count : metrics.partialCount}</strong></p>
                      <p>Attendu : <strong>{formatFcfa(currentClosing ? currentClosing.initial_expected_fcfa : metrics.expectedDuesFcfa)}</strong></p>
                      <p>Encaissé : <strong className="text-[#1B4332] dark:text-[#6EE7B7]">{formatFcfa(currentClosing ? currentClosing.initial_collected_fcfa : metrics.collectedDuesFcfa)}</strong></p>
                      <p>Restant : <strong className="text-[#8B261D] dark:text-[#FCA5A5]">{formatFcfa(currentClosing ? currentClosing.initial_remaining_fcfa : metrics.remainingDuesFcfa)}</strong></p>
                    </div>
                    {currentClosing && (
                      <p className="text-[11px] text-[var(--ws-text-subtle)] pt-1">
                        Clôturée le {formatGabonDateTime(currentClosing.closed_at)}
                      </p>
                    )}
                  </div>

                  {currentClosing && comp && (
                    <div className="p-4 rounded-xl bg-[#E6F4EC]/50 dark:bg-[#132C20]/60 border border-[#1B4332]/25 space-y-2">
                      <h3 className="font-semibold text-[#1B4332] dark:text-[#6EE7B7]">
                        Régularisations enregistrées après clôture
                      </h3>
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <p>Encaissé depuis : <strong>{formatFcfa(comp.postClosingCollectedFcfa)}</strong></p>
                        <p>Membres régularisés : <strong>{comp.postClosingRegularizationsCount}</strong></p>
                        <p>Total encaissé actuel : <strong>{formatFcfa(comp.liveCollectedFcfa)}</strong></p>
                        <p>Restant actuel : <strong>{formatFcfa(comp.liveRemainingFcfa)}</strong></p>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            {canWrite && (
              <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[var(--ws-border)]">
                {!currentClosing || currentClosing.status === 'reopened' ? (
                  <>
                    <input
                      type="text"
                      value={closingNotes}
                      onChange={(e) => setClosingNotes(e.target.value)}
                      placeholder="Observation de clôture (facultatif)…"
                      className="flex-1 min-w-[200px] rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2 text-xs"
                    />
                    <button
                      type="button"
                      disabled={!activePeriodCanBeClosed || busyKey === 'close_month'}
                      onClick={() => void handleCloseMonth()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#1B4332] text-[#F8F6F0] hover:bg-[#143326] disabled:opacity-45 cursor-pointer"
                    >
                      <Lock className="w-3.5 h-3.5" />
                      {activePeriodCanBeClosed ? 'Établir la clôture mensuelle' : `Disponible après le ${bundle.settings.payment_deadline_day}`}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setReasonInput('');
                      setReasonModal({
                        title: `Rouvrir la clôture de ${formatPeriodLabel(selectedYear, selectedMonth)}`,
                        description: 'La réouverture est strictement réservée à l’administrateur et inscrite de façon immuable dans le journal de traçabilité.',
                        confirmLabel: 'Rouvrir la période',
                        onConfirm: async (reason) => {
                          await reopenFinanceMonth(currentClosing.id, reason);
                          setFeedback({ type: 'ok', text: 'Clôture rouverte et journalisée.' });
                          await loadAll();
                        },
                      });
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg border border-[#A68438] text-[#7A5E1D] dark:text-[#E2C374] hover:bg-[#F8F1DC] cursor-pointer"
                  >
                    <Unlock className="w-3.5 h-3.5" />
                    Rouvrir la clôture (motif obligatoire)
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Historique des clôtures */}
          <div className="bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--ws-border)]">
              <h3 className="font-serif text-lg font-semibold">Historique des clôtures ({bundle.closings.length})</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs tabular-nums">
                <thead className="bg-[var(--ws-surface-muted)] text-[var(--ws-text-muted)]">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">Période</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Date clôture</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Attendu initial</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Encaissé initial</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Restant initial</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Statut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ws-border)]">
                  {bundle.closings.map((c) => (
                    <tr key={c.id}>
                      <td className="px-4 py-2.5 font-medium">{formatPeriodLabel(c.period_year, c.period_month)}</td>
                      <td className="px-4 py-2.5">{formatGabonDateTime(c.closed_at)}</td>
                      <td className="px-4 py-2.5 text-right">{formatFcfa(c.initial_expected_fcfa)}</td>
                      <td className="px-4 py-2.5 text-right text-[#1B4332] dark:text-[#6EE7B7]">{formatFcfa(c.initial_collected_fcfa)}</td>
                      <td className="px-4 py-2.5 text-right">{formatFcfa(c.initial_remaining_fcfa)}</td>
                      <td className="px-4 py-2.5">{c.status === 'closed' ? 'Clôturée' : `Rouverte (${c.reopen_reason ?? ''})`}</td>
                    </tr>
                  ))}
                  {bundle.closings.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-[var(--ws-text-subtle)]">
                        Aucune clôture mensuelle enregistrée.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 5. DÉPENSES */}
      {tab === 'expenses' && (
        <div className="space-y-4">
          <div className="bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <select
              aria-label="Filtrer par catégorie de dépense"
              value={expenseCategoryFilter}
              onChange={(e) => { setExpenseCategoryFilter(e.target.value as 'all' | ExpenseCategory); setExpensePage(1); }}
              className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2 text-xs"
            >
              <option value="all">Toutes les catégories</option>
              {(Object.keys(EXPENSE_CATEGORY_LABELS) as ExpenseCategory[]).map((cat) => (
                <option key={cat} value={cat}>{EXPENSE_CATEGORY_LABELS[cat]}</option>
              ))}
            </select>

            {canWrite && (
              <button
                type="button"
                onClick={() => {
                  setExpEditTarget(null);
                  setExpTitle('');
                  setExpCategory('temple_ceremony');
                  setExpAmount('');
                  setExpDate(getGabonTodayIso());
                  setExpBeneficiary('');
                  setExpDescription('');
                  setExpEventId('');
                  setExpFile(null);
                  setExpReason('');
                  expIdempRef.current = generateIdempotencyKey('dep');
                  setExpenseModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#1B4332] text-[#F8F6F0] hover:bg-[#143326] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Enregistrer une dépense
              </button>
            )}
          </div>

          <div className="bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs tabular-nums">
                <thead className="bg-[var(--ws-surface-muted)] text-[var(--ws-text-muted)]">
                  <tr>
                    <th className="text-left px-4 py-3 font-semibold">Réf.</th>
                    <th className="text-left px-4 py-3 font-semibold">Intitulé</th>
                    <th className="text-left px-4 py-3 font-semibold">Catégorie</th>
                    <th className="text-left px-4 py-3 font-semibold">Bénéficiaire</th>
                    <th className="text-left px-4 py-3 font-semibold">Date</th>
                    <th className="text-right px-4 py-3 font-semibold">Montant</th>
                    <th className="text-left px-4 py-3 font-semibold">Justificatif</th>
                    {canWrite && <th className="text-right px-4 py-3 font-semibold">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ws-border)]">
                  {pagedExpenses.map((exp) => (
                    <tr key={exp.id} className={exp.status === 'voided' ? 'opacity-55 line-through' : 'hover:bg-[var(--ws-surface-muted)]/40'}>
                      <td className="px-4 py-3 font-mono text-[11px]">{exp.reference_number}</td>
                      <td className="px-4 py-3">
                        <p className="font-medium">{exp.title}</p>
                        {exp.status === 'voided' && (
                          <p className="text-[11px] text-[#8B261D] no-underline">Annulée : {exp.void_reason}</p>
                        )}
                      </td>
                      <td className="px-4 py-3">{EXPENSE_CATEGORY_LABELS[exp.category]}</td>
                      <td className="px-4 py-3">{exp.beneficiary ?? '—'}</td>
                      <td className="px-4 py-3 whitespace-nowrap">{exp.expense_date}</td>
                      <td className="px-4 py-3 text-right font-semibold">{formatFcfa(exp.amount_fcfa)}</td>
                      <td className="px-4 py-3">
                        {exp.receipt_path ? (
                          <button
                            type="button"
                            onClick={() => void openReceipt(exp.receipt_path!)}
                            className="inline-flex items-center gap-1 text-[#1B4332] dark:text-[#6EE7B7] hover:underline cursor-pointer"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Voir
                          </button>
                        ) : '—'}
                      </td>
                      {canWrite && (
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {exp.status === 'recorded' && (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setExpEditTarget(exp);
                                  setExpTitle(exp.title);
                                  setExpCategory(exp.category);
                                  setExpAmount(String(exp.amount_fcfa));
                                  setExpDate(exp.expense_date);
                                  setExpBeneficiary(exp.beneficiary ?? '');
                                  setExpDescription(exp.description);
                                  setExpReason('');
                                  setExpenseModalOpen(true);
                                }}
                                className="p-1.5 rounded-lg border border-[var(--ws-border)] hover:bg-[var(--ws-surface-muted)] cursor-pointer"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setReasonInput('');
                                  setReasonModal({
                                    title: `Annuler la dépense ${exp.reference_number}`,
                                    description: 'L’annulation est tracée et ne supprime jamais l’enregistrement d’origine.',
                                    confirmLabel: 'Annuler la dépense',
                                    onConfirm: async (reason) => {
                                      await voidFinanceExpense(exp.id, reason);
                                      setFeedback({ type: 'ok', text: `Dépense ${exp.reference_number} annulée.` });
                                      await loadAll();
                                    },
                                  });
                                }}
                                className="p-1.5 rounded-lg border border-[#DC2626]/30 text-[#8B261D] dark:text-[#FCA5A5] hover:bg-[#FCE8E6] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                  {pagedExpenses.length === 0 && (
                    <tr>
                      <td colSpan={canWrite ? 8 : 7} className="px-4 py-10 text-center text-[var(--ws-text-subtle)]">
                        Aucune dépense enregistrée.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {expenseTotalPages > 1 && (
              <div className="flex items-center justify-between px-4 py-3 border-t border-[var(--ws-border)] text-xs">
                <span className="tabular-nums text-[var(--ws-text-subtle)]">Page {expensePage} / {expenseTotalPages}</span>
                <div className="flex items-center gap-2">
                  <button type="button" disabled={expensePage <= 1} onClick={() => setExpensePage((p) => p - 1)} className="px-3 py-1 rounded-lg border border-[var(--ws-border)] disabled:opacity-40 cursor-pointer">Précédent</button>
                  <button type="button" disabled={expensePage >= expenseTotalPages} onClick={() => setExpensePage((p) => p + 1)} className="px-3 py-1 rounded-lg border border-[var(--ws-border)] disabled:opacity-40 cursor-pointer">Suivant</button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 6. ÉVÉNEMENTS & CÉRÉMONIES */}
      {tab === 'events' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-[var(--ws-text-muted)]">
              Les contributions exceptionnelles d’événements sont comptabilisées séparément des cotisations mensuelles ordinaires.
            </p>
            {canWrite && (
              <button
                type="button"
                onClick={() => {
                  setEditingEvent(null);
                  setEvTitle('');
                  setEvDesc('');
                  setEvDate(getGabonTodayIso());
                  setEvBudget('0');
                  setEvStatus('planned');
                  setEvTempleLink('');
                  setEventModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#1B4332] text-[#F8F6F0] hover:bg-[#143326] cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Nouvel événement financier
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {eventSummaries.map((sum) => (
              <div key={sum.event.id} className="bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-xl p-5 space-y-4 text-xs">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-[11px] text-[#A68438]">{FINANCE_EVENT_STATUS_LABELS[sum.event.status]} · {sum.event.event_date}</p>
                    <h3 className="font-serif text-xl font-semibold text-[var(--ws-text)] mt-0.5">{sum.event.title}</h3>
                    {sum.event.description && (
                      <p className="text-[var(--ws-text-muted)] mt-1">{sum.event.description}</p>
                    )}
                  </div>
                  {canWrite && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingEvent(sum.event);
                        setEvTitle(sum.event.title);
                        setEvDesc(sum.event.description);
                        setEvDate(sum.event.event_date);
                        setEvBudget(String(sum.event.budget_fcfa));
                        setEvStatus(sum.event.status);
                        setEvTempleLink(sum.event.temple_event_id ?? '');
                        setEventModalOpen(true);
                      }}
                      className="p-1.5 rounded-lg border border-[var(--ws-border)] hover:bg-[var(--ws-surface-muted)] cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-[var(--ws-border)] tabular-nums">
                  <div>
                    <p className="text-[var(--ws-text-subtle)]">Budget</p>
                    <p className="font-semibold mt-0.5">{formatFcfa(sum.event.budget_fcfa)}</p>
                  </div>
                  <div>
                    <p className="text-[var(--ws-text-subtle)]">Contributions ({sum.contributionsCount})</p>
                    <p className="font-semibold text-[#1B4332] dark:text-[#6EE7B7] mt-0.5">{formatFcfa(sum.contributionsFcfa)}</p>
                    {sum.pendingContributionsCount > 0 && (
                      <p className="text-[10px] text-[#9A6700] dark:text-[#F2CC60]">{sum.pendingContributionsCount} à vérifier</p>
                    )}
                  </div>
                  <div>
                    <p className="text-[var(--ws-text-subtle)]">Dépenses ({sum.expensesCount})</p>
                    <p className="font-semibold text-[#8B261D] dark:text-[#FCA5A5] mt-0.5">{formatFcfa(sum.expensesFcfa)}</p>
                  </div>
                  <div>
                    <p className="text-[var(--ws-text-subtle)]">Solde disponible</p>
                    <p className="font-semibold text-[#A68438] mt-0.5">{formatFcfa(sum.balanceFcfa)}</p>
                  </div>
                </div>

                {canWrite && (
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setContribEvent(sum.event);
                        setCMemberId('');
                        setCName('');
                        setCAmount('');
                        setCDate(getGabonTodayIso());
                        setCMethod('airtel_money');
                        setCRef('');
                        setCObs('');
                        setCProofFile(null);
                        setCMarkVerified(false);
                        cIdempRef.current = generateIdempotencyKey('evt');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1B4332] text-[#F8F6F0] hover:bg-[#143326] cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Ajouter une contribution
                    </button>
                  </div>
                )}

                {bundle.eventContributions.filter((c) => c.finance_event_id === sum.event.id).length > 0 && (
                  <div className="pt-2 border-t border-[var(--ws-border)] space-y-1.5">
                    {bundle.eventContributions
                      .filter((c) => c.finance_event_id === sum.event.id)
                      .slice(0, 5)
                      .map((c) => (
                        <div key={c.id} className={`flex items-center justify-between gap-2 tabular-nums ${c.status === 'voided' ? 'opacity-50 line-through' : ''}`}>
                          <span>{c.contributor_name} · {c.contribution_date}</span>
                          <div className="flex items-center gap-2">
                            <strong>{formatFcfa(c.amount_fcfa)}</strong>
                            {canWrite && c.status === 'recorded' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setReasonInput('');
                                  setReasonModal({
                                    title: `Annuler la contribution ${c.reference_number}`,
                                    description: 'Annulation tracée sans suppression de l’historique.',
                                    confirmLabel: 'Annuler',
                                    onConfirm: async (reason) => {
                                      await voidEventContribution(c.id, reason);
                                      setFeedback({ type: 'ok', text: `Contribution ${c.reference_number} annulée.` });
                                      await loadAll();
                                    },
                                  });
                                }}
                                className="text-[#8B261D] dark:text-[#FCA5A5] hover:underline cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            ))}

            {eventSummaries.length === 0 && (
              <div className="lg:col-span-2 bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-xl p-10 text-center text-xs text-[var(--ws-text-subtle)]">
                Aucun événement financier configuré pour le moment.
              </div>
            )}
          </div>
        </div>
      )}

      {/* 7. RAPPORTS FINANCIERS */}
      {tab === 'reports' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {REPORT_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSelectedReport(opt.id)}
                className={`text-left p-4 rounded-xl border transition-colors cursor-pointer ${
                  selectedReport === opt.id
                    ? 'border-[#1B4332] bg-[#1B4332]/8 dark:border-[#E2C374] dark:bg-[#1B4332]/25'
                    : 'border-[var(--ws-border)] bg-[var(--ws-surface)] hover:border-[#A68438]'
                }`}
              >
                <p className="text-xs font-semibold text-[var(--ws-text)]">{opt.label}</p>
                <p className="text-[11px] text-[var(--ws-text-subtle)] mt-1">{opt.description}</p>
              </button>
            ))}
          </div>

          <div className="bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[var(--ws-border)] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-serif text-xl font-semibold text-[var(--ws-text)]">{previewTable.title}</h2>
                <p className="text-xs text-[var(--ws-text-subtle)]">
                  MUNE NDAHU MAHANG (C.I.T.R.A.B.) · Période : {previewTable.periodLabel} · Généré le {previewTable.generatedAtLabel}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => downloadFinancePdf(`citrag-${selectedReport}-${selectedYear}-${String(selectedMonth).padStart(2, '0')}`, previewTable)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#1B4332] text-[#F8F6F0] hover:bg-[#143326] cursor-pointer whitespace-nowrap"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Exporter en PDF
                </button>
                <button
                  type="button"
                  onClick={() => downloadFinanceExcel(`citrag-${selectedReport}-${selectedYear}-${String(selectedMonth).padStart(2, '0')}`, previewTable)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-[#1B4332] text-[#1B4332] dark:text-[#6EE7B7] dark:border-[#6EE7B7]/40 hover:bg-[#1B4332]/10 cursor-pointer whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Exporter en Excel
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs tabular-nums">
                <thead className="bg-[var(--ws-surface-muted)] text-[var(--ws-text-muted)]">
                  <tr>
                    {previewTable.headers.map((h) => (
                      <th key={h} className="text-left px-4 py-2.5 font-semibold whitespace-nowrap">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ws-border)]">
                  {previewTable.rows.map((r, i) => (
                    <tr key={i}>
                      {r.map((cell, ci) => (
                        <td key={ci} className="px-4 py-2.5 whitespace-nowrap">
                          {typeof cell === 'number' ? new Intl.NumberFormat('fr-FR').format(Math.round(cell)) : cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                  {previewTable.rows.length === 0 && (
                    <tr>
                      <td colSpan={previewTable.headers.length} className="px-4 py-8 text-center text-[var(--ws-text-subtle)]">
                        Aucune ligne disponible pour ce rapport.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            {previewTable.totals && previewTable.totals.length > 0 && (
              <div className="px-5 py-4 border-t border-[var(--ws-border)] bg-[var(--ws-surface-muted)]/40 flex flex-wrap gap-6 text-xs tabular-nums">
                {previewTable.totals.map((tot) => (
                  <div key={tot.label}>
                    <span className="text-[var(--ws-text-subtle)]">{tot.label} : </span>
                    <strong className="text-[#1B4332] dark:text-[#E2C374]">{tot.value}</strong>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 8. TRAÇABILITÉ */}
      {tab === 'audit' && (
        <div className="bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[var(--ws-border)]">
            <h2 className="font-serif text-xl font-semibold text-[var(--ws-text)]">
              Journal immuable de traçabilité financière ({bundle.auditLogs.length})
            </h2>
            <p className="text-xs text-[var(--ws-text-subtle)]">
              Aucune suppression silencieuse : chaque versement, correction, annulation, dépense ou réouverture de clôture est enregistré avec son auteur et son motif.
            </p>
          </div>
          <div className="divide-y divide-[var(--ws-border)] text-xs">
            {bundle.auditLogs.map((log) => (
              <div key={log.id} className="p-4 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[11px] font-semibold text-[#1B4332] dark:text-[#E2C374]">
                    {log.operation_type}
                  </span>
                  <span className="text-[11px] text-[var(--ws-text-subtle)] tabular-nums">
                    {formatGabonDateTime(log.created_at)}
                  </span>
                </div>
                <p className="text-[var(--ws-text-muted)]">
                  Par : <strong>{(log.actor_id && memberNameMap.get(log.actor_id)) || 'Administrateur'}</strong>
                  {' · '}Entité : <span className="font-mono">{log.entity_type}</span>
                  {log.reason ? ` · Motif : ${log.reason}` : ''}
                </p>
              </div>
            ))}
            {bundle.auditLogs.length === 0 && (
              <p className="p-8 text-center text-[var(--ws-text-subtle)]">
                Aucune opération financière journalisée pour le moment.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Modales */}
      {paymentModalState.open && canWrite && (
        <PaymentRecordModal
          members={bundle.members}
          payments={bundle.payments}
          allocations={bundle.allocations}
          events={bundle.events}
          settings={bundle.settings}
          defaultYear={selectedYear}
          initialMemberId={paymentModalState.memberId}
          initialPeriods={paymentModalState.periods}
          onClose={() => setPaymentModalState({ open: false })}
          onSuccess={async (msg) => {
            setFeedback({ type: 'ok', text: msg });
            await loadAll();
          }}
        />
      )}

      {sheetMember && (
        <MemberFinanceSheetModal
          member={sheetMember}
          payments={bundle.payments}
          allocations={bundle.allocations}
          year={selectedYear}
          settings={bundle.settings}
          onClose={() => setSheetMember(null)}
        />
      )}

      {expenseModalOpen && canWrite && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-lg bg-[#FFFFFF] dark:bg-[#1A1F25] border border-[#DFDAD0] dark:border-[#2E3640] rounded-xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#DFDAD0] dark:border-[#2E3640] bg-[#F8F6F0] dark:bg-[#15191E]">
              <h2 className="font-serif text-xl font-semibold">
                {expEditTarget ? `Corriger ${expEditTarget.reference_number}` : 'Enregistrer une dépense'}
              </h2>
              <button type="button" onClick={() => setExpenseModalOpen(false)} className="cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleSaveExpense} className="p-5 space-y-3.5 text-xs">
              <label className="block space-y-1">
                <span className="font-medium">Intitulé *</span>
                <input required value={expTitle} onChange={(e) => setExpTitle(e.target.value)} className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2" />
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-medium">Catégorie *</span>
                  <select value={expCategory} onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)} className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2">
                    {(Object.keys(EXPENSE_CATEGORY_LABELS) as ExpenseCategory[]).map((cat) => (
                      <option key={cat} value={cat}>{EXPENSE_CATEGORY_LABELS[cat]}</option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="font-medium">Date *</span>
                  <input type="date" required value={expDate} onChange={(e) => setExpDate(e.target.value)} className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2 tabular-nums" />
                </label>
              </div>
              {!expEditTarget && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block space-y-1">
                    <span className="font-medium">Montant (FCFA) *</span>
                    <input type="number" min={1} step={1} required value={expAmount} onChange={(e) => setExpAmount(e.target.value)} className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2 tabular-nums" />
                  </label>
                  <label className="block space-y-1">
                    <span className="font-medium">Événement associé (facultatif)</span>
                    <select value={expEventId} onChange={(e) => setExpEventId(e.target.value)} className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2">
                      <option value="">Dépense générale</option>
                      {bundle.events.map((ev) => (
                        <option key={ev.id} value={ev.id}>{ev.title}</option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
              <label className="block space-y-1">
                <span className="font-medium">Bénéficiaire / fournisseur (facultatif)</span>
                <input value={expBeneficiary} onChange={(e) => setExpBeneficiary(e.target.value)} className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2" />
              </label>
              <label className="block space-y-1">
                <span className="font-medium">Description</span>
                <textarea rows={2} value={expDescription} onChange={(e) => setExpDescription(e.target.value)} className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2" />
              </label>
              {!expEditTarget ? (
                <label className="block space-y-1">
                  <span className="font-medium">Pièce justificative (PDF / image, max 10 Mo)</span>
                  <input type="file" accept=".pdf,image/jpeg,image/png,image/webp" onChange={(e) => setExpFile(e.target.files?.[0] ?? null)} className="w-full text-xs" />
                </label>
              ) : (
                <label className="block space-y-1">
                  <span className="font-medium">Motif de la correction (min. 10 caractères) *</span>
                  <input required minLength={10} value={expReason} onChange={(e) => setExpReason(e.target.value)} className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2" />
                </label>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setExpenseModalOpen(false)} className="px-4 py-2 rounded-lg border border-[var(--ws-border)] cursor-pointer">Annuler</button>
                <button type="submit" disabled={busyKey === 'expense'} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1B4332] text-[#F8F6F0] cursor-pointer">
                  {busyKey === 'expense' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Enregistrer
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {eventModalOpen && canWrite && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#FFFFFF] dark:bg-[#1A1F25] border border-[#DFDAD0] dark:border-[#2E3640] rounded-xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#DFDAD0] dark:border-[#2E3640] bg-[#F8F6F0] dark:bg-[#15191E]">
              <h2 className="font-serif text-xl font-semibold">{editingEvent ? 'Modifier l’événement' : 'Nouvel événement financier'}</h2>
              <button type="button" onClick={() => setEventModalOpen(false)} className="cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleSaveEvent} className="p-5 space-y-3.5 text-xs">
              <label className="block space-y-1">
                <span className="font-medium">Nom de l’événement *</span>
                <input required value={evTitle} onChange={(e) => setEvTitle(e.target.value)} className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2" />
              </label>
              <label className="block space-y-1">
                <span className="font-medium">Lier à un événement du calendrier (facultatif)</span>
                <select value={evTempleLink} onChange={(e) => setEvTempleLink(e.target.value)} className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2">
                  <option value="">Aucun lien direct</option>
                  {bundle.templeEvents.map((te) => (
                    <option key={te.id} value={te.id}>{te.title} ({te.event_date.slice(0, 10)})</option>
                  ))}
                </select>
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-medium">Date *</span>
                  <input type="date" required value={evDate} onChange={(e) => setEvDate(e.target.value)} className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2 tabular-nums" />
                </label>
                <label className="block space-y-1">
                  <span className="font-medium">Budget prévisionnel (FCFA)</span>
                  <input type="number" min={0} step={1} value={evBudget} onChange={(e) => setEvBudget(e.target.value)} className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2 tabular-nums" />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="font-medium">Statut</span>
                <select value={evStatus} onChange={(e) => setEvStatus(e.target.value as FinanceEventStatus)} className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2">
                  {(Object.keys(FINANCE_EVENT_STATUS_LABELS) as FinanceEventStatus[]).map((s) => (
                    <option key={s} value={s}>{FINANCE_EVENT_STATUS_LABELS[s]}</option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="font-medium">Description</span>
                <textarea rows={2} value={evDesc} onChange={(e) => setEvDesc(e.target.value)} className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2" />
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEventModalOpen(false)} className="px-4 py-2 rounded-lg border border-[var(--ws-border)] cursor-pointer">Annuler</button>
                <button type="submit" disabled={busyKey === 'event'} className="px-4 py-2 rounded-lg bg-[#1B4332] text-[#F8F6F0] cursor-pointer">Enregistrer</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {contribEvent && canWrite && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#FFFFFF] dark:bg-[#1A1F25] border border-[#DFDAD0] dark:border-[#2E3640] rounded-xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#DFDAD0] dark:border-[#2E3640] bg-[#F8F6F0] dark:bg-[#15191E]">
              <h2 className="font-serif text-xl font-semibold">Contribution · {contribEvent.title}</h2>
              <button type="button" onClick={() => setContribEvent(null)} className="cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleRecordContribution} className="p-5 space-y-3.5 text-xs">
              <label className="block space-y-1">
                <span className="font-medium">Membre (facultatif)</span>
                <select value={cMemberId} onChange={(e) => { setCMemberId(e.target.value); const nm = memberNameMap.get(e.target.value); if (nm) setCName(nm); }} className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2">
                  <option value="">Contributeur externe ou libre</option>
                  {bundle.members.filter((m) => m.account_status !== 'archived').map((m) => (
                    <option key={m.id} value={m.id}>{getMemberDisplayName(m)}</option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="font-medium">Nom du contributeur *</span>
                <input required value={cName} onChange={(e) => setCName(e.target.value)} className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2" />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-medium">Montant (FCFA) *</span>
                  <input type="number" min={1} step={1} required value={cAmount} onChange={(e) => setCAmount(e.target.value)} className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2 tabular-nums" />
                </label>
                <label className="block space-y-1">
                  <span className="font-medium">Date *</span>
                  <input type="date" required value={cDate} onChange={(e) => setCDate(e.target.value)} className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2 tabular-nums" />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-medium">Mode</span>
                  <select value={cMethod} onChange={(e) => setCMethod(e.target.value as DuesPaymentMethod)} className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2">
                    {(Object.keys(PAYMENT_METHOD_LABELS) as DuesPaymentMethod[]).map((m) => (
                      <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="font-medium">Référence</span>
                  <input value={cRef} onChange={(e) => setCRef(e.target.value)} className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2" />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="font-medium">Capture / justificatif (PDF ou image, facultatif)</span>
                <input type="file" accept=".pdf,image/jpeg,image/png,image/webp" onChange={(e) => setCProofFile(e.target.files?.[0] ?? null)} className="w-full text-[11px]" />
              </label>
              <label className="block space-y-1">
                <span className="font-medium">Observation</span>
                <input value={cObs} onChange={(e) => setCObs(e.target.value)} className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2" />
              </label>
              <label className="flex items-start gap-2 p-2.5 rounded-lg border border-[#A68438]/40 bg-[#F8F1DC]/60 dark:bg-[#2F2612]/50 cursor-pointer">
                <input type="checkbox" checked={cMarkVerified} onChange={(e) => setCMarkVerified(e.target.checked)} className="mt-0.5" />
                <span className="text-[11px]">
                  J’ai vérifié la réception effective sur le relevé réel (sinon enregistrée en attente de vérification).
                </span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setContribEvent(null)} className="px-4 py-2 rounded-lg border border-[var(--ws-border)] cursor-pointer">Annuler</button>
                <button type="submit" disabled={busyKey === 'contrib'} className="px-4 py-2 rounded-lg bg-[#1B4332] text-[#F8F6F0] cursor-pointer">
                  {cMarkVerified ? 'Enregistrer & valider' : 'Enregistrer (à vérifier)'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editPaymentTarget && canWrite && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#FFFFFF] dark:bg-[#1A1F25] border border-[#DFDAD0] dark:border-[#2E3640] rounded-xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#DFDAD0] dark:border-[#2E3640] bg-[#F8F6F0] dark:bg-[#15191E]">
              <h2 className="font-serif text-lg font-semibold">Corriger {editPaymentTarget.receipt_number}</h2>
              <button type="button" onClick={() => setEditPaymentTarget(null)} className="cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleCorrectPayment} className="p-5 space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="font-medium">Date réelle</span>
                <input type="date" required value={epDate} onChange={(e) => setEpDate(e.target.value)} className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2 tabular-nums" />
              </label>
              <label className="block space-y-1">
                <span className="font-medium">Mode</span>
                <select value={epMethod} onChange={(e) => setEpMethod(e.target.value as DuesPaymentMethod)} className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2">
                  {(Object.keys(PAYMENT_METHOD_LABELS) as DuesPaymentMethod[]).map((m) => (
                    <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="font-medium">Référence</span>
                <input value={epRef} onChange={(e) => setEpRef(e.target.value)} className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2" />
              </label>
              <label className="block space-y-1">
                <span className="font-medium">Observation</span>
                <input value={epObs} onChange={(e) => setEpObs(e.target.value)} className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2" />
              </label>
              <label className="block space-y-1">
                <span className="font-medium">Motif de correction (min. 10 caractères) *</span>
                <textarea required minLength={10} rows={2} value={epReason} onChange={(e) => setEpReason(e.target.value)} className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2" />
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setEditPaymentTarget(null)} className="px-4 py-2 rounded-lg border border-[var(--ws-border)] cursor-pointer">Annuler</button>
                <button type="submit" disabled={busyKey === 'edit_payment'} className="px-4 py-2 rounded-lg bg-[#1B4332] text-[#F8F6F0] cursor-pointer">Enregistrer</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {reasonModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#FFFFFF] dark:bg-[#1A1F25] border border-[#DFDAD0] dark:border-[#2E3640] rounded-xl shadow-2xl p-5 space-y-4 text-xs">
            <h2 className="font-serif text-xl font-semibold text-[#8B261D] dark:text-[#FCA5A5]">{reasonModal.title}</h2>
            <p className="text-[var(--ws-text-muted)]">{reasonModal.description}</p>
            <textarea
              rows={3}
              value={reasonInput}
              onChange={(e) => setReasonInput(e.target.value)}
              placeholder="Saisissez le motif détaillé (au moins 10 caractères)…"
              className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2"
            />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setReasonModal(null)} className="px-4 py-2 rounded-lg border border-[var(--ws-border)] cursor-pointer">Fermer</button>
              <button
                type="button"
                disabled={reasonInput.trim().length < 10 || busyKey === 'reason'}
                onClick={async () => {
                  setBusyKey('reason');
                  try {
                    await reasonModal.onConfirm(reasonInput.trim());
                    setReasonModal(null);
                  } catch (err) {
                    setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Erreur.' });
                  } finally {
                    setBusyKey(null);
                  }
                }}
                className="px-4 py-2 rounded-lg bg-[#8B261D] text-[#F8F6F0] disabled:opacity-45 cursor-pointer"
              >
                {reasonModal.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
