import { useCallback, useEffect, useRef, useState } from 'react';
import { saveSettingWithConflictCheck } from '../services/settingsService';
import type { SiteSetting } from '../types/domain';

export type AutoSaveStatus = 'idle' | 'dirty' | 'saving' | 'saved' | 'conflict' | 'error';

export interface AutoSaveEntryState {
  status: AutoSaveStatus;
  errorMessage?: string;
  lastSavedAt?: string;
  conflictValue?: string;
  conflictVersion?: number;
}

export function useAutoSaveSetting(params: {
  userId: string | undefined;
  onServerConfirmed: (updated: SiteSetting) => void;
  debounceMs?: number;
  maxRetries?: number;
}) {
  const { userId, onServerConfirmed, debounceMs = 800, maxRetries = 2 } = params;
  const [statuses, setStatuses] = useState<Record<string, AutoSaveEntryState>>({});
  const timersRef = useRef<Record<string, number>>({});

  useEffect(() => {
    return () => {
      for (const t of Object.values(timersRef.current)) {
        window.clearTimeout(t);
      }
    };
  }, []);

  const executeSave = useCallback(
    async (key: string, value: string, expectedVersion: number, attempt = 0): Promise<void> => {
      if (!userId) return;
      setStatuses((prev) => ({
        ...prev,
        [key]: { ...prev[key], status: 'saving', errorMessage: undefined },
      }));

      try {
        const result = await saveSettingWithConflictCheck({
          userId,
          key,
          value,
          expectedVersion,
        });

        if (result.status === 'conflict') {
          setStatuses((prev) => ({
            ...prev,
            [key]: {
              status: 'conflict',
              conflictValue: result.currentValue,
              conflictVersion: result.currentVersion,
              errorMessage:
                'Conflit détecté : une autre session a modifié ce paramètre entre-temps.',
            },
          }));
          return;
        }

        // Confirmation uniquement après ACK positif serveur
        onServerConfirmed(result.setting);
        setStatuses((prev) => ({
          ...prev,
          [key]: {
            status: 'saved',
            lastSavedAt: result.setting.updated_at || new Date().toISOString(),
          },
        }));
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erreur réseau lors de la sauvegarde.';
        const isTransient = msg.toLowerCase().includes('fetch') || msg.toLowerCase().includes('network');
        if (isTransient && attempt < maxRetries) {
          window.setTimeout(() => {
            void executeSave(key, value, expectedVersion, attempt + 1);
          }, 900 * (attempt + 1));
          return;
        }
        setStatuses((prev) => ({
          ...prev,
          [key]: { status: 'error', errorMessage: msg },
        }));
      }
    },
    [maxRetries, onServerConfirmed, userId]
  );

  const scheduleAutoSave = useCallback(
    (key: string, value: string, expectedVersion: number, immediate = false) => {
      if (timersRef.current[key]) {
        window.clearTimeout(timersRef.current[key]);
      }

      if (immediate) {
        void executeSave(key, value, expectedVersion, 0);
        return;
      }

      setStatuses((prev) => ({
        ...prev,
        [key]: { ...prev[key], status: 'dirty', errorMessage: undefined },
      }));

      timersRef.current[key] = window.setTimeout(() => {
        void executeSave(key, value, expectedVersion, 0);
      }, debounceMs);
    },
    [debounceMs, executeSave]
  );

  const clearStatus = useCallback((key: string) => {
    setStatuses((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  return {
    statuses,
    scheduleAutoSave,
    clearStatus,
  };
}
