import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Maximize2,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  RefreshCw,
  ShieldCheck,
  Users,
  Video,
  VideoOff,
  Wifi,
} from 'lucide-react';
import { CitragLogo, PapaEliVideoPortrait } from '../CitragMedia';
import { TEMPLE_EASE } from '../MotionPrimitives';

interface MockupProps {
  isMobile: boolean;
}

export const Mockup5Video: React.FC<MockupProps> = ({ isMobile }) => {
  const [stage, setStage] = useState<'waiting' | 'active' | 'ended'>('active');
  const [scheduledReached, setScheduledReached] = useState(true);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [audioOnly, setAudioOnly] = useState(false);
  const [networkState, setNetworkState] = useState<'4G stable' | '3G faible — mode audio conseillé'>('4G stable');

  return (
    <div className="bg-[#111411] text-[#F8F6F0] min-h-[680px] flex flex-col justify-between">
      {/* En-tête C.I.T.R.A.G. visioconférence */}
      <div className="border-b border-[#253B2F] px-5 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <CitragLogo className="w-9 h-9" />
          <div className="leading-tight">
            <p className="font-serif text-base font-semibold">C.I.T.R.A.B. · Consultation en visioconférence</p>
            <p className="text-[11px] text-[#A68438]">Salle privée Daily · Jeton généré côté serveur</p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 bg-[#19221A] p-1 rounded-md border border-[#2C3F33]">
          {[
            { id: 'waiting', label: '1. Salle d’attente' },
            { id: 'active', label: '2. Séance active' },
            { id: 'ended', label: '3. Fin de séance' },
          ].map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setStage(s.id as 'waiting' | 'active' | 'ended')}
              className={`px-2.5 py-1 text-xs rounded transition-colors cursor-pointer ${
                stage === s.id ? 'bg-[#1B4332] text-[#F8F6F0]' : 'text-[#F8F6F0]/70 hover:text-white'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {/* Corps avec transitions fluides */}
      <main className="flex-1 p-5 sm:p-8 flex items-center justify-center">
        <AnimatePresence mode="wait">
          {stage === 'waiting' && (
            <motion.div
              key="waiting"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.25, ease: TEMPLE_EASE }}
              className="max-w-lg w-full bg-[#191D19] border border-[#2C332C] rounded-xl p-6 sm:p-8 space-y-5"
            >
              <div className="space-y-1">
                <p className="text-xs text-[#A68438]">Rendez-vous confirmé · Paiement vérifié serveur</p>
                <h2 className="text-2xl font-serif font-semibold text-[#F8F6F0]">
                  Salle d’attente sécurisée
                </h2>
                <p className="text-xs text-[#F8F6F0]/75 leading-relaxed">
                  Le bouton « Rejoindre la consultation » s’active selon l’horaire du rendez-vous et le statut
                  du paiement. Aucun enregistrement n’est déclenché sans consentement explicite.
                </p>
              </div>

              <div className="p-4 bg-[#111411] border border-[#2C332C] rounded-md space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-[#F8F6F0]/60">Participants autorisés</span>
                  <span>Patient · Papa Eli (Responsable)</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#F8F6F0]/60">Enregistrement</span>
                  <span>Désactivé par défaut</span>
                </div>
              </div>

              <label className="flex items-center justify-between text-xs text-[#F8F6F0]/80 cursor-pointer">
                <span>Simuler l’heure du rendez-vous atteinte</span>
                <input
                  type="checkbox"
                  checked={scheduledReached}
                  onChange={(e) => setScheduledReached(e.target.checked)}
                  className="accent-[#1B4332]"
                />
              </label>

              <motion.button
                type="button"
                whileTap={{ scale: 0.98 }}
                disabled={!scheduledReached}
                onClick={() => setStage('active')}
                className={`w-full py-2.5 px-4 text-xs font-medium rounded-md transition-colors ${
                  scheduledReached
                    ? 'bg-[#1B4332] hover:bg-[#143326] text-[#F8F6F0] cursor-pointer'
                    : 'bg-[#2A2F2A] text-[#F8F6F0]/40 cursor-not-allowed'
                }`}
              >
                {scheduledReached
                  ? 'Rejoindre la consultation'
                  : 'Disponible uniquement à l’heure prévue'}
              </motion.button>
            </motion.div>
          )}

          {stage === 'active' && (
            <motion.div
              key="active"
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25, ease: TEMPLE_EASE }}
              className="w-full max-w-4xl space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 text-xs bg-[#191D19] border border-[#2C332C] rounded-md px-4 py-2.5">
                <div className="flex items-center gap-4">
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-[#A68438]" />
                    <span>Connexion privée chiffrée</span>
                  </span>
                  <span className="inline-flex items-center gap-1.5 text-[#F8F6F0]/75">
                    <Users className="w-3.5 h-3.5" />
                    <span>2 participants</span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setNetworkState((prev) =>
                      prev === '4G stable' ? '3G faible — mode audio conseillé' : '4G stable'
                    )
                  }
                  className="inline-flex items-center gap-1.5 text-[#A68438] hover:underline cursor-pointer"
                >
                  <Wifi className="w-3.5 h-3.5" />
                  <span>Réseau : {networkState}</span>
                </button>
              </div>

              <div className={`grid gap-4 ${isMobile ? 'grid-cols-1' : 'grid-cols-12'}`}>
                <div className={`${isMobile ? '' : 'col-span-8'} bg-[#191D19] border border-[#2C332C] rounded-lg overflow-hidden relative`}>
                  {audioOnly ? (
                    <div className="h-72 flex flex-col items-center justify-center p-6 text-center space-y-2">
                      <Radio className="w-8 h-8 text-[#A68438]" />
                      <p className="text-sm font-medium">Mode audio uniquement activé</p>
                      <p className="text-xs text-[#F8F6F0]/70 max-w-sm">
                        Bande passante optimisée pour les connexions mobiles lentes au Gabon.
                      </p>
                    </div>
                  ) : (
                    <div className="relative">
                      <PapaEliVideoPortrait className="w-full" />
                      <div className="absolute bottom-3 left-3 px-3 py-1 rounded bg-[#111411]/80 text-xs text-[#F8F6F0]">
                        Papa Eli · Responsable spirituel
                      </div>
                    </div>
                  )}
                </div>

                <div className={`${isMobile ? 'h-36' : 'col-span-4'} bg-[#191D19] border border-[#2C332C] rounded-lg flex flex-col items-center justify-center p-4 text-center`}>
                  {!camOn || audioOnly ? (
                    <p className="text-xs text-[#F8F6F0]/65">Votre caméra est coupée</p>
                  ) : (
                    <div className="space-y-1.5">
                      <div className="w-14 h-14 mx-auto rounded-full bg-[#1B4332] flex items-center justify-center text-sm font-medium border border-[#A68438]/40">
                        Vous
                      </div>
                      <p className="text-xs text-[#F8F6F0]/80">Aperçu patient (local)</p>
                    </div>
                  )}
                </div>
              </div>

              <div className="bg-[#191D19] border border-[#2C332C] rounded-lg p-3 flex flex-wrap items-center justify-center gap-2">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  onClick={() => setMicOn(!micOn)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs rounded-md border cursor-pointer ${
                    micOn ? 'border-[#2C332C] bg-[#111411]' : 'border-[#8B261D] bg-[#8B261D]/20 text-red-200'
                  }`}
                >
                  {micOn ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                  <span>{micOn ? 'Micro' : 'Muet'}</span>
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  onClick={() => setCamOn(!camOn)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs rounded-md border border-[#2C332C] bg-[#111411] cursor-pointer"
                >
                  {camOn && !audioOnly ? <Video className="w-3.5 h-3.5" /> : <VideoOff className="w-3.5 h-3.5" />}
                  <span>{camOn && !audioOnly ? 'Caméra' : 'Caméra coupée'}</span>
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  onClick={() => setAudioOnly(!audioOnly)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs rounded-md border cursor-pointer ${
                    audioOnly ? 'border-[#A68438] bg-[#A68438]/20' : 'border-[#2C332C] bg-[#111411]'
                  }`}
                >
                  <Radio className="w-3.5 h-3.5" />
                  <span>Audio seul</span>
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  onClick={() => setNetworkState('4G stable')}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs rounded-md border border-[#2C332C] bg-[#111411] cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Reconnexion</span>
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs rounded-md border border-[#2C332C] bg-[#111411] cursor-pointer"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  <span>Plein écran</span>
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  onClick={() => setStage('ended')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-md bg-[#8B261D] text-white cursor-pointer"
                >
                  <PhoneOff className="w-3.5 h-3.5" />
                  <span>Quitter / Clôturer</span>
                </motion.button>
              </div>
            </motion.div>
          )}

          {stage === 'ended' && (
            <motion.div
              key="ended"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.25, ease: TEMPLE_EASE }}
              className="max-w-md w-full bg-[#191D19] border border-[#2C332C] rounded-xl p-6 text-center space-y-4"
            >
              <h2 className="text-2xl font-serif font-semibold text-[#F8F6F0]">
                Séance clôturée
              </h2>
              <p className="text-xs text-[#F8F6F0]/75 leading-relaxed">
                La salle privée a été fermée et le jeton d’accès révoqué côté serveur. Aucun enregistrement n’a été effectué.
              </p>
              <button
                type="button"
                onClick={() => setStage('waiting')}
                className="px-4 py-2 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md cursor-pointer"
              >
                Revenir à la salle d’attente
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <div className="border-t border-[#253B2F] px-5 py-3 text-xs text-[#F8F6F0]/60 flex flex-wrap justify-between gap-2">
        <span>Aucun enregistrement sans consentement explicite</span>
        <span>Jeton temporaire généré par Edge Function create-video-session-token</span>
      </div>
    </div>
  );
};
