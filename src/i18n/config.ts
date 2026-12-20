import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import type { SupportedLanguage } from '../types/domain';
import { en } from './locales/en';
import { es } from './locales/es';
import { fr } from './locales/fr';
import { ja } from './locales/ja';
import { zh } from './locales/zh';

export const LANGUAGE_STORAGE_KEY = 'mnm_language';

export interface LanguageOption {
  code: SupportedLanguage;
  shortCode: string;
  label: string;
  nativeName: string;
  flag: string;
  intlLocale: string;
  htmlLang: string;
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  {
    code: 'fr',
    shortCode: 'FR',
    label: 'Français',
    nativeName: 'Français',
    flag: '🇫🇷',
    intlLocale: 'fr-FR',
    htmlLang: 'fr',
  },
  {
    code: 'en',
    shortCode: 'EN',
    label: 'English',
    nativeName: 'English',
    flag: '🇬🇧',
    intlLocale: 'en-GB',
    htmlLang: 'en',
  },
  {
    code: 'ja',
    shortCode: 'JA',
    label: '日本語',
    nativeName: '日本語',
    flag: '🇯🇵',
    intlLocale: 'ja-JP',
    htmlLang: 'ja',
  },
  {
    code: 'zh',
    shortCode: 'ZH',
    label: '中文（简体）',
    nativeName: '中文（简体）',
    flag: '🇨🇳',
    intlLocale: 'zh-CN',
    htmlLang: 'zh-CN',
  },
  {
    code: 'es',
    shortCode: 'ES',
    label: 'Español',
    nativeName: 'Español',
    flag: '🇪🇸',
    intlLocale: 'es-ES',
    htmlLang: 'es',
  },
];

export const LANGUAGE_MAP: Record<SupportedLanguage, LanguageOption> =
  SUPPORTED_LANGUAGES.reduce(
    (acc, item) => {
      acc[item.code] = item;
      return acc;
    },
    {} as Record<SupportedLanguage, LanguageOption>
  );

export function normalizeLanguageCode(raw?: string | null): SupportedLanguage {
  if (!raw) return 'fr';
  const clean = raw.trim().toLowerCase();
  if (clean.startsWith('en')) return 'en';
  if (clean.startsWith('ja')) return 'ja';
  if (clean.startsWith('zh')) return 'zh';
  if (clean.startsWith('es')) return 'es';
  return 'fr';
}

export function getStoredLanguage(): SupportedLanguage {
  if (typeof window === 'undefined') return 'fr';
  try {
    const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    if (saved) return normalizeLanguageCode(saved);
  } catch {
    // ignore storage errors
  }
  return 'fr';
}

export function storeLanguagePreference(lang: SupportedLanguage): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  } catch {
    // ignore storage errors
  }
}

export function applyDocumentLanguage(lang: SupportedLanguage): void {
  if (typeof document === 'undefined') return;
  const meta = LANGUAGE_MAP[lang] ?? LANGUAGE_MAP.fr;
  document.documentElement.lang = meta.htmlLang;
}

export function getActiveIntlLocale(explicitLang?: string): string {
  const code = normalizeLanguageCode(explicitLang ?? i18n.language);
  return LANGUAGE_MAP[code]?.intlLocale ?? 'fr-FR';
}

const initialLanguage = getStoredLanguage();

if (!i18n.isInitialized) {
  void i18n.use(initReactI18next).init({
    resources: {
      fr: { translation: fr },
      en: { translation: en },
      ja: { translation: ja },
      zh: { translation: zh },
      es: { translation: es },
    },
    lng: initialLanguage,
    fallbackLng: 'fr',
    supportedLngs: ['fr', 'en', 'ja', 'zh', 'es'],
    interpolation: {
      escapeValue: false,
    },
  });
}

applyDocumentLanguage(initialLanguage);
i18n.on('languageChanged', (lng) => {
  const normalized = normalizeLanguageCode(lng);
  storeLanguagePreference(normalized);
  applyDocumentLanguage(normalized);
});

export async function switchAppLanguage(lang: SupportedLanguage): Promise<void> {
  const normalized = normalizeLanguageCode(lang);
  storeLanguagePreference(normalized);
  applyDocumentLanguage(normalized);
  await i18n.changeLanguage(normalized);
}

export default i18n;
