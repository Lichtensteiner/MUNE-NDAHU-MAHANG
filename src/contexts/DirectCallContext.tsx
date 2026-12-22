import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { RealtimeChannel } from '@supabase/supabase-js';
import { useAuth } from './AuthContext';
import { supabase } from '../services/supabaseClient';
import {
  DIRECT_CALL_RING_TIMEOUT_MS,
  getDirectCallAccess,
  getMyActiveDirectCall,
  initiateDirectCall,
  isActiveCallStatus,
  isTerminalCallStatus,
  respondToDirectCall,
  updateDirectCallState,
} from '../services/directCallService';
import {
  buildRtcConfiguration,
  clearIceServerCache,
  fetchAuthorizedIceServers,
  getMediaStreamConstraints,
  startSubtleRingtone,
  type RingtoneController,
} from '../utils/webrtc';
import type {
  ConversationSummary,
  DirectCallRow,
  DirectCallType,
} from '../types/messaging';

export type DirectCallPhase =
  | 'incoming'
  | 'outgoing'
  | 'connecting'
  | 'connected'
  | 'reconnecting';

export interface ActiveCallSession {
  call: DirectCallRow;
  role: 'caller' | 'callee';
  phase: DirectCallPhase;
  peerId: string;
  peerName: string;
  peerAvatarUrl: string | null;
  callType: DirectCallType;
}

export interface DirectCallNotice {
  type: 'info' | 'err' | 'ok';
  text: string;
}

interface DirectCallContextValue {
  session: ActiveCallSession | null;
  isCallBusy: boolean;
  migrationPending: boolean;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  micEnabled: boolean;
  camEnabled: boolean;
  speakerEnabled: boolean;
  audioOnlyMode: boolean;
  ringMuted: boolean;
  minimized: boolean;
  elapsedSeconds: number;
  networkHint: string | null;
  notice: DirectCallNotice | null;
  lastEndedCallEvent: { conversationId: string; at: number } | null;
  startCall: (conv: ConversationSummary, callType: DirectCallType) => Promise<void>;
  acceptIncomingCall: () => Promise<void>;
  rejectIncomingCall: () => Promise<void>;
  hangUp: () => Promise<void>;
  toggleMic: () => void;
  toggleCam: () => void;
  toggleSpeaker: () => void;
  toggleRingMute: () => void;
  setMinimized: (value: boolean) => void;
  switchToAudioOnly: () => void;
  restartConnection: () => void;
  dismissNotice: () => void;
}

const DirectCallContext = createContext<DirectCallContextValue | null>(null);

