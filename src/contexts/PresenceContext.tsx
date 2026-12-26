import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { supabase } from '../services/supabaseClient';
import { sanitizeAvatarUrl } from '../services/memberService';
import { useAuth } from './AuthContext';

export const PRESENCE_CHANNEL_NAME = 'platform-presence-v1';

/**
 * Espace générique affiché dans la présence temps réel.
 * CONFIDENTIALITÉ : ne jamais exposer le statut « patient », un dossier clinique,
 * une route privée ou une adresse e-mail dans le flux de présence partagé.
 */
export type PublicPresenceScope = 'direction' | 'editorial' | 'community';

export type PresenceConnectionState =
  | 'idle'
  | 'connecting'
  | 'online'
  | 'offline'
  | 'error';

export interface PresenceRawEntry {
  userId?: unknown;
  displayName?: unknown;
  avatarUrl?: unknown;
  scope?: unknown;
  sessionId?: unknown;
  connectedAt?: unknown;
}

export interface OnlineUserSummary {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  scope: PublicPresenceScope;
  deviceCount: number;
  connectedAt: string;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function getPresencePrivacyStorageKey(userId: string): string {
  return `mune-presence-hidden-${userId}`;
}

export function derivePublicPresenceScope(roles: string[]): PublicPresenceScope {
  if (roles.includes('administrator') || roles.includes('spiritual_responsible')) {
    return 'direction';
  }
  if (roles.includes('editor')) {
    return 'editorial';
  }
  return 'community';
}

export function sanitizePresenceDisplayName(rawName: unknown): string {
  if (typeof rawName !== 'string') return 'Utilisateur';
  const cleaned = rawName
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '')
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .trim()
    .slice(0, 64);
  return cleaned || 'Utilisateur';
}

export function buildPresencePayload(params: {
  userId: string;
  fullName: string | null | undefined;
  avatarUrl: string | null | undefined;
  roles: string[];
  sessionId: string;
  connectedAt?: string;
}): {
  userId: string;
  displayName: string;
  avatarUrl: string | null;
  scope: PublicPresenceScope;
  sessionId: string;
  connectedAt: string;
} {
  return {
    userId: params.userId,
    displayName: sanitizePresenceDisplayName(params.fullName),
    avatarUrl: sanitizeAvatarUrl(params.avatarUrl ?? null),
    scope: derivePublicPresenceScope(params.roles),
    sessionId: params.sessionId.slice(0, 64),
    connectedAt: params.connectedAt ?? new Date().toISOString(),
  };
}

/**
 * Agrège l'état CRDT Supabase Presence en une liste unique par utilisateur.
 * Un utilisateur multi-appareils / multi-onglets reste « en ligne » tant qu'au moins
 * une session active subsiste sous sa clé `userId`.
 */
export function aggregatePresenceState(
  state: Record<string, PresenceRawEntry[]>
): OnlineUserSummary[] {
  const byUser = new Map<string, OnlineUserSummary>();

  for (const [presenceKey, entries] of Object.entries(state)) {
    if (!Array.isArray(entries) || entries.length === 0) continue;
    const validEntries = entries.filter(
      (entry): entry is PresenceRawEntry => Boolean(entry && typeof entry === 'object')
    );
    if (validEntries.length === 0) continue;

    const first = validEntries[0];
    const candidateId =
      typeof first.userId === 'string' && UUID_REGEX.test(first.userId)
        ? first.userId
        : UUID_REGEX.test(presenceKey)
          ? presenceKey
          : '';
    if (!candidateId) continue;

    const uniqueSessions = new Set<string>();
    let earliestIso = '';

    for (const entry of validEntries) {
      if (typeof entry.sessionId === 'string' && entry.sessionId.trim()) {
        uniqueSessions.add(entry.sessionId.trim());
      } else {
        uniqueSessions.add(`legacy-${uniqueSessions.size}`);
      }
      if (typeof entry.connectedAt === 'string' && entry.connectedAt.trim()) {
        if (!earliestIso || entry.connectedAt < earliestIso) {
          earliestIso = entry.connectedAt;
        }
      }
    }

    const scopeRaw = String(first.scope ?? '');
    const scope: PublicPresenceScope =
      scopeRaw === 'direction' || scopeRaw === 'editorial' ? scopeRaw : 'community';

    const avatarUrl =
      typeof first.avatarUrl === 'string' ? sanitizeAvatarUrl(first.avatarUrl) : null;

    byUser.set(candidateId, {
      userId: candidateId,
      displayName: sanitizePresenceDisplayName(first.displayName),
      avatarUrl,
      scope,
      deviceCount: Math.max(1, uniqueSessions.size),
      connectedAt: earliestIso || new Date().toISOString(),
    });
  }

  return Array.from(byUser.values()).sort((a, b) =>
    a.displayName.localeCompare(b.displayName, 'fr', { sensitivity: 'base' })
  );
}

