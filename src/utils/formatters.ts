import i18n, { getActiveIntlLocale } from '../i18n/config';

export function formatXafAmount(
  amount: number | null | undefined,
  lang?: string
): string {
  if (amount === null || amount === undefined || Number.isNaN(amount)) {
    return i18n.t('common.feeToValidate');
  }
  const locale = getActiveIntlLocale(lang);
  return `${new Intl.NumberFormat(locale).format(amount)} FCFA`;
}

export function formatGabonDateTime(isoDate: string, lang?: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return i18n.t('common.dateToConfirm');
  const locale = getActiveIntlLocale(lang);
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Africa/Libreville',
  }).format(date);
}

function normalizeSeqNumber(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
  return Math.floor(value);
}

export function formatMemberNumber(num: number | null | undefined): string {
  const n = normalizeSeqNumber(num);
  return n === null ? 'Membre (N° en attente)' : `Membre N° ${String(n).padStart(3, '0')}`;
}

export function formatMessageNumber(num: number | null | undefined): string {
  const n = normalizeSeqNumber(num);
  return n === null ? 'Message (N° en attente)' : `Message N° ${String(n).padStart(4, '0')}`;
}

export function formatNotificationNumber(num: number | null | undefined): string {
  const n = normalizeSeqNumber(num);
  return n === null ? 'Notification (N° en attente)' : `Notification N° ${String(n).padStart(4, '0')}`;
}

export function formatTaskNumber(num: number | null | undefined): string {
  const n = normalizeSeqNumber(num);
  return n === null ? 'Tâche (N° en attente)' : `Tâche N° ${String(n).padStart(4, '0')}`;
}

