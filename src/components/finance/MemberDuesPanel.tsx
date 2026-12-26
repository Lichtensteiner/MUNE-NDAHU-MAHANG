import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  Layers,
  Printer,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { fetchMyMemberFinanceData } from '../../services/financeService';
import { supabase } from '../../services/supabaseClient';
import {
  DUES_STATUS_META,
  INSTITUTIONAL_STATUS_LABELS,
  MONTH_SHORT_FR,
  PAYMENT_METHOD_SHORT_LABELS,
  RECONCILIATION_STATUS_META,
  type FinanceContributorReference,
  type FinanceDuesAllocation,
  type FinanceDuesPayment,
  type FinanceMemberRef,
  type FinanceSettings,
  type MemberPersonalEventContribution,
  type MonthlyDuesStatus,
} from '../../types/finance';
import {
  DEFAULT_FINANCE_SETTINGS,
  buildMemberAnnualSheet,
  computeMemberPersonalDuesSummary,
  formatFcfa,
  formatPeriodLabel,
  getCurrentGabonYearMonth,
  getPaymentCoveredPeriodsLabel,
  isVerifiedFinanceRecord,
} from '../../utils/financeCalculations';
import { formatGabonDateTime } from '../../utils/formatters';
import { MemberFinanceSheetModal } from './MemberFinanceSheetModal';
import { OfficialPaymentChannelsCard } from './OfficialPaymentChannelsCard';

type StatusFilter = 'all' | MonthlyDuesStatus;
type PaymentSectionTab = 'ordinary' | 'ceremonies';
type RealtimeState = 'connecting' | 'live' | 'reconnecting';

const STATUS_FILTER_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: 'all', label: 'Tous les statuts' },
  { value: 'paid_on_time', label: 'Payé dans les délais' },
  { value: 'paid_late', label: 'Payé en retard' },
  { value: 'partial', label: 'Paiement partiel' },
  { value: 'unpaid', label: 'Non payé' },
  { value: 'pending_regularization', label: 'En attente de régularisation' },
];

const BAR_COLORS: Record<MonthlyDuesStatus, string> = {
  paid_on_time: '#1B4332',
  paid_late: '#A68438',
  partial: '#D97706',
  unpaid: '#DFDAD0',
  pending_regularization: '#DC2626',
};