export function formatPresenceCountLabel(count: number): string {
  if (count <= 0) return 'Aucun utilisateur visible en ligne';
  if (count === 1) return '1 utilisateur en ligne';
  return `${count} utilisateurs en ligne`;
}

function generateTabSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `tab-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function readHiddenPreference(userId: string): boolean {
  try {
    return window.localStorage.getItem(getPresencePrivacyStorageKey(userId)) === '1';
  } catch {
    return false;
  }
}

interface PresenceContextValue {
  onlineUsers: OnlineUserSummary[];
  totalOnline: number;
  connectionState: PresenceConnectionState;
  isHidden: boolean;
  setHidden: (hidden: boolean) => void;
  isUserOnline: (userId: string | null | undefined) => boolean;
  getUserDeviceCount: (userId: string | null | undefined) => number;
}

const PresenceContext = createContext<PresenceContextValue>({
  onlineUsers: [],
  totalOnline: 0,
  connectionState: 'idle',
  isHidden: false,
  setHidden: () => {},
  isUserOnline: () => false,
  getUserDeviceCount: () => 0,
});

export const PresenceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, profile, roles, rolesLoaded } = useAuth();
  const [onlineUsers, setOnlineUsers] = useState<OnlineUserSummary[]>([]);
  const [connectionState, setConnectionState] = useState<PresenceConnectionState>('idle');
  const [isHidden, setIsHiddenState] = useState<boolean>(false);

  const channelRef = useRef<RealtimeChannel | null>(null);
  const sessionIdRef = useRef<string>(generateTabSessionId());
  const isHiddenRef = useRef<boolean>(false);
  const connectedAtRef = useRef<string>(new Date().toISOString());
  const isSubscribedRef = useRef<boolean>(false);
  const userId = user?.id ?? '';

  // Charger la préférence de confidentialité propre à l'utilisateur actif
  useEffect(() => {
    if (!userId) {
      setIsHiddenState(false);
      isHiddenRef.current = false;
      return;
    }
    const hidden = readHiddenPreference(userId);
    setIsHiddenState(hidden);
    isHiddenRef.current = hidden;
  }, [userId]);

  const buildCurrentPayload = useCallback(() => {
    if (!userId) return null;
    const rawName =
      profile?.full_name?.trim() ||
      (typeof user?.user_metadata?.full_name === 'string'
        ? user.user_metadata.full_name.trim()
        : '');
    return buildPresencePayload({
      userId,
      fullName: rawName || 'Membre',
      avatarUrl: profile?.avatar_url ?? null,
      roles,
      sessionId: sessionIdRef.current,
      connectedAt: connectedAtRef.current,
    });
  }, [profile?.avatar_url, profile?.full_name, roles, user?.user_metadata?.full_name, userId]);

  const setHidden = useCallback(
    (hidden: boolean) => {
      setIsHiddenState(hidden);
      isHiddenRef.current = hidden;
      if (userId) {
        try {
          window.localStorage.setItem(getPresencePrivacyStorageKey(userId), hidden ? '1' : '0');
        } catch {
          // Stockage local indisponible
        }
      }
      const ch = channelRef.current;
      if (!ch || !isSubscribedRef.current) return;
      if (hidden) {
        void ch.untrack();
      } else {
        const payload = buildCurrentPayload();
        if (payload && navigator.onLine) {
          void ch.track(payload);
        }
      }
    },
    [buildCurrentPayload, userId]
  );

  // Gestion du cycle de vie Realtime Presence (connexion, reconnexion, déconnexion, onglet fermé)
  useEffect(() => {
    if (!supabase || !userId || !rolesLoaded) {
      setOnlineUsers([]);
      setConnectionState('idle');
      return;
    }

    if (profile?.account_status && profile.account_status !== 'active') {
      setOnlineUsers([]);
      setConnectionState('idle');
      return;
    }

    const client = supabase;
    connectedAtRef.current = new Date().toISOString();
    setConnectionState(typeof navigator !== 'undefined' && !navigator.onLine ? 'offline' : 'connecting');

    const channel = client.channel(PRESENCE_CHANNEL_NAME, {
      config: {
        presence: {
          key: userId,
        },
      },
    });
    channelRef.current = channel;
    isSubscribedRef.current = false;

    const syncPresence = () => {
      try {
        const state = channel.presenceState<PresenceRawEntry>();
        setOnlineUsers(aggregatePresenceState(state));
      } catch {
        setOnlineUsers([]);
      }
    };

    channel
      .on('presence', { event: 'sync' }, syncPresence)
      .on('presence', { event: 'join' }, syncPresence)
      .on('presence', { event: 'leave' }, syncPresence)
      .subscribe(async (status) => {
        if (channelRef.current !== channel) return;
        if (status === 'SUBSCRIBED') {
          isSubscribedRef.current = true;
          setConnectionState(navigator.onLine ? 'online' : 'offline');
          if (!isHiddenRef.current && navigator.onLine) {
            const payload = buildCurrentPayload();
            if (payload) {
              try {
                await channel.track(payload);
              } catch {
                // Reprise automatique à la reconnexion
              }
            }
          }
          syncPresence();
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          isSubscribedRef.current = false;
          setConnectionState(navigator.onLine ? 'error' : 'offline');
        } else if (status === 'CLOSED') {
          isSubscribedRef.current = false;
          setConnectionState('offline');
        }
      });

    const handleOffline = () => {
      setConnectionState('offline');
      if (channelRef.current === channel && isSubscribedRef.current) {
        void channel.untrack();
      }
    };

    const handleOnline = () => {
      if (channelRef.current !== channel) return;
      if (isSubscribedRef.current) {
        setConnectionState('online');
        if (!isHiddenRef.current) {
          const payload = buildCurrentPayload();
          if (payload) void channel.track(payload);
        }
      } else {
        setConnectionState('connecting');
      }
    };

    const handlePageHide = () => {
      if (channelRef.current === channel && isSubscribedRef.current) {
        void channel.untrack();
      }
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    window.addEventListener('pagehide', handlePageHide);
    window.addEventListener('beforeunload', handlePageHide);

    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('pagehide', handlePageHide);
      window.removeEventListener('beforeunload', handlePageHide);
      isSubscribedRef.current = false;
      channelRef.current = null;
      void channel.untrack();
      void client.removeChannel(channel);
      setOnlineUsers([]);
    };
  }, [buildCurrentPayload, profile?.account_status, rolesLoaded, userId]);

  // Mettre à jour le payload si le profil (nom/avatar) change pendant la session
  useEffect(() => {
    const ch = channelRef.current;
    if (!ch || !isSubscribedRef.current || isHiddenRef.current || !navigator.onLine) return;
    const payload = buildCurrentPayload();
    if (payload) {
      void ch.track(payload);
    }
  }, [buildCurrentPayload]);

  const onlineMap = useMemo(() => {
    const map = new Map<string, OnlineUserSummary>();
    for (const u of onlineUsers) {
      map.set(u.userId, u);
    }
    return map;
  }, [onlineUsers]);

  const isUserOnline = useCallback(
    (targetUserId: string | null | undefined) => {
      if (!targetUserId) return false;
      return onlineMap.has(targetUserId);
    },
    [onlineMap]
  );

  const getUserDeviceCount = useCallback(
    (targetUserId: string | null | undefined) => {
      if (!targetUserId) return 0;
      return onlineMap.get(targetUserId)?.deviceCount ?? 0;
    },
    [onlineMap]
  );

  const value = useMemo<PresenceContextValue>(
    () => ({
      onlineUsers,
      totalOnline: onlineUsers.length,
      connectionState,
      isHidden,
      setHidden,
      isUserOnline,
      getUserDeviceCount,
    }),
    [connectionState, getUserDeviceCount, isHidden, isUserOnline, onlineUsers, setHidden]
  );

  return <PresenceContext.Provider value={value}>{children}</PresenceContext.Provider>;
};

export function usePresence(): PresenceContextValue {
  return useContext(PresenceContext);
}
