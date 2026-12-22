import { supabase } from '../services/supabaseClient';

/**
 * Utilitaires WebRTC mutualisés (consultations à distance & appels directs messagerie).
 * Optimisés pour les connexions mobiles variables et les réseaux 4G du Gabon.
 *
 * Sécurité :
 *  - Les identifiants TURN Metered Open Relay ne sont JAMAIS lus depuis VITE_*.
 *  - Ils sont récupérés uniquement côté serveur via l'Edge Function authentifiée
 *    `get-turn-credentials` (secrets stockés dans Supabase Edge Function Secrets).
 *  - Les serveurs STUN existants sont toujours conservés en tête de liste.
 *  - Aucun enregistrement audio/vidéo (MediaRecorder strictement absent).
 */

export type WebRtcCallKind = 'audio' | 'video';

export type IceFetchContext = 'direct_call' | 'consultation';

export const DEFAULT_STUN_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun1.l.google.com:19302' },
  { urls: 'stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

export interface IceConfigResult {
  iceServers: RTCIceServer[];
  turnEnabled: boolean;
  source: 'metered_api' | 'metered_static' | 'stun_only';
}

const ICE_CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes (en mémoire uniquement)
const iceCache = new Map<string, { expiresAt: number; value: IceConfigResult }>();

function isSafeIceUrl(url: string): boolean {
  const lower = url.trim().toLowerCase();
  return lower.startsWith('stun:') || lower.startsWith('turn:') || lower.startsWith('turns:');
}

export function sanitizeIceServerList(servers: unknown): RTCIceServer[] {
  if (!Array.isArray(servers)) return [];
  const out: RTCIceServer[] = [];

  for (const item of servers) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    let urls: string | string[];

    if (typeof raw.urls === 'string') {
      if (!isSafeIceUrl(raw.urls)) continue;
      urls = raw.urls.trim();
    } else if (Array.isArray(raw.urls)) {
      const valid = raw.urls
        .filter((u): u is string => typeof u === 'string' && isSafeIceUrl(u))
        .map((u) => u.trim());
      if (valid.length === 0) continue;
      urls = valid;
    } else {
      continue;
    }

    const entry: RTCIceServer = { urls };
    if (typeof raw.username === 'string' && raw.username.trim()) {
      entry.username = raw.username.trim();
    }
    if (typeof raw.credential === 'string' && raw.credential.trim()) {
      entry.credential = raw.credential.trim();
    }
    out.push(entry);
  }

  return out;
}

export function mergeIceServers(
  base: RTCIceServer[],
  additions: RTCIceServer[]
): RTCIceServer[] {
  const seen = new Set<string>();
  const merged: RTCIceServer[] = [];

  for (const server of [...base, ...additions]) {
    const key = Array.isArray(server.urls)
      ? server.urls.map((u) => u.trim().toLowerCase()).sort().join('|')
      : String(server.urls).trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(server);
  }

  return merged;
}

export function hasTurnServers(servers: RTCIceServer[]): boolean {
  return servers.some((s) => {
    const list = Array.isArray(s.urls) ? s.urls : [s.urls];
    return list.some((u) => {
      const lower = String(u).trim().toLowerCase();
      return lower.startsWith('turn:') || lower.startsWith('turns:');
    });
  });
}

export function buildIceServers(extraServers?: RTCIceServer[]): RTCIceServer[] {
  const safeExtras = sanitizeIceServerList(extraServers ?? []);
  return mergeIceServers(DEFAULT_STUN_SERVERS, safeExtras);
}

export function buildRtcConfiguration(options?: {
  forceRelay?: boolean;
  iceServers?: RTCIceServer[];
}): RTCConfiguration {
  return {
    iceServers: buildIceServers(options?.iceServers),
    iceCandidatePoolSize: 6,
    bundlePolicy: 'max-bundle',
    rtcpMuxPolicy: 'require',
    ...(options?.forceRelay ? { iceTransportPolicy: 'relay' } : {}),
  };
}

/**
 * Récupère les serveurs STUN + relais TURN Metered depuis l'Edge Function
 * sécurisée `get-turn-credentials`. En cas d'indisponibilité ou de secrets
 * non encore configurés, retombe proprement sur les serveurs STUN existants.
 */
