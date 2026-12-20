import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown, Globe } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../contexts/AuthContext';
import {
  LANGUAGE_MAP,
  SUPPORTED_LANGUAGES,
  normalizeLanguageCode,
  switchAppLanguage,
} from '../i18n/config';
import { updateUserLanguagePreference } from '../services/translationService';
import type { SupportedLanguage } from '../types/domain';
import { TEMPLE_EASE } from './MotionPrimitives';

interface LanguageSelectorProps {
  variant?: 'navbar' | 'mobile' | 'card';
  className?: string;
}

export const LanguageSelector: React.FC<LanguageSelectorProps> = ({
  variant = 'navbar',
  className = '',
}) => {
  const { i18n, t } = useTranslation();
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const activeCode: SupportedLanguage = normalizeLanguageCode(i18n.language);
  const activeOption = LANGUAGE_MAP[activeCode] ?? LANGUAGE_MAP.fr;

  useEffect(() => {
    const handleOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, []);

  const handleSelect = async (lang: SupportedLanguage) => {
    setOpen(false);
    setNotice(null);
    await switchAppLanguage(lang);
    if (user?.id) {
      const res = await updateUserLanguagePreference(user.id, lang);
      if (variant === 'card') {
        setNotice(
          res.synced
            ? t('common.languageSaved')
            : res.fallbackApplied
              ? t('common.languageSavedLocalOnly')
              : t('common.languageSaved')
        );
      }
    } else if (variant === 'card') {
      setNotice(t('common.languageSaved'));
    }
  };

  if (variant === 'mobile') {
    return (
      <div className={`space-y-1.5 ${className}`}>
        <p className="text-[11px] uppercase tracking-wider text-[#A68438] px-1 flex items-center gap-1.5">
          <Globe className="w-3.5 h-3.5" />
          <span>{t('common.selectLanguage')}</span>
        </p>
        <div className="grid grid-cols-2 gap-1.5">
          {SUPPORTED_LANGUAGES.map((opt) => {
            const isActive = opt.code === activeCode;
            return (
              <button
                key={opt.code}
                type="button"
                onClick={() => void handleSelect(opt.code)}
                className={`min-h-[40px] px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                  isActive
                    ? 'bg-[#1B4332] border-[#A68438] text-[#F8F6F0] font-semibold'
                    : 'bg-[#111411] border-[#253B2F] text-[#F8F6F0]/85 hover:border-[#A68438]/60'
                }`}
              >
                <span className="inline-flex items-center gap-2 truncate">
                  <span aria-hidden="true" className="text-base leading-none">
                    {opt.flag}
                  </span>
                  <span className="truncate">{opt.nativeName}</span>
                </span>
                {isActive && <Check className="w-3.5 h-3.5 text-[#A68438] shrink-0" />}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  if (variant === 'card') {
    return (
      <div className={`space-y-3 ${className}`}>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
          {SUPPORTED_LANGUAGES.map((opt) => {
            const isActive = opt.code === activeCode;
            return (
              <button
                key={opt.code}
                type="button"
                onClick={() => void handleSelect(opt.code)}
                className={`min-h-[44px] px-3 py-2 rounded-lg border text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                  isActive
                    ? 'bg-[#1B4332] border-[#A68438] text-[#F8F6F0] font-semibold'
                    : 'bg-[#F8F6F0] dark:bg-[#101410] border-[#DFDAD0] dark:border-[#2C3F33] text-[#111411] dark:text-[#F8F6F0] hover:border-[#A68438]'
                }`}
              >
                <span className="inline-flex items-center gap-2 truncate">
                  <span aria-hidden="true" className="text-base leading-none">
                    {opt.flag}
                  </span>
                  <span className="truncate">{opt.nativeName}</span>
                </span>
                {isActive && <Check className="w-3.5 h-3.5 text-[#A68438] shrink-0" />}
              </button>
            );
          })}
        </div>
        {notice && <p className="text-[11px] text-[#1B4332] dark:text-[#6EE7B7]">{notice}</p>}
      </div>
    );
  }

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t('common.selectLanguage')}
        onClick={() => setOpen((prev) => !prev)}
        className={`h-9 px-2 sm:px-2.5 inline-flex items-center gap-1.5 rounded-md border transition-colors cursor-pointer text-xs font-medium whitespace-nowrap ${
          open
            ? 'border-[#A68438] bg-[#1B4332]/40 text-[#F8F6F0]'
            : 'border-[#2C3F33] bg-[#161B16] text-[#F8F6F0]/90 hover:border-[#A68438]/70 hover:text-[#A68438]'
        }`}
      >
        <span aria-hidden="true" className="text-sm leading-none">
          {activeOption.flag}
        </span>
        <span className="hidden sm:inline">{activeOption.shortCode}</span>
        <ChevronDown
          className={`w-3 h-3 transition-transform duration-200 ${
            open ? 'rotate-180 text-[#A68438]' : ''
          }`}
        />
      </button>

      <AnimatePresence>
        {open && (
          <motion.ul
            role="listbox"
            aria-label={t('common.selectLanguage')}
            initial={{ opacity: 0, y: 6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.97 }}
            transition={{ duration: 0.16, ease: TEMPLE_EASE }}
            className="absolute right-0 top-full mt-2 w-48 bg-[#161B16] border border-[#2C3F33] rounded-xl shadow-xl p-1.5 z-50 space-y-0.5"
          >
            {SUPPORTED_LANGUAGES.map((opt) => {
              const isActive = opt.code === activeCode;
              return (
                <li key={opt.code} role="option" aria-selected={isActive}>
                  <button
                    type="button"
                    onClick={() => void handleSelect(opt.code)}
                    className={`w-full px-2.5 py-2 rounded-lg text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-[#1B4332] text-[#F8F6F0] font-semibold'
                        : 'text-[#F8F6F0]/85 hover:bg-[#1E261E] hover:text-[#F8F6F0]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5 min-w-0">
                      <span aria-hidden="true" className="text-base leading-none shrink-0">
                        {opt.flag}
                      </span>
                      <span className="truncate">{opt.nativeName}</span>
                    </span>
                    {isActive && <Check className="w-3.5 h-3.5 text-[#A68438] shrink-0" />}
                  </button>
                </li>
              );
            })}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
};
