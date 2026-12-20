import { supabase } from './supabaseClient';
import { sanitizeTextField } from './memberService';
import type {
  ContentTranslation,
  SupportedLanguage,
  TranslationEntityType,
  TranslationStatus,
} from '../types/domain';

export const TRANSLATABLE_LANGUAGES: SupportedLanguage[] = ['fr', 'en', 'ja', 'zh', 'es'];

export interface TranslatableEntityRef {
  entityType: TranslationEntityType;
  entityId: string;
  originalTitle: string;
  originalSubtitle?: string | null;
  originalBody?: string | null;
}

export interface MissingTranslationSummary {
  entityType: TranslationEntityType;
  entityId: string;
  originalTitle: string;
  presentLanguages: SupportedLanguage[];
  missingLanguages: SupportedLanguage[];
  pendingValidationCount: number;
}

function isMissingTableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code) : '';
  const message =
    'message' in error ? String((error as { message?: unknown }).message).toLowerCase() : '';
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    message.includes('could not find the table') ||
    message.includes('does not exist')
  );
}

/**
 * Résout un contenu dynamique dans la langue demandée.
 * RÈGLE DE SÉCURITÉ : côté public, seules les traductions `published` sont retournées ;
 * les brouillons et traductions en attente de validation humaine ne sont jamais exposés.
 */
export function resolveTranslatedFields<
  T extends { id: string; title: string; subtitle?: string | null; body?: string | null }
>(
  item: T,
  entityType: TranslationEntityType,
  translations: ContentTranslation[],
  language: SupportedLanguage
): { title: string; subtitle: string | null; body: string | null; isTranslated: boolean } {
  if (language === 'fr') {
    return {
      title: item.title,
      subtitle: item.subtitle ?? null,
      body: item.body ?? null,
      isTranslated: false,
    };
  }

  const match = translations.find(
    (tr) =>
      tr.entity_type === entityType &&
      tr.entity_id === item.id &&
      tr.language === language &&
      tr.status === 'published'
  );

  if (!match) {
    return {
      title: item.title,
      subtitle: item.subtitle ?? null,
      body: item.body ?? null,
      isTranslated: false,
    };
  }

  return {
    title: match.title?.trim() || item.title,
    subtitle: match.subtitle?.trim() || (item.subtitle ?? null),
    body: match.body?.trim() || (item.body ?? null),
    isTranslated: true,
  };
}

/**
 * Calcule les langues manquantes (hors français d'origine) pour chaque contenu dynamique.
 */
export function computeMissingTranslations(
  entities: TranslatableEntityRef[],
  translations: ContentTranslation[]
): MissingTranslationSummary[] {
  const targetLangs = TRANSLATABLE_LANGUAGES.filter((l) => l !== 'fr');
  return entities.map((entity) => {
    const related = translations.filter(
      (tr) => tr.entity_type === entity.entityType && tr.entity_id === entity.entityId
    );
    const presentLanguages: SupportedLanguage[] = ['fr'];
    const missingLanguages: SupportedLanguage[] = [];
    let pendingValidationCount = 0;

    for (const tr of related) {
      if (tr.status === 'pending_validation') pendingValidationCount += 1;
    }

    for (const lang of targetLangs) {
      const tr = related.find((r) => r.language === lang);
      if (tr && (tr.status === 'published' || tr.status === 'validated')) {
        presentLanguages.push(lang);
      } else {
        missingLanguages.push(lang);
      }
    }

    return {
      entityType: entity.entityType,
      entityId: entity.entityId,
      originalTitle: entity.originalTitle,
      presentLanguages,
      missingLanguages,
      pendingValidationCount,
    };
  });
}

