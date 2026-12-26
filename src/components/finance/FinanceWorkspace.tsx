import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  BarChart3,
  CalendarDays,
  CheckCircle2,
  Clock,
  Edit3,
  Eye,
  FileSpreadsheet,
  FileText,
  History,
  Loader2,
  Lock,
  Phone,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  Trash2,
  Unlock,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  closeFinanceMonth,
  correctDuesPayment,
  correctFinanceExpense,
  createExternalContributor,
  ensureContributorReference,
  fetchFinanceWorkspaceBundle,
  recordEventContribution,
  recordFinanceExpense,
  reopenFinanceMonth,
  saveFinanceEvent,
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
  INSTITUTIONAL_STATUS_LABELS,
  INSTITUTIONAL_STATUS_LIST,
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
  type FinanceExternalContributor,
  type FinanceMemberRef,
  type FinancePayerType,
  type FinanceReportType,
  type FinanceWorkspaceBundle,
  type InstitutionalStatus,
  type MonthlyDuesStatus,
  type ReconciliationStatus,
} from '../../types/finance';
import {
  DEFAULT_FINANCE_SETTINGS,
  buildAnnualFinanceSeries,
  buildArrearsList,
  buildContributorReferenceMaps,
  buildEventFinanceSummaries,
  buildMonthlyDuesRows,
  computeClosingComparison,
  computeContributorNamePrefix,
  computeMonthlyDashboardMetrics,
  findSimilarExternalContributors,
  formatFcfa,
  formatPeriodLabel,
  generateIdempotencyKey,
  getCurrentGabonYearMonth,
  getExternalContributorDisplayName,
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
import { ExternalContributorSheetModal } from './ExternalContributorSheetModal';
import { MemberFinanceSheetModal } from './MemberFinanceSheetModal';
import { OfficialPaymentChannelsCard } from './OfficialPaymentChannelsCard';
import { PaymentRecordModal } from './PaymentRecordModal';

type FinanceTab =
  | 'dashboard'
  | 'reconciliation'
  | 'dues'
  | 'externals'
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
  contributorReferencesPending: false,
  settings: DEFAULT_FINANCE_SETTINGS,
  members: [],
  externalContributors: [],
  contributorReferences: [],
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
  const [duesCategoryFilter, setDuesCategoryFilter] = useState<'all' | FinancePayerType>('all');
  const [duesStatusFilter, setDuesStatusFilter] = useState<'all' | MonthlyDuesStatus>('all');
  const [duesDateFilter, setDuesDateFilter] = useState('');
  const [duesPage, setDuesPage] = useState(1);

  // Filtres contributeurs externes
  const [extSearch, setExtSearch] = useState('');
  const [extStatusFilter, setExtStatusFilter] = useState<'active' | 'all' | 'inactive'>('active');

  // Filtres dépenses
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState<'all' | ExpenseCategory>('all');
  const [expensePage, setExpensePage] = useState(1);

  // Filtres rapprochement
  const [reconSearch, setReconSearch] = useState('');
  const [reconStatusFilter, setReconStatusFilter] = useState<'all' | ReconciliationStatus>('pending_verification');
  const [reconChannelFilter, setReconChannelFilter] = useState<'all' | DuesPaymentMethod>('all');

  // Filtre rapports
  const [selectedReport, setSelectedReport] = useState<FinanceReportType>('monthly_statement');

  // Modales
  const [paymentModalState, setPaymentModalState] = useState<{
    open: boolean;
    payerType?: FinancePayerType;
    memberId?: string;
    externalContributorId?: string;
    periods?: { year: number; month: number }[];
  }>({ open: false });
  const [sheetMember, setSheetMember] = useState<FinanceMemberRef | null>(null);
  const [sheetExternal, setSheetExternal] = useState<FinanceExternalContributor | null>(null);

  // Modale création contributeur externe
  const [extModalOpen, setExtModalOpen] = useState(false);
  const [newExtLastName, setNewExtLastName] = useState('');
  const [newExtFirstName, setNewExtFirstName] = useState('');
  const [newExtPhone, setNewExtPhone] = useState('');
  const [newExtNotes, setNewExtNotes] = useState('');
  const [newExtStatus, setNewExtStatus] = useState<InstitutionalStatus>('MEMBRE');
  const [newExtConfirmDistinct, setNewExtConfirmDistinct] = useState(false);
  const [extModalError, setExtModalError] = useState<string | null>(null);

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
  const [cExternalId, setCExternalId] = useState('');
  const [cName, setCName] = useState('');
  const [cAmount, setCAmount] = useState('');
  const [cDate, setCDate] = useState(getGabonTodayIso());
  const [cMethod, setCMethod] = useState<DuesPaymentMethod>('airtel_money');
  const [cRef, setCRef] = useState('');
  const [cObs, setCObs] = useState('');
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

  const externalMap = useMemo(() => {
    const map = new Map<string, FinanceExternalContributor>();
    for (const ext of bundle.externalContributors) map.set(ext.id, ext);
    return map;
  }, [bundle.externalContributors]);

  const refMaps = useMemo(
    () => buildContributorReferenceMaps(bundle.contributorReferences),
    [bundle.contributorReferences]
  );

  const missingContributorRefs = useMemo(() => {
    if (bundle.migrationPending || bundle.contributorReferencesPending) return [];
    const items: Array<{ memberId?: string; externalContributorId?: string; createdAt: string }> = [];
    for (const m of bundle.members) {
      if (!refMaps.byMemberId.has(m.id)) {
        items.push({ memberId: m.id, createdAt: m.created_at });
      }
    }
    for (const ext of bundle.externalContributors) {
      if (!refMaps.byExternalId.has(ext.id)) {
        items.push({ externalContributorId: ext.id, createdAt: ext.created_at });
      }
    }
    items.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return items;
  }, [bundle.migrationPending, bundle.contributorReferencesPending, bundle.members, bundle.externalContributors, refMaps]);

  const getPaymentPayerInfo = useCallback(
    (p: Pick<FinanceDuesPayment, 'member_id' | 'external_contributor_id'>): {
      name: string;
      categoryLabel: string;
      isExternal: boolean;
      code?: string;
      contributorReference?: string;
      institutionalStatus?: InstitutionalStatus;
    } => {
      if (p.external_contributor_id) {
        const ext = externalMap.get(p.external_contributor_id);
        const ref = refMaps.byExternalId.get(p.external_contributor_id);
        return {
          name: ext ? getExternalContributorDisplayName(ext) : 'Contributeur externe',
          categoryLabel: 'Contributeur externe',
          isExternal: true,
          code: ext?.contributor_code,
          contributorReference: ref?.contributor_reference,
          institutionalStatus: ref?.institutional_status,
        };
      }
      const ref = p.member_id ? refMaps.byMemberId.get(p.member_id) : undefined;
      return {
        name: (p.member_id && memberNameMap.get(p.member_id)) || 'Membre',
        categoryLabel: 'Membre inscrit',
        isExternal: false,
        contributorReference: ref?.contributor_reference,
        institutionalStatus: ref?.institutional_status,
      };
    },
    [externalMap, memberNameMap, refMaps]
  );

  const modalSimilarExternals = useMemo(() => {
    if (!extModalOpen || (!newExtLastName.trim() && !newExtFirstName.trim())) return [];
    return findSimilarExternalContributors(
      newExtFirstName,
      newExtLastName,
      bundle.externalContributors
    );
  }, [extModalOpen, newExtFirstName, newExtLastName, bundle.externalContributors]);

  const monthlyRows = useMemo(
    () =>
      buildMonthlyDuesRows({
        members: bundle.members,
        externalContributors: bundle.externalContributors,
        contributorReferences: bundle.contributorReferences,
        payments: bundle.payments,
        allocations: bundle.allocations,
        year: selectedYear,
        month: selectedMonth,
        settings: bundle.settings,
      }),
    [
      bundle.members,
      bundle.externalContributors,
      bundle.contributorReferences,
      bundle.payments,
      bundle.allocations,
      selectedYear,
      selectedMonth,
      bundle.settings,
    ]
  );

  const metrics = useMemo(
    () =>
      computeMonthlyDashboardMetrics({
        members: bundle.members,
        externalContributors: bundle.externalContributors,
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
        externalContributors: bundle.externalContributors,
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
        externalContributors: bundle.externalContributors,
        contributorReferences: bundle.contributorReferences,
        payments: bundle.payments,
        allocations: bundle.allocations,
        year: selectedYear,
        settings: bundle.settings,
      }),
    [
      bundle.members,
      bundle.externalContributors,
      bundle.contributorReferences,
      bundle.payments,
      bundle.allocations,
      selectedYear,
      bundle.settings,
    ]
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
      if (duesCategoryFilter !== 'all' && row.payerType !== duesCategoryFilter) return false;
      if (duesStatusFilter !== 'all' && row.status !== duesStatusFilter) return false;
      if (duesDateFilter && row.lastPaymentDate !== duesDateFilter) return false;
      if (q) {
        const num = row.memberNumber ? String(row.memberNumber) : '';
        const statusText = row.institutionalStatus
          ? INSTITUTIONAL_STATUS_LABELS[row.institutionalStatus].toLowerCase()
          : '';
        const match =
          row.memberName.toLowerCase().includes(q) ||
          row.memberEmail.toLowerCase().includes(q) ||
          (row.contributorReference ?? '').toLowerCase().includes(q) ||
          (row.contributorCode ?? '').toLowerCase().includes(q) ||
          statusText.includes(q) ||
          (row.phone ?? '').toLowerCase().includes(q) ||
          num.includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [monthlyRows, duesCategoryFilter, duesSearch, duesStatusFilter, duesDateFilter]);

  const duesTotalPages = Math.max(1, Math.ceil(filteredDuesRows.length / PAGE_SIZE));
  const pagedDuesRows = filteredDuesRows.slice((duesPage - 1) * PAGE_SIZE, duesPage * PAGE_SIZE);

  // Statistiques par contributeur externe pour la rubrique dédiée
  const externalSummaries = useMemo(() => {
    const q = extSearch.trim().toLowerCase();
    const verifiedPaymentIds = new Set(
      bundle.payments.filter(isVerifiedFinanceRecord).map((p) => p.id)
    );
    const duesPerMonth = bundle.settings.monthly_dues_fcfa;
    const dueMonthsCount = Array.from({ length: 12 }, (_, i) => i + 1).filter((m) =>
      isPeriodPastDeadline(selectedYear, m, getGabonTodayIso(), bundle.settings.payment_deadline_day)
    ).length;

    return bundle.externalContributors
      .filter((ext) => {
        if (extStatusFilter === 'active' && ext.is_active === false) return false;
        if (extStatusFilter === 'inactive' && ext.is_active !== false) return false;
        if (q) {
          const full = getExternalContributorDisplayName(ext).toLowerCase();
          const ref = refMaps.byExternalId.get(ext.id);
          const statusText = ref
            ? INSTITUTIONAL_STATUS_LABELS[ref.institutional_status].toLowerCase()
            : '';
          return (
            full.includes(q) ||
            (ref?.contributor_reference ?? '').toLowerCase().includes(q) ||
            statusText.includes(q) ||
            ext.contributor_code.toLowerCase().includes(q) ||
            (ext.phone ?? '').toLowerCase().includes(q)
          );
        }
        return true;
      })
      .map((ext) => {
        const ref = refMaps.byExternalId.get(ext.id) ?? null;
        const yearPaidFcfa = bundle.allocations
          .filter(
            (a) =>
              a.status === 'recorded' &&
              a.external_contributor_id === ext.id &&
              a.period_year === selectedYear &&
              verifiedPaymentIds.has(a.payment_id)
          )
          .reduce((s, a) => s + Math.round(a.amount_fcfa), 0);
        const allTimePaidFcfa = bundle.payments
          .filter((p) => isVerifiedFinanceRecord(p) && p.external_contributor_id === ext.id)
          .reduce((s, p) => s + Math.round(p.total_amount_fcfa), 0);
        const expectedToDateFcfa = dueMonthsCount * duesPerMonth;
        const remainingToDateFcfa = Math.max(0, expectedToDateFcfa - yearPaidFcfa);
        const eventPaidFcfa = bundle.eventContributions
          .filter(
            (c) => isVerifiedFinanceRecord(c) && c.external_contributor_id === ext.id
          )
          .reduce((s, c) => s + Math.round(c.amount_fcfa), 0);
        return {
          ext,
          ref,
          yearPaidFcfa,
          allTimePaidFcfa,
          remainingToDateFcfa,
          eventPaidFcfa,
        };
      });
  }, [bundle, extSearch, extStatusFilter, selectedYear, refMaps]);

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
    const q = reconSearch.trim().toLowerCase();
    const duesItems = bundle.payments
      .filter((p) => p.status === 'recorded')
      .map((p) => {
        const payer = getPaymentPayerInfo(p);
        return {
          id: p.id,
          kind: 'dues' as const,
          reference: p.receipt_number,
          partyName: payer.name,
          partyCategory: payer.categoryLabel,
          contributorReference: payer.contributorReference ?? payer.code ?? null,
          institutionalStatus: payer.institutionalStatus ?? null,
          isExternal: payer.isExternal,
          date: p.payment_date,
          amountFcfa: p.total_amount_fcfa,
          method: p.payment_method,
          recipientNumber:
            p.recipient_number ?? getRecipientNumberForMethod(p.payment_method, bundle.settings),
          transactionRef: p.transaction_reference,
          observation: p.observation,
          reconciliationStatus: (p.reconciliation_status ?? 'pending_verification') as ReconciliationStatus,
          reconciliationNote: p.reconciliation_note ?? null,
          verifiedAt: p.verified_at ?? null,
        };
      });

    const contribItems = bundle.eventContributions
      .filter((c) => c.status === 'recorded')
      .map((c) => {
        const ref = c.external_contributor_id
          ? refMaps.byExternalId.get(c.external_contributor_id)
          : c.member_id
          ? refMaps.byMemberId.get(c.member_id)
          : undefined;
        return {
          id: c.id,
          kind: 'event' as const,
          reference: c.reference_number,
          partyName: c.contributor_name,
          partyCategory: c.external_contributor_id
            ? 'Contributeur externe'
            : c.member_id
            ? 'Membre inscrit'
            : 'Contribution libre',
          contributorReference: ref?.contributor_reference ?? null,
          institutionalStatus: ref?.institutional_status ?? null,
          isExternal: Boolean(c.external_contributor_id),
          date: c.contribution_date,
          amountFcfa: c.amount_fcfa,
          method: c.payment_method,
          recipientNumber:
            c.recipient_number ?? getRecipientNumberForMethod(c.payment_method, bundle.settings),
          transactionRef: c.transaction_reference,
          observation: c.observation,
          reconciliationStatus: (c.reconciliation_status ?? 'pending_verification') as ReconciliationStatus,
          reconciliationNote: c.reconciliation_note ?? null,
          verifiedAt: c.verified_at ?? null,
        };
      });

    return [...duesItems, ...contribItems]
      .filter((item) => {
        if (reconStatusFilter !== 'all' && item.reconciliationStatus !== reconStatusFilter) return false;
        if (reconChannelFilter !== 'all' && item.method !== reconChannelFilter) return false;
        if (q) {
          const hit =
            item.partyName.toLowerCase().includes(q) ||
            (item.contributorReference ?? '').toLowerCase().includes(q) ||
            item.reference.toLowerCase().includes(q) ||
            (item.transactionRef ?? '').toLowerCase().includes(q);
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [bundle.payments, bundle.eventContributions, bundle.settings, getPaymentPayerInfo, refMaps, reconStatusFilter, reconChannelFilter, reconSearch]);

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
            headers: ['Référence', 'Nom & prénom', 'Statut inst.', 'Catégorie', 'Attendu (FCFA)', 'Vérifié (FCFA)', 'Reste (FCFA)', 'État'],
            rows: monthlyRows.map((r, i) => [
              r.contributorReference ??
                (r.payerType === 'external_contributor'
                  ? r.contributorCode ?? `EXT-${i + 1}`
                  : r.memberNumber ? String(r.memberNumber).padStart(3, '0') : i + 1),
              r.memberName,
              r.institutionalStatus ? INSTITUTIONAL_STATUS_LABELS[r.institutionalStatus] : '—',
              r.payerType === 'external_contributor' ? 'Contributeur externe' : 'Membre inscrit',
              r.expectedFcfa,
              r.paidFcfa,
              r.remainingFcfa,
              DUES_STATUS_META[r.status].label,
            ]),
            totals: [
              { label: `Total Airtel Money (${airtelNum})`, value: formatFcfa(metrics.monthAirtelMoneyFcfa) },
              { label: `Total Moov Money (${moovNum})`, value: formatFcfa(metrics.monthMoovMoneyFcfa) },
              { label: 'Membres inscrits (vérifié)', value: formatFcfa(metrics.monthRegisteredCollectedFcfa) },
              { label: 'Contributeurs externes (vérifié)', value: formatFcfa(metrics.monthExternalCollectedFcfa) },
              { label: 'Total général encaissé (vérifié)', value: formatFcfa(metrics.collectedDuesFcfa) },
              { label: 'Total attendu', value: formatFcfa(metrics.expectedDuesFcfa) },
              { label: 'Reste à percevoir', value: formatFcfa(metrics.remainingDuesFcfa) },
              {
                label: 'Effectif combiné',
                value: `${metrics.paidCount} payés · ${metrics.lateMembersCount} en retard · ${metrics.partialCount} partiels · ${metrics.unpaidCount} non payés (${metrics.registeredMembersCount} inscrits, ${metrics.externalContributorsCount} externes)`,
              },
            ],
          };
        case 'monthly_dues':
          return {
            title: 'Rapport mensuel des cotisations',
            periodLabel,
            generatedAtLabel,
            headers: ['Référence', 'Nom & prénom', 'Statut inst.', 'Catégorie', 'Attendu (FCFA)', 'Versé (FCFA)', 'Reste (FCFA)', 'Statut'],
            rows: monthlyRows.map((r, i) => [
              r.contributorReference ??
                (r.payerType === 'external_contributor'
                  ? r.contributorCode ?? `EXT-${i + 1}`
                  : r.memberNumber ? String(r.memberNumber).padStart(3, '0') : i + 1),
              r.memberName,
              r.institutionalStatus ? INSTITUTIONAL_STATUS_LABELS[r.institutionalStatus] : '—',
              r.payerType === 'external_contributor' ? 'Contributeur externe' : 'Membre inscrit',
              r.expectedFcfa,
              r.paidFcfa,
              r.remainingFcfa,
              DUES_STATUS_META[r.status].label,
            ]),
            totals: [
              { label: 'Membres inscrits (encaissé)', value: formatFcfa(metrics.monthRegisteredCollectedFcfa) },
              { label: 'Contributeurs externes (encaissé)', value: formatFcfa(metrics.monthExternalCollectedFcfa) },
              { label: 'Total attendu', value: formatFcfa(metrics.expectedDuesFcfa) },
              { label: 'Total général encaissé', value: formatFcfa(metrics.collectedDuesFcfa) },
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
              { label: 'Cotisations membres inscrits (cumul)', value: formatFcfa(metrics.registeredDuesAllTimeFcfa) },
              { label: 'Cotisations contributeurs externes (cumul)', value: formatFcfa(metrics.externalDuesAllTimeFcfa) },
              { label: 'Cotisations encaissées (année, combiné)', value: formatFcfa(annualSeries.reduce((s, p) => s + p.collectedDuesFcfa, 0)) },
              { label: 'Dépenses (année)', value: formatFcfa(annualSeries.reduce((s, p) => s + p.expensesFcfa, 0)) },
              { label: 'Solde actuel global', value: formatFcfa(metrics.treasuryBalanceFcfa) },
            ],
            notes: [
              `Références contributeurs suivies sur l'exercice : ${bundle.contributorReferences.length} (format unique immuable NOM-001-STATUT).`,
            ],
          };
        case 'up_to_date_members': {
          const rows = monthlyRows.filter((r) => r.status === 'paid_on_time' || r.status === 'paid_late');
          return {
            title: 'État des membres et contributeurs à jour',
            periodLabel,
            generatedAtLabel,
            headers: ['Référence', 'Nom & prénom', 'Statut inst.', 'Catégorie', 'Versé (FCFA)', 'Dernier versement', 'Statut'],
            rows: rows.map((r, i) => [
              r.contributorReference ??
                (r.payerType === 'external_contributor'
                  ? r.contributorCode ?? `EXT-${i + 1}`
                  : r.memberNumber ? String(r.memberNumber).padStart(3, '0') : i + 1),
              r.memberName,
              r.institutionalStatus ? INSTITUTIONAL_STATUS_LABELS[r.institutionalStatus] : '—',
              r.payerType === 'external_contributor' ? 'Contributeur externe' : 'Membre inscrit',
              r.paidFcfa,
              r.lastPaymentDate ?? '—',
              DUES_STATUS_META[r.status].label,
            ]),
            totals: [
              { label: 'À jour (combiné)', value: `${rows.length} / ${monthlyRows.length}` },
              { label: 'Montant encaissé', value: formatFcfa(rows.reduce((s, r) => s + r.paidFcfa, 0)) },
            ],
          };
        }
        case 'arrears_report':
          return {
            title: 'État des retards et impayés',
            periodLabel,
            generatedAtLabel,
            headers: ['Référence', 'Nom & prénom', 'Statut inst.', 'Catégorie', 'Mois retard', 'Reste dû (FCFA)', 'Plus ancien', 'Ancienneté (j)'],
            rows: arrearsList.map((a) => [
              a.contributorReference ?? a.contributorCode ?? (a.memberNumber ? String(a.memberNumber).padStart(3, '0') : '—'),
              a.memberName,
              a.institutionalStatus ? INSTITUTIONAL_STATUS_LABELS[a.institutionalStatus] : '—',
              a.payerType === 'external_contributor' ? 'Contributeur externe' : 'Membre inscrit',
              a.overdueMonthCount,
              a.totalRemainingFcfa,
              a.oldestPeriodLabel,
              a.oldestAgeDays,
            ]),
            totals: [
              { label: 'Membres inscrits en retard', value: String(arrearsList.filter((a) => a.payerType === 'registered_member').length) },
              { label: 'Contributeurs externes en retard', value: String(arrearsList.filter((a) => a.payerType === 'external_contributor').length) },
              { label: 'Total restant dû (combiné)', value: formatFcfa(arrearsList.reduce((s, a) => s + a.totalRemainingFcfa, 0)) },
            ],
          };
        case 'income_report': {
          const pPrefix = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;
          const duesRows = bundle.payments
            .filter((p) => isVerifiedFinanceRecord(p) && p.payment_date.startsWith(pPrefix))
            .map((p) => {
              const payer = getPaymentPayerInfo(p);
              return [
                p.receipt_number,
                payer.contributorReference ?? payer.code ?? '—',
                payer.name,
                payer.institutionalStatus ? INSTITUTIONAL_STATUS_LABELS[payer.institutionalStatus] : '—',
                payer.categoryLabel,
                p.payment_date,
                PAYMENT_METHOD_LABELS[p.payment_method],
                p.total_amount_fcfa,
              ];
            });
          const evRows = bundle.eventContributions
            .filter((c) => isVerifiedFinanceRecord(c) && c.contribution_date.startsWith(pPrefix))
            .map((c) => {
              const ref = c.external_contributor_id
                ? refMaps.byExternalId.get(c.external_contributor_id)
                : c.member_id
                ? refMaps.byMemberId.get(c.member_id)
                : undefined;
              return [
                c.reference_number,
                ref?.contributor_reference ?? '—',
                c.contributor_name,
                ref ? INSTITUTIONAL_STATUS_LABELS[ref.institutional_status] : '—',
                c.external_contributor_id
                  ? 'Contributeur externe'
                  : c.member_id
                  ? 'Membre inscrit'
                  : 'Contribution libre',
                c.contribution_date,
                PAYMENT_METHOD_LABELS[c.payment_method],
                c.amount_fcfa,
              ];
            });
          const allRows = [...duesRows, ...evRows];
          return {
            title: 'Rapport des recettes vérifiées',
            periodLabel,
            generatedAtLabel,
            headers: ['Reçu', 'Réf. contrib.', 'Nom & prénom', 'Statut inst.', 'Catégorie', 'Date', 'Canal', 'Montant (FCFA)'],
            rows: allRows,
            totals: [
              { label: `Airtel Money (${airtelNum})`, value: formatFcfa(metrics.monthAirtelMoneyFcfa) },
              { label: `Moov Money (${moovNum})`, value: formatFcfa(metrics.monthMoovMoneyFcfa) },
              { label: 'Total recettes vérifiées du mois', value: formatFcfa(allRows.reduce((s, r) => s + Number(r[7]), 0)) },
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
              ['Cotisations membres inscrits (vérifiées)', metrics.registeredDuesAllTimeFcfa],
              ['Cotisations contributeurs externes (vérifiées)', metrics.externalDuesAllTimeFcfa],
              ['Total cotisations mensuelles ordinaires (combiné)', metrics.totalDuesCollectedAllTimeFcfa],
              ['Total contributions exceptionnelles (vérifiées, séparées)', metrics.totalEventContributionsAllTimeFcfa],
              ['Total général des recettes vérifiées', metrics.totalDuesCollectedAllTimeFcfa + metrics.totalEventContributionsAllTimeFcfa],
              ['Total des dépenses enregistrées (cumulé)', metrics.totalExpensesAllTimeFcfa],
              ['Solde comptable disponible', metrics.treasuryBalanceFcfa],
            ],
            totals: [
              { label: 'Cotisations membres inscrits', value: formatFcfa(metrics.registeredDuesAllTimeFcfa) },
              { label: 'Cotisations contributeurs externes', value: formatFcfa(metrics.externalDuesAllTimeFcfa) },
              { label: 'Solde comptable disponible', value: formatFcfa(metrics.treasuryBalanceFcfa) },
            ],
          };
      }
    },
    [selectedYear, selectedMonth, monthlyRows, metrics, annualSeries, arrearsList, bundle, getPaymentPayerInfo, refMaps, eventSummaries, airtelNum, moovNum]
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
        const res = await recordFinanceExpense({
          idempotencyKey: expIdempRef.current,
          title: expTitle,
          category: expCategory,
          amountFcfa: parsed,
          expenseDate: expDate,
          beneficiary: expBeneficiary,
          description: expDescription,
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

  const handleCreateExternalContributor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canWrite) return;
    setExtModalError(null);
    if (!newExtLastName.trim() || !newExtFirstName.trim()) {
      setExtModalError('Le nom et le prénom sont obligatoires.');
      return;
    }
    if (modalSimilarExternals.length > 0 && !newExtConfirmDistinct) {
      setExtModalError(
        'Un profil similaire existe déjà. Confirmez explicitement qu’il s’agit d’une personne distincte ou consultez la fiche existante.'
      );
      return;
    }
    setBusyKey('create_external');
    try {
      const res = await createExternalContributor({
        lastName: newExtLastName.trim(),
        firstName: newExtFirstName.trim(),
        phone: newExtPhone.trim(),
        notes: newExtNotes.trim(),
        confirmDistinct: newExtConfirmDistinct,
        institutionalStatus: newExtStatus,
      });
      setExtModalOpen(false);
      setNewExtLastName('');
      setNewExtFirstName('');
      setNewExtPhone('');
      setNewExtNotes('');
      setNewExtStatus('MEMBRE');
      setNewExtConfirmDistinct(false);
      setFeedback(
        res.contributorReference
          ? {
              type: 'ok',
              text: `Contributeur externe enregistré avec la référence automatique ${res.contributorReference} (sans compte Auth ni rôle).`,
            }
          : {
              type: 'err',
              text: `Contributeur externe enregistré (${res.contributorCode}), mais la référence automatique n’a pas pu être générée : vérifiez que les migrations SQL 202701040001 et 202701060001 sont exécutées sur Supabase.`,
            }
      );
      await loadAll();
    } catch (err) {
      setExtModalError(err instanceof Error ? err.message : 'Création impossible.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleAssignMissingReferences = async () => {
    if (!canWrite || missingContributorRefs.length === 0) return;
    setBusyKey('assign_missing_refs');
    try {
      let assigned = 0;
      for (const target of missingContributorRefs) {
        await ensureContributorReference({
          memberId: target.memberId ?? null,
          externalContributorId: target.externalContributorId ?? null,
          institutionalStatus: 'MEMBRE',
        });
        assigned += 1;
      }
      setFeedback({
        type: 'ok',
        text: `${assigned} référence(s) contributeur attribuée(s) automatiquement par le serveur.`,
      });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Attribution automatique impossible.',
      });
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
      const chosenExt = cExternalId ? externalMap.get(cExternalId) : undefined;
      const resolvedName =
        cName.trim() ||
        (chosenExt ? getExternalContributorDisplayName(chosenExt) : '') ||
        memberNameMap.get(cMemberId) ||
        'Contributeur';
      const res = await recordEventContribution({
        idempotencyKey: cIdempRef.current,
        financeEventId: contribEvent.id,
        memberId: cExternalId ? null : cMemberId || null,
        externalContributorId: cExternalId || null,
        contributorName: resolvedName,
        amountFcfa: parsed,
        contributionDate: cDate,
        paymentMethod: cMethod,
        recipientNumber: getRecipientNumberForMethod(cMethod, bundle.settings),
        transactionReference: cRef,
        observation: cObs,
        markVerified: cMarkVerified,
      });
      setContribEvent(null);
      setCMemberId('');
      setCExternalId('');
      setCAmount('');
      setCName('');
      setCRef('');
      setCObs('');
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

  const tabItems: { id: FinanceTab; label: string; icon: React.ReactNode; count?: number }[] = [
    { id: 'dashboard', label: 'Tableau de bord', icon: <BarChart3 className="w-4 h-4" /> },
    { id: 'reconciliation', label: 'Rapprochement', icon: <ShieldCheck className="w-4 h-4" />, count: metrics.pendingVerificationCount || undefined },
    { id: 'dues', label: 'Cotisations mensuelles', icon: <Wallet className="w-4 h-4" /> },
    { id: 'externals', label: 'Contributeurs externes', icon: <Users className="w-4 h-4" />, count: metrics.externalContributorsCount || undefined },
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

      {/* Bannière système de références automatiques indisponible */}
      {!bundle.migrationPending && bundle.contributorReferencesPending && (
        <div className="p-4 rounded-xl bg-[#FEF3C7] dark:bg-[#3A2A08] border border-[#D97706]/40 text-xs text-[#9A6700] dark:text-[#F2CC60] flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold">Génération automatique des références contributeurs non activée</p>
            <p>
              La table <span className="font-mono">finance_contributor_references</span> n’est pas encore accessible. Exécutez dans l’ordre sur Supabase :{' '}
              <span className="font-mono">202701040001_contributor_references_and_remove_proofs.sql</span>,{' '}
              <span className="font-mono">202701050001_member_dues_dashboard_realtime_and_notifications.sql</span>, puis{' '}
              <span className="font-mono">202701060001_fix_auto_contributor_references.sql</span>.
            </p>
          </div>
        </div>
      )}

      {/* Bannière rattrapage des contributeurs sans référence via RPC serveur */}
      {!bundle.migrationPending && !bundle.contributorReferencesPending && missingContributorRefs.length > 0 && (
        <div className="p-4 rounded-xl bg-[#FEF3C7] dark:bg-[#3A2A08] border border-[#D97706]/40 text-xs text-[#9A6700] dark:text-[#F2CC60] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold">
                {missingContributorRefs.length} contributeur(s) sans référence automatique
              </p>
              <p>
                Lancez l’attribution serveur pour générer immédiatement leurs références uniques au format <span className="font-mono">XXX-001-STATUT</span> (sans modifier les numéros existants).
              </p>
            </div>
          </div>
          {canWrite && (
            <button
              type="button"
              onClick={handleAssignMissingReferences}
              disabled={busyKey === 'assign_missing_refs'}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#1B4332] text-[#F8F6F0] hover:bg-[#143326] disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busyKey === 'assign_missing_refs' ? 'animate-spin' : ''}`} />
              {busyKey === 'assign_missing_refs' ? 'Attribution…' : 'Attribuer les références manquantes'}
            </button>
          )}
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
                Inscrits : {formatFcfa(metrics.monthRegisteredCollectedFcfa)} · Externes : {formatFcfa(metrics.monthExternalCollectedFcfa)}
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
              <p className="text-[11px] text-[var(--ws-text-subtle)]">Situation combinée ({formatPeriodLabel(selectedYear, selectedMonth)})</p>
              <p className="font-serif text-2xl font-semibold text-[var(--ws-text)] mt-1">
                {metrics.paidCount} / {metrics.totalMembers}
              </p>
              <p className="text-[10px] text-[var(--ws-text-muted)] mt-1">
                {metrics.registeredMembersCount} inscrits · {metrics.externalContributorsCount} externes · {metrics.lateMembersCount} en retard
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
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-[var(--ws-text-subtle)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={reconSearch}
                  onChange={(e) => setReconSearch(e.target.value)}
                  placeholder="Rechercher par nom, prénom ou référence…"
                  className="w-full pl-9 pr-3 py-2 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] text-xs"
                />
              </div>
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
                    <th className="text-left px-4 py-3 font-semibold">Reçu / Type</th>
                    <th className="text-left px-4 py-3 font-semibold">Contributeur &amp; référence</th>
                    <th className="text-left px-4 py-3 font-semibold">Date réelle</th>
                    <th className="text-right px-4 py-3 font-semibold">Montant</th>
                    <th className="text-left px-4 py-3 font-semibold">Canal / Réf. transaction</th>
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
                        <td className="px-4 py-3">
                          <span className="font-medium block">{item.partyName}</span>
                          <span className={`text-[10px] block ${item.isExternal ? 'text-[#7A5E1D] dark:text-[#E7CA7C]' : 'text-[var(--ws-text-subtle)]'}`}>
                            {item.contributorReference && (
                              <span className="font-mono font-semibold text-[#1B4332] dark:text-[#E2C374] mr-1">
                                {item.contributorReference}
                              </span>
                            )}
                            {item.institutionalStatus
                              ? `${INSTITUTIONAL_STATUS_LABELS[item.institutionalStatus]} · `
                              : ''}
                            {item.partyCategory}
                          </span>
                        </td>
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
                      <td colSpan={canWrite ? 7 : 6} className="px-4 py-10 text-center text-[var(--ws-text-subtle)]">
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
                placeholder="Rechercher par nom, prénom, référence (ex. MEM-001-MEMBRE), téléphone, e-mail…"
                className="w-full pl-9 pr-3 py-2 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] text-xs"
              />
            </div>

            <select
              aria-label="Filtrer par catégorie"
              value={duesCategoryFilter}
              onChange={(e) => { setDuesCategoryFilter(e.target.value as 'all' | FinancePayerType); setDuesPage(1); }}
              className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2 text-xs"
            >
              <option value="all">Membres inscrits &amp; externes</option>
              <option value="registered_member">Membres inscrits uniquement</option>
              <option value="external_contributor">Contributeurs externes uniquement</option>
            </select>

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
                    <th className="text-left px-4 py-3 font-semibold">Réf.</th>
                    <th className="text-left px-4 py-3 font-semibold">Personne &amp; catégorie</th>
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
                        Aucune personne ne correspond aux critères sélectionnés.
                      </td>
                    </tr>
                  ) : (
                    pagedDuesRows.map((row, idx) => {
                      const meta = DUES_STATUS_META[row.status];
                      const isExternal = row.payerType === 'external_contributor';
                      const memberRef = !isExternal
                        ? bundle.members.find((m) => m.id === row.memberId) ?? null
                        : null;
                      const extRef = isExternal && row.externalContributorId
                        ? externalMap.get(row.externalContributorId) ?? null
                        : null;
                      return (
                        <tr key={row.payerKey} className="hover:bg-[var(--ws-surface-muted)]/40">
                          <td className="px-4 py-3 font-mono text-[11px] whitespace-nowrap">
                            <span className={row.contributorReference ? 'font-semibold text-[#1B4332] dark:text-[#E2C374]' : 'text-[var(--ws-text-subtle)]'}>
                              {row.contributorReference ??
                                (isExternal
                                  ? row.contributorCode ?? 'EXT'
                                  : row.memberNumber
                                  ? String(row.memberNumber).padStart(3, '0')
                                  : (duesPage - 1) * PAGE_SIZE + idx + 1)}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-medium text-[var(--ws-text)]">{row.memberName}</p>
                            <p className={`text-[10px] ${isExternal ? 'text-[#7A5E1D] dark:text-[#E7CA7C] font-medium' : 'text-[var(--ws-text-subtle)]'}`}>
                              {row.institutionalStatus
                                ? `${INSTITUTIONAL_STATUS_LABELS[row.institutionalStatus]} · `
                                : ''}
                              {isExternal
                                ? `Contributeur externe${row.phone ? ` · ${row.phone}` : ''}`
                                : `Membre inscrit${row.memberEmail ? ` · ${row.memberEmail}` : ''}`}
                            </p>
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
                              {extRef && (
                                <button
                                  type="button"
                                  onClick={() => setSheetExternal(extRef)}
                                  title="Consulter la fiche du contributeur externe"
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
                                      payerType: row.payerType,
                                      memberId: isExternal ? undefined : row.memberId,
                                      externalContributorId: isExternal ? row.externalContributorId ?? undefined : undefined,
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
                  Page {duesPage} / {duesTotalPages} · {filteredDuesRows.length} ligne(s)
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
                    <th className="text-left px-4 py-2.5 font-semibold">Personne &amp; catégorie</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Date réelle</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Montant</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Mode / Réf.</th>
                    <th className="text-left px-4 py-2.5 font-semibold">État</th>
                    {canWrite && <th className="text-right px-4 py-2.5 font-semibold">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ws-border)] tabular-nums">
                  {bundle.payments.slice(0, 20).map((p) => {
                    const payer = getPaymentPayerInfo(p);
                    return (
                    <tr key={p.id} className={p.status === 'voided' ? 'opacity-55' : ''}>
                      <td className="px-4 py-2.5 font-mono text-[11px]">{p.receipt_number}</td>
                      <td className="px-4 py-2.5">
                        <span className="block font-medium">{payer.name}</span>
                        <span className={`text-[10px] block ${payer.isExternal ? 'text-[#7A5E1D] dark:text-[#E7CA7C]' : 'text-[var(--ws-text-subtle)]'}`}>
                          {(payer.contributorReference || payer.code) && (
                            <span className="font-mono font-semibold text-[#1B4332] dark:text-[#E2C374] mr-1">
                              {payer.contributorReference ?? payer.code}
                            </span>
                          )}
                          {payer.institutionalStatus
                            ? `${INSTITUTIONAL_STATUS_LABELS[payer.institutionalStatus]} · `
                            : ''}
                          {payer.categoryLabel}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">{p.payment_date}</td>
                      <td className="px-4 py-2.5 text-right font-semibold">{formatFcfa(p.total_amount_fcfa)}</td>
                      <td className="px-4 py-2.5">
                        {PAYMENT_METHOD_LABELS[p.payment_method]}
                        {p.transaction_reference ? ` · ${p.transaction_reference}` : ''}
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
                  );})}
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

      {/* 2b. CONTRIBUTEURS EXTERNES */}
      {tab === 'externals' && (
        <div className="space-y-4">
          <div className="bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[220px]">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-[var(--ws-text-subtle)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  value={extSearch}
                  onChange={(e) => setExtSearch(e.target.value)}
                  placeholder="Rechercher par nom, prénom, référence contributeur ou téléphone…"
                  className="w-full pl-9 pr-3 py-2 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] text-xs"
                />
              </div>
              <select
                aria-label="Filtrer par statut contributeur externe"
                value={extStatusFilter}
                onChange={(e) => setExtStatusFilter(e.target.value as 'active' | 'all' | 'inactive')}
                className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2 text-xs"
              >
                <option value="active">Actifs uniquement</option>
                <option value="all">Tous (actifs &amp; inactifs)</option>
                <option value="inactive">Inactifs uniquement</option>
              </select>
            </div>
            {canWrite && (
              <button
                type="button"
                onClick={() => {
                  setNewExtLastName('');
                  setNewExtFirstName('');
                  setNewExtPhone('');
                  setNewExtNotes('');
                  setNewExtStatus('MEMBRE');
                  setNewExtConfirmDistinct(false);
                  setExtModalError(null);
                  setExtModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded-lg bg-[#1B4332] text-[#F8F6F0] hover:bg-[#143326] cursor-pointer whitespace-nowrap"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Nouveau contributeur externe
              </button>
            )}
          </div>

          <div className="bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[var(--ws-border)] flex flex-wrap items-center justify-between gap-2 text-xs">
              <p className="text-[var(--ws-text-muted)]">
                Personnes non inscrites sur la plateforme suivies dans la trésorerie (aucun compte Auth, aucun rôle, aucun accès à l’espace membre).
              </p>
              <span className="font-semibold text-[#1B4332] dark:text-[#E2C374] tabular-nums">
                {externalSummaries.length} fiche(s)
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs tabular-nums">
                <thead className="bg-[var(--ws-surface-muted)] text-[var(--ws-text-muted)]">
                  <tr>
                    <th className="text-left px-4 py-3 font-semibold">Référence</th>
                    <th className="text-left px-4 py-3 font-semibold">Nom &amp; prénom</th>
                    <th className="text-left px-4 py-3 font-semibold">Téléphone</th>
                    <th className="text-right px-4 py-3 font-semibold">Cotisé ({selectedYear})</th>
                    <th className="text-right px-4 py-3 font-semibold">Reste à date ({selectedYear})</th>
                    <th className="text-right px-4 py-3 font-semibold">Cumul total</th>
                    <th className="text-left px-4 py-3 font-semibold">Statut</th>
                    <th className="text-right px-4 py-3 font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ws-border)]">
                  {externalSummaries.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="px-4 py-10 text-center text-[var(--ws-text-subtle)]">
                        Aucun contributeur externe enregistré pour le moment.
                      </td>
                    </tr>
                  ) : (
                    externalSummaries.map(({ ext, ref, yearPaidFcfa, allTimePaidFcfa, remainingToDateFcfa, eventPaidFcfa }) => (
                      <tr key={ext.id} className="hover:bg-[var(--ws-surface-muted)]/40">
                        <td className="px-4 py-3 font-mono text-[11px] whitespace-nowrap">
                          <span className={ref ? 'font-semibold text-[#1B4332] dark:text-[#E2C374]' : 'text-[var(--ws-text-subtle)]'}>
                            {ref ? ref.contributor_reference : ext.contributor_code}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-[var(--ws-text)]">
                            {getExternalContributorDisplayName(ext)}
                          </p>
                          <p className="text-[10px] text-[#7A5E1D] dark:text-[#E7CA7C]">
                            {ref ? `${INSTITUTIONAL_STATUS_LABELS[ref.institutional_status]} · ` : ''}
                            Contributeur externe
                          </p>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {ext.phone ? (
                            <span className="inline-flex items-center gap-1">
                              <Phone className="w-3 h-3 text-[var(--ws-text-subtle)]" />
                              {ext.phone}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-4 py-3 text-right font-medium text-[#1B4332] dark:text-[#6EE7B7]">
                          {formatFcfa(yearPaidFcfa)}
                        </td>
                        <td className="px-4 py-3 text-right font-medium text-[#8B261D] dark:text-[#FCA5A5]">
                          {remainingToDateFcfa > 0 ? formatFcfa(remainingToDateFcfa) : 'À jour'}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <span className="block font-semibold">{formatFcfa(allTimePaidFcfa)}</span>
                          {eventPaidFcfa > 0 && (
                            <span className="text-[10px] text-[#A68438]">
                              + {formatFcfa(eventPaidFcfa)} evt.
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {ext.is_active === false ? (
                            <span className="text-[var(--ws-text-subtle)]">Inactif</span>
                          ) : (
                            <span className="text-[#1B4332] dark:text-[#6EE7B7] font-medium">Actif</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => setSheetExternal(ext)}
                              className="px-2.5 py-1.5 rounded-lg border border-[var(--ws-border)] hover:bg-[var(--ws-surface-muted)] cursor-pointer whitespace-nowrap"
                            >
                              <Eye className="w-3.5 h-3.5 inline mr-1" />
                              Fiche
                            </button>
                            {canWrite && ext.is_active !== false && (
                              <button
                                type="button"
                                onClick={() =>
                                  setPaymentModalState({
                                    open: true,
                                    payerType: 'external_contributor',
                                    externalContributorId: ext.id,
                                    periods: [{ year: selectedYear, month: selectedMonth }],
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
                    ))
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
                Membres inscrits et contributeurs externes disposant d’au moins une cotisation non soldée après le {bundle.settings.payment_deadline_day} du mois. Les régularisations restent autorisées à tout moment.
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
                  <th className="text-left px-4 py-3 font-semibold">Personne &amp; catégorie</th>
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
                  arrearsList.map((row) => {
                    const isExternal = row.payerType === 'external_contributor';
                    return (
                    <tr key={row.payerKey} className="hover:bg-[var(--ws-surface-muted)]/40">
                      <td className="px-4 py-3">
                        <p className="font-medium text-[var(--ws-text)]">{row.memberName}</p>
                        <p className={`text-[10px] ${isExternal ? 'text-[#7A5E1D] dark:text-[#E7CA7C]' : 'text-[var(--ws-text-subtle)]'}`}>
                          {(row.contributorReference || row.contributorCode) && (
                            <span className="font-mono font-semibold text-[#1B4332] dark:text-[#E2C374] mr-1">
                              {row.contributorReference ?? row.contributorCode}
                            </span>
                          )}
                          {row.institutionalStatus
                            ? `${INSTITUTIONAL_STATUS_LABELS[row.institutionalStatus]} · `
                            : ''}
                          {isExternal ? 'Contributeur externe' : 'Membre inscrit'}
                        </p>
                      </td>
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
                                payerType: row.payerType,
                                memberId: isExternal ? undefined : row.memberId,
                                externalContributorId: isExternal ? row.externalContributorId ?? undefined : undefined,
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
                  );})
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
                      <td colSpan={canWrite ? 7 : 6} className="px-4 py-10 text-center text-[var(--ws-text-subtle)]">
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
                        setCExternalId('');
                        setCName('');
                        setCAmount('');
                        setCDate(getGabonTodayIso());
                        setCMethod('airtel_money');
                        setCRef('');
                        setCObs('');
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
            {previewTable.notes && previewTable.notes.length > 0 && (
              <div className="px-5 py-3 border-t border-[var(--ws-border)] text-[11px] text-[var(--ws-text-subtle)] space-y-0.5">
                {previewTable.notes.map((n, i) => (
                  <p key={i}>{n}</p>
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
          externalContributors={bundle.externalContributors}
          contributorReferences={bundle.contributorReferences}
          payments={bundle.payments}
          allocations={bundle.allocations}
          events={bundle.events}
          settings={bundle.settings}
          defaultYear={selectedYear}
          initialPayerType={paymentModalState.payerType}
          initialMemberId={paymentModalState.memberId}
          initialExternalContributorId={paymentModalState.externalContributorId}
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
          contributorReference={refMaps.byMemberId.get(sheetMember.id) ?? null}
          payments={bundle.payments}
          allocations={bundle.allocations}
          year={selectedYear}
          settings={bundle.settings}
          canWrite={canWrite}
          onStatusUpdated={async (msg) => {
            setFeedback({ type: 'ok', text: msg });
            await loadAll();
          }}
          onClose={() => setSheetMember(null)}
        />
      )}

      {sheetExternal && (
        <ExternalContributorSheetModal
          externalContributor={externalMap.get(sheetExternal.id) ?? sheetExternal}
          contributorReference={refMaps.byExternalId.get(sheetExternal.id) ?? null}
          payments={bundle.payments}
          allocations={bundle.allocations}
          events={bundle.events}
          eventContributions={bundle.eventContributions}
          year={selectedYear}
          settings={bundle.settings}
          canWrite={canWrite}
          onClose={() => setSheetExternal(null)}
          onUpdated={async (msg) => {
            setFeedback({ type: 'ok', text: msg });
            await loadAll();
          }}
          onRecordPayment={() => {
            const targetId = sheetExternal.id;
            setSheetExternal(null);
            setPaymentModalState({
              open: true,
              payerType: 'external_contributor',
              externalContributorId: targetId,
              periods: [{ year: selectedYear, month: selectedMonth }],
            });
          }}
        />
      )}

      {extModalOpen && canWrite && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-lg bg-[#FFFFFF] dark:bg-[#1A1F25] border border-[#DFDAD0] dark:border-[#2E3640] rounded-xl shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#DFDAD0] dark:border-[#2E3640] bg-[#F8F6F0] dark:bg-[#15191E]">
              <div>
                <h2 className="font-serif text-xl font-semibold">Nouveau contributeur externe</h2>
                <p className="text-[11px] text-[#5C4033] dark:text-[#B8C0CA]">
                  Aucun compte Supabase Auth ni rôle membre ne sera créé.
                </p>
              </div>
              <button type="button" onClick={() => setExtModalOpen(false)} className="cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleCreateExternalContributor} className="p-5 space-y-3.5 text-xs">
              {extModalError && (
                <div role="alert" className="flex items-start gap-2 p-3 rounded-lg bg-[#FCE8E6] dark:bg-[#3A1614] border border-[#DC2626]/30 text-[#8B261D] dark:text-[#FCA5A5]">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{extModalError}</span>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-medium">Nom *</span>
                  <input
                    required
                    maxLength={100}
                    value={newExtLastName}
                    onChange={(e) => { setNewExtLastName(e.target.value); setNewExtConfirmDistinct(false); }}
                    className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-medium">Prénom *</span>
                  <input
                    required
                    maxLength={100}
                    value={newExtFirstName}
                    onChange={(e) => { setNewExtFirstName(e.target.value); setNewExtConfirmDistinct(false); }}
                    className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2"
                  />
                </label>
              </div>
              <label className="block space-y-1">
                <span className="font-medium">Téléphone (facultatif)</span>
                <input
                  type="tel"
                  maxLength={40}
                  value={newExtPhone}
                  onChange={(e) => setNewExtPhone(e.target.value)}
                  placeholder="ex. 077000000"
                  className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2"
                />
              </label>
              <label className="block space-y-1">
                <span className="font-medium">Statut institutionnel *</span>
                <select
                  value={newExtStatus}
                  onChange={(e) => setNewExtStatus(e.target.value as InstitutionalStatus)}
                  className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2"
                >
                  {INSTITUTIONAL_STATUS_LIST.map((st) => (
                    <option key={st} value={st}>
                      {INSTITUTIONAL_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
                <span className="block text-[11px] text-[var(--ws-text-subtle)]">
                  Référence unique attribuée automatiquement (stable) :{' '}
                  <strong className="font-mono text-[#1B4332] dark:text-[#E2C374]">
                    {newExtLastName.trim()
                      ? `${computeContributorNamePrefix(newExtLastName)}-XXX-${newExtStatus}`
                      : `XXX-XXX-${newExtStatus}`}
                  </strong>
                </span>
              </label>
              <label className="block space-y-1">
                <span className="font-medium">Note administrative (facultatif)</span>
                <input
                  maxLength={400}
                  value={newExtNotes}
                  onChange={(e) => setNewExtNotes(e.target.value)}
                  placeholder="Repère pour le trésorier"
                  className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2"
                />
              </label>
              {modalSimilarExternals.length > 0 && (
                <div className="p-3 rounded-lg border border-[#D97706]/50 bg-[#FEF3C7] dark:bg-[#3A2A08] space-y-2 text-[#7A4D00] dark:text-[#F2CC60]">
                  <p className="font-semibold">
                    Homonymie / nom similaire détecté ({modalSimilarExternals.length})
                  </p>
                  <ul className="space-y-1 text-[11px] text-[#111411] dark:text-[#F8F6F0]">
                    {modalSimilarExternals.map((m) => (
                      <li key={m.id}>
                        <strong>{getExternalContributorDisplayName(m)}</strong> ({refMaps.byExternalId.get(m.id)?.contributor_reference ?? m.contributor_code}){m.phone ? ` · ${m.phone}` : ''}
                      </li>
                    ))}
                  </ul>
                  <label className="flex items-start gap-2 pt-1 cursor-pointer text-[#111411] dark:text-[#F8F6F0]">
                    <input
                      type="checkbox"
                      checked={newExtConfirmDistinct}
                      onChange={(e) => setNewExtConfirmDistinct(e.target.checked)}
                      className="mt-0.5"
                    />
                    <span className="text-[11px]">
                      Je confirme qu’il s’agit d’une personne distincte (aucune fusion automatique).
                    </span>
                  </label>
                </div>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setExtModalOpen(false)} className="px-4 py-2 rounded-lg border border-[var(--ws-border)] cursor-pointer">Annuler</button>
                <button
                  type="submit"
                  disabled={busyKey === 'create_external' || (modalSimilarExternals.length > 0 && !newExtConfirmDistinct)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1B4332] text-[#F8F6F0] disabled:opacity-50 cursor-pointer"
                >
                  {busyKey === 'create_external' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  Créer la fiche externe
                </button>
              </div>
            </form>
          </div>
        </div>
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
              {expEditTarget && (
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
                <span className="font-medium">Membre inscrit (Option A, facultatif)</span>
                <select
                  value={cMemberId}
                  onChange={(e) => {
                    setCMemberId(e.target.value);
                    if (e.target.value) {
                      setCExternalId('');
                      const nm = memberNameMap.get(e.target.value);
                      if (nm) setCName(nm);
                    }
                  }}
                  className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2"
                >
                  <option value="">Aucun membre inscrit sélectionné</option>
                  {bundle.members.filter((m) => m.account_status !== 'archived').map((m) => {
                    const ref = refMaps.byMemberId.get(m.id);
                    return (
                      <option key={m.id} value={m.id}>
                        {getMemberDisplayName(m)}
                        {ref ? ` · ${ref.contributor_reference} (${INSTITUTIONAL_STATUS_LABELS[ref.institutional_status]})` : ''}
                      </option>
                    );
                  })}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="font-medium">Contributeur externe enregistré (Option B, facultatif)</span>
                <select
                  value={cExternalId}
                  onChange={(e) => {
                    setCExternalId(e.target.value);
                    if (e.target.value) {
                      setCMemberId('');
                      const ext = externalMap.get(e.target.value);
                      if (ext) setCName(getExternalContributorDisplayName(ext));
                    }
                  }}
                  className="w-full rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2"
                >
                  <option value="">Aucun contributeur externe sélectionné</option>
                  {bundle.externalContributors.filter((x) => x.is_active !== false).map((ext) => {
                    const ref = refMaps.byExternalId.get(ext.id);
                    return (
                      <option key={ext.id} value={ext.id}>
                        {getExternalContributorDisplayName(ext)} · {ref ? ref.contributor_reference : ext.contributor_code}
                        {ref ? ` (${INSTITUTIONAL_STATUS_LABELS[ref.institutional_status]})` : ''}
                      </option>
                    );
                  })}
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