export async function fetchAuthorizedIceServers(params: {
  context: IceFetchContext;
  resourceId: string;
}): Promise<IceConfigResult> {
  const fallback: IceConfigResult = {
    iceServers: [...DEFAULT_STUN_SERVERS],
    turnEnabled: false,
    source: 'stun_only',
  };

  if (!supabase || !params.resourceId) return fallback;

  const cacheKey = `${params.context}:${params.resourceId}`;
  const cached = iceCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  try {
    const { data, error } = await supabase.functions.invoke('get-turn-credentials', {
      body: {
        context: params.context,
        resourceId: params.resourceId,
      },
    });

    if (error || !data || typeof data !== 'object') {
      return fallback;
    }

    const payload = data as {
      iceServers?: unknown;
      source?: IceConfigResult['source'];
      ttlSeconds?: number;
    };
    const merged = buildIceServers(sanitizeIceServerList(payload.iceServers));
    const result: IceConfigResult = {
      iceServers: merged,
      turnEnabled: hasTurnServers(merged),
      source:
        payload.source === 'metered_api' || payload.source === 'metered_static'
          ? payload.source
          : 'stun_only',
    };

    const ttlMs =
      typeof payload.ttlSeconds === 'number' && payload.ttlSeconds > 0
        ? Math.min(payload.ttlSeconds * 1000, ICE_CACHE_TTL_MS)
        : ICE_CACHE_TTL_MS;

    iceCache.set(cacheKey, {
      expiresAt: Date.now() + ttlMs,
      value: result,
    });

    return result;
  } catch {
    return fallback;
  }
}

export function clearIceServerCache(resourceId?: string): void {
  if (!resourceId) {
    iceCache.clear();
    return;
  }
  for (const key of iceCache.keys()) {
    if (key.endsWith(`:${resourceId}`)) {
      iceCache.delete(key);
    }
  }
}

export function getMediaStreamConstraints(callType: WebRtcCallKind): MediaStreamConstraints {
  const audioConstraints: MediaTrackConstraints = {
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  };

  if (callType === 'audio') {
    return { audio: audioConstraints, video: false };
  }

  return {
    audio: audioConstraints,
    video: {
      width: { ideal: 480, max: 640 },
      height: { ideal: 360, max: 480 },
      frameRate: { ideal: 20, max: 24 },
      facingMode: 'user',
    },
  };
}

export function formatCallDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const hrs = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export interface RingtoneController {
  stop: () => void;
}

/**
 * Sonnerie synthétique discrète via Web Audio API (aucun fichier audio externe).
 * Tolère les restrictions autoplay des navigateurs mobiles sans lever d'erreur.
 */
export function startSubtleRingtone(mode: 'incoming' | 'outgoing'): RingtoneController {
  let intervalId: number | null = null;
  let audioCtx: AudioContext | null = null;
  let stopped = false;

  const playToneBurst = () => {
    if (stopped) return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtx) {
        audioCtx = new AudioCtx();
      }
      if (audioCtx.state === 'suspended') {
        void audioCtx.resume().catch(() => {});
      }

      const now = audioCtx.currentTime;
      const gain = audioCtx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.connect(audioCtx.destination);

      const osc = audioCtx.createOscillator();
      osc.type = 'sine';
      if (mode === 'incoming') {
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.setValueAtTime(554.37, now + 0.18);
        gain.gain.exponentialRampToValueAtTime(0.06, now + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.65);
        osc.connect(gain);
        osc.start(now);
        osc.stop(now + 0.68);
      } else {
        osc.frequency.setValueAtTime(425, now);
        gain.gain.exponentialRampToValueAtTime(0.03, now + 0.05);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.85);
        osc.connect(gain);
        osc.start(now);
        osc.stop(now + 0.9);
      }
    } catch {
      // Autoplay bloqué ou AudioContext indisponible
    }
  };

  playToneBurst();
  intervalId = window.setInterval(playToneBurst, mode === 'incoming' ? 2400 : 3200);

  return {
    stop: () => {
      stopped = true;
      if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
      if (audioCtx) {
        void audioCtx.close().catch(() => {});
        audioCtx = null;
      }
    },
  };
}

/**
 * Coupe ou réactive la sortie audio distante sur un élément média HTML.
 */
export async function applyAudioOutputVolume(
  el: HTMLMediaElement | null,
  speakerOn: boolean
): Promise<void> {
  if (!el) return;
  el.muted = !speakerOn;
  el.volume = speakerOn ? 1 : 0;
}
