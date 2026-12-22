import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { ExternalLink, Loader2 } from 'lucide-react';
import { signInWithGoogle } from '../services/authService';

interface GoogleAuthButtonProps {
  redirectTo?: string;
  label?: string;
  variant?: 'light' | 'dark' | 'outline';
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  onError?: (message: string) => void;
  onStarted?: () => void;
}

export const GoogleAuthButton: React.FC<GoogleAuthButtonProps> = ({
  redirectTo = '/espace-membre',
  label = 'Continuer avec Google',
  variant = 'light',
  size = 'md',
  fullWidth = false,
  onError,
  onStarted,
}) => {
  const [loading, setLoading] = useState(false);
  const [iframeOAuthUrl, setIframeOAuthUrl] = useState<string | null>(null);

  const isEmbeddedIframe =
    typeof window !== 'undefined' && window.self !== window.top;

  const handleClick = async () => {
    setLoading(true);
    setIframeOAuthUrl(null);
    onStarted?.();
    try {
      if (isEmbeddedIframe) {
        const authUrl = await signInWithGoogle(redirectTo, {
          skipBrowserRedirect: true,
        });
        if (authUrl) {
          setIframeOAuthUrl(authUrl);
          setLoading(false);
          return;
        }
      }
      await signInWithGoogle(redirectTo);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Impossible de lancer l’authentification Google.';
      onError?.(msg);
      setLoading(false);
    }
  };

  const sizeClass =
    size === 'sm' ? 'px-3.5 py-2 text-xs' : 'px-5 py-2.5 text-xs sm:text-sm';

  const variantClass =
    variant === 'dark'
      ? 'bg-[#161B16] text-[#F8F6F0] border border-[#2C3F33] hover:bg-[#1E261E]'
      : variant === 'outline'
      ? 'bg-transparent text-[#F8F6F0] border border-[#F8F6F0]/35 hover:bg-[#F8F6F0]/10'
      : 'bg-[#FFFFFF] dark:bg-[#1B221D] text-[#111411] dark:text-[#F8F6F0] border border-[#DFDAD0] dark:border-[#2C3F33] hover:bg-[#F8F6F0] dark:hover:bg-[#222B24] shadow-xs';

  return (
    <div className={fullWidth ? 'w-full space-y-2' : 'inline-flex flex-col gap-2'}>
      <motion.button
        type="button"
        disabled={loading}
        onClick={handleClick}
        whileHover={{ y: -1 }}
        whileTap={{ scale: 0.99 }}
        className={`inline-flex items-center justify-center gap-2.5 font-medium rounded-lg transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-[#1B4332]/20 dark:focus:ring-[#A68438]/25 ${sizeClass} ${variantClass} ${
          fullWidth ? 'w-full' : ''
        }`}
      >
        {loading ? (
          <Loader2 className="w-4 h-4 animate-spin shrink-0" />
        ) : (
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="w-4 h-4 shrink-0"
          >
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
            />
            <path
              fill="#FBBC05"
              d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
            />
          </svg>
        )}
        <span>{loading ? 'Préparation Google…' : label}</span>
      </motion.button>

      {iframeOAuthUrl && (
        <div className="p-2.5 rounded-md bg-[#EFECE4] border border-[#A68438]/50 text-[#111411] text-[11px] space-y-1.5">
          <p className="leading-snug text-[#5C4033]">
            Google bloque l’écran de connexion à l’intérieur d’un aperçu intégré (erreur 403).
            Ouvrez la connexion Google dans un onglet normal :
          </p>
          <a
            href={iframeOAuthUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 font-semibold text-[#1B4332] hover:underline"
          >
            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            <span>Ouvrir la connexion Google dans un nouvel onglet</span>
          </a>
        </div>
      )}
    </div>
  );
};
