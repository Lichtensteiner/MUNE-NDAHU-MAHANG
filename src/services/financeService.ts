import { supabase } from './supabaseClient';
import {
  DEFAULT_FINANCE_SETTINGS,
  generateIdempotencyKey,
} from '../utils/financeCalculations';
import type {
  DuesAllocationInput,
  DuesPaymentMethod,
  ExpenseCategory,
  FinanceAuditLog,
  FinanceContributorReference,
  FinanceDuesAllocation,
  FinanceDuesPayment,
  FinanceEvent,
  FinanceEventContribution,
  FinanceEventStatus,
  FinanceExpense,
  FinanceExternalContributor,
  FinanceMemberRef,
  FinanceMonthlyClosing,
  FinanceSettings,
  FinanceWorkspaceBundle,
  InstitutionalStatus,
  MemberPersonalEventContribution,
} from '../types/finance';

const MISSING_SCHEMA_CODES = new Set(['PGRST205', 'PGRST202', '42P01', '42883']);

export function isFinanceMigrationPendingError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  if (e.code && MISSING_SCHEMA_CODES.has(e.code)) return true;
  const msg = (e.message ?? '').toLowerCase();
  return (
    msg.includes('finance_dues_payments') ||
    msg.includes('finance_settings') ||
    msg.includes('could not find the table') ||
    msg.includes('does not exist')
  );
}

export function translateFinanceError(err: unknown): string {
  if (isFinanceMigrationPendingError(err)) {
    return 'La migration SQL financière (202701030001_financial_management_and_treasury.sql) n’est pas encore exécutée sur Supabase.';
  }
  const msg = err instanceof Error ? err.message : String(err ?? '');
  if (/42501|accès refusé|permission denied/i.test(msg)) {
    return 'Accès refusé : cette opération est réservée exclusivement au rôle Administrateur.';
  }
  if (/duplicate|unique|idempotency/i.test(msg)) {
    return 'Opération déjà enregistrée : doublon bloqué automatiquement.';
  }
  if (/network|failed to fetch/i.test(msg)) {
    return 'Erreur réseau. Vérifiez votre connexion avant de réessayer.';
  }
  return msg || 'Une erreur financière est survenue.';
}

