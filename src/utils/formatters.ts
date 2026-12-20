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
