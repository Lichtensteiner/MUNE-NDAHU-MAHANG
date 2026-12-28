import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Lock,
  Mic,
  MicOff,
  PhoneOff,
  RefreshCw,
  ShieldCheck,
  Video,
  VideoOff,
  Wifi,
  WifiOff,
} from 'lucide-react';
import { supabase } from '../../services/supabaseClient';
import {
  updateConsultationLifecycle,
  verifyVideoRoomAccess,
} from '../../services/patientWorkflowService';
import {
  buildRtcConfiguration,
  clearIceServerCache,
  fetchAuthorizedIceServers,
  formatCallDuration,
  getMediaStreamConstraints,
} from '../../utils/webrtc';
import type { VideoRoomAccessInfo } from '../../types/domain';

type CallPhase =
  | 'verifying'
  | 'denied'
  | 'waiting_peer'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'ended';

interface VideoConsultationRoomProps {
  appointmentId: string;
  currentUserId: string;
  initialCallMode?: 'video' | 'audio';
  onExit: () => void;
}

const formatDuration = formatCallDuration;

export const VideoConsultationRoom: React.FC<VideoConsultationRoomProps> = ({
  appointmentId,
  currentUserId,
  initialCallMode = 'video',
  onExit,
}) => {
  const [phase, setPhase] = useState<CallPhase>('verifying');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [accessInfo, setAccessInfo] = useState<VideoRoomAccessInfo | null>(null);
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(initialCallMode === 'video');
  const [audioOnlyMode, setAudioOnlyMode] = useState(initialCallMode === 'audio');
  const [peerPresent, setPeerPresent] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [networkHint, setNetworkHint] = useState<string | null>(null);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const mountedRef = useRef(true);
  const startedLifecycleRef = useRef(false);
  const peerUserIdRef = useRef<string | null>(null);
  const creatingOfferRef = useRef(false);
  const iceServersRef = useRef<RTCIceServer[] | undefined>(undefined);

  const cleanupMediaAndSignaling = useCallback(() => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => track.stop());
      localStreamRef.current = null;
    }
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = null;
    }
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }
    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    if (channelRef.current && supabase) {
      void supabase.removeChannel(channelRef.current);
      channelRef.current = null;
    }
    pendingIceRef.current = [];
    iceServersRef.current = undefined;
    clearIceServerCache(appointmentId);
  }, [appointmentId]);

  const ensurePeerConnection = useCallback(
    (roomChannel: RealtimeChannel) => {
      if (pcRef.current) return pcRef.current;

      const pc = new RTCPeerConnection(
        buildRtcConfiguration({ iceServers: iceServersRef.current })
      );

      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((track) => {
          pc.addTrack(track, localStreamRef.current!);
        });
      }

      pc.ontrack = (event) => {
        const [stream] = event.streams;
        if (remoteVideoRef.current && stream) {
          remoteVideoRef.current.srcObject = stream;
        }
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          void roomChannel.send({
            type: 'broadcast',
            event: 'webrtc:ice',
            payload: {
              senderId: currentUserId,
              candidate: event.candidate.toJSON(),
            },
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (!mountedRef.current) return;
        const st = pc.connectionState;
        if (st === 'connected') {
          setPhase('connected');
          setNetworkHint(null);
          if (!startedLifecycleRef.current) {
            startedLifecycleRef.current = true;
            void updateConsultationLifecycle(appointmentId, 'start').catch(() => {});
          }
        } else if (st === 'connecting') {
          setPhase('connecting');
        } else if (st === 'disconnected') {
          setPhase('reconnecting');
          setNetworkHint(
            'Connexion instable détectée. Tentative de rétablissement automatique…'
          );
        } else if (st === 'failed') {
          setPhase('reconnecting');
          setNetworkHint(
            'La liaison directe n’a pas abouti (réseau mobile ou pare-feu strict). Essayez de relancer ou de passer en audio uniquement.'
          );
        }
      };

      pcRef.current = pc;
      return pc;
    },
    [appointmentId, currentUserId]
  );

  const flushPendingIce = useCallback(async (pc: RTCPeerConnection) => {
    const queue = pendingIceRef.current.splice(0);
    for (const candidate of queue) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignorer les candidats obsolètes
      }
    }
  }, []);

  const initiateOffer = useCallback(
    async (roomChannel: RealtimeChannel, restartIce = false) => {
      if (creatingOfferRef.current) return;
      creatingOfferRef.current = true;
      try {
        const pc = ensurePeerConnection(roomChannel);
        if (pc.signalingState !== 'stable' && !restartIce) return;
        setPhase('connecting');
        const offer = await pc.createOffer({ iceRestart: restartIce });
        await pc.setLocalDescription(offer);
        await roomChannel.send({
          type: 'broadcast',
          event: 'webrtc:offer',
          payload: { senderId: currentUserId, sdp: offer },
        });
      } catch {
        if (mountedRef.current) {
          setNetworkHint('Impossible d’initier la négociation vidéo. Réessayez.');
        }
      } finally {
        creatingOfferRef.current = false;
      }
    },
    [currentUserId, ensurePeerConnection]
  );

  useEffect(() => {
    mountedRef.current = true;
    let active = true;

    async function bootstrap() {
      try {
        if (!supabase) {
          throw new Error('Client Supabase indisponible.');
        }

        // 1. Contrôle serveur STRICT avant toute activation caméra/micro ou canal Realtime
        const info = await verifyVideoRoomAccess(appointmentId);
        if (!active) return;
        setAccessInfo(info);

        // 1b. Récupération des serveurs STUN + relais TURN Metered côté serveur (zéro secret client)
        const iceConfig = await fetchAuthorizedIceServers({
          context: 'consultation',
          resourceId: appointmentId,
        });
        if (!active) return;
        iceServersRef.current = iceConfig.iceServers;

        // 2. Capture média optimisée pour connexions variables (audio seul direct ou repli)
        let stream: MediaStream;
        if (initialCallMode === 'audio') {
          try {
            stream = await navigator.mediaDevices.getUserMedia(
              getMediaStreamConstraints('audio')
            );
            setAudioOnlyMode(true);
            setCamEnabled(false);
          } catch {
            throw new Error(
              'Autorisez l’accès au microphone dans votre navigateur pour démarrer l’appel audio.'
            );
          }
        } else {
          try {
            stream = await navigator.mediaDevices.getUserMedia(
              getMediaStreamConstraints('video')
            );
          } catch {
            try {
              stream = await navigator.mediaDevices.getUserMedia(
                getMediaStreamConstraints('audio')
              );
              setAudioOnlyMode(true);
              setCamEnabled(false);
              setNetworkHint(
                'Caméra inaccessible : la consultation démarre en mode audio uniquement.'
              );
            } catch {
              throw new Error(
                'Autorisez l’accès au microphone et/ou à la caméra dans votre navigateur pour entrer dans la salle.'
              );
            }
          }
        }

        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        localStreamRef.current = stream;
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }

        // 3. Signalisation WebRTC via Supabase Realtime (canal privé scoped par room_token)
        const channel = supabase.channel(`video-room:${info.room_token}`, {
          config: {
            broadcast: { self: false },
            presence: { key: currentUserId },
          },
        });
        channelRef.current = channel;

        const syncPresence = () => {
          const state = channel.presenceState<{ role?: string; userId?: string }>();
          const others = Object.keys(state).filter((k) => k !== currentUserId);
          const hasPeer = others.length > 0;
          setPeerPresent(hasPeer);
          if (hasPeer) {
            peerUserIdRef.current = others[0];
            // Déterminisme : un seul pair initie l'offre pour éviter les collisions SDP
            const shouldOffer =
              info.participant_role === 'spiritual_responsible' ||
              currentUserId.localeCompare(others[0]) > 0;
            if (shouldOffer && (!pcRef.current || pcRef.current.connectionState !== 'connected')) {
              void initiateOffer(channel);
            }
          } else if (mountedRef.current) {
            setPhase((prev) => (prev === 'ended' ? 'ended' : 'waiting_peer'));
          }
        };

        channel.on('presence', { event: 'sync' }, syncPresence);
        channel.on('presence', { event: 'join' }, syncPresence);
        channel.on('presence', { event: 'leave' }, ({ key }) => {
          if (key !== currentUserId && mountedRef.current) {
            setPeerPresent(false);
            setNetworkHint('Votre correspondant s’est déconnecté.');
            setPhase((prev) => (prev === 'ended' ? 'ended' : 'waiting_peer'));
          }
        });

        channel.on('broadcast', { event: 'webrtc:offer' }, async ({ payload }) => {
          if (!payload || payload.senderId === currentUserId || !payload.sdp) return;
          try {
            const pc = ensurePeerConnection(channel);
            await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
            await flushPendingIce(pc);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await channel.send({
              type: 'broadcast',
              event: 'webrtc:answer',
              payload: { senderId: currentUserId, sdp: answer },
            });
            if (mountedRef.current) setPhase('connecting');
          } catch {
            if (mountedRef.current) {
              setNetworkHint('Erreur lors de la réponse de connexion.');
            }
          }
        });

        channel.on('broadcast', { event: 'webrtc:answer' }, async ({ payload }) => {
          if (!payload || payload.senderId === currentUserId || !payload.sdp) return;
          const pc = pcRef.current;
          if (!pc || pc.signalingState === 'stable') return;
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
            await flushPendingIce(pc);
          } catch {
            // Ignorer si déjà appliqué
          }
        });

        channel.on('broadcast', { event: 'webrtc:ice' }, async ({ payload }) => {
          if (!payload || payload.senderId === currentUserId || !payload.candidate) return;
          const pc = pcRef.current;
          if (pc && pc.remoteDescription) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
            } catch {
              // Ignorer candidat invalide
            }
          } else {
            pendingIceRef.current.push(payload.candidate);
          }
        });

        channel.on('broadcast', { event: 'webrtc:hangup' }, ({ payload }) => {
          if (!payload || payload.senderId === currentUserId) return;
          if (mountedRef.current) {
            setPhase('ended');
            setNetworkHint('Le correspondant a mis fin à la consultation.');
          }
          cleanupMediaAndSignaling();
        });

        channel.subscribe(async (status) => {
          if (status === 'SUBSCRIBED' && active) {
            setPhase('waiting_peer');
            await channel.track({
              userId: currentUserId,
              role: info.participant_role,
              joinedAt: new Date().toISOString(),
            });
          } else if ((status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') && active) {
            setNetworkHint(
              'Le canal de signalisation rencontre une latence. Vérifiez votre connexion Internet.'
            );
          }
        });
      } catch (err) {
        if (!active) return;
        setPhase('denied');
        setErrorText(
          err instanceof Error ? err.message : 'Impossible d’ouvrir la salle privée.'
        );
        cleanupMediaAndSignaling();
      }
    }

    void bootstrap();

    return () => {
      active = false;
      mountedRef.current = false;
      cleanupMediaAndSignaling();
    };
  }, [
    appointmentId,
    cleanupMediaAndSignaling,
    currentUserId,
    ensurePeerConnection,
    flushPendingIce,
    initiateOffer,
  ]);

  useEffect(() => {
    if (phase !== 'connected') return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase]);

  const toggleMic = () => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !micEnabled;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    setMicEnabled(next);
  };

  const toggleCam = () => {
    const stream = localStreamRef.current;
    if (!stream || audioOnlyMode) return;
    const next = !camEnabled;
    stream.getVideoTracks().forEach((t) => {
      t.enabled = next;
    });
    setCamEnabled(next);
  };

  const switchToAudioOnly = () => {
    const stream = localStreamRef.current;
    if (stream) {
      stream.getVideoTracks().forEach((track) => {
        track.stop();
        stream.removeTrack(track);
      });
    }
    if (pcRef.current) {
      pcRef.current.getSenders().forEach((sender) => {
        if (sender.track && sender.track.kind === 'video') {
          void sender.replaceTrack(null).catch(() => {});
        }
      });
    }
    setAudioOnlyMode(true);
    setCamEnabled(false);
    setNetworkHint('Consultation basculée en mode audio uniquement pour économiser la bande passante.');
  };

  const handleRestartConnection = () => {
    if (channelRef.current) {
      void initiateOffer(channelRef.current, true);
    }
  };

  const handleHangUp = async () => {
    if (channelRef.current) {
      void channelRef.current.send({
        type: 'broadcast',
        event: 'webrtc:hangup',
        payload: { senderId: currentUserId },
      });
    }
    if (startedLifecycleRef.current && accessInfo?.participant_role === 'spiritual_responsible') {
      void updateConsultationLifecycle(appointmentId, 'end').catch(() => {});
    }
    setPhase('ended');
    cleanupMediaAndSignaling();
  };

  const statusLabel: Record<CallPhase, string> = {
    verifying: 'Vérification des autorisations…',
    denied: 'Accès refusé',
    waiting_peer: 'En attente du correspondant',
    connecting: 'Connexion sécurisée en cours…',
    connected: 'Connecté',
    reconnecting: 'Reconnexion en cours…',
    ended: 'Consultation terminée',
  };

  if (phase === 'verifying') {
    return (
      <div className="bg-[#111411] text-[#F8F6F0] rounded-2xl border border-[#A68438]/45 p-10 text-center space-y-3">
        <Loader2 className="w-7 h-7 text-[#A68438] animate-spin mx-auto" />
        <p className="font-serif text-xl">Vérification sécurisée de votre salle privée…</p>
        <p className="text-xs text-[#C9C2B2]">
          Contrôle serveur des autorisations avant activation de la caméra et du microphone.
        </p>
      </div>
    );
  }

  if (phase === 'denied') {
    return (
      <div className="bg-[#FFF5F5] dark:bg-[#231414] border border-[#9B2C2C]/45 rounded-2xl p-8 text-center space-y-4">
        <Lock className="w-8 h-8 text-[#9B2C2C] dark:text-[#F5B7B1] mx-auto" />
        <h3 className="font-serif text-xl text-[#742A2A] dark:text-[#F5B7B1]">
          Accès à la salle refusé
        </h3>
        <p className="text-xs text-[#742A2A] dark:text-[#F5B7B1]/90 max-w-md mx-auto">
          {errorText}
        </p>
        <button
          type="button"
          onClick={onExit}
          className="px-4 py-2 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-lg cursor-pointer"
        >
          Retourner aux consultations
        </button>
      </div>
    );
  }

  return (
    <div className="bg-[#111411] text-[#F8F6F0] rounded-2xl border border-[#A68438]/50 overflow-hidden shadow-lg">
      {/* Barre supérieure */}
      <div className="px-4 sm:px-6 py-3.5 border-b border-[#253B2F] flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-2.5">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium ${
              phase === 'connected'
                ? 'bg-[#1B4332] border-[#A68438]/60 text-[#F8F6F0]'
                : phase === 'reconnecting'
                  ? 'bg-[#5A3E14] border-[#D9822B]/60 text-[#F6C177]'
                  : 'bg-[#1E261F] border-[#34463B] text-[#C9C2B2]'
            }`}
          >
            {phase === 'connected' ? (
              <Wifi className="w-3.5 h-3.5 text-[#86C8A5]" />
            ) : phase === 'reconnecting' ? (
              <WifiOff className="w-3.5 h-3.5" />
            ) : (
              <Loader2 className={`w-3.5 h-3.5 ${phase === 'ended' ? '' : 'animate-spin'}`} />
            )}
            {statusLabel[phase]}
          </span>
          <span className="font-mono text-[#A68438] text-[11px]">
            {accessInfo?.room_code}
          </span>
        </div>

        <div className="flex items-center gap-3">
          <span className="tabular-nums font-mono text-sm text-[#F8F6F0]">
            {formatDuration(elapsedSeconds)}
          </span>
          <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-[#C9C2B2]">
            <ShieldCheck className="w-3.5 h-3.5 text-[#A68438]" />
            Aucun enregistrement
          </span>
        </div>
      </div>

      {/* Zone vidéo principale */}
      <div className="relative aspect-[16/10] sm:aspect-[16/9] bg-[#0B0E0B] flex items-center justify-center">
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className={`w-full h-full object-cover ${
            phase === 'connected' ? 'opacity-100' : 'opacity-25'
          } transition-opacity`}
        />

        {phase !== 'connected' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center space-y-2.5">
            {phase === 'ended' ? (
              <CheckCircle2 className="w-10 h-10 text-[#A68438]" />
            ) : (
              <Video className="w-10 h-10 text-[#A68438]/80" />
            )}
            <p className="font-serif text-lg sm:text-2xl text-[#F8F6F0]">
              {phase === 'ended'
                ? 'Séance terminée'
                : peerPresent
                  ? `Établissement de la liaison avec ${accessInfo?.peer_label ?? 'votre correspondant'}…`
                  : `En attente de ${accessInfo?.peer_label ?? 'votre correspondant'}`}
            </p>
            <p className="text-xs text-[#C9C2B2] max-w-md">
              Cette salle est chiffrée point-à-point (WebRTC) et strictement réservée aux deux
              participants autorisés. Aucun enregistrement audio ni vidéo n’est réalisé.
            </p>
          </div>
        )}

        {/* Aperçu local (PiP) */}
        {phase !== 'ended' && (
          <div className="absolute bottom-3 right-3 w-28 sm:w-44 aspect-[4/3] rounded-xl overflow-hidden border border-[#A68438]/60 bg-[#161B16] shadow-md">
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              className={`w-full h-full object-cover ${!camEnabled ? 'opacity-20' : ''}`}
            />
            {!camEnabled && (
              <div className="absolute inset-0 flex items-center justify-center text-[10px] text-[#C9C2B2]">
                Caméra coupée
              </div>
            )}
          </div>
        )}
      </div>

      {/* Info réseau variable (ex: 4G Gabon) */}
      {networkHint && (
        <div className="px-4 py-2.5 bg-[#2A1F10] border-t border-[#A68438]/35 text-[11px] text-[#F6C177] flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            {networkHint}
          </span>
          {phase === 'reconnecting' && (
            <button
              type="button"
              onClick={handleRestartConnection}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#F6C177]/40 hover:bg-[#FFFFFF]/10 cursor-pointer shrink-0"
            >
              <RefreshCw className="w-3 h-3" />
              Relancer
            </button>
          )}
        </div>
      )}

      {/* Contrôles */}
      <div className="px-4 py-4 bg-[#161B16] border-t border-[#253B2F] flex flex-wrap items-center justify-center gap-3">
        {phase !== 'ended' ? (
          <>
            <button
              type="button"
              onClick={toggleMic}
              aria-label={micEnabled ? 'Couper le microphone' : 'Activer le microphone'}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                micEnabled
                  ? 'bg-[#253B2F] hover:bg-[#2E4A3B] text-[#F8F6F0]'
                  : 'bg-[#8B2626] hover:bg-[#A12E2E] text-[#FFFFFF]'
              }`}
            >
              {micEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
              {micEnabled ? 'Micro actif' : 'Micro coupé'}
            </button>

            <button
              type="button"
              onClick={toggleCam}
              disabled={audioOnlyMode}
              aria-label={camEnabled ? 'Couper la caméra' : 'Activer la caméra'}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium cursor-pointer transition-colors disabled:opacity-50 ${
                camEnabled
                  ? 'bg-[#253B2F] hover:bg-[#2E4A3B] text-[#F8F6F0]'
                  : 'bg-[#8B2626] hover:bg-[#A12E2E] text-[#FFFFFF]'
              }`}
            >
              {camEnabled ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
              {audioOnlyMode ? 'Audio seul' : camEnabled ? 'Caméra active' : 'Caméra coupée'}
            </button>

            {!audioOnlyMode && (
              <button
                type="button"
                onClick={switchToAudioOnly}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium bg-[#1E261F] hover:bg-[#2A352B] text-[#E5C97B] border border-[#A68438]/45 cursor-pointer transition-colors"
              >
                <Mic className="w-4 h-4" />
                Passer en audio seul
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleHangUp()}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-xs font-semibold bg-[#9B2C2C] hover:bg-[#B23535] text-[#FFFFFF] cursor-pointer"
            >
              <PhoneOff className="w-4 h-4" />
              Fin de l’appel
            </button>
          </>
        ) : (
          <button
            type="button"
            onClick={onExit}
            className="px-5 py-2.5 rounded-full text-xs font-medium bg-[#1B4332] hover:bg-[#143326] text-[#F8F6F0] border border-[#A68438]/50 cursor-pointer"
          >
            Quitter la salle et revenir
          </button>
        )}
      </div>
    </div>
  );
};
