import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Home, WifiOff } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { TEMPLE_EASE } from './MotionPrimitives';

export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();

  return (
    <AnimatePresence>
      {!isOnline && (
        <motion.div
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 16 }}
          transition={{ duration: 0.22, ease: TEMPLE_EASE }}
          className="fixed bottom-4 inset-x-4 sm:inset-x-auto sm:left-6 sm:max-w-md z-50 safe-bottom safe-x"
        >
          <div className="bg-[#111411] text-[#F8F6F0] border border-[#A68438]/70 rounded-xl shadow-2xl p-3.5 flex items-start gap-3 text-xs">
            <WifiOff className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
            <div className="space-y-1.5 flex-1 min-w-0">
              <p className="font-semibold text-[#F8F6F0]">
                Connexion Internet indisponible
              </p>
              <p className="text-[#F8F6F0]/80 leading-relaxed">
                Les espaces privés, l’authentification et certaines fonctionnalités nécessitent
                une connexion active. Aucune donnée confidentielle n’est conservée hors ligne.
              </p>
              <Link
                to="/"
                className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#A68438] hover:underline"
              >
                <Home className="w-3.5 h-3.5" />
                <span>Revenir à l’accueil</span>
              </Link>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