const EMPTY_BUNDLE: FinanceWorkspaceBundle = {
  migrationPending: true,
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

/**
 * Charge l'ensemble des données financières réelles pour Administrateur (lecture/écriture)
 * ou Responsable spirituel (lecture seule via RLS).
 */
export async function fetchFinanceWorkspaceBundle(): Promise<FinanceWorkspaceBundle> {
  if (!supabase) return EMPTY_BUNDLE;

  const [
    settingsRes,
    membersRes,
    extContribRes,
    contribRefsRes,
    paymentsRes,
    allocationsRes,
    closingsRes,
    eventsRes,
    contribRes,
    expensesRes,
    auditRes,
    templeEventsRes,
  ] = await Promise.all([
    supabase.from('finance_settings').select('*').eq('id', 1).maybeSingle(),
    supabase
      .from('profiles')
      .select('id, full_name, email, member_number, account_status, created_at')
      .order('created_at', { ascending: true }),
    supabase
      .from('finance_external_contributors')
      .select('*')
      .order('last_name', { ascending: true })
      .order('first_name', { ascending: true }),
    supabase
      .from('finance_contributor_references')
      .select('*')
      .order('seq_number', { ascending: true }),
    supabase
      .from('finance_dues_payments')
      .select('*')
      .order('payment_date', { ascending: false })
      .order('created_at', { ascending: false }),
    supabase.from('finance_dues_allocations').select('*'),
    supabase
      .from('finance_monthly_closings')
      .select('*')
      .order('period_year', { ascending: false })
      .order('period_month', { ascending: false }),
    supabase
      .from('finance_events')
      .select('*')
      .order('event_date', { ascending: false }),
    supabase
      .from('finance_event_contributions')
      .select('*')
      .order('contribution_date', { ascending: false }),
    supabase
      .from('finance_expenses')
      .select('*')
      .order('expense_date', { ascending: false })
      .order('created_at', { ascending: false }),
    supabase
      .from('finance_audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200),
    supabase
      .from('temple_events')
      .select('id, title, event_date')
      .order('event_date', { ascending: false }),
  ]);

  if (
    settingsRes.error && isFinanceMigrationPendingError(settingsRes.error)
  ) {
    return {
      ...EMPTY_BUNDLE,
      members: (membersRes.data ?? []) as FinanceMemberRef[],
      templeEvents: (templeEventsRes.data ?? []) as { id: string; title: string; event_date: string }[],
    };
  }

  // Fallback si la colonne member_number n'est pas présente sur une base plus ancienne
  let members: FinanceMemberRef[] = [];
  if (membersRes.error && /member_number/i.test(membersRes.error.message)) {
    const fallback = await supabase
      .from('profiles')
      .select('id, full_name, email, account_status, created_at')
      .order('created_at', { ascending: true });
    members = (fallback.data ?? []).map((m) => ({
      ...m,
      member_number: null,
    })) as FinanceMemberRef[];
  } else {
    members = (membersRes.data ?? []) as FinanceMemberRef[];
  }

  const externalContributors = extContribRes.error
    ? []
    : ((extContribRes.data ?? []) as FinanceExternalContributor[]);

  const contributorReferencesPending = Boolean(contribRefsRes.error);
  const contributorReferences = contribRefsRes.error
    ? []
    : ((contribRefsRes.data ?? []) as FinanceContributorReference[]);

  return {
    migrationPending: false,
    contributorReferencesPending,
    settings: (settingsRes.data as FinanceSettings | null) ?? DEFAULT_FINANCE_SETTINGS,
    members,
    externalContributors,
    contributorReferences,
    payments: (paymentsRes.data ?? []) as FinanceDuesPayment[],
    allocations: (allocationsRes.data ?? []) as FinanceDuesAllocation[],
    closings: (closingsRes.data ?? []) as FinanceMonthlyClosing[],
    events: (eventsRes.data ?? []) as FinanceEvent[],
    eventContributions: (contribRes.data ?? []) as FinanceEventContribution[],
    expenses: (expensesRes.data ?? []) as FinanceExpense[],
    auditLogs: (auditRes.data ?? []) as FinanceAuditLog[],
    templeEvents: (templeEventsRes.data ?? []) as { id: string; title: string; event_date: string }[],
  };
}

/**
 * Charge strictement les cotisations personnelles et contributions exceptionnelles
 * du membre authentifié. L'identité est TOUJOURS vérifiée via supabase.auth.getUser()
 * côté serveur (ne jamais faire confiance à un userId fourni librement par le client).
 */
export async function fetchMyMemberFinanceData(_requestedUserId?: string): Promise<{
  verifiedUserId: string | null;
  migrationPending: boolean;
  eventContributionsPending: boolean;
  settings: FinanceSettings;
  contributorReference: FinanceContributorReference | null;
  payments: FinanceDuesPayment[];
  allocations: FinanceDuesAllocation[];
  eventContributions: MemberPersonalEventContribution[];
}> {
  if (!supabase) {
    return {
      verifiedUserId: null,
      migrationPending: true,
      eventContributionsPending: false,
      settings: DEFAULT_FINANCE_SETTINGS,
      contributorReference: null,
      payments: [],
      allocations: [],
      eventContributions: [],
    };
  }

  // Vérification serveur stricte de la session active (isolation anti-usurpation)
  const { data: authData, error: authErr } = await supabase.auth.getUser();
  const verifiedUserId = authErr ? null : authData.user?.id ?? null;

  if (!verifiedUserId) {
    return {
      verifiedUserId: null,
      migrationPending: false,
      eventContributionsPending: false,
      settings: DEFAULT_FINANCE_SETTINGS,
      contributorReference: null,
      payments: [],
      allocations: [],
      eventContributions: [],
    };
  }

  const [settingsRes, refRes, paymentsRes, allocsRes, eventContribsRes] = await Promise.all([
    supabase.from('finance_settings').select('*').eq('id', 1).maybeSingle(),
    supabase
      .from('finance_contributor_references')
      .select('*')
      .eq('member_id', verifiedUserId)
      .maybeSingle(),
    supabase
      .from('finance_dues_payments')
      .select('*')
      .eq('member_id', verifiedUserId)
      .order('payment_date', { ascending: false })
      .order('created_at', { ascending: false }),
    supabase
      .from('finance_dues_allocations')
      .select('*')
      .eq('member_id', verifiedUserId),
    supabase
      .from('finance_event_contributions')
      .select('*, finance_events ( title, event_date )')
      .eq('member_id', verifiedUserId)
      .order('contribution_date', { ascending: false })
      .order('created_at', { ascending: false }),
  ]);

  if (paymentsRes.error && isFinanceMigrationPendingError(paymentsRes.error)) {
    return {
      verifiedUserId,
      migrationPending: true,
      eventContributionsPending: false,
      settings: DEFAULT_FINANCE_SETTINGS,
      contributorReference: null,
      payments: [],
      allocations: [],
      eventContributions: [],
    };
  }

  let eventContributions: MemberPersonalEventContribution[] = [];
  let eventContributionsPending = false;
  if (eventContribsRes.error) {
    if (isFinanceMigrationPendingError(eventContribsRes.error)) {
      eventContributionsPending = true;
    } else {
      // Fallback sans jointure si la politique de lecture scoped sur finance_events n'est pas encore déployée
      const plain = await supabase
        .from('finance_event_contributions')
        .select('*')
        .eq('member_id', verifiedUserId)
        .order('contribution_date', { ascending: false });
      eventContributions = plain.error
        ? []
        : ((plain.data ?? []) as MemberPersonalEventContribution[]);
      if (plain.error && isFinanceMigrationPendingError(plain.error)) {
        eventContributionsPending = true;
      }
    }
  } else {
    type RawContribRow = FinanceEventContribution & {
      finance_events?: { title?: string | null; event_date?: string | null } | null;
    };
    eventContributions = ((eventContribsRes.data ?? []) as RawContribRow[]).map(
      ({ finance_events, ...rest }) => ({
        ...rest,
        event_title: finance_events?.title ?? null,
        event_date: finance_events?.event_date ?? null,
      })
    );
  }

  return {
    verifiedUserId,
    migrationPending: false,
    eventContributionsPending,
    settings: (settingsRes.data as FinanceSettings | null) ?? DEFAULT_FINANCE_SETTINGS,
    contributorReference: refRes.error
      ? null
      : ((refRes.data as FinanceContributorReference | null) ?? null),
    payments: (paymentsRes.data ?? []) as FinanceDuesPayment[],
    allocations: (allocsRes.data ?? []) as FinanceDuesAllocation[],
    eventContributions,
  };
}

/**
 * Demande au serveur PostgreSQL d'attribuer (de manière atomique, idempotente et
 * immuable) la référence unique d'un membre inscrit ou d'un contributeur externe
 * qui n'en possède pas encore. Aucune génération côté frontend.
 */
export async function ensureContributorReference(input: {
  memberId?: string | null;
  externalContributorId?: string | null;
  institutionalStatus?: InstitutionalStatus;
}): Promise<{
  id: string;
  contributorReference: string;
  institutionalStatus: InstitutionalStatus;
  seqNumber?: number;
}> {
  if (!supabase) throw new Error('Supabase non configuré.');
  if (
    (!input.memberId && !input.externalContributorId) ||
    (input.memberId && input.externalContributorId)
  ) {
    throw new Error('Spécifiez exactement un membre inscrit ou un contributeur externe.');
  }
  const { data, error } = await supabase.rpc('ensure_finance_contributor_reference', {
    _member_id: input.memberId ?? null,
    _external_contributor_id: input.externalContributorId ?? null,
    _institutional_status: input.institutionalStatus ?? 'MEMBRE',
  });
  if (error) throw new Error(translateFinanceError(error));
  const payload = (data ?? {}) as {
    id: string;
    contributor_reference: string;
    institutional_status: InstitutionalStatus;
    seq_number?: number;
  };
  return {
    id: payload.id,
    contributorReference: payload.contributor_reference,
    institutionalStatus: payload.institutional_status,
    seqNumber: payload.seq_number,
  };
}

/**
 * Crée un contributeur externe (sans compte Supabase Auth ni rôle) via RPC auditée.
 * La référence unique est générée exclusivement côté PostgreSQL (trigger / RPC).
 */
export async function createExternalContributor(input: {
  lastName: string;
  firstName: string;
  phone?: string;
  notes?: string;
  confirmDistinct?: boolean;
  institutionalStatus?: InstitutionalStatus;
}): Promise<{
  id: string;
  contributorCode: string;
  contributorReference?: string;
  institutionalStatus?: InstitutionalStatus;
  seqNumber?: number;
}> {
  if (!supabase) throw new Error('Supabase non configuré.');
  const targetStatus = input.institutionalStatus ?? 'MEMBRE';
  const { data, error } = await supabase.rpc('create_finance_external_contributor', {
    _last_name: input.lastName.trim(),
    _first_name: input.firstName.trim(),
    _phone: input.phone?.trim() || null,
    _notes: input.notes?.trim() || null,
    _confirm_distinct: Boolean(input.confirmDistinct),
    _institutional_status: targetStatus,
  });
  if (error) throw new Error(translateFinanceError(error));
  const payload = (data ?? {}) as {
    id: string;
    contributor_code: string;
    contributor_reference?: string;
    institutional_status?: InstitutionalStatus;
    seq_number?: number;
  };

  let contributorReference = payload.contributor_reference;
  let institutionalStatus = payload.institutional_status;
  let seqNumber = payload.seq_number;

  // Filet de sécurité serveur uniquement : si la RPC distante n'a pas renvoyé la référence
  // (ex. ancienne version en cours de migration), déclencher ensure_finance_contributor_reference.
  if (!contributorReference && payload.id) {
    try {
      const ensured = await ensureContributorReference({
        externalContributorId: payload.id,
        institutionalStatus: targetStatus,
      });
      contributorReference = ensured.contributorReference;
      institutionalStatus = ensured.institutionalStatus;
      seqNumber = ensured.seqNumber;
    } catch {
      // Ne jamais inventer de référence côté client si la migration SQL n'est pas encore exécutée.
    }
  }

  return {
    id: payload.id,
    contributorCode: payload.contributor_code,
    contributorReference,
    institutionalStatus,
    seqNumber,
  };
}

/**
 * Met à jour uniquement le statut institutionnel d'un contributeur avec motif obligatoire.
 * La référence unique et le numéro chronologique restent strictement immuables côté SQL.
 */
export async function updateContributorInstitutionalStatus(input: {
  referenceId: string;
  institutionalStatus: InstitutionalStatus;
  reason: string;
}): Promise<{ id: string; contributorReference: string; institutionalStatus: InstitutionalStatus }> {
  if (!supabase) throw new Error('Supabase non configuré.');
  const { data, error } = await supabase.rpc('update_finance_contributor_status', {
    _reference_id: input.referenceId,
    _institutional_status: input.institutionalStatus,
    _reason: input.reason.trim(),
  });
  if (error) throw new Error(translateFinanceError(error));
  const payload = (data ?? {}) as {
    id: string;
    contributor_reference: string;
    institutional_status: InstitutionalStatus;
  };
  return {
    id: payload.id,
    contributorReference: payload.contributor_reference,
    institutionalStatus: payload.institutional_status,
  };
}

/**
 * Corrige les informations d'un contributeur externe avec motif obligatoire et traçabilité.
 */
export async function updateExternalContributor(input: {
  id: string;
  lastName: string;
  firstName: string;
  phone?: string;
  notes?: string;
  isActive: boolean;
  reason: string;
}): Promise<void> {
  if (!supabase) throw new Error('Supabase non configuré.');
  const { error } = await supabase.rpc('update_finance_external_contributor', {
    _id: input.id,
    _last_name: input.lastName.trim(),
    _first_name: input.firstName.trim(),
    _phone: input.phone?.trim() || null,
    _notes: input.notes?.trim() || null,
    _is_active: input.isActive,
    _reason: input.reason.trim(),
  });
  if (error) throw new Error(translateFinanceError(error));
}

/**
 * Enregistre un versement (simple, partiel, multi-mois ou régularisation) via RPC atomique.
 * Compatible membre inscrit (memberId) OU contributeur externe (externalContributorId).
 */
export async function recordDuesPayment(input: {
  idempotencyKey?: string;
  memberId?: string | null;
  externalContributorId?: string | null;
  totalAmountFcfa: number;
  paymentDate: string;
  paymentMethod: DuesPaymentMethod;
  recipientNumber?: string | null;
  transactionReference?: string;
  observation?: string;
  allocations: DuesAllocationInput[];
  markVerified?: boolean;
}): Promise<{ id: string; receiptNumber: string; recordedAfterClosing: boolean; duplicate: boolean }> {
  if (!supabase) throw new Error('Supabase non configuré.');

  const key = input.idempotencyKey ?? generateIdempotencyKey('cot');
  const { data, error } = await supabase.rpc('record_finance_dues_payment', {
    _idempotency_key: key,
    _member_id: input.memberId || null,
    _total_amount_fcfa: Math.round(input.totalAmountFcfa),
    _payment_date: input.paymentDate,
    _payment_method: input.paymentMethod,
    _recipient_number: input.recipientNumber?.trim() || null,
    _transaction_reference: input.transactionReference?.trim() || null,
    _proof_path: null,
    _observation: input.observation?.trim() || null,
    _allocations: input.allocations.map((a) => ({
      period_year: a.period_year,
      period_month: a.period_month,
      amount_fcfa: Math.round(a.amount_fcfa),
    })),
    _mark_verified: Boolean(input.markVerified),
    _external_contributor_id: input.externalContributorId || null,
  });

  if (error) throw new Error(translateFinanceError(error));
  const payload = (data ?? {}) as {
    id: string;
    receipt_number: string;
    recorded_after_closing?: boolean;
    duplicate?: boolean;
  };
  return {
    id: payload.id,
    receiptNumber: payload.receipt_number,
    recordedAfterClosing: Boolean(payload.recorded_after_closing),
    duplicate: Boolean(payload.duplicate),
  };
}

export async function verifyDuesPayment(
  paymentId: string,
  decision: 'verified' | 'rejected',
  note?: string
): Promise<void> {
  if (!supabase) throw new Error('Supabase non configuré.');
  const { error } = await supabase.rpc('verify_finance_dues_payment', {
    _payment_id: paymentId,
    _decision: decision,
    _note: note?.trim() || null,
  });
  if (error) throw new Error(translateFinanceError(error));
}

export async function voidDuesPayment(paymentId: string, reason: string): Promise<void> {
  if (!supabase) throw new Error('Supabase non configuré.');
  const { error } = await supabase.rpc('void_finance_dues_payment', {
    _payment_id: paymentId,
    _reason: reason.trim(),
  });
  if (error) throw new Error(translateFinanceError(error));
}

export async function correctDuesPayment(input: {
  paymentId: string;
  paymentDate: string;
  paymentMethod: DuesPaymentMethod;
  transactionReference?: string;
  observation?: string;
  reason: string;
}): Promise<void> {
  if (!supabase) throw new Error('Supabase non configuré.');
  const { error } = await supabase.rpc('correct_finance_dues_payment', {
    _payment_id: input.paymentId,
    _payment_date: input.paymentDate,
    _payment_method: input.paymentMethod,
    _transaction_reference: input.transactionReference?.trim() || null,
    _observation: input.observation?.trim() || null,
    _reason: input.reason.trim(),
  });
  if (error) throw new Error(translateFinanceError(error));
}

export async function closeFinanceMonth(input: {
  year: number;
  month: number;
  notes?: string;
  snapshotJson: Record<string, unknown>;
}): Promise<{ id: string }> {
  if (!supabase) throw new Error('Supabase non configuré.');
  const { data, error } = await supabase.rpc('close_finance_month', {
    _period_year: input.year,
    _period_month: input.month,
    _notes: input.notes?.trim() || null,
    _snapshot_json: input.snapshotJson,
  });
  if (error) throw new Error(translateFinanceError(error));
  return { id: String((data as { id?: string })?.id ?? '') };
}

export async function reopenFinanceMonth(closingId: string, reason: string): Promise<void> {
  if (!supabase) throw new Error('Supabase non configuré.');
  const { error } = await supabase.rpc('reopen_finance_month', {
    _closing_id: closingId,
    _reason: reason.trim(),
  });
  if (error) throw new Error(translateFinanceError(error));
}

export async function recordFinanceExpense(input: {
  idempotencyKey?: string;
  title: string;
  category: ExpenseCategory;
  amountFcfa: number;
  expenseDate: string;
  beneficiary?: string;
  description?: string;
  financeEventId?: string | null;
}): Promise<{ id: string; referenceNumber: string; duplicate: boolean }> {
  if (!supabase) throw new Error('Supabase non configuré.');
  const { data, error } = await supabase.rpc('record_finance_expense', {
    _idempotency_key: input.idempotencyKey ?? generateIdempotencyKey('dep'),
    _title: input.title.trim(),
    _category: input.category,
    _amount_fcfa: Math.round(input.amountFcfa),
    _expense_date: input.expenseDate,
    _beneficiary: input.beneficiary?.trim() || null,
    _description: input.description?.trim() || '',
    _receipt_path: null,
    _finance_event_id: input.financeEventId || null,
  });
  if (error) throw new Error(translateFinanceError(error));
  const payload = (data ?? {}) as { id: string; reference_number: string; duplicate?: boolean };
  return {
    id: payload.id,
    referenceNumber: payload.reference_number,
    duplicate: Boolean(payload.duplicate),
  };
}

export async function correctFinanceExpense(input: {
  expenseId: string;
  title: string;
  category: ExpenseCategory;
  expenseDate: string;
  beneficiary?: string;
  description?: string;
  reason: string;
}): Promise<void> {
  if (!supabase) throw new Error('Supabase non configuré.');
  const { error } = await supabase.rpc('correct_finance_expense', {
    _expense_id: input.expenseId,
    _title: input.title.trim(),
    _category: input.category,
    _expense_date: input.expenseDate,
    _beneficiary: input.beneficiary?.trim() || null,
    _description: input.description?.trim() || '',
    _reason: input.reason.trim(),
  });
  if (error) throw new Error(translateFinanceError(error));
}

export async function voidFinanceExpense(expenseId: string, reason: string): Promise<void> {
  if (!supabase) throw new Error('Supabase non configuré.');
  const { error } = await supabase.rpc('void_finance_expense', {
    _expense_id: expenseId,
    _reason: reason.trim(),
  });
  if (error) throw new Error(translateFinanceError(error));
}

export async function saveFinanceEvent(input: {
  id?: string;
  actorId: string;
  templeEventId?: string | null;
  title: string;
  description: string;
  eventDate: string;
  budgetFcfa: number;
  status: FinanceEventStatus;
}): Promise<void> {
  if (!supabase) throw new Error('Supabase non configuré.');
  if (input.id) {
    const { error } = await supabase
      .from('finance_events')
      .update({
        temple_event_id: input.templeEventId || null,
        title: input.title.trim(),
        description: input.description.trim(),
        event_date: input.eventDate,
        budget_fcfa: Math.max(0, Math.round(input.budgetFcfa)),
        status: input.status,
        updated_by: input.actorId,
      })
      .eq('id', input.id);
    if (error) throw new Error(translateFinanceError(error));
  } else {
    const { error } = await supabase.from('finance_events').insert({
      temple_event_id: input.templeEventId || null,
      title: input.title.trim(),
      description: input.description.trim(),
      event_date: input.eventDate,
      budget_fcfa: Math.max(0, Math.round(input.budgetFcfa)),
      status: input.status,
      created_by: input.actorId,
    });
    if (error) throw new Error(translateFinanceError(error));
  }
}

export async function recordEventContribution(input: {
  idempotencyKey?: string;
  financeEventId?: string | null;
  memberId?: string | null;
  externalContributorId?: string | null;
  contributorName: string;
  amountFcfa: number;
  contributionDate: string;
  paymentMethod: DuesPaymentMethod;
  recipientNumber?: string | null;
  transactionReference?: string;
  observation?: string;
  markVerified?: boolean;
}): Promise<{ id: string; referenceNumber: string; duplicate: boolean }> {
  if (!supabase) throw new Error('Supabase non configuré.');
  const { data, error } = await supabase.rpc('record_finance_event_contribution', {
    _idempotency_key: input.idempotencyKey ?? generateIdempotencyKey('evt'),
    _finance_event_id: input.financeEventId || null,
    _member_id: input.memberId || null,
    _contributor_name: input.contributorName.trim(),
    _amount_fcfa: Math.round(input.amountFcfa),
    _contribution_date: input.contributionDate,
    _payment_method: input.paymentMethod,
    _recipient_number: input.recipientNumber?.trim() || null,
    _transaction_reference: input.transactionReference?.trim() || null,
    _proof_path: null,
    _observation: input.observation?.trim() || null,
    _mark_verified: Boolean(input.markVerified),
    _external_contributor_id: input.externalContributorId || null,
  });
  if (error) throw new Error(translateFinanceError(error));
  const payload = (data ?? {}) as { id: string; reference_number: string; duplicate?: boolean };
  return {
    id: payload.id,
    referenceNumber: payload.reference_number,
    duplicate: Boolean(payload.duplicate),
  };
}

export async function verifyEventContribution(
  contributionId: string,
  decision: 'verified' | 'rejected',
  note?: string
): Promise<void> {
  if (!supabase) throw new Error('Supabase non configuré.');
  const { error } = await supabase.rpc('verify_finance_event_contribution', {
    _contribution_id: contributionId,
    _decision: decision,
    _note: note?.trim() || null,
  });
  if (error) throw new Error(translateFinanceError(error));
}

export async function voidEventContribution(contributionId: string, reason: string): Promise<void> {
  if (!supabase) throw new Error('Supabase non configuré.');
  const { error } = await supabase.rpc('void_finance_event_contribution', {
    _contribution_id: contributionId,
    _reason: reason.trim(),
  });
  if (error) throw new Error(translateFinanceError(error));
}
