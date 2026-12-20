import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Download, Share, Smartphone, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { CitragLogo } from './CitragMedia';
import { TEMPLE_EASE } from './MotionPrimitives';

export type PWAInstallVariant = 'navbar' | 'mobile' | 'hero' | 'card';

interface PWAInstallButtonProps {
  variant?: PWAInstallVariant;
  className?: string;
}

export interface IOSInstallGuideModalProps {
  open: boolean;
  onClose: () => void;
}

export const IOSInstallGuideModal: React.FC<IOSInstallGuideModalProps> = ({ open, onClose }) => (
  <AnimatePresence>
    {open && (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.18 }}
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-[#111411]/75 backdrop-blur-xs p-3 sm:p-4 safe-top safe-bottom safe-x"
        onClick={onClose}
      >
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-labelledby="ios-install-title"
          initial={{ opacity: 0, y: 18, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, scale: 0.98 }}
          transition={{ duration: 0.22, ease: TEMPLE_EASE }}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-2xl bg-[#F8F6F0] dark:bg-[#161B16] border border-[#A68438]/60 text-[#111411] dark:text-[#F8F6F0] shadow-2xl p-5 sm:p-6 space-y-4 sm:space-y-5"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <CitragLogo className="w-11 h-11 shrink-0" />
              <div>
                <h2
                  id="ios-install-title"
                  className="text-xl font-serif font-semibold leading-tight"
                >
                  Installer sur iPhone / iPad
                </h2>
                <p className="text-[11px] uppercase tracking-widest text-[#A68438]">
                  MUNE NDAHU MAHANG · C.I.T.R.A.G.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer les instructions d’installation"
              className="p-1.5 rounded-md text-[#5C4033] dark:text-[#C9C2B2] hover:bg-[#EFECE4] dark:hover:bg-[#1E261E] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-xs text-[#5C4033] dark:text-[#C9C2B2] leading-relaxed">
            Sur Safari iOS, l’ajout sur l’écran d’accueil se fait directement depuis le menu de
            partage :
          </p>

          <ol className="space-y-3 text-xs text-[#111411] dark:text-[#F8F6F0]">
            <li className="flex items-start gap-3 p-3 rounded-lg bg-[#FFFFFF] dark:bg-[#111411] border border-[#DFDAD0] dark:border-[#2C3F33]">
              <span className="w-6 h-6 rounded-full bg-[#1B4332] text-[#F8F6F0] font-semibold flex items-center justify-center shrink-0">
                1
              </span>
              <span className="leading-relaxed">
                Appuyez sur le bouton{' '}
                <strong className="inline-flex items-center gap-1 font-semibold">
                  Partager <Share className="w-3.5 h-3.5 text-[#A68438]" />
                </strong>{' '}
                dans la barre de navigation Safari.
              </span>
            </li>
            <li className="flex items-start gap-3 p-3 rounded-lg bg-[#FFFFFF] dark:bg-[#111411] border border-[#DFDAD0] dark:border-[#2C3F33]">
              <span className="w-6 h-6 rounded-full bg-[#1B4332] text-[#F8F6F0] font-semibold flex items-center justify-center shrink-0">
                2
              </span>
              <span className="leading-relaxed">
                Sélectionnez <strong>« Sur l’écran d’accueil »</strong> dans le menu.
              </span>
            </li>
            <li className="flex items-start gap-3 p-3 rounded-lg bg-[#FFFFFF] dark:bg-[#111411] border border-[#DFDAD0] dark:border-[#2C3F33]">
              <span className="w-6 h-6 rounded-full bg-[#1B4332] text-[#F8F6F0] font-semibold flex items-center justify-center shrink-0">
                3
              </span>
              <span className="leading-relaxed">
                Confirmez en appuyant sur <strong>« Ajouter »</strong> en haut à droite.
              </span>
            </li>
          </ol>

          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 px-4 rounded-md bg-[#1B4332] hover:bg-[#143326] text-[#F8F6F0] text-xs font-medium transition-colors cursor-pointer"
          >
            Compris
          </button>
        </motion.div>
      </motion.div>
    )}
  </AnimatePresence>
);

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  variant = 'hero',
  className = '',
}) => {
  const { t } = useTranslation();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [installing, setInstalling] = useState(false);

  // Masqué dès que l'application est installée / lancée en mode standalone
  if (isInstalled) return null;

  // Affiché uniquement lorsque l'installation native est disponible ou sur Safari iOS
  if (!isInstallable && !isIOS) return null;

  const handleClick = async () => {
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

  const label = installing ? t('common.loading') : t('pwa.installTitle');

  const triggerElement =
    variant === 'navbar' ? (
      <button
        type="button"
        onClick={() => void handleClick()}
        disabled={installing}
        title={t('pwa.installTitle')}
        className={`hidden xl:inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-medium rounded-md border border-[#A68438]/55 bg-[#161B16] text-[#F8F6F0] hover:bg-[#1B4332] hover:border-[#A68438] transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60 ${className}`}
      >
        <Download className="w-3.5 h-3.5 text-[#A68438]" />
        <span>{t('pwa.installBtn')}</span>
      </button>
    ) : variant === 'mobile' ? (
      <button
        type="button"
        onClick={() => void handleClick()}
        disabled={installing}
        className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-lg border border-[#A68438]/60 bg-[#1B4332]/75 text-[#F8F6F0] hover:bg-[#1B4332] flex items-center justify-center gap-2 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60 ${className}`}
      >
        <Smartphone className="w-4 h-4 text-[#A68438] shrink-0" />
        <span>{label}</span>
      </button>
    ) : variant === 'card' ? (
      <div
        className={`rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${className}`}
      >
        <div className="flex items-start gap-3">
          <CitragLogo className="w-10 h-10 shrink-0" />
          <div className="space-y-0.5 text-xs">
            <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
              Application mobile MUNE NDAHU MAHANG
            </p>
            <p className="text-[#5C4033] dark:text-[#C9C2B2] leading-relaxed">
              Accès rapide depuis l’écran d’accueil de votre smartphone, sans barre d’adresse.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleClick()}
          disabled={installing}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[42px] rounded-md bg-[#1B4332] hover:bg-[#143326] text-[#F8F6F0] text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-60"
        >
          <Download className="w-3.5 h-3.5 text-[#A68438]" />
          <span>{label}</span>
        </button>
      </div>
    ) : (
      <button
        type="button"
        onClick={() => void handleClick()}
        disabled={installing}
        className={`inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] text-xs font-medium rounded-md border border-[#A68438]/70 bg-[#111411]/85 text-[#F8F6F0] hover:bg-[#1B4332] hover:border-[#A68438] transition-colors cursor-pointer disabled:opacity-60 ${className}`}
      >
        <Download className="w-3.5 h-3.5 text-[#A68438]" />
        <span>{label}</span>
      </button>
    );

  return (
    <>
      {triggerElement}
      <IOSInstallGuideModal open={showIOSGuide} onClose={() => setShowIOSGuide(false)} />
    </>
  );
};
