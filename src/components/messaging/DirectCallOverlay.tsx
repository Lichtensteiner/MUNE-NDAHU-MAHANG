import React, { useEffect, useRef } from 'react';
import {
  AlertTriangle,
  BellOff,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Phone,
  PhoneIncoming,
  PhoneOff,
  RefreshCw,
  ShieldCheck,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { MemberAvatar } from '../MemberAvatar';
import { useDirectCall } from '../../contexts/DirectCallContext';
import { applyAudioOutputVolume, formatCallDuration } from '../../utils/webrtc';

export const DirectCallOverlay: React.FC = () => {
  const {
    session,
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
    dismissNotice,
  } = useDirectCall();

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStream ?? null;
    }
  }, [localStream, session?.callType, minimized, camEnabled]);

  useEffect(() => {
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = remoteStream ?? null;
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = remoteStream ?? null;
    }
  }, [remoteStream, session?.callType, minimized]);

  useEffect(() => {
    void applyAudioOutputVolume(remoteVideoRef.current, speakerEnabled);
    void applyAudioOutputVolume(remoteAudioRef.current, speakerEnabled);
  }, [speakerEnabled, remoteStream, session?.callType]);

  const statusText = session
    ? {
        incoming:
          session.callType === 'video' ? 'Appel vidéo entrant…' : 'Appel audio entrant…',
        outgoing: 'Sonnerie en cours…',
        connecting: 'Connexion sécurisée…',
        connected: 'Connecté',
        reconnecting: 'Reconnexion…',
      }[session.phase]
    : '';

  const isVideoCall = session?.callType === 'video';
  const showActiveMediaModal =
    session &&
    session.phase !== 'incoming' &&
    !minimized;

  return (
    <>
      {/* Élément audio caché pour les appels audio purs (garantit le son même minimisé) */}
      {session && (!isVideoCall || minimized) && (
        <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />
      )}

      {/* Notification discrète d'état d'appel (occupé, refusé, manqué, erreur) */}
      {notice && !session && (
        <div
          role="status"
          className={`fixed bottom-5 right-5 z-[90] max-w-sm rounded-xl border px-4 py-3 shadow-xl text-xs flex items-start gap-2.5 ${
            notice.type === 'err'
              ? 'bg-[#2A1414] border-[#9B2C2C]/60 text-[#F8F6F0]'
              : 'bg-[#111411] border-[#A68438]/60 text-[#F8F6F0]'
          }`}
        >
          {notice.type === 'err' ? (
            <AlertTriangle className="w-4 h-4 text-[#F4A79E] shrink-0 mt-0.5" />
          ) : (
            <Phone className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
          )}
          <p className="flex-1 leading-relaxed">{notice.text}</p>
          <button
            type="button"
            onClick={dismissNotice}
            aria-label="Fermer la notification d’appel"
            className="p-0.5 text-[#F8F6F0]/65 hover:text-[#F8F6F0] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* 1. APPEL ENTRANT (MODAL TEMPS RÉEL)                               */}
      {/* ================================================================= */}
      {session && session.phase === 'incoming' && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-label="Appel entrant"
          className="fixed inset-0 z-[100] bg-black/65 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-sm rounded-2xl border border-[#A68438]/60 bg-[#111411] text-[#F8F6F0] shadow-2xl overflow-hidden">
            <div className="px-5 pt-6 pb-5 text-center space-y-4">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#1B4332] border border-[#A68438]/50 text-[11px] font-medium text-[#F8F6F0]">
                <PhoneIncoming className="w-3.5 h-3.5 text-[#A68438] animate-pulse" />
                {session.callType === 'video' ? 'Appel vidéo entrant' : 'Appel audio entrant'}
              </div>

              <div className="relative mx-auto w-24 h-24 flex items-center justify-center">
                <span className="absolute inset-0 rounded-full border-2 border-[#A68438]/50 animate-ping" />
                <span className="absolute -inset-2 rounded-full border border-[#1B4332] bg-[#1B4332]/25" />
                <div className="relative z-10">
                  <MemberAvatar
                    src={session.peerAvatarUrl}
                    name={session.peerName}
                    size="lg"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <h2 className="font-serif text-xl font-semibold text-[#F8F6F0] truncate">
                  {session.peerName}
                </h2>
                <p className="text-xs text-[#C9C2B2]">
                  Conversation privée · MUNE NDAHU MAHANG
                </p>
              </div>

              <button
                type="button"
                onClick={toggleRingMute}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-[#2C3F33] text-[11px] text-[#C9C2B2] hover:bg-[#1E261E] cursor-pointer"
              >
                {ringMuted ? (
                  <>
                    <BellOff className="w-3.5 h-3.5 text-[#A68438]" />
                    Sonnerie coupée
                  </>
                ) : (
                  <>
                    <Volume2 className="w-3.5 h-3.5 text-[#A68438]" />
                    Couper la sonnerie
                  </>
                )}
              </button>
            </div>

            <div className="px-6 pb-6 flex items-center justify-center gap-5">
              <button
                type="button"
                onClick={() => void rejectIncomingCall()}
                className="flex flex-col items-center gap-1.5 cursor-pointer group"
              >
                <span className="w-14 h-14 rounded-full bg-[#9B2C2C] group-hover:bg-[#B23535] flex items-center justify-center shadow-lg transition-colors">
                  <PhoneOff className="w-6 h-6 text-[#FFFFFF]" />
                </span>
                <span className="text-[11px] font-medium text-[#F8F6F0]/85">Refuser</span>
              </button>

              <button
                type="button"
                onClick={() => void acceptIncomingCall()}
                className="flex flex-col items-center gap-1.5 cursor-pointer group"
              >
                <span className="w-14 h-14 rounded-full bg-[#1B4332] group-hover:bg-[#235741] border-2 border-[#A68438] flex items-center justify-center shadow-lg transition-colors">
                  {session.callType === 'video' ? (
                    <Video className="w-6 h-6 text-[#F8F6F0]" />
                  ) : (
                    <Phone className="w-6 h-6 text-[#F8F6F0]" />
                  )}
                </span>
                <span className="text-[11px] font-semibold text-[#F8F6F0]">Accepter</span>
              </button>
            </div>

            <div className="px-4 py-2.5 bg-[#0B0E0B] border-t border-[#253B2F] text-center text-[10px] text-[#A8A093] flex items-center justify-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5 text-[#A68438]" />
              Liaison privée chiffrée · Aucun enregistrement
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* 2. APPEL SORTANT / EN COURS (AUDIO & VIDÉO)                       */}
      {/* ================================================================= */}
      {showActiveMediaModal && session && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={isVideoCall ? 'Appel vidéo en cours' : 'Appel audio en cours'}
          className="fixed inset-0 z-[95] bg-black/75 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
        >
          <div className="w-full max-w-3xl rounded-2xl border border-[#A68438]/55 bg-[#111411] text-[#F8F6F0] overflow-hidden shadow-2xl flex flex-col max-h-[94dvh]">
            {/* Barre supérieure */}
            <div className="px-4 sm:px-5 py-3 bg-[#161B16] border-b border-[#253B2F] flex items-center justify-between gap-2 text-xs shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border text-[11px] font-medium shrink-0 ${
                    session.phase === 'connected'
                      ? 'bg-[#1B4332] border-[#A68438]/60 text-[#F8F6F0]'
                      : session.phase === 'reconnecting'
                        ? 'bg-[#5A3E14] border-[#D9822B]/60 text-[#F6C177]'
                        : 'bg-[#1E261F] border-[#34463B] text-[#C9C2B2]'
                  }`}
                >
                  {session.phase === 'connected' ? (
                    <Wifi className="w-3.5 h-3.5 text-[#86C8A5]" />
                  ) : session.phase === 'reconnecting' ? (
                    <WifiOff className="w-3.5 h-3.5" />
                  ) : (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#A68438]" />
                  )}
                  {statusText}
                </span>
                <span className="truncate font-serif text-sm font-medium hidden sm:inline">
                  {session.peerName}
                </span>
              </div>

              <div className="flex items-center gap-2.5 shrink-0">
                {session.phase === 'connected' && (
                  <span className="tabular-nums font-mono text-sm text-[#F8F6F0]">
                    {formatCallDuration(elapsedSeconds)}
                  </span>
                )}
                <span className="hidden md:inline-flex items-center gap-1 text-[10px] text-[#C9C2B2]">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#A68438]" />
                  Aucun enregistrement
                </span>
                <button
                  type="button"
                  onClick={() => setMinimized(true)}
                  title="Réduire la fenêtre d’appel"
                  aria-label="Réduire"
                  className="p-1.5 rounded-lg text-[#C9C2B2] hover:bg-[#253B2F] cursor-pointer"
                >
                  <Minimize2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Corps principal : Vidéo ou Audio */}
            {isVideoCall && !audioOnlyMode ? (
              <div className="relative flex-1 min-h-[280px] aspect-[4/3] sm:aspect-[16/9] bg-[#0B0E0B] flex items-center justify-center overflow-hidden">
                <video
                  ref={remoteVideoRef}
                  autoPlay
                  playsInline
                  className={`w-full h-full object-cover transition-opacity ${
                    session.phase === 'connected' && remoteStream
                      ? 'opacity-100'
                      : 'opacity-20'
                  }`}
                />

                {(session.phase !== 'connected' || !remoteStream) && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center space-y-3">
                    <div className="relative">
                      {session.phase === 'outgoing' && (
                        <span className="absolute -inset-2 rounded-full border border-[#A68438]/60 animate-ping" />
                      )}
                      <MemberAvatar
                        src={session.peerAvatarUrl}
                        name={session.peerName}
                        size="lg"
                      />
                    </div>
                    <p className="font-serif text-lg sm:text-xl text-[#F8F6F0]">
                      {session.peerName}
                    </p>
                    <p className="text-xs text-[#C9C2B2]">{statusText}</p>
                  </div>
                )}

                {/* Aperçu local PiP */}
                <div className="absolute bottom-3 right-3 w-24 sm:w-40 aspect-[3/4] sm:aspect-[4/3] rounded-xl overflow-hidden border border-[#A68438]/65 bg-[#161B16] shadow-lg">
                  <video
                    ref={localVideoRef}
                    autoPlay
                    playsInline
                    muted
                    className={`w-full h-full object-cover scale-x-[-1] ${
                      !camEnabled ? 'opacity-20' : ''
                    }`}
                  />
                  {!camEnabled && (
                    <div className="absolute inset-0 flex items-center justify-center text-[10px] text-[#C9C2B2] text-center px-1">
                      Caméra coupée
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="flex-1 min-h-[280px] sm:min-h-[340px] bg-gradient-to-b from-[#16241C] to-[#0E130F] flex flex-col items-center justify-center px-6 py-10 text-center space-y-4">
                <div className="relative flex items-center justify-center">
                  {(session.phase === 'outgoing' || session.phase === 'connecting') && (
                    <span className="absolute -inset-3 rounded-full border-2 border-[#A68438]/40 animate-ping" />
                  )}
                  <div className="p-1.5 rounded-full border-2 border-[#A68438]/60 bg-[#1B4332]/40">
                    <MemberAvatar
                      src={session.peerAvatarUrl}
                      name={session.peerName}
                      size="lg"
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <h3 className="font-serif text-2xl font-semibold text-[#F8F6F0]">
                    {session.peerName}
                  </h3>
                  <p className="text-xs text-[#C9C2B2]">
                    {session.phase === 'connected'
                      ? `Appel audio · ${formatCallDuration(elapsedSeconds)}`
                      : statusText}
                  </p>
                </div>
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#1B4332]/50 border border-[#A68438]/35 text-[11px] text-[#F8F6F0]/85">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#A68438]" />
                  Appel privé chiffré WebRTC
                </div>
              </div>
            )}

            {/* Bannière réseau mobile / Gabon 4G */}
            {networkHint && (
              <div className="px-4 py-2.5 bg-[#2A1F10] border-t border-[#A68438]/35 text-[11px] text-[#F6C177] flex flex-wrap items-center justify-between gap-2 shrink-0">
                <span className="inline-flex items-center gap-2">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  {networkHint}
                </span>
                <div className="flex items-center gap-2">
                  {isVideoCall && !audioOnlyMode && session.phase === 'reconnecting' && (
                    <button
                      type="button"
                      onClick={switchToAudioOnly}
                      className="px-2.5 py-1 rounded border border-[#F6C177]/45 hover:bg-white/10 cursor-pointer"
                    >
                      Audio seul
                    </button>
                  )}
                  {session.phase === 'reconnecting' && (
                    <button
                      type="button"
                      onClick={restartConnection}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#F6C177]/45 hover:bg-white/10 cursor-pointer"
                    >
                      <RefreshCw className="w-3 h-3" />
                      Relancer
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Barre de contrôles */}
            <div className="px-4 py-4 bg-[#161B16] border-t border-[#253B2F] flex flex-wrap items-center justify-center gap-2.5 sm:gap-3 shrink-0 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <button
                type="button"
                onClick={toggleMic}
                disabled={session.phase === 'outgoing'}
                aria-label={micEnabled ? 'Couper le microphone' : 'Réactiver le microphone'}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-xs font-medium cursor-pointer transition-colors disabled:opacity-45 ${
                  micEnabled
                    ? 'bg-[#253B2F] hover:bg-[#2E4A3B] text-[#F8F6F0]'
                    : 'bg-[#8B2626] hover:bg-[#A12E2E] text-[#FFFFFF]'
                }`}
              >
                {micEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                <span className="hidden sm:inline">{micEnabled ? 'Micro' : 'Micro coupé'}</span>
              </button>

              {isVideoCall && (
                <button
                  type="button"
                  onClick={toggleCam}
                  disabled={audioOnlyMode || session.phase === 'outgoing'}
                  aria-label={camEnabled ? 'Couper la caméra' : 'Activer la caméra'}
                  className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-xs font-medium cursor-pointer transition-colors disabled:opacity-45 ${
                    camEnabled && !audioOnlyMode
                      ? 'bg-[#253B2F] hover:bg-[#2E4A3B] text-[#F8F6F0]'
                      : 'bg-[#8B2626] hover:bg-[#A12E2E] text-[#FFFFFF]'
                  }`}
                >
                  {camEnabled && !audioOnlyMode ? (
                    <Video className="w-4 h-4" />
                  ) : (
                    <VideoOff className="w-4 h-4" />
                  )}
                  <span className="hidden sm:inline">
                    {audioOnlyMode ? 'Audio seul' : camEnabled ? 'Caméra' : 'Caméra off'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={toggleSpeaker}
                aria-label={speakerEnabled ? 'Couper le haut-parleur' : 'Activer le haut-parleur'}
                className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-xs font-medium cursor-pointer transition-colors ${
                  speakerEnabled
                    ? 'bg-[#253B2F] hover:bg-[#2E4A3B] text-[#F8F6F0]'
                    : 'bg-[#5A3E14] hover:bg-[#6E4D1B] text-[#F6C177]'
                }`}
              >
                {speakerEnabled ? (
                  <Volume2 className="w-4 h-4" />
                ) : (
                  <VolumeX className="w-4 h-4" />
                )}
                <span className="hidden sm:inline">
                  {speakerEnabled ? 'Haut-parleur' : 'Son coupé'}
                </span>
              </button>

              <button
                type="button"
                onClick={() => void hangUp()}
                aria-label="Terminer l’appel"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-full text-xs font-semibold bg-[#9B2C2C] hover:bg-[#B23535] text-[#FFFFFF] cursor-pointer transition-colors"
              >
                <PhoneOff className="w-4 h-4" />
                Terminer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* 3. BARRE FLOTTANTE RÉDUITE (NAVIGATION LIBRE PENDANT UN APPEL)    */}
      {/* ================================================================= */}
      {session && session.phase !== 'incoming' && minimized && (
        <div className="fixed bottom-4 right-4 z-[95] rounded-2xl border border-[#A68438]/65 bg-[#111411] text-[#F8F6F0] shadow-2xl px-3.5 py-2.5 flex items-center gap-3 max-w-[calc(100vw-2rem)]">
          <MemberAvatar
            src={session.peerAvatarUrl}
            name={session.peerName}
            size="sm"
          />
          <div className="min-w-0">
            <p className="text-xs font-semibold truncate">{session.peerName}</p>
            <p className="text-[11px] text-[#A68438] tabular-nums">
              {session.phase === 'connected'
                ? formatCallDuration(elapsedSeconds)
                : statusText}
            </p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={toggleMic}
              aria-label={micEnabled ? 'Couper le micro' : 'Activer le micro'}
              className={`p-2 rounded-full cursor-pointer ${
                micEnabled ? 'bg-[#253B2F]' : 'bg-[#8B2626]'
              }`}
            >
              {micEnabled ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setMinimized(false)}
              aria-label="Agrandir l’appel"
              className="p-2 rounded-full bg-[#1B4332] border border-[#A68438]/40 cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void hangUp()}
              aria-label="Terminer l’appel"
              className="p-2 rounded-full bg-[#9B2C2C] cursor-pointer"
            >
              <PhoneOff className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </>
  );
};
