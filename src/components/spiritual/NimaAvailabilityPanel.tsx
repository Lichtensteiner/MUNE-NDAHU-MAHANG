import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CalendarOff,
  Clock,
  Layers,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import {
  fetchConsultationCategories,
  fetchNimaAvailabilitySettings,
  fetchNimaBlockedPeriods,
  manageNimaBlockedPeriod,
  saveNimaAvailabilitySettings,
  upsertConsultationCategory,
} from '../../services/patientWorkflowService';
import {
  CONSULTATION_TIMEZONE,
  WORKING_DAY_OPTIONS,
} from '../../utils/consultationSchedule';
import { formatGabonDateTime } from '../../utils/formatters';
import {
  getFirstZodErrorMessage,
  nimaAvailabilitySettingsSchema,
} from '../../utils/validation';
import type {
  ConsultationCategory,
  NimaBlockedPeriod,
} from '../../types/domain';

interface NimaAvailabilityPanelProps {
  currentUserId: string;
}

export const NimaAvailabilityPanel: React.FC<NimaAvailabilityPanelProps> = ({
  currentUserId,
}) => {
  const [workingDays, setWorkingDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [dayStartTime, setDayStartTime] = useState('09:00');
  const [dayEndTime, setDayEndTime] = useState('17:00');
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [bufferMinutes, setBufferMinutes] = useState(15);
  const [maxPerDay, setMaxPerDay] = useState(6);

  const [blockedPeriods, setBlockedPeriods] = useState<NimaBlockedPeriod[]>([]);
  const [blockStart, setBlockStart] = useState('');
  const [blockEnd, setBlockEnd] = useState('');
  const [blockReason, setBlockReason] = useState('');

  const [categories, setCategories] = useState<ConsultationCategory[]>([]);
  const [usingFallbackCats, setUsingFallbackCats] = useState(false);
  const [newCatLabel, setNewCatLabel] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');
  const [newCatDur, setNewCatDur] = useState(45);

  const [migrationPending, setMigrationPending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadAll = useCallback(async () => {
    const [settingsRes, blockedRes, catsRes] = await Promise.all([
      fetchNimaAvailabilitySettings(currentUserId),
      fetchNimaBlockedPeriods(),
      fetchConsultationCategories({ includeInactive: true }),
    ]);

    if (settingsRes.settings) {
      setWorkingDays(settingsRes.settings.working_days);
      setDayStartTime(settingsRes.settings.day_start_time.slice(0, 5));
      setDayEndTime(settingsRes.settings.day_end_time.slice(0, 5));
      setDurationMinutes(settingsRes.settings.default_duration_minutes);
      setBufferMinutes(settingsRes.settings.buffer_minutes);
      setMaxPerDay(settingsRes.settings.max_consultations_per_day);
    }
    setBlockedPeriods(blockedRes.items);
    setCategories(catsRes.items);
    setUsingFallbackCats(catsRes.usingFallback);
    setMigrationPending(settingsRes.migrationPending || blockedRes.migrationPending);
  }, [currentUserId]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const toggleDay = (day: number) => {
    setWorkingDays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b)
    );
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    const parsed = nimaAvailabilitySettingsSchema.safeParse({
      workingDays,
      dayStartTime,
      dayEndTime,
      defaultDurationMinutes: durationMinutes,
      bufferMinutes,
      maxConsultationsPerDay: maxPerDay,
    });
    if (!parsed.success) {
      setFeedback({ type: 'error', text: getFirstZodErrorMessage(parsed.error) });
      return;
    }
    setBusy(true);
    try {
      await saveNimaAvailabilitySettings(parsed.data);
      setFeedback({
        type: 'success',
        text: 'Règles de disponibilité enregistrées (fuseau Africa/Libreville).',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Enregistrement impossible.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAddBlocked = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!blockStart || !blockEnd) return;
    setBusy(true);
    try {
      await manageNimaBlockedPeriod({
        action: 'create',
        startAt: blockStart,
        endAt: blockEnd,
        reason: blockReason,
      });
      setBlockStart('');
      setBlockEnd('');
      setBlockReason('');
      await loadAll();
      setFeedback({ type: 'success', text: 'Période bloquée ajoutée à l’agenda.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Ajout impossible.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleCategory = async (cat: ConsultationCategory, field: 'is_active' | 'supports_video' | 'supports_audio' | 'supports_whatsapp') => {
    if (cat.id.startsWith('default-')) {
      setFeedback({
        type: 'error',
        text: 'Appliquez d’abord la migration 202701090001_spiritual_consultation_upgrade.sql pour modifier les catégories.',
      });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      await upsertConsultationCategory({
        id: cat.id,
        label: cat.label,
        description: cat.description,
        defaultDurationMinutes: cat.default_duration_minutes,
        supportsVideo: field === 'supports_video' ? !cat.supports_video : cat.supports_video,
        supportsAudio: field === 'supports_audio' ? !cat.supports_audio : cat.supports_audio,
        supportsWhatsapp: field === 'supports_whatsapp' ? !cat.supports_whatsapp : cat.supports_whatsapp,
        isActive: field === 'is_active' ? !cat.is_active : cat.is_active,
        displayOrder: cat.display_order,
      });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Mise à jour impossible.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatLabel.trim()) return;
    setBusy(true);
    setFeedback(null);
    try {
      const slug = newCatLabel
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 50);
      await upsertConsultationCategory({
        slug,
        label: newCatLabel.trim(),
        description: newCatDesc.trim() || null,
        defaultDurationMinutes: newCatDur,
        supportsVideo: true,
        supportsAudio: true,
        supportsWhatsapp: true,
        isActive: true,
        displayOrder: (categories.length + 1) * 10,
      });
      setNewCatLabel('');
      setNewCatDesc('');
      setNewCatDur(45);
      await loadAll();
      setFeedback({ type: 'success', text: 'Catégorie ajoutée sans modification du code.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Création impossible.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5 text-xs">
      {migrationPending && (
        <div className="p-4 bg-[#EFECE4] dark:bg-[#161B16] border border-[#A68438]/55 rounded-xl flex items-start gap-3 text-[#5C4033] dark:text-[#C9C2B2]">
          <AlertTriangle className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
          <p>
            Les règles avancées de disponibilité, périodes bloquées et catégories administrables
            attendent l’exécution manuelle de{' '}
            <span className="font-mono">202701090001_spiritual_consultation_upgrade.sql</span> dans
            Supabase SQL Editor.
          </p>
        </div>
      )}

      {feedback && (
        <div
          className={`p-3 rounded-lg border ${
            feedback.type === 'error'
              ? 'bg-[#FFF5F5] dark:bg-[#231414] border-[#9B2C2C]/45 text-[#742A2A] dark:text-[#F5B7B1]'
              : 'bg-[#FFFFFF] dark:bg-[#161B16] border-[#1B4332]/40 text-[#1B4332] dark:text-[#86C8A5]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Paramètres hebdomadaires */}
      <form
        onSubmit={handleSaveSettings}
        className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-lg font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#A68438]" />
              Jours, horaires et plafond quotidien
            </h3>
            <p className="text-[#78655A] dark:text-[#C9C2B2]">
              Fuseau horaire officiel : <span className="font-mono">{CONSULTATION_TIMEZONE}</span>.
              Empêche automatiquement les doubles réservations et chevauchements.
            </p>
          </div>
          <button
            type="submit"
            disabled={busy || migrationPending}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#1B4332] hover:bg-[#143326] text-[#F8F6F0] font-medium cursor-pointer disabled:opacity-50"
          >
            <Save className="w-3.5 h-3.5" />
            Enregistrer
          </button>
        </div>

        <div className="flex flex-wrap gap-2">
          {WORKING_DAY_OPTIONS.map((d) => {
            const active = workingDays.includes(d.value);
            return (
              <button
                key={d.value}
                type="button"
                onClick={() => toggleDay(d.value)}
                className={`px-3 py-1.5 rounded-lg border font-medium cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#1B4332] text-[#F8F6F0] border-[#1B4332]'
                    : 'bg-[#F8F6F0] dark:bg-[#111411] text-[#5C4033] dark:text-[#C9C2B2] border-[#DFDAD0] dark:border-[#2C3F33]'
                }`}
              >
                {d.label}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div>
            <label className="block font-medium mb-1">Début</label>
            <input
              type="time"
              value={dayStartTime}
              onChange={(e) => setDayStartTime(e.target.value)}
              className="w-full px-3 py-2 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Fin</label>
            <input
              type="time"
              value={dayEndTime}
              onChange={(e) => setDayEndTime(e.target.value)}
              className="w-full px-3 py-2 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Durée (min)</label>
            <input
              type="number"
              min={15}
              max={180}
              step={5}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Pause (min)</label>
            <input
              type="number"
              min={0}
              max={120}
              step={5}
              value={bufferMinutes}
              onChange={(e) => setBufferMinutes(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Max / jour</label>
            <input
              type="number"
              min={1}
              max={24}
              value={maxPerDay}
              onChange={(e) => setMaxPerDay(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
            />
          </div>
        </div>
      </form>

      {/* Périodes bloquées */}
      <form
        onSubmit={handleAddBlocked}
        className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 space-y-4"
      >
        <h3 className="text-lg font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] flex items-center gap-2">
          <CalendarOff className="w-4 h-4 text-[#A68438]" />
          Bloquer des dates ou plages horaires
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <div>
            <label className="block font-medium mb-1">Début</label>
            <input
              type="datetime-local"
              required
              value={blockStart}
              onChange={(e) => setBlockStart(e.target.value)}
              className="w-full px-3 py-2 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Fin</label>
            <input
              type="datetime-local"
              required
              value={blockEnd}
              onChange={(e) => setBlockEnd(e.target.value)}
              className="w-full px-3 py-2 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
            />
          </div>
          <div>
            <label className="block font-medium mb-1">Motif (optionnel)</label>
            <input
              type="text"
              value={blockReason}
              onChange={(e) => setBlockReason(e.target.value)}
              placeholder="Cérémonie, déplacement…"
              className="w-full px-3 py-2 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
            />
          </div>
          <button
            type="submit"
            disabled={busy || migrationPending}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-md bg-[#A68438] text-[#111411] font-medium cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            Bloquer
          </button>
        </div>

        {blockedPeriods.length > 0 && (
          <div className="divide-y divide-[#EFECE4] dark:divide-[#253B2F]">
            {blockedPeriods.map((bp) => (
              <div key={bp.id} className="py-2.5 flex items-center justify-between gap-2">
                <div>
                  <p className="font-medium tabular-nums">
                    {formatGabonDateTime(bp.start_at)} → {formatGabonDateTime(bp.end_at)}
                  </p>
                  {bp.reason && <p className="text-[11px] text-[#78655A]">{bp.reason}</p>}
                </div>
                <button
                  type="button"
                  onClick={() =>
                    void manageNimaBlockedPeriod({ action: 'delete', periodId: bp.id }).then(loadAll)
                  }
                  className="text-[#8B2626] dark:text-[#F5B7B1] p-1.5 cursor-pointer"
                  aria-label="Supprimer cette indisponibilité"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </form>

      {/* Catégories administrables */}
      <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 space-y-4">
        <div>
          <h3 className="text-lg font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#A68438]" />
            Catégories de consultations (administrables)
          </h3>
          <p className="text-[#78655A] dark:text-[#C9C2B2]">
            Activez, désactivez ou ajoutez des types de consultations sans modification technique.
            {usingFallbackCats ? ' (Affichage des 6 catégories officielles par défaut.)' : ''}
          </p>
        </div>

        <div className="divide-y divide-[#EFECE4] dark:divide-[#253B2F]">
          {categories.map((cat) => (
            <div key={cat.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="space-y-0.5">
                <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                  {cat.label}{' '}
                  <span className="font-normal text-[#78655A] tabular-nums">
                    ({cat.default_duration_minutes} min)
                  </span>
                </p>
                {cat.description && (
                  <p className="text-[11px] text-[#78655A] dark:text-[#C9C2B2]">{cat.description}</p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleToggleCategory(cat, 'supports_video')}
                  className={`px-2 py-1 rounded border text-[11px] cursor-pointer ${
                    cat.supports_video
                      ? 'border-[#1B4332] bg-[#1B4332]/10 text-[#1B4332] dark:text-[#86C8A5]'
                      : 'border-[#DFDAD0] dark:border-[#2C3F33] text-[#78655A]'
                  }`}
                >
                  Vidéo
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleToggleCategory(cat, 'supports_audio')}
                  className={`px-2 py-1 rounded border text-[11px] cursor-pointer ${
                    cat.supports_audio
                      ? 'border-[#1B4332] bg-[#1B4332]/10 text-[#1B4332] dark:text-[#86C8A5]'
                      : 'border-[#DFDAD0] dark:border-[#2C3F33] text-[#78655A]'
                  }`}
                >
                  Audio
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleToggleCategory(cat, 'supports_whatsapp')}
                  className={`px-2 py-1 rounded border text-[11px] cursor-pointer ${
                    cat.supports_whatsapp
                      ? 'border-[#1B4332] bg-[#1B4332]/10 text-[#1B4332] dark:text-[#86C8A5]'
                      : 'border-[#DFDAD0] dark:border-[#2C3F33] text-[#78655A]'
                  }`}
                >
                  WhatsApp
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleToggleCategory(cat, 'is_active')}
                  className={`px-2.5 py-1 rounded border text-[11px] font-medium cursor-pointer ${
                    cat.is_active
                      ? 'bg-[#1B4332] text-[#F8F6F0] border-[#1B4332]'
                      : 'bg-[#EFECE4] dark:bg-[#222922] text-[#78655A] border-[#DFDAD0] dark:border-[#2C3F33]'
                  }`}
                >
                  {cat.is_active ? 'Active' : 'Inactive'}
                </button>
              </div>
            </div>
          ))}
        </div>

        <form onSubmit={handleCreateCategory} className="pt-3 border-t border-[#EFECE4] dark:border-[#253B2F] grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
          <div className="sm:col-span-4">
            <label className="block font-medium mb-1">Nouvelle catégorie</label>
            <input
              type="text"
              value={newCatLabel}
              onChange={(e) => setNewCatLabel(e.target.value)}
              placeholder="Ex. : Guidance familiale"
              className="w-full px-3 py-2 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
            />
          </div>
          <div className="sm:col-span-5">
            <label className="block font-medium mb-1">Description</label>
            <input
              type="text"
              value={newCatDesc}
              onChange={(e) => setNewCatDesc(e.target.value)}
              placeholder="Courte présentation…"
              className="w-full px-3 py-2 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
            />
          </div>
          <div className="sm:col-span-1">
            <label className="block font-medium mb-1">Min</label>
            <input
              type="number"
              min={15}
              max={180}
              value={newCatDur}
              onChange={(e) => setNewCatDur(Number(e.target.value))}
              className="w-full px-2 py-2 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
            />
          </div>
          <button
            type="submit"
            disabled={busy || usingFallbackCats || !newCatLabel.trim()}
            className="sm:col-span-2 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-[#1B4332] text-[#F8F6F0] font-medium cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-3.5 h-3.5" />
            Ajouter
          </button>
        </form>
      </div>
    </div>
  );
};