export const DirectCallProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const currentUserId = user?.id ?? '';

  const [session, setSession] = useState<ActiveCallSession | null>(null);
  const [migrationPending, setMigrationPending] = useState(false);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(true);
  const [speakerEnabled, setSpeakerEnabled] = useState(true);
  const [audioOnlyMode, setAudioOnlyMode] = useState(false);
  const [ringMuted, setRingMuted] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [networkHint, setNetworkHint] = useState<string | null>(null);
  const [notice, setNotice] = useState<DirectCallNotice | null>(null);
  const [lastEndedCallEvent, setLastEndedCallEvent] = useState<{
    conversationId: string;
    at: number;
  } | null>(null);

  const sessionRef = useRef<ActiveCallSession | null>(null);
  sessionRef.current = session;

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const roomChannelRef = useRef<RealtimeChannel | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const ringtoneRef = useRef<RingtoneController | null>(null);
  const ringTimeoutRef = useRef<number | null>(null);
  const creatingOfferRef = useRef(false);
  const connectedReportedRef = useRef(false);
  const webrtcCallIdRef = useRef<string | null>(null);
  const iceServersRef = useRef<RTCIceServer[] | undefined>(undefined);
  const turnEnabledRef = useRef(false);
  const mountedRef = useRef(true);

  const pushNotice = useCallback((type: DirectCallNotice['type'], text: string) => {
    setNotice({ type, text });
    window.setTimeout(() => {
      setNotice((curr) => (curr?.text === text ? null : curr));
    }, 5500);
  }, []);

  const stopRing = useCallback(() => {
    if (ringtoneRef.current) {
      ringtoneRef.current.stop();
      ringtoneRef.current = null;
    }
  }, []);

  const clearRingTimeout = useCallback(() => {
    if (ringTimeoutRef.current !== null) {
      window.clearTimeout(ringTimeoutRef.current);
      ringTimeoutRef.current = null;
    }
  }, []);

  const cleanupWebRtc = useCallback(() => {
    stopRing();
    clearRingTimeout();

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    setLocalStream(null);
    setRemoteStream(null);

    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }

    if (roomChannelRef.current && supabase) {
      void supabase.removeChannel(roomChannelRef.current);
      roomChannelRef.current = null;
    }

    pendingIceRef.current = [];
    creatingOfferRef.current = false;
    connectedReportedRef.current = false;
    if (webrtcCallIdRef.current) {
      clearIceServerCache(webrtcCallIdRef.current);
    }
    webrtcCallIdRef.current = null;
    iceServersRef.current = undefined;
    turnEnabledRef.current = false;
  }, [clearRingTimeout, stopRing]);

  const resetCallState = useCallback(
    (conversationId?: string) => {
      cleanupWebRtc();
      setSession(null);
      setMicEnabled(true);
      setCamEnabled(true);
      setSpeakerEnabled(true);
      setAudioOnlyMode(false);
      setRingMuted(false);
      setMinimized(false);
      setElapsedSeconds(0);
      setNetworkHint(null);
      if (conversationId) {
        setLastEndedCallEvent({ conversationId, at: Date.now() });
      }
    },
    [cleanupWebRtc]
  );

  const flushPendingIce = useCallback(async (pc: RTCPeerConnection) => {
    const queued = pendingIceRef.current.splice(0);
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignorer candidat obsolète
      }
    }
  }, []);

  const ensurePeerConnection = useCallback(
    (roomChannel: RealtimeChannel, callId: string) => {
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
        if (stream && mountedRef.current) {
          setRemoteStream(stream);
        } else if (event.track && mountedRef.current) {
          setRemoteStream((prev) => {
            const next = prev ? new MediaStream(prev.getTracks()) : new MediaStream();
            next.addTrack(event.track);
            return next;
          });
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
          stopRing();
          clearRingTimeout();
          setNetworkHint(null);
          setSession((prev) => (prev ? { ...prev, phase: 'connected' } : prev));
          if (!connectedReportedRef.current) {
            connectedReportedRef.current = true;
            void updateDirectCallState(callId, 'connected').catch(() => {});
          }
        } else if (st === 'connecting') {
          setSession((prev) =>
            prev && prev.phase !== 'connected' ? { ...prev, phase: 'connecting' } : prev
          );
        } else if (st === 'disconnected') {
          setSession((prev) => (prev ? { ...prev, phase: 'reconnecting' } : prev));
          setNetworkHint(
            'Connexion mobile instable détectée. Tentative de rétablissement automatique…'
          );
        } else if (st === 'failed') {
          setSession((prev) => (prev ? { ...prev, phase: 'reconnecting' } : prev));
          setNetworkHint(
            turnEnabledRef.current
              ? 'La liaison directe a échoué (relais TURN actif). Relancez la connexion ou passez en audio uniquement.'
              : 'La liaison directe a échoué sur ce réseau mobile / pare-feu. Relancez ou activez le relais TURN Metered côté Supabase.'
          );
        }
      };

      pcRef.current = pc;
      return pc;
    },
    [clearRingTimeout, currentUserId, stopRing]
  );

  const initiateOffer = useCallback(
    async (roomChannel: RealtimeChannel, callId: string, restartIce = false) => {
      if (creatingOfferRef.current) return;
      creatingOfferRef.current = true;
      try {
        const pc = ensurePeerConnection(roomChannel, callId);
        if (pc.signalingState !== 'stable' && !restartIce) return;
        const offer = await pc.createOffer({ iceRestart: restartIce });
        await pc.setLocalDescription(offer);
        await roomChannel.send({
          type: 'broadcast',
          event: 'webrtc:offer',
          payload: { senderId: currentUserId, sdp: offer },
        });
      } catch {
        if (mountedRef.current) {
          setNetworkHint('Impossible d’initier la négociation WebRTC. Réessayez.');
        }
      } finally {
        creatingOfferRef.current = false;
      }
    },
    [currentUserId, ensurePeerConnection]
  );

  const startWebRtcSession = useCallback(
    async (callId: string) => {
      if (!supabase || !currentUserId) return;
      if (webrtcCallIdRef.current === callId && roomChannelRef.current) return;

      webrtcCallIdRef.current = callId;
      stopRing();
      clearRingTimeout();

      try {
        // 1. Contrôle serveur STRICT avant toute activation micro/caméra ou signalisation
        const access = await getDirectCallAccess(callId);
        if (!mountedRef.current || sessionRef.current?.call.id !== callId) return;

        // 1b. Récupération des serveurs STUN + TURN Metered côté serveur (zéro secret côté client)
        const iceConfig = await fetchAuthorizedIceServers({
          context: 'direct_call',
          resourceId: callId,
        });
        if (!mountedRef.current || sessionRef.current?.call.id !== callId) return;
        iceServersRef.current = iceConfig.iceServers;
        turnEnabledRef.current = iceConfig.turnEnabled;

        // 2. Capture média adaptée aux connexions mobiles (avec repli audio seul)
        let stream: MediaStream;
        let isAudioOnly = access.call_type === 'audio';
        try {
          stream = await navigator.mediaDevices.getUserMedia(
            getMediaStreamConstraints(access.call_type)
          );
        } catch {
          if (access.call_type === 'video') {
            try {
              stream = await navigator.mediaDevices.getUserMedia(
                getMediaStreamConstraints('audio')
              );
              isAudioOnly = true;
              setNetworkHint(
                'Caméra indisponible : l’appel se poursuit en mode audio uniquement.'
              );
            } catch {
              throw new Error(
                'Autorisez l’accès au microphone dans votre navigateur pour participer à l’appel.'
              );
            }
          } else {
            throw new Error(
              'Autorisez l’accès au microphone dans votre navigateur pour participer à l’appel.'
            );
          }
        }

        if (!mountedRef.current || sessionRef.current?.call.id !== callId) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        localStreamRef.current = stream;
        setLocalStream(stream);
        setAudioOnlyMode(isAudioOnly);
        setMicEnabled(true);
        setCamEnabled(!isAudioOnly);
        setSession((prev) =>
          prev ? { ...prev, phase: 'connecting', callType: access.call_type } : prev
        );

        void updateDirectCallState(callId, 'connecting').catch(() => {});

        // 3. Signalisation WebRTC via Supabase Realtime (canal privé room_token)
        const channel = supabase.channel(`direct-call:${access.room_token}`, {
          config: {
            broadcast: { self: false },
            presence: { key: currentUserId },
          },
        });
        roomChannelRef.current = channel;

        const maybeSendOffer = () => {
          const presenceState = channel.presenceState<{ userId?: string }>();
          const others = Object.keys(presenceState).filter((k) => k !== currentUserId);
          if (
            others.length > 0 &&
            access.is_caller &&
            (!pcRef.current || pcRef.current.connectionState !== 'connected')
          ) {
            void initiateOffer(channel, callId);
          }
        };

        channel.on('presence', { event: 'sync' }, maybeSendOffer);
        channel.on('presence', { event: 'join' }, maybeSendOffer);
        channel.on('presence', { event: 'leave' }, ({ key }) => {
          if (key !== currentUserId && mountedRef.current) {
            setNetworkHint('Votre correspondant a quitté la liaison audio/vidéo.');
          }
        });

        channel.on('broadcast', { event: 'webrtc:offer' }, async ({ payload }) => {
          if (!payload || payload.senderId === currentUserId || !payload.sdp) return;
          try {
            const pc = ensurePeerConnection(channel, callId);
            await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
            await flushPendingIce(pc);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await channel.send({
              type: 'broadcast',
              event: 'webrtc:answer',
              payload: { senderId: currentUserId, sdp: answer },
            });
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
          const convId = sessionRef.current?.call.conversation_id;
          resetCallState(convId);
          pushNotice('info', 'Votre correspondant a mis fin à l’appel.');
        });

        channel.subscribe(async (status) => {
          if (status === 'SUBSCRIBED' && mountedRef.current) {
            await channel.track({
              userId: currentUserId,
              callType: access.call_type,
              joinedAt: new Date().toISOString(),
            });
          } else if (
            (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') &&
            mountedRef.current
          ) {
            setNetworkHint(
              'Le canal de signalisation subit une latence. Vérifiez votre connexion Internet.'
            );
          }
        });
      } catch (err) {
        const convId = sessionRef.current?.call.conversation_id;
        await updateDirectCallState(callId, 'failed', 'media_or_access_error').catch(() => {});
        resetCallState(convId);
        pushNotice(
          'err',
          err instanceof Error ? err.message : 'Impossible d’établir l’appel.'
        );
      }
    },
    [
      clearRingTimeout,
      currentUserId,
      ensurePeerConnection,
      flushPendingIce,
      initiateOffer,
      pushNotice,
      resetCallState,
      stopRing,
    ]
  );

  // Gérer la sonnerie selon la phase active et ringMuted
  useEffect(() => {
    stopRing();
    if (!session || ringMuted) return;
    if (session.phase === 'incoming') {
      ringtoneRef.current = startSubtleRingtone('incoming');
    } else if (session.phase === 'outgoing') {
      ringtoneRef.current = startSubtleRingtone('outgoing');
    }
    return () => {
      stopRing();
    };
  }, [session?.call.id, session?.phase, ringMuted, stopRing]);

  // Chronomètre lorsque l'appel est connecté
  useEffect(() => {
    if (session?.phase !== 'connected') return;
    const startedMs = session.call.answered_at
      ? Date.parse(session.call.answered_at)
      : Date.now();
    const tick = () => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startedMs) / 1000)));
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [session?.phase, session?.call.answered_at]);

  // Résoudre le profil pair à partir d'un appel entrant
  const fetchPeerProfile = useCallback(async (userId: string) => {
    if (!supabase) return { name: 'Correspondant', avatar: null as string | null };
    const { data } = await supabase.rpc('get_conversation_directory_profiles', {
      _user_ids: [userId],
    });
    const row = Array.isArray(data) ? data[0] : null;
    return {
      name: row?.full_name || 'Membre',
      avatar: (row?.avatar_url as string | null) ?? null,
    };
  }, []);

  // Synchronisation initiale + abonnement Realtime sur public.conversation_calls
  useEffect(() => {
    mountedRef.current = true;
    const client = supabase;
    if (!client || !currentUserId) {
      resetCallState();
      return;
    }

    let cancelled = false;

    const handleRowUpdate = async (row: DirectCallRow) => {
      if (cancelled || !mountedRef.current) return;
      const current = sessionRef.current;

      if (isTerminalCallStatus(row.status)) {
        if (current && current.call.id === row.id) {
          const msgMap: Record<string, string> = {
            rejected: 'Appel refusé.',
            missed: 'Appel sans réponse.',
            busy: 'Correspondant déjà en appel.',
            cancelled: 'Appel annulé.',
            ended: 'Appel terminé.',
            failed: 'La connexion de l’appel a échoué.',
          };
          resetCallState(row.conversation_id);
          pushNotice(
            row.status === 'failed' ? 'err' : 'info',
            msgMap[row.status] ?? 'Appel terminé.'
          );
        } else {
          setLastEndedCallEvent({ conversationId: row.conversation_id, at: Date.now() });
        }
        return;
      }

      // Appel entrant destiné à l'utilisateur connecté
      if (row.callee_id === currentUserId && row.status === 'ringing') {
        if (current && current.call.id !== row.id) {
          // Déjà occupé : ne pas écraser l'appel actif
          return;
        }
        if (current && current.call.id === row.id) return;

        const peer = await fetchPeerProfile(row.caller_id);
        if (cancelled || !mountedRef.current) return;

        setSession({
          call: row,
          role: 'callee',
          phase: 'incoming',
          peerId: row.caller_id,
          peerName: peer.name,
          peerAvatarUrl: peer.avatar,
          callType: row.call_type,
        });

        clearRingTimeout();
        ringTimeoutRef.current = window.setTimeout(() => {
          if (sessionRef.current?.call.id === row.id && sessionRef.current.phase === 'incoming') {
            void updateDirectCallState(row.id, 'missed', 'no_answer').catch(() => {});
            resetCallState(row.conversation_id);
          }
        }, DIRECT_CALL_RING_TIMEOUT_MS + 10_000);
        return;
      }

      // Appel sortant accepté par le destinataire → démarrer WebRTC
      if (
        row.caller_id === currentUserId &&
        current?.call.id === row.id &&
        row.status === 'accepted'
      ) {
        setSession((prev) =>
          prev ? { ...prev, call: row, phase: 'connecting' } : prev
        );
        void startWebRtcSession(row.id);
        return;
      }

      // Mettre à jour les métadonnées (ex: answered_at)
      if (current && current.call.id === row.id && isActiveCallStatus(row.status)) {
        setSession((prev) => (prev ? { ...prev, call: row } : prev));
      }
    };

    // Resynchronisation initiale au chargement / reconnexion
    void getMyActiveDirectCall().then(({ active, migrationPending: pending }) => {
      if (cancelled || !mountedRef.current) return;
      setMigrationPending(pending);
      if (!active || !isActiveCallStatus(active.call.status)) return;

      const phase: DirectCallPhase =
        active.call.status === 'ringing'
          ? active.is_caller
            ? 'outgoing'
            : 'incoming'
          : 'connecting';

      setSession({
        call: active.call,
        role: active.is_caller ? 'caller' : 'callee',
        phase,
        peerId: active.peer_id,
        peerName: active.peer_name,
        peerAvatarUrl: active.peer_avatar_url,
        callType: active.call.call_type,
      });

      if (phase === 'connecting') {
        void startWebRtcSession(active.call.id);
      }
    });

    const channel = client
      .channel(`direct-calls-inbox:${currentUserId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'conversation_calls',
          filter: `callee_id=eq.${currentUserId}`,
        },
        (payload) => {
          const row = payload.new as DirectCallRow | undefined;
          if (row?.id) void handleRowUpdate(row);
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'conversation_calls',
          filter: `caller_id=eq.${currentUserId}`,
        },
        (payload) => {
          const row = payload.new as DirectCallRow | undefined;
          if (row?.id) void handleRowUpdate(row);
        }
      )
      .subscribe();

    return () => {
      cancelled = true;
      mountedRef.current = false;
      void client.removeChannel(channel);
      cleanupWebRtc();
    };
  }, [
    clearRingTimeout,
    cleanupWebRtc,
    currentUserId,
    fetchPeerProfile,
    pushNotice,
    resetCallState,
    startWebRtcSession,
  ]);

  const startCall = useCallback(
    async (conv: ConversationSummary, callType: DirectCallType) => {
      if (!currentUserId || !conv.peer) return;
      if (conv.conversation_type !== 'direct') {
        pushNotice('info', 'Les appels directs sont réservés aux conversations privées à deux.');
        return;
      }
      if (conv.is_blocked_by_me) {
        pushNotice('err', 'Débloquez ce contact avant de passer un appel.');
        return;
      }
      if (sessionRef.current) {
        pushNotice('info', 'Un appel est déjà actif ou en attente.');
        return;
      }

      try {
        const res = await initiateDirectCall(conv.id, callType);
        if (res.reason === 'migration_pending') {
          setMigrationPending(true);
          pushNotice(
            'err',
            'Exécutez supabase/migrations/202701010001_direct_messaging_calls.sql dans Supabase SQL Editor pour activer les appels directs.'
          );
          return;
        }
        if (!res.ok || res.reason === 'busy' || !res.call) {
          pushNotice(
            'info',
            `${conv.peer.full_name || 'Votre correspondant'} est déjà en appel. Réessayez dans un instant.`
          );
          setLastEndedCallEvent({ conversationId: conv.id, at: Date.now() });
          return;
        }

        const call = res.call;
        setSession({
          call,
          role: 'caller',
          phase: 'outgoing',
          peerId: conv.peer.id,
          peerName: res.callee_name || conv.peer.full_name || 'Correspondant',
          peerAvatarUrl: res.callee_avatar_url ?? conv.peer.avatar_url ?? null,
          callType,
        });
        setMinimized(false);
        setRingMuted(false);

        clearRingTimeout();
        ringTimeoutRef.current = window.setTimeout(() => {
          if (sessionRef.current?.call.id === call.id && sessionRef.current.phase === 'outgoing') {
            void updateDirectCallState(call.id, 'missed', 'no_answer').catch(() => {});
            resetCallState(call.conversation_id);
            pushNotice('info', 'Aucune réponse — appel enregistré comme manqué.');
          }
        }, DIRECT_CALL_RING_TIMEOUT_MS);
      } catch (err) {
        pushNotice(
          'err',
          err instanceof Error ? err.message : 'Impossible de démarrer l’appel.'
        );
      }
    },
    [clearRingTimeout, currentUserId, pushNotice, resetCallState]
  );

  const acceptIncomingCall = useCallback(async () => {
    const current = sessionRef.current;
    if (!current || current.phase !== 'incoming') return;
    stopRing();
    clearRingTimeout();
    try {
      const res = await respondToDirectCall(current.call.id, 'accept');
      setSession({
        ...current,
        call: res.call,
        phase: 'connecting',
        peerName: res.peer_name || current.peerName,
        peerAvatarUrl: res.peer_avatar_url ?? current.peerAvatarUrl,
      });
      setMinimized(false);
      await startWebRtcSession(res.call.id);
    } catch (err) {
      resetCallState(current.call.conversation_id);
      pushNotice(
        'err',
        err instanceof Error ? err.message : 'Impossible d’accepter cet appel.'
      );
    }
  }, [clearRingTimeout, pushNotice, resetCallState, startWebRtcSession, stopRing]);

  const rejectIncomingCall = useCallback(async () => {
    const current = sessionRef.current;
    if (!current) return;
    stopRing();
    clearRingTimeout();
    const convId = current.call.conversation_id;
    try {
      await respondToDirectCall(current.call.id, 'reject');
    } catch {
      // Déjà expiré ou annulé
    }
    resetCallState(convId);
  }, [clearRingTimeout, resetCallState, stopRing]);

  const hangUp = useCallback(async () => {
    const current = sessionRef.current;
    if (!current) return;
    const convId = current.call.conversation_id;

    if (roomChannelRef.current) {
      void roomChannelRef.current.send({
        type: 'broadcast',
        event: 'webrtc:hangup',
        payload: { senderId: currentUserId },
      });
    }

    resetCallState(convId);
    await updateDirectCallState(current.call.id, 'end').catch(() => {});
  }, [currentUserId, resetCallState]);

  const toggleMic = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const next = !micEnabled;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = next;
    });
    setMicEnabled(next);
  }, [micEnabled]);

  const toggleCam = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream || audioOnlyMode) return;
    const next = !camEnabled;
    stream.getVideoTracks().forEach((t) => {
      t.enabled = next;
    });
    setCamEnabled(next);
  }, [audioOnlyMode, camEnabled]);

  const toggleSpeaker = useCallback(() => {
    setSpeakerEnabled((prev) => !prev);
  }, []);

  const toggleRingMute = useCallback(() => {
    setRingMuted((prev) => !prev);
  }, []);

  const switchToAudioOnly = useCallback(() => {
    const stream = localStreamRef.current;
    if (stream) {
      stream.getVideoTracks().forEach((t) => {
        t.enabled = false;
        t.stop();
      });
    }
    setCamEnabled(false);
    setAudioOnlyMode(true);
    setNetworkHint('Mode audio uniquement activé pour préserver la qualité de la liaison.');
  }, []);

  const restartConnection = useCallback(() => {
    const current = sessionRef.current;
    if (roomChannelRef.current && current) {
      void initiateOffer(roomChannelRef.current, current.call.id, true);
    }
  }, [initiateOffer]);

  return (
    <DirectCallContext.Provider
      value={{
        session,
        isCallBusy: Boolean(session),
        migrationPending,
        localStream,
        remoteStream,
        micEnabled,
        camEnabled,
        speakerEnabled,
        audioOnlyMode,
        ringMuted,
        minimized,
        elapsedSeconds,
        networkHint,
        notice,
        lastEndedCallEvent,
        startCall,
        acceptIncomingCall,
        rejectIncomingCall,
        hangUp,
        toggleMic,
        toggleCam,
        toggleSpeaker,
        toggleRingMute,
        setMinimized,
        switchToAudioOnly,
        restartConnection,
        dismissNotice: () => setNotice(null),
      }}
    >
      {children}
    </DirectCallContext.Provider>
  );
};

export function useDirectCall(): DirectCallContextValue {
  const ctx = useContext(DirectCallContext);
  if (!ctx) {
    throw new Error('useDirectCall doit être utilisé à l’intérieur de DirectCallProvider.');
  }
  return ctx;
}
