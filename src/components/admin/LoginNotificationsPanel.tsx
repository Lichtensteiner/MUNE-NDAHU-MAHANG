import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Mail,
  RefreshCw,
  RotateCw,
  Save,
  Send,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  DEFAULT_ADMIN_ALERT_EMAIL,
  fetchAuthNotificationStats,
  fetchLoginAlertServiceStatus,
  fetchLoginNotificationEvents,
  isValidAlertEmail,
  retryNotificationEvent,
  sendTestLoginAlert,
} from '../../services/loginNotificationService';
import { saveSettingWithConflictCheck } from '../../services/settingsService';
import type {
  AuthNotificationStats,
  LoginAlertServiceStatus,
  LoginNotificationEvent,
  LoginNotificationStatus,
  SiteSetting,
} from '../../types/domain';
import { formatGabonDateTime } from '../../utils/formatters';

interface LoginNotificationsPanelProps {
  adminId: string;
  settings: SiteSetting[];
  isAdministrator: boolean;
  onRefreshSettings: () => Promise<void>;
  onFeedback: (msg: { type: 'ok' | 'err'; text: string } | null) => void;
}

const ALERT_SETTING_KEYS = {
  enabled: 'login_alerts_enabled',
  recipientEmail: 'login_alerts_recipient_email',
} as const;

const STATUS_STYLE: Record<LoginNotificationStatus, string> = {
  sent: 'bg-[#1B4332]/12 text-[#1B4332] dark:bg-[#1B4332]/30 dark:text-[#A3D9B1] border-[#1B4332]/30',
  pending: 'bg-[#A68438]/12 text-[#7A5D1F] dark:bg-[#A68438]/25 dark:text-[#E2C275] border-[#A68438]/35',
  skipped: 'bg-[#5C4033]/10 text-[#5C4033] dark:bg-[#2C3F33]/50 dark:text-[#C9C2B2] border-[#5C4033]/25',
  failed: 'bg-[#8B261D]/10 text-[#8B261D] dark:bg-[#8B261D]/25 dark:text-[#F4A79E] border-[#8B261D]/30',
};

const EVENT_TYPE_LABEL: Record<string, string> = {
  signup_google: 'Inscription (Google)',
  signup_email: 'Inscription (e-mail)',
  login_google: 'Connexion (Google)',
  login_email: 'Connexion (e-mail)',
  login: 'Connexion',
  signup_login: 'Inscription',
  oauth_login: 'Connexion (Google)',
  test_alert: 'Test administrateur',
};

function getSettingBool(settings: SiteSetting[], key: string, fallback: boolean): boolean {
  const found = settings.find((s) => s.key === key);
  if (!found) return fallback;
  const val = found.value.trim().toLowerCase();
  if (val === 'true' || val === '1' || val === 'yes' || val === 'oui') return true;
  if (val === 'false' || val === '0' || val === 'no' || val === 'non') return false;
  return fallback;
}

function getSettingString(settings: SiteSetting[], key: string, fallback = ''): string {
  return settings.find((s) => s.key === key)?.value ?? fallback;
}

function deriveCategory(ev: LoginNotificationEvent): 'signup' | 'login' | 'test' {
  if (ev.event_category) return ev.event_category;
  if (ev.event_type === 'test_alert') return 'test';
  if (
    ev.event_type === 'signup_email' ||
    ev.event_type === 'signup_google' ||
    ev.event_type === 'signup_login'
  ) {
    return 'signup';
  }
  return 'login';
}

