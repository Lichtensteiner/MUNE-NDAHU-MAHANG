import { useEffect, useRef, useState } from 'react';
import { supabase } from '../services/supabaseClient';

export type RealtimeStatus = 'connecting' | 'connected' | 'error' | 'offline';

export interface AdminRealtimeCallbacks {
  onSettingsChange?: (payload: { new?: Record<string, unknown> }) => void;
  onMediaChange?: () => void;
  onContentsChange?: () => void;
  onEventsChange?: () => void;
  onProfilesChange?: () => void;
  onSupportChange?: () => void;
  onNotificationsChange?: () => void;
  onConversationNotificationsChange?: () => void;
  onTasksChange?: () => void;
  onAppointmentsChange?: () => void;
  onFallbackPoll?: () => void;
}

/**
 * Abonnement Supabase Realtime consolidé pour le tableau de bord administrateur.
 * Inclut : nettoyage automatique, détection d'erreur, reconnexion contrôlée et polling de secours.
 * N'écoute JAMAIS patient_records, patient_documents ni private_messages.
 */
export function useAdminRealtime(callbacks: AdminRealtimeCallbacks) {
  const [status, setStatus] = useState<RealtimeStatus>('connecting');
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);
  const cbRef = useRef(callbacks);
  cbRef.current = callbacks;

  useEffect(() => {
    if (!supabase) {
      setStatus('offline');
      return;
    }

    let cancelled = false;
    let pollTimer: number | null = null;
    let reconnectTimer: number | null = null;
    let reconnectAttempts = 0;
    let currentChannel: ReturnType<typeof supabase.channel> | null = null;

    const markEvent = () => {
      if (!cancelled) {
        setLastSyncAt(new Date().toISOString());
      }
    };

    const startFallbackPolling = () => {
      if (pollTimer !== null) return;
      pollTimer = window.setInterval(() => {
        if (!cancelled && navigator.onLine) {
          cbRef.current.onFallbackPoll?.();
          markEvent();
        }
      }, 45_000);
    };

    const stopFallbackPolling = () => {
      if (pollTimer !== null) {
        window.clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const connect = () => {
      if (cancelled || !supabase) return;
      if (!navigator.onLine) {
        setStatus('offline');
        startFallbackPolling();
        return;
      }
      if (currentChannel) {
        void supabase.removeChannel(currentChannel);
        currentChannel = null;
      }

      setStatus('connecting');
      const channelName = `admin-console-realtime-${Date.now()}`;
      const channel = supabase
        .channel(channelName)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'site_settings' }, (payload) => {
          cbRef.current.onSettingsChange?.({ new: payload.new as Record<string, unknown> });
          markEvent();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'media_items' }, () => {
          cbRef.current.onMediaChange?.();
          markEvent();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'site_contents' }, () => {
          cbRef.current.onContentsChange?.();
          markEvent();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'temple_events' }, () => {
          cbRef.current.onEventsChange?.();
          markEvent();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () => {
          cbRef.current.onProfilesChange?.();
          markEvent();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'support_requests' }, () => {
          cbRef.current.onSupportChange?.();
          markEvent();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'user_notifications' }, () => {
          cbRef.current.onNotificationsChange?.();
          markEvent();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'conversation_notifications' }, () => {
          cbRef.current.onConversationNotificationsChange?.();
          markEvent();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'admin_tasks' }, () => {
          cbRef.current.onTasksChange?.();
          markEvent();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'appointments' }, () => {
          cbRef.current.onAppointmentsChange?.();
          markEvent();
        })
        .subscribe((state) => {
          if (cancelled) return;
          if (state === 'SUBSCRIBED') {
            reconnectAttempts = 0;
            setStatus('connected');
            stopFallbackPolling();
            markEvent();
          } else if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT' || state === 'CLOSED') {
            setStatus('error');
            startFallbackPolling();
            if (reconnectAttempts < 4) {
              const delay = Math.min(30_000, 3_000 * Math.pow(2, reconnectAttempts));
              reconnectAttempts += 1;
              if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
              reconnectTimer = window.setTimeout(connect, delay);
            }
          }
        });

      currentChannel = channel;
    };

    const handleOnline = () => {
      reconnectAttempts = 0;
      connect();
    };
    const handleOffline = () => {
      setStatus('offline');
      startFallbackPolling();
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    connect();

    return () => {
      cancelled = true;
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      stopFallbackPolling();
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (currentChannel && supabase) {
        void supabase.removeChannel(currentChannel);
      }
    };
  }, []);

  return { status, lastSyncAt };
}
