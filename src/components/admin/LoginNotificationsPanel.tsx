import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Mail,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  fetchLoginAlertServiceStatus,
  fetchLoginNotificationEvents,
  isValidAlertEmail,
  sendTestLoginAlert,
} from '../../services/loginNotificationService';
import { saveSettingWithConflictCheck } from '../../services/settingsService';
import type {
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
  newLoginsEnabled: 'login_alerts_new_logins_enabled',
  adminLoginsEnabled: 'login_alerts_admin_logins_enabled',
  cooldownSeconds: 'login_alerts_cooldown_seconds',
} as const;

const STATUS_STYLE: Record<LoginNotificationStatus, string> = {
  sent: 'bg-[#1B4332]/12 text-[#1B4332] dark:bg-[#1B4332]/30 dark:text-[#A3D9B1] border-[#1B4332]/30',
  pending: 'bg-[#A68438]/12 text-[#7A5D1F] dark:bg-[#A68438]/25 dark:text-[#E2C275] border-[#A68438]/35',
  skipped: 'bg-[#5C4033]/10 text-[#5C4033] dark:bg-[#2C3F33]/50 dark:text-[#C9C2B2] border-[#5C4033]/25',
  failed: 'bg-[#8B261D]/10 text-[#8B261D] dark:bg-[#8B261D]/25 dark:text-[#F4A79E] border-[#8B261D]/30',
};

