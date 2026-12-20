import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Globe,
  RefreshCw,
  Save,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { SUPPORTED_LANGUAGES } from '../../i18n/config';
import {
  computeMissingTranslations,
  fetchAllTranslationsForAdmin,
  saveContentTranslation,
  type TranslatableEntityRef,
} from '../../services/translationService';
import type {
  ContentTranslation,
  MediaItem,
  SiteContentItem,
  SupportedLanguage,
  TempleEvent,
  TranslationEntityType,
  TranslationStatus,
} from '../../types/domain';

interface TranslationsManagerSectionProps {
  actorId: string;
  contents: SiteContentItem[];
  events: TempleEvent[];
  media: MediaItem[];
  canValidateAndPublish: boolean;
  onFeedback: (msg: { type: 'ok' | 'err'; text: string } | null) => void;
}

const TARGET_LANGS = SUPPORTED_LANGUAGES.filter((l) => l.code !== 'fr');

const ENTITY_TYPE_LABELS: Record<TranslationEntityType, string> = {
  site_content: 'Publication / Actualité',
  temple_event: 'Événement',
  media_item: 'Média / Galerie',
};

const STATUS_BADGE_STYLE: Record<TranslationStatus, string> = {
  draft: 'bg-[#5C4033]/10 text-[#5C4033] dark:text-[#C9C2B2] border-[#5C4033]/25',
  pending_validation: 'bg-[#A68438]/12 text-[#7A5D1F] dark:text-[#E2C275] border-[#A68438]/35',
  validated: 'bg-[#1B4332]/12 text-[#1B4332] dark:text-[#A3D9B1] border-[#1B4332]/30',
  published: 'bg-[#1B4332] text-[#F8F6F0] border-[#1B4332]',
};

