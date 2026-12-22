/**
 * Utilitaires WebRTC mutualisés (consultations à distance & appels directs messagerie).
 * Optimisés pour les connexions mobiles variables et les réseaux 4G du Gabon.
 * Aucun enregistrement audio/vidéo (MediaRecorder strictement absent).
 */

export type WebRtcCallKind = 'audio' | 'video';

export interface IceServerEnvConfig {
  turnUrl?: string;
  turnUsername?: string;
  turnCredential?: string;
}

export function buildIceServers(override?: IceServerEnvConfig): RTCIceServer[] {
  const servers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ];

  const turnUrl =
    override?.turnUrl ?? (import.meta.env?.VITE_TURN_URL as string | undefined);
  const turnUser =
    override?.turnUsername ?? (import.meta.env?.VITE_TURN_USERNAME as string | undefined);
  const turnCred =
    override?.turnCredential ?? (import.meta.env?.VITE_TURN_CREDENTIAL as string | undefined);

  if (turnUrl && turnUrl.trim()) {
    const urls = turnUrl
      .split(',')
      .map((u) => u.trim())
      .filter((u) => u.startsWith('turn:') || u.startsWith('turns:') || u.startsWith('stun:'));

    if (urls.length > 0) {
      servers.push({
        urls,
        ...(turnUser?.trim() ? { username: turnUser.trim() } : {}),
        ...(turnCred?.trim() ? { credential: turnCred.trim() } : {}),
      });
    }
  }

  return servers;
}

export function buildRtcConfiguration(options?: {
  forceRelay?: boolean;
  env?: IceServerEnvConfig;
}): RTCConfiguration {
  return {
    iceServers: buildIceServers(options?.env),
    iceCandidatePoolSize: 6,
    bundlePolicy: 'max-bundle',
    rtcpMuxPolicy: 'require',
    ...(options?.forceRelay ? { iceTransportPolicy: 'relay' } : {}),
  };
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

export function hasTurnConfigured(override?: IceServerEnvConfig): boolean {
  const raw = override?.turnUrl ?? (import.meta.env?.VITE_TURN_URL as string | undefined) ?? '';
  return raw
    .split(',')
    .map((u) => u.trim())
    .some((u) => u.startsWith('turn:') || u.startsWith('turns:'));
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
        // Double carillon doux (440 Hz -> 554 Hz)
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.setValueAtTime(554.37, now + 0.18);
        gain.gain.exponentialRampToValueAtTime(0.06, now + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.65);
        osc.connect(gain);
        osc.start(now);
        osc.stop(now + 0.68);
      } else {
        // Tonalité d'appel discrète (425 Hz)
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