function formatShortDate(isoDate: string): string {
  const d = new Date(`${isoDate}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' }).format(d);
}

export const MemberDuesPanel: React.FC = () => {
  const { user, profile } = useAuth();
  const currentYm = useMemo(() => getCurrentGabonYearMonth(), []);
  const [selectedYear, setSelectedYear] = useState<number>(currentYm.year);
  const [historyYearFilter, setHistoryYearFilter] = useState<string>(String(currentYm.year));
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [paymentTab, setPaymentTab] = useState<PaymentSectionTab>('ordinary');

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [migrationPending, setMigrationPending] = useState(false);
  const [eventContributionsPending, setEventContributionsPending] = useState(false);
  const [settings, setSettings] = useState<FinanceSettings>(DEFAULT_FINANCE_SETTINGS);
  const [contributorReference, setContributorReference] =
    useState<FinanceContributorReference | null>(null);
  const [payments, setPayments] = useState<FinanceDuesPayment[]>([]);
  const [allocations, setAllocations] = useState<FinanceDuesAllocation[]>([]);
  const [eventContributions, setEventContributions] = useState<MemberPersonalEventContribution[]>(
    []
  );
  const [showSheet, setShowSheet] = useState(false);
  const [realtimeState, setRealtimeState] = useState<RealtimeState>('connecting');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [liveVerifiedBanner, setLiveVerifiedBanner] = useState<{
    id: string;
    message: string;
  } | null>(null);

  const knownVerifiedIdsRef = useRef<Set<string> | null>(null);
  const hasLoadedOnceRef = useRef(false);
  const debounceTimerRef = useRef<number | null>(null);
  const hadConnectionDropRef = useRef(false);

  const loadData = useCallback(async (opts?: { isBackground?: boolean }) => {
    if (!user) return;
    const isBg = Boolean(opts?.isBackground && hasLoadedOnceRef.current);
    if (isBg) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setLoadError(null);

    try {
      const res = await fetchMyMemberFinanceData();
      // Détecter uniquement les NOUVEAUX versements effectivement validés lors d'une actualisation live
      const currentVerifiedIds = new Set<string>();
      for (const p of res.payments) {
        if (isVerifiedFinanceRecord(p)) {
          currentVerifiedIds.add(p.id);
        }
      }

      if (knownVerifiedIdsRef.current !== null && isBg) {
        const newlyVerified = res.payments.find(
          (p) => isVerifiedFinanceRecord(p) && !knownVerifiedIdsRef.current?.has(p.id)
        );
        if (newlyVerified) {
          const periods = getPaymentCoveredPeriodsLabel(newlyVerified.id, res.allocations);
          setLiveVerifiedBanner({
            id: newlyVerified.id,
            message: `Paiement validé par l’administration : ${formatFcfa(
              newlyVerified.total_amount_fcfa
            )}${periods !== '—' ? ` (${periods})` : ''} · reçu ${newlyVerified.receipt_number}.`,
          });
        }
      }

      knownVerifiedIdsRef.current = currentVerifiedIds;
      hasLoadedOnceRef.current = true;

      setMigrationPending(res.migrationPending);
      setEventContributionsPending(res.eventContributionsPending);
      setSettings(res.settings);
      setContributorReference(res.contributorReference);
      setPayments(res.payments);
      setAllocations(res.allocations);
      setEventContributions(res.eventContributions);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Impossible de charger votre situation financière pour le moment.'
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [user]);

  useEffect(() => {
    hasLoadedOnceRef.current = false;
    knownVerifiedIdsRef.current = null;
    void loadData();
  }, [loadData]);

  // Rechargement debouncé pour regrouper les événements Realtime multiples (ex. paiement multi-mois)
  const scheduleLiveReload = useCallback(() => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      void loadData({ isBackground: true });
    }, 150);
  }, [loadData]);

  // Abonnement Supabase Realtime strictement scopé sur member_id = user.id
  useEffect(() => {
    const client = supabase;
    if (!client || !user) return;

    const channelName = `member-dues-live-${user.id}`;
    // Prévention stricte contre les doublons de souscription (ex. React StrictMode)
    const existing = client.getChannels().find((ch) => ch.topic === `realtime:${channelName}`);
    if (existing) {
      void client.removeChannel(existing);
    }

    setRealtimeState('connecting');
    const filter = `member_id=eq.${user.id}`;

    const channel = client
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'finance_dues_payments', filter },
        scheduleLiveReload
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'finance_dues_allocations', filter },
        scheduleLiveReload
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'finance_event_contributions', filter },
        scheduleLiveReload
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'finance_contributor_references', filter },
        scheduleLiveReload
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setRealtimeState('live');
          if (hadConnectionDropRef.current) {
            hadConnectionDropRef.current = false;
            void loadData({ isBackground: true });
          }
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          hadConnectionDropRef.current = true;
          setRealtimeState('reconnecting');
        }
      });

    const handleOnline = () => {
      void loadData({ isBackground: true });
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void loadData({ isBackground: true });
      }
    };

    window.addEventListener('online', handleOnline);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      window.removeEventListener('online', handleOnline);
      document.removeEventListener('visibilitychange', handleVisibility);
      void client.removeChannel(channel);
    };
  }, [loadData, scheduleLiveReload, user]);

  const selfMember: FinanceMemberRef | null = useMemo(
    () =>
      user
        ? {
            id: user.id,
            full_name: profile?.full_name ?? null,
            email: profile?.email ?? user.email ?? null,
            member_number: profile?.member_number ?? null,
            account_status: profile?.account_status ?? 'active',
            created_at: profile?.created_at ?? new Date().toISOString(),
          }
        : null,
    [user, profile]
  );

  // Synthèse globale depuis la date d'inscription (uniquement données réelles de selfMember)
  const personalSummary = useMemo(() => {
    if (!selfMember) return null;
    return computeMemberPersonalDuesSummary({
      member: selfMember,
      contributorReference,
      payments,
      allocations,
      eventContributions,
      settings,
    });
  }, [selfMember, contributorReference, payments, allocations, eventContributions, settings]);

  // Calendrier annuel complet pour le graphique d'évolution et l'impression
  const annualSheet = useMemo(() => {
    if (!selfMember) return null;
    return buildMemberAnnualSheet({
      member: selfMember,
      contributorReference,
      payments,
      allocations,
      year: selectedYear,
      settings,
    });
  }, [selfMember, contributorReference, payments, allocations, selectedYear, settings]);

  // Historique chronologique filtrable par année et statut
  const filteredHistoryRows = useMemo(() => {
    if (!selfMember || !personalSummary) return [];
    const baseRows =
      historyYearFilter === 'all'
        ? personalSummary.monthlyRows
        : buildMemberAnnualSheet({
            member: selfMember,
            contributorReference,
            payments,
            allocations,
            year: Number(historyYearFilter),
            settings,
          }).rows;

    return baseRows
      .filter((row) => statusFilter === 'all' || row.status === statusFilter)
      .slice()
      .sort((a, b) => a.year - b.year || a.month - b.month);
  }, [
    selfMember,
    personalSummary,
    historyYearFilter,
    statusFilter,
    contributorReference,
    payments,
    allocations,
    settings,
  ]);

  if (!user || !selfMember || !personalSummary || !annualSheet) return null;

  const statusLabel = contributorReference
    ? INSTITUTIONAL_STATUS_LABELS[contributorReference.institutional_status]
    : 'Membre';

  const chartMax = Math.max(
    settings.monthly_dues_fcfa,
    ...annualSheet.rows.map((r) => r.paidFcfa + r.pendingVerificationFcfa)
  );

  return (
    <div className="space-y-6">
      {/* En-tête & fiche d'identité personnelle */}
      <div className="bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-2xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-medium">
              <span className="inline-flex items-center gap-1.5 text-[#1B4332] dark:text-[#6EE7B7]">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                Espace financier personnel confidentiel
              </span>
              <span className="text-[var(--ws-text-subtle)]">·</span>
              <span
                className={`inline-flex items-center gap-1.5 ${
                  realtimeState === 'live'
                    ? 'text-[#1B4332] dark:text-[#6EE7B7]'
                    : 'text-[#9A6700] dark:text-[#F2CC60]'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    realtimeState === 'live' ? 'bg-[#16A34A]' : 'bg-[#D97706] animate-pulse'
                  }`}
                />
                {realtimeState === 'live'
                  ? 'Temps réel actif'
                  : realtimeState === 'reconnecting'
                  ? 'Reconnexion…'
                  : 'Connexion live…'}
              </span>
            </div>

            <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[var(--ws-text)] leading-tight">
              Mes cotisations
            </h2>
            <p className="text-xs text-[var(--ws-text-muted)]">
              Cotisation mensuelle :{' '}
              <strong className="tabular-nums text-[var(--ws-text)]">
                {formatFcfa(settings.monthly_dues_fcfa)}
              </strong>{' '}
              · Échéance normale du {settings.payment_window_start_day} au{' '}
              {settings.payment_deadline_day} de chaque mois · MUNE NDAHU MAHANG (C.I.T.R.A.B.)
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadData({ isBackground: true })}
              disabled={loading || refreshing}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[var(--ws-border)] text-[var(--ws-text)] hover:bg-[var(--ws-surface-muted)] transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading || refreshing ? 'animate-spin' : ''}`}
              />
              Actualiser
            </button>
            <button
              type="button"
              onClick={() => setShowSheet(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#1B4332] text-[#F8F6F0] hover:bg-[#143326] transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimer ma fiche
            </button>
          </div>
        </div>

        {/* Fiche récapitulative personnelle (strictement propre à l'utilisateur connecté) */}
        <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t border-[var(--ws-border)] text-xs">
          <div className="p-3 rounded-xl bg-[var(--ws-surface-muted)]/60 border border-[var(--ws-border)]">
            <dt className="text-[11px] text-[var(--ws-text-subtle)] flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5 shrink-0" />
              Nom et prénom
            </dt>
            <dd className="font-semibold text-[var(--ws-text)] mt-1 truncate">
              {selfMember.full_name || selfMember.email || 'Membre'}
            </dd>
          </div>
          <div className="p-3 rounded-xl bg-[var(--ws-surface-muted)]/60 border border-[var(--ws-border)]">
            <dt className="text-[11px] text-[var(--ws-text-subtle)]">Référence du contributeur</dt>
            <dd className="font-mono font-semibold text-[#1B4332] dark:text-[#E2C374] mt-1">
              {contributorReference?.contributor_reference ?? 'Attribution en attente'}
            </dd>
          </div>
          <div className="p-3 rounded-xl bg-[var(--ws-surface-muted)]/60 border border-[var(--ws-border)]">
            <dt className="text-[11px] text-[var(--ws-text-subtle)]">Statut institutionnel</dt>
            <dd className="font-semibold text-[var(--ws-text)] mt-1">{statusLabel}</dd>
          </div>
          <div className="p-3 rounded-xl bg-[var(--ws-surface-muted)]/60 border border-[var(--ws-border)]">
            <dt className="text-[11px] text-[var(--ws-text-subtle)] flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 shrink-0" />
              Inscrit depuis
            </dt>
            <dd className="font-semibold text-[var(--ws-text)] mt-1 tabular-nums">
              {formatGabonDateTime(selfMember.created_at)}
            </dd>
          </div>
        </dl>
      </div>

      {/* Notification instantanée uniquement après validation effective par l'administration */}
      {liveVerifiedBanner && (
        <div
          role="status"
          className="p-4 rounded-xl bg-[#E6F4EC] dark:bg-[#132C20] border border-[#16A34A]/35 text-xs text-[#1B4332] dark:text-[#6EE7B7] flex items-start justify-between gap-3"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#16A34A]" />
            <p className="font-medium leading-relaxed">{liveVerifiedBanner.message}</p>
          </div>
          <button
            type="button"
            onClick={() => setLiveVerifiedBanner(null)}
            aria-label="Fermer la notification"
            className="p-1 rounded hover:bg-[#1B4332]/10 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {migrationPending && (
        <div className="p-4 rounded-xl bg-[#FEF3C7] dark:bg-[#3A2A08] border border-[#D97706]/30 text-xs text-[#9A6700] dark:text-[#F2CC60] flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <p>
            Le suivi des cotisations sera visible dès activation des migrations SQL financières par
            l’administration.
          </p>
        </div>
      )}

      {loadError && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-[#FCE8E6] dark:bg-[#3A1614] border border-[#DC2626]/30 text-xs text-[#8B261D] dark:text-[#FCA5A5] flex items-start gap-2.5"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <p>{loadError}</p>
        </div>
      )}

      {/* Cartes statistiques personnelles (7 indicateurs depuis l'enregistrement) */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3 text-xs tabular-nums">
        <div className="p-4 rounded-xl bg-[var(--ws-surface)] border border-[var(--ws-border)]">
          <p className="text-[var(--ws-text-subtle)]">Total attendu depuis l’inscription</p>
          <p className="font-serif text-2xl font-semibold text-[var(--ws-text)] mt-1">
            {formatFcfa(personalSummary.totalExpectedFcfa)}
          </p>
          <p className="text-[11px] text-[var(--ws-text-subtle)] mt-1">
            {personalSummary.totalMonthsElapsed} mois depuis{' '}
            {formatPeriodLabel(personalSummary.startYear, personalSummary.startMonth)}
          </p>
        </div>

        <div className="p-4 rounded-xl bg-[#E6F4EC]/75 dark:bg-[#132C20]/80 border border-[#1B4332]/25">
          <p className="text-[#1B4332] dark:text-[#6EE7B7] font-medium">Total effectivement versé</p>
          <p className="font-serif text-2xl font-semibold text-[#1B4332] dark:text-[#6EE7B7] mt-1">
            {formatFcfa(personalSummary.totalPaidFcfa)}
          </p>
          {personalSummary.totalPendingVerificationFcfa > 0 ? (
            <p className="text-[11px] text-[#9A6700] dark:text-[#F2CC60] mt-1">
              + {formatFcfa(personalSummary.totalPendingVerificationFcfa)} en attente de validation
            </p>
          ) : (
            <p className="text-[11px] text-[#1B4332]/80 dark:text-[#6EE7B7]/80 mt-1">
              Versements vérifiés uniquement
            </p>
          )}
        </div>

        <div className="p-4 rounded-xl bg-[var(--ws-surface)] border border-[var(--ws-border)]">
          <p className="text-[var(--ws-text-subtle)]">Montant restant à payer</p>
          <p
            className={`font-serif text-2xl font-semibold mt-1 ${
              personalSummary.totalRemainingFcfa > 0
                ? 'text-[#8B261D] dark:text-[#FCA5A5]'
                : 'text-[#1B4332] dark:text-[#6EE7B7]'
            }`}
          >
            {formatFcfa(personalSummary.totalRemainingFcfa)}
          </p>
          <p className="text-[11px] text-[var(--ws-text-subtle)] mt-1">
            {personalSummary.totalRemainingFcfa === 0 ? 'Compte entièrement à jour' : 'Solde cumulé dû'}
          </p>
        </div>

        <div className="p-4 rounded-xl bg-[var(--ws-surface)] border border-[var(--ws-border)]">
          <p className="text-[var(--ws-text-subtle)]">Dernier versement validé</p>
          <p className="font-serif text-2xl font-semibold text-[var(--ws-text)] mt-1">
            {personalSummary.lastPayment
              ? formatFcfa(personalSummary.lastPayment.amountFcfa)
              : 'Aucun'}
          </p>
          <p className="text-[11px] text-[var(--ws-text-subtle)] mt-1">
            {personalSummary.lastPayment
              ? `${formatShortDate(personalSummary.lastPayment.paymentDate)} · ${
                  PAYMENT_METHOD_SHORT_LABELS[personalSummary.lastPayment.paymentMethod]
                }`
              : 'En attente du premier paiement'}
          </p>
        </div>

        <div className="p-4 rounded-xl bg-[var(--ws-surface)] border border-[var(--ws-border)] flex items-center justify-between gap-2">
          <div>
            <p className="text-[var(--ws-text-subtle)]">Mois entièrement réglés</p>
            <p className="font-serif text-2xl font-semibold text-[#1B4332] dark:text-[#6EE7B7] mt-1">
              {personalSummary.fullyPaidMonthsCount}
            </p>
            <p className="text-[11px] text-[var(--ws-text-subtle)] mt-0.5">
              {personalSummary.paidOnTimeMonthsCount} à temps · {personalSummary.paidLateMonthsCount} tardif(s)
            </p>
          </div>
          <CheckCircle2 className="w-5 h-5 text-[#16A34A] shrink-0" />
        </div>

        <div className="p-4 rounded-xl bg-[var(--ws-surface)] border border-[var(--ws-border)] flex items-center justify-between gap-2">
          <div>
            <p className="text-[var(--ws-text-subtle)]">Mois partiellement réglés</p>
            <p className="font-serif text-2xl font-semibold text-[#9A6700] dark:text-[#F2CC60] mt-1">
              {personalSummary.partialMonthsCount}
            </p>
            <p className="text-[11px] text-[var(--ws-text-subtle)] mt-0.5">Complément attendu</p>
          </div>
          <Clock className="w-5 h-5 text-[#D97706] shrink-0" />
        </div>

        <div className="p-4 rounded-xl bg-[var(--ws-surface)] border border-[var(--ws-border)] flex items-center justify-between gap-2">
          <div>
            <p className="text-[var(--ws-text-subtle)]">Mois en retard</p>
            <p
              className={`font-serif text-2xl font-semibold mt-1 ${
                personalSummary.lateMonthsCount > 0
                  ? 'text-[#8B261D] dark:text-[#FCA5A5]'
                  : 'text-[var(--ws-text)]'
              }`}
            >
              {personalSummary.lateMonthsCount}
            </p>
            <p className="text-[11px] text-[var(--ws-text-subtle)] mt-0.5">
              Après le {settings.payment_deadline_day} du mois
            </p>
          </div>
          <AlertTriangle
            className={`w-5 h-5 shrink-0 ${
              personalSummary.lateMonthsCount > 0
                ? 'text-[#DC2626]'
                : 'text-[var(--ws-text-subtle)]'
            }`}
          />
        </div>

        <div className="p-4 rounded-xl bg-[#F8F1DC]/70 dark:bg-[#2F2612]/70 border border-[#A68438]/30 flex items-center justify-between gap-2">
          <div>
            <p className="text-[#7A5E1D] dark:text-[#E7CA7C]">Contributions cérémonies</p>
            <p className="font-serif text-2xl font-semibold text-[#7A5E1D] dark:text-[#E7CA7C] mt-1">
              {formatFcfa(personalSummary.totalEventContributionsFcfa)}
            </p>
            <p className="text-[11px] text-[#7A5E1D]/80 dark:text-[#E7CA7C]/80 mt-0.5">
              Distinct des cotisations mensuelles
            </p>
          </div>
          <Sparkles className="w-5 h-5 text-[#A68438] shrink-0" />
        </div>
      </div>

      {/* Barre de progression globale & Graphique simple d'évolution annuelle */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-5 bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-2xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-serif text-lg font-semibold text-[var(--ws-text)]">
                Progression de mes cotisations
              </h3>
              <span className="font-serif text-2xl font-semibold text-[#1B4332] dark:text-[#6EE7B7] tabular-nums">
                {personalSummary.progressPercent}%
              </span>
            </div>
            <p className="text-xs text-[var(--ws-text-muted)]">
              Cumul des versements validés par rapport au total attendu depuis votre inscription (
              {personalSummary.totalMonthsElapsed} mois).
            </p>
          </div>

          <div className="space-y-3">
            <div
              className="w-full h-3.5 rounded-full bg-[#EFECE4] dark:bg-[#252B33] overflow-hidden"
              role="progressbar"
              aria-valuenow={personalSummary.progressPercent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Progression des cotisations"
            >
              <div
                className="h-full rounded-full transition-all duration-500 ease-out"
                style={{
                  width: `${personalSummary.progressPercent}%`,
                  background:
                    personalSummary.progressPercent >= 100
                      ? '#16A34A'
                      : 'linear-gradient(90deg, #1B4332 0%, #A68438 100%)',
                }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] tabular-nums text-[var(--ws-text-subtle)]">
              <span>Versé : {formatFcfa(personalSummary.totalPaidFcfa)}</span>
              <span>Attendu : {formatFcfa(personalSummary.totalExpectedFcfa)}</span>
            </div>

            <div className="pt-3 border-t border-[var(--ws-border)] grid grid-cols-3 gap-2 text-center text-[11px]">
              <div className="p-2 rounded-lg bg-[#E6F4EC] dark:bg-[#132C20]">
                <p className="font-semibold text-[#1B4332] dark:text-[#6EE7B7] tabular-nums text-sm">
                  {personalSummary.fullyPaidMonthsCount}
                </p>
                <p className="text-[#1B4332]/80 dark:text-[#6EE7B7]/80">Réglés</p>
              </div>
              <div className="p-2 rounded-lg bg-[#FEF3C7] dark:bg-[#3A2A08]">
                <p className="font-semibold text-[#9A6700] dark:text-[#F2CC60] tabular-nums text-sm">
                  {personalSummary.partialMonthsCount}
                </p>
                <p className="text-[#9A6700]/80 dark:text-[#F2CC60]/80">Partiels</p>
              </div>
              <div className="p-2 rounded-lg bg-[#FCE8E6] dark:bg-[#3A1614]">
                <p className="font-semibold text-[#8B261D] dark:text-[#FCA5A5] tabular-nums text-sm">
                  {personalSummary.lateMonthsCount}
                </p>
                <p className="text-[#8B261D]/80 dark:text-[#FCA5A5]/80">En retard</p>
              </div>
            </div>
          </div>
        </div>

        {/* Graphique SVG mensuel simple et net (mobile & ordinateur) */}
        <div className="xl:col-span-7 bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-serif text-lg font-semibold text-[var(--ws-text)]">
                Évolution de mes paiements ({selectedYear})
              </h3>
              <p className="text-[11px] text-[var(--ws-text-subtle)]">
                Montant mensuel validé comparé à la cotisation de{' '}
                {formatFcfa(settings.monthly_dues_fcfa)}
              </p>
            </div>
            <select
              aria-label="Année du graphique"
              value={selectedYear}
              onChange={(e) => {
                const yr = Number(e.target.value);
                setSelectedYear(yr);
                if (historyYearFilter !== 'all') setHistoryYearFilter(String(yr));
              }}
              className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-1.5 text-xs tabular-nums"
            >
              {personalSummary.availableYears.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          <div className="overflow-x-auto pb-1">
            <svg
              viewBox="0 0 600 180"
              className="w-full min-w-[340px] h-[170px]"
              role="img"
              aria-label={`Graphique des cotisations mensuelles ${selectedYear}`}
            >
              {/* Ligne de référence 2 000 FCFA */}
              {(() => {
                const targetY = 140 - (settings.monthly_dues_fcfa / chartMax) * 110;
                return (
                  <g>
                    <line
                      x1="12"
                      y1={targetY}
                      x2="588"
                      y2={targetY}
                      stroke="#A68438"
                      strokeDasharray="4 4"
                      strokeWidth="1"
                      opacity="0.7"
                    />
                    <text
                      x="588"
                      y={Math.max(12, targetY - 4)}
                      textAnchor="end"
                      fontSize="9"
                      fill="#A68438"
                    >
                      {formatFcfa(settings.monthly_dues_fcfa)}
                    </text>
                  </g>
                );
              })()}

              {/* Ligne de base */}
              <line x1="12" y1="140" x2="588" y2="140" stroke="currentColor" opacity="0.15" />

              {annualSheet.rows.map((row, idx) => {
                const x = 18 + idx * 47.5;
                const barW = 28;
                const paidH = Math.max(
                  row.paidFcfa > 0 ? 4 : 0,
                  (row.paidFcfa / chartMax) * 110
                );
                const pendingH =
                  row.pendingVerificationFcfa > 0
                    ? Math.max(3, (row.pendingVerificationFcfa / chartMax) * 110)
                    : 0;
                const barFill = BAR_COLORS[row.status];
                const barY = 140 - paidH;
                return (
                  <g key={row.month}>
                    <title>
                      {`${formatPeriodLabel(row.year, row.month)} — Versé : ${formatFcfa(
                        row.paidFcfa
                      )}${
                        row.pendingVerificationFcfa > 0
                          ? ` (+ ${formatFcfa(row.pendingVerificationFcfa)} à vérifier)`
                          : ''
                      } · ${DUES_STATUS_META[row.status].label}`}
                    </title>
                    {/* Fond de colonne très léger */}
                    <rect
                      x={x}
                      y={30}
                      width={barW}
                      height={110}
                      rx={4}
                      fill="currentColor"
                      opacity={0.04}
                    />
                    {/* Barre en attente de validation */}
                    {pendingH > 0 && (
                      <rect
                        x={x}
                        y={Math.max(24, barY - pendingH)}
                        width={barW}
                        height={pendingH}
                        rx={3}
                        fill="#D97706"
                        opacity={0.35}
                      />
                    )}
                    {/* Barre validée */}
                    {paidH > 0 ? (
                      <rect x={x} y={barY} width={barW} height={paidH} rx={4} fill={barFill} />
                    ) : row.status === 'pending_regularization' ? (
                      <rect x={x} y={134} width={barW} height={6} rx={3} fill="#DC2626" opacity={0.7} />
                    ) : null}
                    <text
                      x={x + barW / 2}
                      y={158}
                      textAnchor="middle"
                      fontSize="10"
                      fill="currentColor"
                      opacity={0.7}
                    >
                      {MONTH_SHORT_FR[idx]}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-[var(--ws-text-subtle)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#1B4332]" /> Payé dans les délais
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#A68438]" /> Payé en retard
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#D97706]" /> Paiement partiel
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[#DC2626]" /> En attente de régularisation
            </span>
          </div>
        </div>
      </div>

      {/* Numéros officiels Airtel Money / Moov Money */}
      <OfficialPaymentChannelsCard settings={settings} compact />

      {/* Historique chronologique des cotisations (filtres année & statut) */}
      <div className="bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--ws-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-serif text-lg font-semibold text-[var(--ws-text)]">
              Historique chronologique des cotisations
            </h3>
            <p className="text-[11px] text-[var(--ws-text-subtle)]">
              {filteredHistoryRows.length} période(s) affichée(s) · Suivi individuel en temps réel
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filtrer par année"
              value={historyYearFilter}
              onChange={(e) => {
                const v = e.target.value;
                setHistoryYearFilter(v);
                if (v !== 'all') setSelectedYear(Number(v));
              }}
              className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-1.5 text-xs tabular-nums"
            >
              <option value="all">Depuis l’inscription</option>
              {personalSummary.availableYears.map((y) => (
                <option key={y} value={String(y)}>
                  Année {y}
                </option>
              ))}
            </select>

            <select
              aria-label="Filtrer par statut"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-1.5 text-xs"
            >
              {STATUS_FILTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {filteredHistoryRows.length === 0 ? (
          <div className="p-6 text-center text-xs text-[var(--ws-text-subtle)] space-y-2">
            <p>Aucune cotisation ne correspond à ce filtre.</p>
            {statusFilter !== 'all' && (
              <button
                type="button"
                onClick={() => setStatusFilter('all')}
                className="text-[#1B4332] dark:text-[#E2C374] font-medium hover:underline cursor-pointer"
              >
                Afficher tous les statuts
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Vue mobile Android (cartes compactes lisibles sans défilement horizontal forcé) */}
            <div className="sm:hidden divide-y divide-[var(--ws-border)]">
              {filteredHistoryRows.map((row) => {
                const meta = DUES_STATUS_META[row.status];
                return (
                  <div key={`${row.year}-${row.month}`} className="p-4 space-y-2.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-[var(--ws-text)]">
                          {formatPeriodLabel(row.year, row.month)}
                        </p>
                        <p className="font-mono text-[10px] text-[var(--ws-text-subtle)] mt-0.5">
                          {row.contributorReference ?? 'Réf. en attente'}
                        </p>
                      </div>
                      <span
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium ${meta.bgClass} ${meta.textClass}`}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                        {meta.label}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 tabular-nums bg-[var(--ws-surface-muted)]/50 rounded-lg p-2.5">
                      <div>
                        <p className="text-[10px] text-[var(--ws-text-subtle)]">Attendu</p>
                        <p className="font-medium">{formatFcfa(row.expectedFcfa)}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-[var(--ws-text-subtle)]">Versé</p>
                        <p className="font-semibold text-[#1B4332] dark:text-[#6EE7B7]">
                          {formatFcfa(row.paidFcfa)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-[var(--ws-text-subtle)]">Reste</p>
                        <p className="font-medium text-[#8B261D] dark:text-[#FCA5A5]">
                          {row.remainingFcfa > 0 ? formatFcfa(row.remainingFcfa) : '—'}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-[var(--ws-text-subtle)] tabular-nums">
                      <span>
                        Date : {row.lastPaymentDate ? formatShortDate(row.lastPaymentDate) : '—'}
                      </span>
                      {row.pendingVerificationFcfa > 0 && (
                        <span className="text-[#9A6700] dark:text-[#F2CC60] font-medium">
                          + {formatFcfa(row.pendingVerificationFcfa)} à vérifier
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Vue tablette / ordinateur */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[var(--ws-surface-muted)] text-[var(--ws-text-muted)]">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">Référence</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Mois concerné</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Attendu</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Versé</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Reste à payer</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Date du versement</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Statut</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ws-border)] tabular-nums">
                  {filteredHistoryRows.map((row) => {
                    const meta = DUES_STATUS_META[row.status];
                    return (
                      <tr
                        key={`${row.year}-${row.month}`}
                        className="hover:bg-[var(--ws-surface-muted)]/45 transition-colors"
                      >
                        <td className="px-4 py-3 font-mono text-[11px] text-[#1B4332] dark:text-[#E2C374] whitespace-nowrap">
                          {row.contributorReference ?? '—'}
                        </td>
                        <td className="px-4 py-3 font-medium whitespace-nowrap">
                          {formatPeriodLabel(row.year, row.month)}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {formatFcfa(row.expectedFcfa)}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-[#1B4332] dark:text-[#6EE7B7] whitespace-nowrap">
                          {formatFcfa(row.paidFcfa)}
                          {row.pendingVerificationFcfa > 0 && (
                            <span className="block text-[10px] font-normal text-[#9A6700] dark:text-[#F2CC60]">
                              + {formatFcfa(row.pendingVerificationFcfa)} à vérifier
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          {row.remainingFcfa > 0 ? (
                            <span className="text-[#8B261D] dark:text-[#FCA5A5] font-medium">
                              {formatFcfa(row.remainingFcfa)}
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {row.lastPaymentDate ? formatShortDate(row.lastPaymentDate) : '—'}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium ${meta.bgClass} ${meta.textClass}`}
                          >
                            <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
                            {meta.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Détail des versements : séparation claire Cotisations ordinaires / Cérémonies */}
      <div className="bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--ws-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="font-serif text-lg font-semibold text-[var(--ws-text)]">
              Détail de mes versements
            </h3>
            <p className="text-[11px] text-[var(--ws-text-subtle)]">
              Séparation stricte entre vos cotisations mensuelles ordinaires et vos contributions
              exceptionnelles aux cérémonies
            </p>
          </div>

          <div className="inline-flex rounded-xl bg-[var(--ws-surface-muted)] p-1 border border-[var(--ws-border)] self-start sm:self-auto">
            <button
              type="button"
              onClick={() => setPaymentTab('ordinary')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                paymentTab === 'ordinary'
                  ? 'bg-[#1B4332] text-[#F8F6F0]'
                  : 'text-[var(--ws-text-muted)] hover:text-[var(--ws-text)]'
              }`}
            >
              <Wallet className="w-3.5 h-3.5" />
              Cotisations ({payments.length})
            </button>
            <button
              type="button"
              onClick={() => setPaymentTab('ceremonies')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                paymentTab === 'ceremonies'
                  ? 'bg-[#A68438] text-[#FFFFFF]'
                  : 'text-[var(--ws-text-muted)] hover:text-[var(--ws-text)]'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              Cérémonies ({eventContributions.length})
            </button>
          </div>
        </div>

        {paymentTab === 'ordinary' ? (
          payments.length === 0 ? (
            <p className="p-6 text-xs text-[var(--ws-text-subtle)] text-center">
              Aucun versement de cotisation ordinaire enregistré sur votre compte pour le moment.
            </p>
          ) : (
            <>
              {/* Mobile cards */}
              <div className="sm:hidden divide-y divide-[var(--ws-border)]">
                {payments.map((p) => {
                  const recStatus = p.reconciliation_status ?? 'pending_verification';
                  const recMeta = RECONCILIATION_STATUS_META[recStatus];
                  const periodsLabel = getPaymentCoveredPeriodsLabel(p.id, allocations);
                  return (
                    <div
                      key={p.id}
                      className={`p-4 space-y-2 text-xs ${
                        p.status === 'voided' ? 'opacity-60 line-through' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-[var(--ws-text)] tabular-nums">
                            {formatFcfa(p.total_amount_fcfa)}
                          </p>
                          <p className="text-[11px] text-[var(--ws-text-subtle)]">
                            Reçu {formatShortDate(p.payment_date)} ·{' '}
                            {PAYMENT_METHOD_SHORT_LABELS[p.payment_method]}
                          </p>
                        </div>
                        <span
                          className={`text-[11px] font-medium ${
                            p.status === 'voided' ? 'text-[var(--ws-text-subtle)]' : recMeta.textClass
                          }`}
                        >
                          {p.status === 'voided' ? 'Annulé' : recMeta.label}
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--ws-text-muted)]">
                        Période(s) : <strong className="text-[var(--ws-text)]">{periodsLabel}</strong>
                      </p>
                      <p className="font-mono text-[10px] text-[var(--ws-text-subtle)]">
                        {p.receipt_number}
                        {p.transaction_reference ? ` · Réf. op. : ${p.transaction_reference}` : ''}
                      </p>
                    </div>
                  );
                })}
              </div>

              {/* Desktop table */}
              <div className="hidden sm:block overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-[var(--ws-surface-muted)] text-[var(--ws-text-muted)]">
                    <tr>
                      <th className="text-left px-4 py-2.5 font-semibold">Date de réception</th>
                      <th className="text-right px-4 py-2.5 font-semibold">Montant</th>
                      <th className="text-left px-4 py-2.5 font-semibold">Mode de réception</th>
                      <th className="text-left px-4 py-2.5 font-semibold">Période(s) concernée(s)</th>
                      <th className="text-left px-4 py-2.5 font-semibold">Référence d’opération</th>
                      <th className="text-left px-4 py-2.5 font-semibold">Statut de validation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--ws-border)] tabular-nums">
                    {payments.map((p) => {
                      const recStatus = p.reconciliation_status ?? 'pending_verification';
                      const recMeta = RECONCILIATION_STATUS_META[recStatus];
                      const periodsLabel = getPaymentCoveredPeriodsLabel(p.id, allocations);
                      return (
                        <tr
                          key={p.id}
                          className={
                            p.status === 'voided'
                              ? 'opacity-55 line-through'
                              : 'hover:bg-[var(--ws-surface-muted)]/45'
                          }
                        >
                          <td className="px-4 py-3 whitespace-nowrap">
                            {formatShortDate(p.payment_date)}
                          </td>
                          <td className="px-4 py-3 text-right font-semibold whitespace-nowrap">
                            {formatFcfa(p.total_amount_fcfa)}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            {PAYMENT_METHOD_SHORT_LABELS[p.payment_method]}
                          </td>
                          <td className="px-4 py-3">{periodsLabel}</td>
                          <td className="px-4 py-3 font-mono text-[11px] whitespace-nowrap">
                            {p.transaction_reference || p.receipt_number}
                            {p.transaction_reference && (
                              <span className="block text-[10px] text-[var(--ws-text-subtle)]">
                                {p.receipt_number}
                              </span>
                            )}
                          </td>
                          <td
                            className={`px-4 py-3 font-medium whitespace-nowrap ${
                              p.status === 'voided' ? 'text-[var(--ws-text-subtle)]' : recMeta.textClass
                            }`}
                          >
                            {p.status === 'voided' ? 'Annulé' : recMeta.label}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )
        ) : eventContributionsPending ? (
          <p className="p-6 text-xs text-[#9A6700] dark:text-[#F2CC60] text-center">
            L’affichage des contributions aux cérémonies sera activé dès l’exécution de la migration
            SQL de confidentialité membre (202701050001).
          </p>
        ) : eventContributions.length === 0 ? (
          <p className="p-6 text-xs text-[var(--ws-text-subtle)] text-center">
            Aucune contribution exceptionnelle aux cérémonies enregistrée à votre nom.
          </p>
        ) : (
          <>
            {/* Mobile cards */}
            <div className="sm:hidden divide-y divide-[var(--ws-border)]">
              {eventContributions.map((c) => {
                const recStatus = c.reconciliation_status ?? 'pending_verification';
                const recMeta = RECONCILIATION_STATUS_META[recStatus];
                return (
                  <div
                    key={c.id}
                    className={`p-4 space-y-2 text-xs ${
                      c.status === 'voided' ? 'opacity-60 line-through' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-[var(--ws-text)]">
                          {c.event_title || 'Cérémonie institutionnelle'}
                        </p>
                        <p className="text-[11px] text-[var(--ws-text-subtle)] tabular-nums">
                          {formatShortDate(c.contribution_date)} ·{' '}
                          {PAYMENT_METHOD_SHORT_LABELS[c.payment_method]}
                        </p>
                      </div>
                      <span className="font-semibold tabular-nums text-[#7A5E1D] dark:text-[#E7CA7C]">
                        {formatFcfa(c.amount_fcfa)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-mono text-[10px] text-[var(--ws-text-subtle)]">
                        {c.transaction_reference || c.reference_number}
                      </span>
                      <span
                        className={`font-medium ${
                          c.status === 'voided' ? 'text-[var(--ws-text-subtle)]' : recMeta.textClass
                        }`}
                      >
                        {c.status === 'voided' ? 'Annulé' : recMeta.label}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop table */}
            <div className="hidden sm:block overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-[var(--ws-surface-muted)] text-[var(--ws-text-muted)]">
                  <tr>
                    <th className="text-left px-4 py-2.5 font-semibold">Date de réception</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Cérémonie / événement</th>
                    <th className="text-right px-4 py-2.5 font-semibold">Montant</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Mode de réception</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Référence d’opération</th>
                    <th className="text-left px-4 py-2.5 font-semibold">Statut de validation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--ws-border)] tabular-nums">
                  {eventContributions.map((c) => {
                    const recStatus = c.reconciliation_status ?? 'pending_verification';
                    const recMeta = RECONCILIATION_STATUS_META[recStatus];
                    return (
                      <tr
                        key={c.id}
                        className={
                          c.status === 'voided'
                            ? 'opacity-55 line-through'
                            : 'hover:bg-[var(--ws-surface-muted)]/45'
                        }
                      >
                        <td className="px-4 py-3 whitespace-nowrap">
                          {formatShortDate(c.contribution_date)}
                        </td>
                        <td className="px-4 py-3 font-medium">
                          {c.event_title || 'Cérémonie institutionnelle'}
                        </td>
                        <td className="px-4 py-3 text-right font-semibold text-[#7A5E1D] dark:text-[#E7CA7C] whitespace-nowrap">
                          {formatFcfa(c.amount_fcfa)}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          {PAYMENT_METHOD_SHORT_LABELS[c.payment_method]}
                        </td>
                        <td className="px-4 py-3 font-mono text-[11px] whitespace-nowrap">
                          {c.transaction_reference || c.reference_number}
                          {c.transaction_reference && (
                            <span className="block text-[10px] text-[var(--ws-text-subtle)]">
                              {c.reference_number}
                            </span>
                          )}
                        </td>
                        <td
                          className={`px-4 py-3 font-medium whitespace-nowrap ${
                            c.status === 'voided' ? 'text-[var(--ws-text-subtle)]' : recMeta.textClass
                          }`}
                        >
                          {c.status === 'voided' ? 'Annulé' : recMeta.label}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Note de confidentialité en lecture seule */}
      <p className="text-[11px] text-[var(--ws-text-subtle)] text-center leading-relaxed">
        Cet espace est strictement personnel et en lecture seule. Pour toute question ou correction
        concernant un versement, veuillez contacter la trésorerie de MUNE NDAHU MAHANG /
        C.I.T.R.A.B.
      </p>

      {showSheet && (
        <MemberFinanceSheetModal
          member={selfMember}
          contributorReference={contributorReference}
          payments={payments}
          allocations={allocations}
          year={selectedYear}
          settings={settings}
          onClose={() => setShowSheet(false)}
        />
      )}
    </div>
  );
};