export const TranslationsManagerSection: React.FC<TranslationsManagerSectionProps> = ({
  actorId,
  contents,
  events,
  media,
  canValidateAndPublish,
  onFeedback,
}) => {
  const { t } = useTranslation();

  const [translations, setTranslations] = useState<ContentTranslation[]>([]);
  const [migrationPending, setMigrationPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [entityTypeFilter, setEntityTypeFilter] = useState<'all' | TranslationEntityType>('all');
  const [targetLang, setTargetLang] = useState<SupportedLanguage>('en');
  const [onlyMissing, setOnlyMissing] = useState(false);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);

  const [draftTitle, setDraftTitle] = useState('');
  const [draftSubtitle, setDraftSubtitle] = useState('');
  const [draftBody, setDraftBody] = useState('');
  const [draftSensitive, setDraftSensitive] = useState(false);

  const loadTranslations = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAllTranslationsForAdmin();
      setTranslations(res.translations);
      setMigrationPending(res.migrationPending);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTranslations();
  }, [loadTranslations]);

  const allEntities = useMemo<TranslatableEntityRef[]>(() => {
    const contentRefs: TranslatableEntityRef[] = contents.map((c) => ({
      entityType: 'site_content',
      entityId: c.id,
      originalTitle: c.title,
      originalSubtitle: c.subtitle,
      originalBody: c.body,
    }));
    const eventRefs: TranslatableEntityRef[] = events.map((ev) => ({
      entityType: 'temple_event',
      entityId: ev.id,
      originalTitle: ev.title,
      originalSubtitle: ev.location,
      originalBody: ev.description,
    }));
    const mediaRefs: TranslatableEntityRef[] = media.map((m) => ({
      entityType: 'media_item',
      entityId: m.id,
      originalTitle: m.title,
      originalSubtitle: m.subtitle,
      originalBody: m.description ?? null,
    }));
    return [...contentRefs, ...eventRefs, ...mediaRefs];
  }, [contents, events, media]);

  const missingSummary = useMemo(
    () => computeMissingTranslations(allEntities, translations),
    [allEntities, translations]
  );

  const missingByLang = useMemo(() => {
    return TARGET_LANGS.map((lang) => {
      const missingCount = missingSummary.filter((s) =>
        s.missingLanguages.includes(lang.code)
      ).length;
      return {
        ...lang,
        missingCount,
        totalCount: allEntities.length,
      };
    });
  }, [missingSummary, allEntities.length]);

  const filteredEntities = useMemo(() => {
    return allEntities.filter((entity) => {
      if (entityTypeFilter !== 'all' && entity.entityType !== entityTypeFilter) {
        return false;
      }
      if (onlyMissing) {
        const sum = missingSummary.find(
          (s) => s.entityType === entity.entityType && s.entityId === entity.entityId
        );
        return sum ? sum.missingLanguages.includes(targetLang) : true;
      }
      return true;
    });
  }, [allEntities, entityTypeFilter, onlyMissing, missingSummary, targetLang]);

  const selectedEntity = useMemo(() => {
    if (!selectedKey) return filteredEntities[0] ?? null;
    return (
      allEntities.find((e) => `${e.entityType}:${e.entityId}` === selectedKey) ??
      filteredEntities[0] ??
      null
    );
  }, [allEntities, filteredEntities, selectedKey]);

  const existingTranslation = useMemo(() => {
    if (!selectedEntity) return null;
    return (
      translations.find(
        (tr) =>
          tr.entity_type === selectedEntity.entityType &&
          tr.entity_id === selectedEntity.entityId &&
          tr.language === targetLang
      ) ?? null
    );
  }, [selectedEntity, translations, targetLang]);

  useEffect(() => {
    if (!selectedEntity) {
      setDraftTitle('');
      setDraftSubtitle('');
      setDraftBody('');
      setDraftSensitive(false);
      return;
    }
    setDraftTitle(existingTranslation?.title ?? '');
    setDraftSubtitle(existingTranslation?.subtitle ?? '');
    setDraftBody(existingTranslation?.body ?? '');
    setDraftSensitive(Boolean(existingTranslation?.is_sensitive));
  }, [selectedEntity, existingTranslation]);

  const handleSave = async (status: TranslationStatus) => {
    if (!selectedEntity) return;
    if (!draftTitle.trim()) {
      onFeedback({
        type: 'err',
        text: 'Veuillez saisir un titre traduit avant d’enregistrer.',
      });
      return;
    }

    setSaving(true);
    onFeedback(null);
    try {
      await saveContentTranslation({
        actorId,
        entityType: selectedEntity.entityType,
        entityId: selectedEntity.entityId,
        language: targetLang,
        title: draftTitle,
        subtitle: draftSubtitle,
        body: draftBody,
        isSensitive: draftSensitive,
        status,
        canValidateAndPublish,
      });

      await loadTranslations();
      onFeedback({
        type: 'ok',
        text:
          status === 'published' && canValidateAndPublish
            ? 'Traduction validée et publiée.'
            : status === 'pending_validation'
              ? 'Traduction soumise pour validation humaine.'
              : 'Brouillon de traduction enregistré.',
      });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Erreur lors de la sauvegarde de la traduction.',
      });
    } finally {
      setSaving(false);
    }
  };

  const getStatusLabel = (status: TranslationStatus) => {
    switch (status) {
      case 'draft':
        return t('common.statusDraft');
      case 'pending_validation':
        return t('common.statusPendingValidation');
      case 'validated':
        return t('common.statusValidated');
      case 'published':
        return t('common.statusPublished');
    }
  };

  return (
    <div className="space-y-5">
      {/* En-tête et KPIs des traductions manquantes */}
      <div className="rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Globe className="w-5 h-5 text-[#A68438]" />
              <h2 className="font-serif text-xl font-semibold text-[#111411] dark:text-[#F8F6F0]">
                {t('admin.translations.title')}
              </h2>
            </div>
            <p className="text-xs text-[#5C4033] dark:text-[#C9C2B2] max-w-3xl leading-relaxed">
              {t('admin.translations.subtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadTranslations()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] text-xs font-medium text-[#111411] dark:text-[#F8F6F0] hover:bg-[#EFECE4] dark:hover:bg-[#1E261E] cursor-pointer disabled:opacity-60 self-start"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{t('common.refresh')}</span>
          </button>
        </div>

        <div className="rounded-lg border border-[#A68438]/40 bg-[#A68438]/10 p-3 flex items-start gap-2.5 text-xs text-[#5C4033] dark:text-[#E2C275]">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-[#A68438]" />
          <span>{t('admin.translations.sensitiveWarning')}</span>
        </div>

        {migrationPending && (
          <div className="rounded-lg border border-[#8B261D]/35 bg-[#8B261D]/8 p-3 flex items-start gap-2 text-xs text-[#8B261D] dark:text-[#F4A79E]">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{t('admin.translations.migrationWarning')}</span>
          </div>
        )}

        {/* Résumé par langue cible */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {missingByLang.map((lang) => {
            const active = targetLang === lang.code;
            const completed = Math.max(0, lang.totalCount - lang.missingCount);
            return (
              <button
                key={lang.code}
                type="button"
                onClick={() => setTargetLang(lang.code)}
                className={`text-left rounded-lg border p-3 transition-colors cursor-pointer ${
                  active
                    ? 'border-[#1B4332] bg-[#1B4332]/8 dark:bg-[#1B4332]/25'
                    : 'border-[#DFDAD0] dark:border-[#2C3F33] hover:bg-[#EFECE4]/60 dark:hover:bg-[#1E261E]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-[#111411] dark:text-[#F8F6F0]">
                    {lang.flag} {lang.nativeName}
                  </span>
                  <span className="text-[11px] font-mono text-[#5C4033] dark:text-[#C9C2B2]">
                    {completed}/{lang.totalCount}
                  </span>
                </div>
                <p className="text-[11px] text-[#5C4033] dark:text-[#C9C2B2] mt-1">
                  {lang.missingCount === 0
                    ? 'À jour'
                    : `${lang.missingCount} à traduire / valider`}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Liste + éditeur côte à côte */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <div className="xl:col-span-5 rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <select
              value={entityTypeFilter}
              onChange={(e) => setEntityTypeFilter(e.target.value as 'all' | TranslationEntityType)}
              className="px-2.5 py-1.5 text-xs rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411] text-[#111411] dark:text-[#F8F6F0]"
            >
              <option value="all">Tous les contenus ({allEntities.length})</option>
              <option value="site_content">Publications & actualités ({contents.length})</option>
              <option value="temple_event">Événements ({events.length})</option>
              <option value="media_item">Médias / Galerie ({media.length})</option>
            </select>

            <label className="inline-flex items-center gap-1.5 text-xs text-[#5C4033] dark:text-[#C9C2B2] cursor-pointer">
              <input
                type="checkbox"
                checked={onlyMissing}
                onChange={(e) => setOnlyMissing(e.target.checked)}
                className="accent-[#1B4332]"
              />
              <span>Manquantes uniquement</span>
            </label>
          </div>

          {filteredEntities.length === 0 ? (
            <p className="text-xs text-[#5C4033] dark:text-[#C9C2B2] py-8 text-center">
              {t('admin.translations.noEntities')}
            </p>
          ) : (
            <div className="space-y-1.5 max-h-[540px] overflow-y-auto pr-1">
              {filteredEntities.map((entity) => {
                const key = `${entity.entityType}:${entity.entityId}`;
                const active =
                  selectedEntity &&
                  `${selectedEntity.entityType}:${selectedEntity.entityId}` === key;
                const tr = translations.find(
                  (r) =>
                    r.entity_type === entity.entityType &&
                    r.entity_id === entity.entityId &&
                    r.language === targetLang
                );
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setSelectedKey(key)}
                    className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer space-y-1 ${
                      active
                        ? 'border-[#1B4332] bg-[#1B4332]/8 dark:bg-[#1B4332]/25'
                        : 'border-[#EFECE4] dark:border-[#243028] hover:bg-[#F8F6F0] dark:hover:bg-[#1E261E]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-xs font-semibold text-[#111411] dark:text-[#F8F6F0] line-clamp-1">
                        {entity.originalTitle}
                      </p>
                      {tr ? (
                        <span
                          className={`shrink-0 px-1.5 py-0.5 rounded border text-[10px] font-medium ${
                            STATUS_BADGE_STYLE[tr.status]
                          }`}
                        >
                          {getStatusLabel(tr.status)}
                        </span>
                      ) : (
                        <span className="shrink-0 text-[10px] font-medium text-[#8B261D] dark:text-[#F4A79E]">
                          Manquante
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#5C4033] dark:text-[#C9C2B2]">
                      {ENTITY_TYPE_LABELS[entity.entityType]}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="xl:col-span-7 rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] p-5 space-y-4">
          {!selectedEntity ? (
            <p className="text-xs text-[#5C4033] dark:text-[#C9C2B2] py-12 text-center">
              Sélectionnez un contenu à traduire dans la liste.
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFECE4] dark:border-[#243028] pb-3">
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-[#A68438] font-semibold">
                    {ENTITY_TYPE_LABELS[selectedEntity.entityType]}
                  </p>
                  <h3 className="font-serif text-lg font-semibold text-[#111411] dark:text-[#F8F6F0]">
                    {selectedEntity.originalTitle}
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-[#5C4033] dark:text-[#C9C2B2]">
                    {t('admin.translations.targetLang')} :
                  </span>
                  <select
                    value={targetLang}
                    onChange={(e) => setTargetLang(e.target.value as SupportedLanguage)}
                    className="px-2.5 py-1.5 text-xs rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411] text-[#111411] dark:text-[#F8F6F0]"
                  >
                    {TARGET_LANGS.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.flag} {l.nativeName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Source française */}
              <div className="rounded-lg border border-[#EFECE4] dark:border-[#243028] bg-[#F8F6F0]/70 dark:bg-[#111411]/70 p-3.5 space-y-1.5 text-xs">
                <p className="font-semibold text-[#5C4033] dark:text-[#C9C2B2]">
                  🇫🇷 {t('admin.translations.sourceFrench')}
                </p>
                <p className="font-medium text-[#111411] dark:text-[#F8F6F0]">
                  {selectedEntity.originalTitle}
                </p>
                {selectedEntity.originalSubtitle && (
                  <p className="text-[#5C4033] dark:text-[#C9C2B2]">
                    {selectedEntity.originalSubtitle}
                  </p>
                )}
                {selectedEntity.originalBody && (
                  <p className="text-[#5C4033] dark:text-[#C9C2B2] whitespace-pre-line line-clamp-4">
                    {selectedEntity.originalBody}
                  </p>
                )}
              </div>

              {/* Formulaire de traduction */}
              <div className="space-y-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#111411] dark:text-[#F8F6F0]">
                    {t('admin.translations.fieldTitle')}
                  </span>
                  <input
                    type="text"
                    value={draftTitle}
                    onChange={(e) => setDraftTitle(e.target.value)}
                    maxLength={240}
                    className="w-full px-3 py-2 text-xs rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411] text-[#111411] dark:text-[#F8F6F0] focus:outline-none focus:ring-2 focus:ring-[#A68438]/50"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#111411] dark:text-[#F8F6F0]">
                    {t('admin.translations.fieldSubtitle')}
                  </span>
                  <input
                    type="text"
                    value={draftSubtitle}
                    onChange={(e) => setDraftSubtitle(e.target.value)}
                    maxLength={500}
                    className="w-full px-3 py-2 text-xs rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411] text-[#111411] dark:text-[#F8F6F0] focus:outline-none focus:ring-2 focus:ring-[#A68438]/50"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#111411] dark:text-[#F8F6F0]">
                    {t('admin.translations.fieldBody')}
                  </span>
                  <textarea
                    value={draftBody}
                    onChange={(e) => setDraftBody(e.target.value)}
                    rows={5}
                    className="w-full px-3 py-2 text-xs rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411] text-[#111411] dark:text-[#F8F6F0] focus:outline-none focus:ring-2 focus:ring-[#A68438]/50"
                  />
                </label>

                <label className="flex items-start gap-2.5 p-3 rounded-lg border border-[#A68438]/35 bg-[#A68438]/8 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftSensitive}
                    onChange={(e) => setDraftSensitive(e.target.checked)}
                    className="mt-0.5 accent-[#A68438]"
                  />
                  <span className="text-xs text-[#111411] dark:text-[#F8F6F0]">
                    {t('admin.translations.markSensitive')}
                  </span>
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-[#EFECE4] dark:border-[#243028]">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave('draft')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] text-xs font-medium text-[#111411] dark:text-[#F8F6F0] hover:bg-[#EFECE4] dark:hover:bg-[#1E261E] cursor-pointer disabled:opacity-60"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{t('admin.translations.saveDraft')}</span>
                </button>

                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSave('pending_validation')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#A68438] hover:bg-[#8E6F2D] text-[#111411] text-xs font-semibold cursor-pointer disabled:opacity-60"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{t('admin.translations.submitValidation')}</span>
                </button>

                {canValidateAndPublish && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => void handleSave('published')}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#1B4332] hover:bg-[#143326] text-[#F8F6F0] text-xs font-semibold cursor-pointer disabled:opacity-60"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-[#A68438]" />
                    <span>{t('admin.translations.validateAndPublish')}</span>
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
