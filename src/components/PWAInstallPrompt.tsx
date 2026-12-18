import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Download, Smartphone, X } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  shouldShowAutoInstallPromptOnPath,
  usePWAInstall,
} from '../hooks/usePWAInstall';
import { CitragLogo } from './CitragMedia';
import { TEMPLE_EASE } from './MotionPrimitives';
import { IOSInstallGuideModal } from './PWAInstallButton';

const AUTO_PROMPT_DELAY_MS = 1800;

export const PWAInstallPrompt: React.FC = () => {
  const { pathname } = useLocation();
  const isOnline = useOnlineStatus();
  const {
    isInstallable,
    isInstalled,
    isIOS,
    isAutoPromptDismissed,
    dismissAutoPrompt,
    install,
  } = usePWAInstall();

  const [delayElapsed, setDelayElapsed] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  const isEligiblePath = shouldShowAutoInstallPromptOnPath(pathname);
  const canPrompt = (isInstallable || isIOS) && !isInstalled && !isAutoPromptDismissed && isOnline && isEligiblePath;

  useEffect(() => {
    if (!canPrompt) {
      setDelayElapsed(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setDelayElapsed(true);
    }, AUTO_PROMPT_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [canPrompt]);

  const isVisible = canPrompt && delayElapsed && !showIOSGuide;

  const handleInstall = async () => {
    if (isInstallable) {
      setInstalling(true);
      try {
        await install();
      } finally {
        setInstalling(false);
      }
      return;
    }
    if (isIOS) {
      setShowIOSGuide(true);
    }
  };

  const handleDismiss = () => {
    setDelayElapsed(false);
    dismissAutoPrompt();
  };

  return (
    <>
      <AnimatePresence>
        {isVisible && (
          <motion.aside
            role="dialog"
            aria-label="Installer l’application MUNE NDAHU MAHANG"
            aria-live="polite"
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 18, scale: 0.98 }}
            transition={{ duration: 0.28, ease: TEMPLE_EASE }}
            className="fixed bottom-3 inset-x-3 sm:bottom-4 sm:inset-x-auto sm:right-6 sm:w-[390px] sm:max-w-[calc(100vw-3rem)] z-50 safe-bottom safe-x"
          >
            <div className="relative rounded-2xl bg-[#111411]/95 backdrop-blur-md text-[#F8F6F0] border border-[#A68438]/65 shadow-2xl p-3.5 sm:p-4 space-y-3">
              <button
                type="button"
                onClick={handleDismiss}
                aria-label="Fermer l’invitation d’installation"
                className="absolute top-2.5 right-2.5 p-1.5 rounded-md text-[#F8F6F0]/65 hover:text-[#F8F6F0] hover:bg-[#FFFFFF]/10 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>

              <div className="flex items-start gap-3 pr-7">
                <CitragLogo className="w-10 h-10 sm:w-11 sm:h-11 shrink-0 rounded-xl ring-1 ring-[#A68438]/40" />
                <div className="min-w-0 space-y-0.5">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#A68438]">
                    Application officielle · C.I.T.R.A.G.
                  </p>
                  <p className="font-serif text-base font-semibold leading-snug text-[#F8F6F0]">
                    Installer MUNE NDAHU MAHANG
                  </p>
                  <p className="text-xs text-[#F8F6F0]/75 leading-relaxed">
                    {isIOS
                      ? 'Ajoutez l’application sur votre écran d’accueil Safari pour un accès direct.'
                      : 'Téléchargez l’application sur votre appareil pour un accès rapide, sans barre d’adresse.'}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => void handleInstall()}
                  disabled={installing}
                  className="flex-1 min-w-[160px] inline-flex items-center justify-center gap-2 min-h-[42px] px-3.5 py-2 rounded-lg bg-[#1B4332] hover:bg-[#143326] border border-[#A68438]/65 text-[#F8F6F0] text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
                >
                  {isIOS ? (
                    <Smartphone className="w-4 h-4 text-[#A68438] shrink-0" />
                  ) : (
                    <Download className="w-4 h-4 text-[#A68438] shrink-0" />
                  )}
                  <span>
                    {installing
                      ? 'Installation…'
                      : isIOS
                        ? 'Comment installer'
                        : 'Installer maintenant'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleDismiss}
                  className="min-h-[42px] px-3.5 py-2 rounded-lg text-xs font-medium text-[#F8F6F0]/75 hover:text-[#F8F6F0] hover:bg-[#FFFFFF]/8 transition-colors cursor-pointer whitespace-nowrap"
                >
                  Plus tard
                </button>
              </div>
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      <IOSInstallGuideModal
        open={showIOSGuide}
        onClose={() => {
          setShowIOSGuide(false);
          dismissAutoPrompt();
        }}
      />
    </>
  );
};