export async function fetchPublishedTranslations(
  entityType: TranslationEntityType,
  language: SupportedLanguage
): Promise<ContentTranslation[]> {
  if (!supabase || language === 'fr') return [];

  const { data, error } = await supabase
    .from('content_translations')
    .select(
      'id, entity_type, entity_id, language, title, subtitle, body, is_sensitive, status, translated_by, validated_by, validated_at, created_at, updated_at'
    )
    .eq('entity_type', entityType)
    .eq('language', language)
    .eq('status', 'published');

  if (error || !data) return [];
  return data as ContentTranslation[];
}

export async function fetchAllTranslationsForAdmin(): Promise<{
  translations: ContentTranslation[];
  migrationPending: boolean;
}> {
  if (!supabase) return { translations: [], migrationPending: true };

  const { data, error } = await supabase
    .from('content_translations')
    .select(
      'id, entity_type, entity_id, language, title, subtitle, body, is_sensitive, status, translated_by, validated_by, validated_at, created_at, updated_at'
    )
    .order('updated_at', { ascending: false });

  if (error) {
    if (isMissingTableError(error)) {
      return { translations: [], migrationPending: true };
    }
    return { translations: [], migrationPending: false };
  }

  return {
    translations: (data ?? []) as ContentTranslation[],
    migrationPending: false,
  };
}

export async function saveContentTranslation(params: {
  actorId: string;
  entityType: TranslationEntityType;
  entityId: string;
  language: SupportedLanguage;
  title: string;
  subtitle: string;
  body: string;
  isSensitive: boolean;
  status: TranslationStatus;
  canValidateAndPublish: boolean;
}): Promise<ContentTranslation> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');

  const safeStatus: TranslationStatus =
    !params.canValidateAndPublish &&
    (params.status === 'validated' || params.status === 'published')
      ? 'pending_validation'
      : params.status;

  if (safeStatus === 'published' && params.isSensitive && !params.canValidateAndPublish) {
    throw new Error(
      'Une validation humaine par un responsable ou administrateur est requise avant publication.'
    );
  }

  const nowIso = new Date().toISOString();
  const isValidatedOrPublished = safeStatus === 'validated' || safeStatus === 'published';

  const payload = {
    entity_type: params.entityType,
    entity_id: params.entityId,
    language: params.language,
    title: sanitizeTextField(params.title, 240),
    subtitle: sanitizeTextField(params.subtitle, 500),
    body: sanitizeTextField(params.body, 20000),
    is_sensitive: Boolean(params.isSensitive),
    status: safeStatus,
    translated_by: params.actorId,
    validated_by: isValidatedOrPublished && params.canValidateAndPublish ? params.actorId : null,
    validated_at: isValidatedOrPublished && params.canValidateAndPublish ? nowIso : null,
  };

  const { data, error } = await supabase
    .from('content_translations')
    .upsert(payload, { onConflict: 'entity_type,entity_id,language' })
    .select(
      'id, entity_type, entity_id, language, title, subtitle, body, is_sensitive, status, translated_by, validated_by, validated_at, created_at, updated_at'
    )
    .single();

  if (error) {
    if (isMissingTableError(error)) {
      throw new Error(
        'La table content_translations n’est pas encore déployée. Exécutez la migration 202612210001_login_notifications_and_i18n.sql dans Supabase.'
      );
    }
    throw new Error(error.message);
  }

  return data as ContentTranslation;
}

export async function updateUserLanguagePreference(
  userId: string,
  language: SupportedLanguage
): Promise<{ synced: boolean; fallbackApplied: boolean }> {
  if (!supabase) return { synced: false, fallbackApplied: false };

  const { error } = await supabase
    .from('user_preferences')
    .upsert(
      { user_id: userId, language },
      { onConflict: 'user_id' }
    );

  if (!error) {
    return { synced: true, fallbackApplied: false };
  }

  // Si la contrainte SQL CHECK ('fr', 'en') n'est pas encore étendue par la migration 202612210001
  const msg = error.message.toLowerCase();
  if (msg.includes('user_preferences_language_check') || msg.includes('check constraint')) {
    return { synced: false, fallbackApplied: true };
  }
  return { synced: false, fallbackApplied: false };
}