const EVENT_TYPE_LABEL: Record<string, string> = {
  login: 'Connexion',
  signup_login: 'Inscription + connexion',
  oauth_login: 'Connexion Google',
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

export const LoginNotificationsPanel: React.FC<LoginNotificationsPanelProps> = ({
  adminId,
  settings,
  isAdministrator,
  onRefreshSettings,
  onFeedback,
}) => {
  const { t } = useTranslation();

  const [events, setEvents] = useState<LoginNotificationEvent[]>([]);
  const [migrationPending, setMigrationPending] = useState(false);
  const [loadingEvents, setLoadingEvents] = useState(true);
  const [serviceStatus, setServiceStatus] = useState<LoginAlertServiceStatus | null>(null);
  const [checkingService, setCheckingService] = useState(false);
  const [statusFilter, setStatusFilter] = useState<'all' | LoginNotificationStatus>('all');

  const [enabled, setEnabled] = useState(() =>
    getSettingBool(settings, ALERT_SETTING_KEYS.enabled, true)
  );
  const [recipientEmail, setRecipientEmail] = useState(() =>
    getSettingString(settings, ALERT_SETTING_KEYS.recipientEmail, '')
  );
  const [newLoginsEnabled, setNewLoginsEnabled] = useState(() =>
    getSettingBool(settings, ALERT_SETTING_KEYS.newLoginsEnabled, true)
  );
  const [adminLoginsEnabled, setAdminLoginsEnabled] = useState(() =>
    getSettingBool(settings, ALERT_SETTING_KEYS.adminLoginsEnabled, false)
  );
  const [cooldownSeconds, setCooldownSeconds] = useState(() =>
    getSettingString(settings, ALERT_SETTING_KEYS.cooldownSeconds, '120')
  );

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    setEnabled(getSettingBool(settings, ALERT_SETTING_KEYS.enabled, true));
    setRecipientEmail(getSettingString(settings, ALERT_SETTING_KEYS.recipientEmail, ''));
    setNewLoginsEnabled(getSettingBool(settings, ALERT_SETTING_KEYS.newLoginsEnabled, true));
    setAdminLoginsEnabled(getSettingBool(settings, ALERT_SETTING_KEYS.adminLoginsEnabled, false));
    setCooldownSeconds(getSettingString(settings, ALERT_SETTING_KEYS.cooldownSeconds, '120'));
  }, [settings]);

  const loadEvents = useCallback(async () => {
    setLoadingEvents(true);
    try {
      const result = await fetchLoginNotificationEvents(50);
      setEvents(result.events);
      setMigrationPending(result.migrationPending);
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
    return events.filter((e) => e.notification_status === statusFilter);
  }, [events, statusFilter]);

  const hasAlertSettingsInDb = useMemo(
    () => settings.some((s) => s.key === ALERT_SETTING_KEYS.enabled),
    [settings]
  );

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdministrator) {
      onFeedback({
        type: 'err',
        text: 'Seul un administrateur peut modifier la configuration des alertes par e-mail.',
      });
      return;
    }

    const trimmedEmail = recipientEmail.trim();
    if (trimmedEmail && !isValidAlertEmail(trimmedEmail)) {
      onFeedback({
        type: 'err',
        text: 'Adresse e-mail destinataire invalide. Vérifiez le format (ex: admin@domaine.org).',
      });
      return;
    }

    const parsedCooldown = Math.max(30, Math.min(3600, Number.parseInt(cooldownSeconds, 10) || 120));

    if (!hasAlertSettingsInDb) {
      onFeedback({
        type: 'err',
        text: 'Exécutez d’abord la migration SQL 202612210001_login_notifications_and_i18n.sql dans Supabase.',
      });
      return;
    }

    setSaving(true);
    onFeedback(null);
    try {
      const updates: Array<{ key: string; value: string }> = [
        { key: ALERT_SETTING_KEYS.enabled, value: enabled ? 'true' : 'false' },
        { key: ALERT_SETTING_KEYS.recipientEmail, value: trimmedEmail },
        { key: ALERT_SETTING_KEYS.newLoginsEnabled, value: newLoginsEnabled ? 'true' : 'false' },
        { key: ALERT_SETTING_KEYS.adminLoginsEnabled, value: adminLoginsEnabled ? 'true' : 'false' },
        { key: ALERT_SETTING_KEYS.cooldownSeconds, value: String(parsedCooldown) },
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
          note: 'Mise à jour configuration alertes de connexion',
        });
        if (outcome.status === 'conflict') {
          conflictDetected = true;
        }
      }

      await onRefreshSettings();
      setCooldownSeconds(String(parsedCooldown));

      if (conflictDetected) {
        onFeedback({
          type: 'err',
          text: 'Un paramètre a été modifié simultanément. Les valeurs actualisées ont été rechargées.',
        });
      } else {
        onFeedback({
          type: 'ok',
          text: 'Configuration des alertes de connexion par e-mail enregistrée.',
        });
      }
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erreur lors de la sauvegarde de la configuration.',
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
      onFeedback({
        type: result.ok ? 'ok' : 'err',
        text: result.message,
      });
      await loadEvents();
    } finally {
      setTesting(false);
    }
  };

  const getStatusLabel = (status: LoginNotificationStatus) => {
    switch (status) {
      case 'sent':
        return t('common.statusSent');
      case 'pending':
        return t('common.statusPending');
      case 'skipped':
        return t('common.statusSkipped');
      case 'failed':
        return t('common.statusFailed');
    }
  };

  return (
    <div className="space-y-5">
      {/* En-tête et état du service */}
      <div className="rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Mail className="w-5 h-5 text-[#A68438]" />
              <h3 className="font-serif text-lg font-semibold text-[#111411] dark:text-[#F8F6F0]">
                {t('admin.loginAlerts.title')}
              </h3>
            </div>
            <p className="text-xs text-[#5C4033] dark:text-[#C9C2B2] leading-relaxed max-w-2xl">
              {t('admin.loginAlerts.subtitle')}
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
              <span>{testing ? 'Envoi…' : t('admin.loginAlerts.sendTest')}</span>
            </button>
          </div>
        </div>

        {/* Statut réel du service serveur */}
        <div
          className={`rounded-lg border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
            serviceStatus?.available && serviceStatus.apiKeyConfigured
              ? 'bg-[#1B4332]/8 border-[#1B4332]/30 text-[#1B4332] dark:text-[#A3D9B1]'
              : 'bg-[#A68438]/10 border-[#A68438]/35 text-[#5C4033] dark:text-[#E2C275]'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {serviceStatus?.available && serviceStatus.apiKeyConfigured ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            ) : serviceStatus?.available ? (
              <Clock className="w-4 h-4 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            )}
            <div className="space-y-0.5">
              <p className="font-semibold">
                {t('admin.loginAlerts.serviceStatus')} :{' '}
                {serviceStatus?.available && serviceStatus.apiKeyConfigured
                  ? t('admin.loginAlerts.serviceReady')
                  : serviceStatus?.available
                    ? t('admin.loginAlerts.serviceMissingKey')
                    : t('admin.loginAlerts.serviceOffline')}
              </p>
              <p className="opacity-85">
                {serviceStatus?.diagnostic ??
                  `Resend API: ${serviceStatus?.apiKeyConfigured ? 'configurée' : 'manquante'} · Expéditeur: ${
                    serviceStatus?.fromConfigured ? 'configuré' : 'par défaut / à définir'
                  } · Lien admin: ${serviceStatus?.dashboardUrlConfigured ? 'configuré' : 'par défaut'}.`}
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium opacity-85 whitespace-nowrap">
            <ShieldCheck className="w-3.5 h-3.5" />
            Guide : supabase/EMAIL_NOTIFICATIONS_SETUP.md
          </span>
        </div>

        {(migrationPending || !hasAlertSettingsInDb) && (
          <div className="rounded-lg border border-[#A68438]/45 bg-[#A68438]/10 p-3 text-xs text-[#5C4033] dark:text-[#E2C275] flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#A68438]" />
            <span>
              La migration SQL{' '}
              <code className="font-mono font-semibold">
                202612210001_login_notifications_and_i18n.sql
              </code>{' '}
              n’a pas encore été exécutée dans Supabase. Les clés de configuration et l’historique
              sécurisé seront actifs dès son application.
            </span>
          </div>
        )}

        {/* Formulaire de configuration */}
        <form onSubmit={(e) => void handleSaveConfig(e)} className="space-y-4 pt-1">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#111411] dark:text-[#F8F6F0]">
                {t('admin.loginAlerts.recipientEmail')}
              </span>
              <input
                type="email"
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                disabled={!isAdministrator}
                placeholder="ex: direction@votre-domaine.org"
                className="w-full px-3 py-2 text-xs rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411] text-[#111411] dark:text-[#F8F6F0] focus:outline-none focus:ring-2 focus:ring-[#A68438]/50 disabled:opacity-60"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-[#111411] dark:text-[#F8F6F0]">
                {t('admin.loginAlerts.cooldownSeconds')}
              </span>
              <input
                type="number"
                min={30}
                max={3600}
                step={10}
                value={cooldownSeconds}
                onChange={(e) => setCooldownSeconds(e.target.value)}
                disabled={!isAdministrator}
                className="w-full px-3 py-2 text-xs rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411] text-[#111411] dark:text-[#F8F6F0] focus:outline-none focus:ring-2 focus:ring-[#A68438]/50 disabled:opacity-60"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <label className="flex items-start gap-2.5 p-3 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0]/60 dark:bg-[#111411]/60 cursor-pointer">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                disabled={!isAdministrator}
                className="mt-0.5 accent-[#1B4332]"
              />
              <span className="text-xs text-[#111411] dark:text-[#F8F6F0] leading-snug">
                {t('admin.loginAlerts.enableGlobal')}
              </span>
            </label>

            <label className="flex items-start gap-2.5 p-3 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0]/60 dark:bg-[#111411]/60 cursor-pointer">
              <input
                type="checkbox"
                checked={newLoginsEnabled}
                onChange={(e) => setNewLoginsEnabled(e.target.checked)}
                disabled={!isAdministrator}
                className="mt-0.5 accent-[#1B4332]"
              />
              <span className="text-xs text-[#111411] dark:text-[#F8F6F0] leading-snug">
                {t('admin.loginAlerts.enableNewLogins')}
              </span>
            </label>

            <label className="flex items-start gap-2.5 p-3 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0]/60 dark:bg-[#111411]/60 cursor-pointer">
              <input
                type="checkbox"
                checked={adminLoginsEnabled}
                onChange={(e) => setAdminLoginsEnabled(e.target.checked)}
                disabled={!isAdministrator}
                className="mt-0.5 accent-[#1B4332]"
              />
              <span className="text-xs text-[#111411] dark:text-[#F8F6F0] leading-snug">
                {t('admin.loginAlerts.enableAdminLogins')}
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <p className="text-[11px] text-[#5C4033] dark:text-[#C9C2B2]">
              Objet envoyé :{' '}
              <span className="font-medium text-[#111411] dark:text-[#F8F6F0]">
                Nouvelle connexion détectée – MUNE NDAHU MAHANG
              </span>
            </p>
            {isAdministrator && (
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#111411] dark:bg-[#A68438] hover:bg-[#1B4332] dark:hover:bg-[#8E6F2D] text-[#F8F6F0] dark:text-[#111411] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'Sauvegarde…' : t('admin.loginAlerts.saveSettings')}</span>
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Historique des alertes */}
      <div className="rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h4 className="font-serif text-base font-semibold text-[#111411] dark:text-[#F8F6F0]">
            {t('admin.loginAlerts.historyTitle')} ({filteredEvents.length})
          </h4>
          <div className="flex flex-wrap items-center gap-1.5">
            {(['all', 'sent', 'pending', 'skipped', 'failed'] as const).map((st) => (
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
                {st === 'all' ? 'Tous' : getStatusLabel(st)}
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
            {t('admin.loginAlerts.historyEmpty')}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#DFDAD0] dark:border-[#2C3F33] text-[#5C4033] dark:text-[#C9C2B2]">
                  <th className="py-2.5 pr-3 font-semibold whitespace-nowrap">
                    {t('admin.loginAlerts.colDate')}
                  </th>
                  <th className="py-2.5 pr-3 font-semibold">{t('admin.loginAlerts.colUser')}</th>
                  <th className="py-2.5 pr-3 font-semibold whitespace-nowrap">
                    {t('admin.loginAlerts.colProvider')}
                  </th>
                  <th className="py-2.5 pr-3 font-semibold whitespace-nowrap">
                    {t('admin.loginAlerts.colEvent')}
                  </th>
                  <th className="py-2.5 pr-3 font-semibold whitespace-nowrap">
                    {t('admin.loginAlerts.colStatus')}
                  </th>
                  <th className="py-2.5 font-semibold">{t('admin.loginAlerts.colDetail')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFECE4] dark:divide-[#243028]">
                {filteredEvents.map((ev) => (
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
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap uppercase text-[11px] font-medium text-[#5C4033] dark:text-[#C9C2B2]">
                      {ev.auth_provider}
                    </td>
                    <td className="py-2.5 pr-3 whitespace-nowrap text-[#111411] dark:text-[#F8F6F0]">
                      {EVENT_TYPE_LABEL[ev.event_type] ?? ev.event_type}
                      {ev.is_admin_login && (
                        <span className="ml-1.5 text-[10px] text-[#A68438] font-semibold">
                          (admin)
                        </span>
                      )}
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
                    <td className="py-2.5 text-[11px] text-[#5C4033] dark:text-[#C9C2B2] max-w-xs break-words">
                      {ev.error_detail
                        ? ev.error_detail
                        : ev.recipient_email
                          ? `→ ${ev.recipient_email}`
                          : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