export const LoginNotificationsPanel: React.FC<LoginNotificationsPanelProps> = ({
  adminId,
  settings,
  isAdministrator,
  onRefreshSettings,
  onFeedback,
}) => {
  const { t } = useTranslation();

  const [events, setEvents] = useState<LoginNotificationEvent[]>([]);
  const [stats, setStats] = useState<AuthNotificationStats | null>(null);
  const [migrationPending, setMigrationPending] = useState(false);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [serviceStatus, setServiceStatus] = useState<LoginAlertServiceStatus | null>(null);
  const [checkingService, setCheckingService] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | 'sent' | 'failed'>('all');

  const [enabled, setEnabled] = useState(() =>
    getSettingBool(settings, ALERT_SETTING_KEYS.enabled, true)
  );
  const [recipientEmail, setRecipientEmail] = useState(() =>
    getSettingString(settings, ALERT_SETTING_KEYS.recipientEmail, DEFAULT_ADMIN_ALERT_EMAIL) ||
    DEFAULT_ADMIN_ALERT_EMAIL
  );

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);

  useEffect(() => {
    setEnabled(getSettingBool(settings, ALERT_SETTING_KEYS.enabled, true));
    setRecipientEmail(
      getSettingString(settings, ALERT_SETTING_KEYS.recipientEmail, DEFAULT_ADMIN_ALERT_EMAIL) ||
        DEFAULT_ADMIN_ALERT_EMAIL
    );
  }, [settings]);

  const loadEvents = useCallback(async () => {
    setLoadingEvents(true);
    try {
      const [result, statsRes] = await Promise.all([
        fetchLoginNotificationEvents(50),
        fetchAuthNotificationStats(30),
      ]);
      setEvents(result.events);
      setMigrationPending(result.migrationPending);
      setStats(statsRes);
    } finally {
      setLoadingEvents(false);
    }
  }, []);

  const checkService = useCallback(async () => {
    setCheckingService(true);
    try {
      const status = await fetchLoginAlertServiceStatus();
      setServiceStatus(status);
    } finally {
      setCheckingService(false);
    }
  }, []);

  useEffect(() => {
    void loadEvents();
    void checkService();
  }, [loadEvents, checkService]);

  const filteredEvents = useMemo(() => {
    if (statusFilter === 'all') return events;
    return events.filter((ev) => ev.notification_status === statusFilter);
  }, [events, statusFilter]);

  const effectiveStats = useMemo<AuthNotificationStats>(() => {
    if (stats) return stats;
    const authEvents = events.filter((e) => deriveCategory(e) !== 'test');
    return {
      total_signups: authEvents.filter((e) => deriveCategory(e) === 'signup').length,
      total_logins: authEvents.filter((e) => deriveCategory(e) === 'login').length,
    };
  }, [stats, events]);

  const hasAlertSettingsInDb = useMemo(
    () => settings.some((s) => s.key === ALERT_SETTING_KEYS.enabled),
    [settings]
  );

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdministrator) {
      onFeedback({
        type: 'err',
        text: 'Seul un administrateur peut modifier ces paramètres.',
      });
      return;
    }

    const trimmedEmail = recipientEmail.trim();
    if (!isValidAlertEmail(trimmedEmail)) {
      onFeedback({
        type: 'err',
        text: 'Adresse e-mail destinataire invalide (ex. ludo.consulting3@gmail.com).',
      });
      return;
    }

    if (!hasAlertSettingsInDb) {
      onFeedback({
        type: 'err',
        text: 'Exécutez d’abord les migrations SQL 202612210001 et 202612250001 dans Supabase.',
      });
      return;
    }

    setSaving(true);
    onFeedback(null);
    try {
      const updates = [
        { key: ALERT_SETTING_KEYS.enabled, value: enabled ? 'true' : 'false' },
        { key: ALERT_SETTING_KEYS.recipientEmail, value: trimmedEmail },
      ];

      let conflictDetected = false;
      for (const item of updates) {
        const current = settings.find((s) => s.key === item.key);
        if (!current) continue;
        if ((current.value ?? '').trim() === item.value) continue;
        const outcome = await saveSettingWithConflictCheck({
          userId: adminId,
          key: item.key,
          value: item.value,
          expectedVersion: current.version ?? 1,
          note: 'Mise à jour notifications e-mail',
        });
        if (outcome.status === 'conflict') conflictDetected = true;
      }

      await onRefreshSettings();

      if (conflictDetected) {
        onFeedback({
          type: 'err',
          text: 'Un paramètre a été modifié simultanément. Les valeurs actuelles ont été rechargées.',
        });
      } else {
        onFeedback({
          type: 'ok',
          text: 'Paramètres de notification enregistrés.',
        });
      }
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erreur lors de la sauvegarde.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSendTest = async () => {
    setTesting(true);
    onFeedback(null);
    try {
      const result = await sendTestLoginAlert();
      onFeedback({ type: result.ok ? 'ok' : 'err', text: result.message });
      await loadEvents();
    } finally {
      setTesting(false);
    }
  };

  const handleRetryEvent = async (eventId: string) => {
    setRetryingId(eventId);
    onFeedback(null);
    try {
      const res = await retryNotificationEvent(eventId);
      onFeedback({ type: res.ok ? 'ok' : 'err', text: res.message });
      await loadEvents();
    } finally {
      setRetryingId(null);
    }
  };

  const getStatusLabel = (status: LoginNotificationStatus) => {
    switch (status) {
      case 'sent':
        return 'Envoyé';
      case 'failed':
        return 'Échec';
      case 'pending':
        return 'En attente';
      case 'skipped':
        return 'Ignoré';
    }
  };

  const serviceReady = Boolean(
    serviceStatus?.available && serviceStatus.apiKeyConfigured && serviceStatus.fromConfigured
  );

  return (
    <div className="space-y-5">
      {/* 2 compteurs essentiels : inscriptions & connexions */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] p-4">
          <div className="flex items-center justify-between text-xs text-[#5C4033] dark:text-[#C9C2B2]">
            <span>Nouvelles inscriptions (30 j.)</span>
            <UserPlus className="w-4 h-4 text-[#1B4332] dark:text-[#A3D9B1]" />
          </div>
          <p className="font-serif text-3xl font-semibold text-[#111411] dark:text-[#F8F6F0] mt-1">
            {effectiveStats.total_signups}
          </p>
        </div>

        <div className="rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] p-4">
          <div className="flex items-center justify-between text-xs text-[#5C4033] dark:text-[#C9C2B2]">
            <span>Connexions (30 j.)</span>
            <Users className="w-4 h-4 text-[#A68438]" />
          </div>
          <p className="font-serif text-3xl font-semibold text-[#111411] dark:text-[#F8F6F0] mt-1">
            {effectiveStats.total_logins}
          </p>
        </div>
      </div>

      {/* Configuration simplifiée */}
      <div className="rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Mail className="w-5 h-5 text-[#A68438]" />
              <h3 className="font-serif text-lg font-semibold text-[#111411] dark:text-[#F8F6F0]">
                Notifications par e-mail
              </h3>
            </div>
            <p className="text-xs text-[#5C4033] dark:text-[#C9C2B2]">
              Envoi automatique via Resend pour chaque nouvelle inscription et chaque connexion (Google ou e-mail).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                void checkService();
                void loadEvents();
              }}
              disabled={checkingService || loadingEvents}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] text-xs font-medium text-[#111411] dark:text-[#F8F6F0] hover:bg-[#EFECE4] dark:hover:bg-[#1E261E] transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${checkingService || loadingEvents ? 'animate-spin' : ''}`}
              />
              <span>{t('common.refresh')}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleSendTest()}
              disabled={testing || !isAdministrator}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#1B4332] hover:bg-[#143326] text-[#F8F6F0] text-xs font-medium transition-colors cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5 text-[#A68438]" />
              <span>{testing ? 'Envoi…' : 'Envoyer un test'}</span>
            </button>
          </div>
        </div>

        {/* Indicateur d'état concis */}
        <div
          className={`rounded-lg border px-3.5 py-2.5 flex items-center gap-2 text-xs ${
            serviceReady
              ? 'bg-[#1B4332]/8 border-[#1B4332]/30 text-[#1B4332] dark:text-[#A3D9B1]'
              : 'bg-[#A68438]/10 border-[#A68438]/35 text-[#5C4033] dark:text-[#E2C275]'
          }`}
        >
          {serviceReady ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : serviceStatus?.available ? (
            <Clock className="w-4 h-4 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          )}
          <span>
            {serviceReady
              ? 'Service Resend prêt.'
              : serviceStatus?.available
                ? 'Configuration Resend incomplète côté Supabase (clé API ou adresse expéditrice manquante).'
                : serviceStatus?.diagnostic ?? 'Fonction serveur notify-admin-login non disponible.'}
          </span>
        </div>

        {(migrationPending || !hasAlertSettingsInDb) && (
          <div className="rounded-lg border border-[#A68438]/45 bg-[#A68438]/10 px-3.5 py-2.5 text-xs text-[#5C4033] dark:text-[#E2C275] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 text-[#A68438]" />
            <span>
              Exécutez les migrations SQL <code className="font-mono">202612210001</code> et{' '}
              <code className="font-mono">202612250001</code> dans Supabase.
            </span>
          </div>
        )}

        <form onSubmit={(e) => void handleSaveConfig(e)} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#111411] dark:text-[#F8F6F0]">
                Adresse destinataire
              </span>
              <input
                type="email"
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                disabled={!isAdministrator}
                placeholder={DEFAULT_ADMIN_ALERT_EMAIL}
                className="w-full px-3 py-2 text-xs rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411] text-[#111411] dark:text-[#F8F6F0] focus:outline-none focus:ring-2 focus:ring-[#A68438]/50 disabled:opacity-60"
              />
            </label>

            <label className="flex items-center gap-2.5 p-2.5 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0]/60 dark:bg-[#111411]/60 cursor-pointer h-[34px]">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                disabled={!isAdministrator}
                className="accent-[#1B4332]"
              />
              <span className="text-xs text-[#111411] dark:text-[#F8F6F0]">
                Activer les notifications par e-mail
              </span>
            </label>
          </div>

          {isAdministrator && (
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#111411] dark:bg-[#A68438] hover:bg-[#1B4332] dark:hover:bg-[#8E6F2D] text-[#F8F6F0] dark:text-[#111411] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Sauvegarde…' : 'Enregistrer'}</span>
              </button>
            </div>
          )}
        </form>
      </div>

      {/* Historique des dernières notifications */}
      <div className="rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <h4 className="font-serif text-base font-semibold text-[#111411] dark:text-[#F8F6F0]">
            Dernières notifications ({filteredEvents.length})
          </h4>
          <div className="flex items-center gap-1.5">
            {(['all', 'sent', 'failed'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-medium border transition-colors cursor-pointer ${
                  statusFilter === st
                    ? 'bg-[#1B4332] text-[#F8F6F0] border-[#1B4332]'
                    : 'border-[#DFDAD0] dark:border-[#2C3F33] text-[#5C4033] dark:text-[#C9C2B2] hover:bg-[#EFECE4] dark:hover:bg-[#1E261E]'
                }`}
              >
                {st === 'all' ? 'Tous' : st === 'sent' ? 'Envoyés' : 'Échecs'}
              </button>
            ))}
          </div>
        </div>

        {loadingEvents ? (
          <p className="text-xs text-[#5C4033] dark:text-[#C9C2B2] py-6 text-center">
            {t('common.loading')}
          </p>
        ) : filteredEvents.length === 0 ? (
          <div className="text-xs text-[#5C4033] dark:text-[#C9C2B2] py-8 text-center border border-dashed border-[#DFDAD0] dark:border-[#2C3F33] rounded-lg">
            Aucune notification enregistrée.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#DFDAD0] dark:border-[#2C3F33] text-[#5C4033] dark:text-[#C9C2B2]">
                  <th className="py-2.5 pr-3 font-semibold whitespace-nowrap">Date & heure</th>
                  <th className="py-2.5 pr-3 font-semibold">Utilisateur</th>
                  <th className="py-2.5 pr-3 font-semibold whitespace-nowrap">Méthode</th>
                  <th className="py-2.5 pr-3 font-semibold whitespace-nowrap">Événement</th>
                  <th className="py-2.5 pr-3 font-semibold whitespace-nowrap">Statut</th>
                  <th className="py-2.5 font-semibold">Action / Détail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE4] dark:divide-[#243028]">
                {filteredEvents.map((ev) => {
                  const canRetry =
                    isAdministrator &&
                    (ev.notification_status === 'failed' || ev.notification_status === 'pending');
                  return (
                    <tr key={ev.id} className="align-top">
                      <td className="py-2.5 pr-3 whitespace-nowrap text-[#5C4033] dark:text-[#C9C2B2]">
                        {formatGabonDateTime(ev.occurred_at)}
                      </td>
                      <td className="py-2.5 pr-3">
                        <p className="font-medium text-[#111411] dark:text-[#F8F6F0]">
                          {ev.user_name || 'Utilisateur'}
                        </p>
                        <p className="text-[11px] text-[#5C4033] dark:text-[#C9C2B2]">
                          {ev.user_email || '—'}
                        </p>
                        <p className="text-[10px] font-mono text-[#78655A] dark:text-[#A8A093]">
                          {ev.user_id.slice(0, 8)}…
                        </p>
                      </td>
                      <td className="py-2.5 pr-3 whitespace-nowrap text-[11px] text-[#5C4033] dark:text-[#C9C2B2]">
                        {ev.auth_provider.toLowerCase() === 'google' ? 'Google' : 'e-mail'}
                      </td>
                      <td className="py-2.5 pr-3 whitespace-nowrap text-[#111411] dark:text-[#F8F6F0]">
                        {EVENT_TYPE_LABEL[ev.event_type] ?? ev.event_type}
                      </td>
                      <td className="py-2.5 pr-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium ${
                            STATUS_STYLE[ev.notification_status]
                          }`}
                        >
                          {ev.notification_status === 'sent' && <CheckCircle2 className="w-3 h-3" />}
                          {ev.notification_status === 'failed' && <XCircle className="w-3 h-3" />}
                          {ev.notification_status === 'pending' && <Clock className="w-3 h-3" />}
                          {getStatusLabel(ev.notification_status)}
                        </span>
                      </td>
                      <td className="py-2.5 text-[11px] text-[#5C4033] dark:text-[#C9C2B2] max-w-xs break-words space-y-1.5">
                        <p>
                          {ev.error_detail
                            ? ev.error_detail
                            : ev.recipient_email
                              ? `→ ${ev.recipient_email}`
                              : '—'}
                        </p>
                        {canRetry && (
                          <button
                            type="button"
                            disabled={retryingId === ev.id}
                            onClick={() => void handleRetryEvent(ev.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#A68438]/50 text-[#7A5D1F] dark:text-[#E2C275] hover:bg-[#A68438]/10 text-[10px] font-medium cursor-pointer disabled:opacity-50"
                          >
                            <RotateCw
                              className={`w-3 h-3 ${retryingId === ev.id ? 'animate-spin' : ''}`}
                            />
                            <span>Réessayer</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
