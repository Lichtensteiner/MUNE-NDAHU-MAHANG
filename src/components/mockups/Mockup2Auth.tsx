import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, Lock, MailCheck, Shield } from 'lucide-react';
import { CitragLogo } from '../CitragMedia';
import { TEMPLE_EASE } from '../MotionPrimitives';

interface MockupProps {
  isMobile: boolean;
}

type AuthScreen = 'login' | 'register' | 'forgot' | 'verify';

export const Mockup2Auth: React.FC<MockupProps> = ({ isMobile }) => {
  const [screen, setScreen] = useState<AuthScreen>('login');
  const [accountType, setAccountType] = useState<'client' | 'patient'>('client');
  const [feedback, setFeedback] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent, msg: string) => {
    e.preventDefault();
    setFeedback(msg);
  };

  return (
    <div className="bg-[#F8F6F0] min-h-[680px] flex flex-col justify-between">
      {/* En-tête cohérent C.I.T.R.A.G. */}
      <div className="bg-[#111411] text-[#F8F6F0] border-b border-[#253B2F] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <CitragLogo className="w-9 h-9" />
          <div className="leading-tight">
            <p className="font-serif text-base font-semibold">MUNE NDAHU MAHANG · Authentification</p>
            <p className="text-[11px] text-[#A68438]">Institution C.I.T.R.A.B. · Ntoum</p>
          </div>
        </div>

        <div className="flex flex-wrap gap-1 p-1 bg-[#1A221B] rounded-lg border border-[#2C3F33]">
          {[
            { id: 'login', label: 'Connexion' },
            { id: 'register', label: 'Inscription' },
            { id: 'forgot', label: 'Mot de passe oublié' },
            { id: 'verify', label: 'Vérification' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setScreen(tab.id as AuthScreen);
                setFeedback(null);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                screen === tab.id
                  ? 'bg-[#1B4332] text-[#F8F6F0]'
                  : 'text-[#F8F6F0]/75 hover:text-[#F8F6F0]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Carte centrale animée */}
      <div className="my-auto p-5 sm:p-8 flex justify-center">
        <div className={`w-full ${isMobile ? 'max-w-sm' : 'max-w-md'} bg-[#FFFFFF] border border-[#DFDAD0] rounded-xl p-6 sm:p-8 shadow-xs`}>
          <AnimatePresence mode="wait">
            <motion.div
              key={screen}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.24, ease: TEMPLE_EASE }}
              className="space-y-5"
            >
              {screen === 'login' && (
                <>
                  <div className="space-y-1">
                    <h2 className="text-2xl font-serif font-semibold text-[#111411]">
                      Connexion à votre espace
                    </h2>
                    <p className="text-xs text-[#5C4033]">
                      Accès sécurisé via Supabase Auth (redirection automatique selon vos rôles).
                    </p>
                  </div>
                  <form
                    onSubmit={(e) =>
                      handleSubmit(e, 'Aperçu maquette : session JWT Supabase ouverte, MFA vérifiée pour les rôles sensibles.')
                    }
                    className="space-y-4 text-sm"
                  >
                    <div>
                      <label className="block text-xs font-medium text-[#5C4033] mb-1">
                        Adresse e-mail ou téléphone
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="prenom.nom@exemple.ga"
                        className="w-full px-3 py-2.5 border border-[#DFDAD0] rounded-md bg-[#F8F6F0] focus:outline-none focus:border-[#1B4332]"
                      />
                    </div>
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-medium text-[#5C4033]">Mot de passe</label>
                        <button
                          type="button"
                          onClick={() => setScreen('forgot')}
                          className="text-xs text-[#1B4332] hover:underline cursor-pointer"
                        >
                          Mot de passe oublié ?
                        </button>
                      </div>
                      <input
                        type="password"
                        required
                        placeholder="••••••••••••"
                        className="w-full px-3 py-2.5 border border-[#DFDAD0] rounded-md bg-[#F8F6F0] focus:outline-none focus:border-[#1B4332]"
                      />
                    </div>
                    <motion.button
                      type="submit"
                      whileHover={{ scale: 1.01 }}
                      whileTap={{ scale: 0.98 }}
                      className="w-full py-2.5 px-4 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md hover:bg-[#143326] transition-colors cursor-pointer"
                    >
                      Se connecter
                    </motion.button>
                  </form>

                  {/* Correction incohérence Phase 1 : suppression du bouton "Continuer avec Supabase" */}
                  <div className="relative py-1 text-center">
                    <div className="absolute inset-0 flex items-center">
                      <div className="w-full border-t border-[#EFECE4]" />
                    </div>
                    <span className="relative bg-[#FFFFFF] px-3 text-[11px] text-[#78655A]">
                      ou connexion fédérée
                    </span>
                  </div>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    onClick={() =>
                      setFeedback('Aperçu maquette : authentification Google OAuth gérée côté serveur par Supabase Auth.')
                    }
                    className="w-full py-2.5 px-4 text-xs font-medium border border-[#DFDAD0] rounded-md bg-[#F8F6F0] hover:bg-[#EFECE4] transition-colors cursor-pointer"
                  >
                    Continuer avec Google
                  </motion.button>

                  <div className="pt-3 border-t border-[#EFECE4] text-center text-xs text-[#5C4033]">
                    Nouveau visiteur ?{' '}
                    <button
                      type="button"
                      onClick={() => setScreen('register')}
                      className="font-medium text-[#1B4332] hover:underline cursor-pointer"
                    >
                      Créer un compte
                    </button>
                  </div>
                </>
              )}

              {screen === 'register' && (
                <>
                  <div className="space-y-1">
                    <h2 className="text-2xl font-serif font-semibold text-[#111411]">
                      Créer un compte
                    </h2>
                    <p className="text-xs text-[#5C4033]">
                      Un même compte peut activer le profil Client et, pour les personnes majeures (18+), le profil Patient.
                    </p>
                  </div>

                  <div className="grid grid-cols-2 gap-1 p-1 bg-[#EFECE4] rounded-md">
                    <button
                      type="button"
                      onClick={() => setAccountType('client')}
                      className={`py-2 text-xs font-medium rounded transition-colors cursor-pointer ${
                        accountType === 'client' ? 'bg-[#FFFFFF] text-[#111411] shadow-2xs' : 'text-[#5C4033]'
                      }`}
                    >
                      Espace Client
                    </button>
                    <button
                      type="button"
                      onClick={() => setAccountType('patient')}
                      className={`py-2 text-xs font-medium rounded transition-colors cursor-pointer ${
                        accountType === 'patient' ? 'bg-[#FFFFFF] text-[#111411] shadow-2xs' : 'text-[#5C4033]'
                      }`}
                    >
                      Espace Patient (18+)
                    </button>
                  </div>

                  <form
                    onSubmit={(e) =>
                      handleSubmit(e, 'Aperçu maquette : compte créé dans auth.users avec e-mail de vérification requis.')
                    }
                    className="space-y-3 text-sm"
                  >
                    <div>
                      <label className="block text-xs font-medium text-[#5C4033] mb-1">Nom complet</label>
                      <input type="text" required placeholder="Votre nom complet" className="w-full px-3 py-2 border border-[#DFDAD0] rounded-md bg-[#F8F6F0]" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#5C4033] mb-1">Téléphone</label>
                      <input type="tel" required placeholder="+241 ..." className="w-full px-3 py-2 border border-[#DFDAD0] rounded-md bg-[#F8F6F0]" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#5C4033] mb-1">Adresse e-mail</label>
                      <input type="email" required placeholder="nom@exemple.ga" className="w-full px-3 py-2 border border-[#DFDAD0] rounded-md bg-[#F8F6F0]" />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-[#5C4033] mb-1">Mot de passe (12 caractères min.)</label>
                      <input type="password" required placeholder="••••••••••••" className="w-full px-3 py-2 border border-[#DFDAD0] rounded-md bg-[#F8F6F0]" />
                    </div>

                    {accountType === 'patient' && (
                      <label className="flex items-start gap-2 text-xs text-[#5C4033] pt-1 cursor-pointer">
                        <input type="checkbox" required className="mt-0.5 accent-[#1B4332]" />
                        <span>
                          Je certifie être majeur(e) (18+) et reconnais que les consultations ne remplacent pas un avis médical.
                        </span>
                      </label>
                    )}

                    <label className="flex items-start gap-2 text-xs text-[#5C4033] cursor-pointer">
                      <input type="checkbox" required className="mt-0.5 accent-[#1B4332]" />
                      <span>
                        J’accepte la politique de confidentialité et le traitement conforme à la Loi n°025/2023 (Gabon / APDPVP).
                      </span>
                    </label>

                    <motion.button
                      type="submit"
                      whileTap={{ scale: 0.98 }}
                      className="w-full py-2.5 px-4 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md hover:bg-[#143326] cursor-pointer"
                    >
                      Créer mon compte
                    </motion.button>
                  </form>
                </>
              )}

              {screen === 'forgot' && (
                <>
                  <div className="space-y-1">
                    <h2 className="text-2xl font-serif font-semibold text-[#111411]">
                      Réinitialiser le mot de passe
                    </h2>
                    <p className="text-xs text-[#5C4033]">
                      Un lien temporaire chiffré est envoyé à votre adresse e-mail vérifiée.
                    </p>
                  </div>
                  <form
                    onSubmit={(e) =>
                      handleSubmit(e, 'Aperçu maquette : e-mail de réinitialisation envoyé par Supabase Auth.')
                    }
                    className="space-y-4 text-sm"
                  >
                    <div>
                      <label className="block text-xs font-medium text-[#5C4033] mb-1">Adresse e-mail</label>
                      <input type="email" required placeholder="nom@exemple.ga" className="w-full px-3 py-2 border border-[#DFDAD0] rounded-md bg-[#F8F6F0]" />
                    </div>
                    <motion.button
                      type="submit"
                      whileTap={{ scale: 0.98 }}
                      className="w-full py-2.5 px-4 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md cursor-pointer"
                    >
                      Envoyer le lien
                    </motion.button>
                  </form>
                </>
              )}

              {screen === 'verify' && (
                <div className="space-y-4 text-center py-2">
                  <div className="w-11 h-11 mx-auto rounded-full bg-[#EFECE4] flex items-center justify-center text-[#1B4332]">
                    <MailCheck className="w-5 h-5" />
                  </div>
                  <h2 className="text-2xl font-serif font-semibold text-[#111411]">
                    Vérification de votre adresse e-mail
                  </h2>
                  <p className="text-xs text-[#5C4033] leading-relaxed">
                    L’accès aux paiements, inscriptions et dossiers patients est activé uniquement après confirmation
                    de votre adresse électronique.
                  </p>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    onClick={() => setFeedback('Aperçu maquette : e-mail de vérification renvoyé.')}
                    className="px-4 py-2 text-xs font-medium border border-[#DFDAD0] rounded-md hover:bg-[#EFECE4] cursor-pointer"
                  >
                    Renvoyer le lien
                  </motion.button>
                </div>
              )}

              <AnimatePresence>
                {feedback && (
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    className="p-3 bg-[#EFECE4] border border-[#DFDAD0] rounded-md flex items-start gap-2 text-xs text-[#1B4332]"
                  >
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{feedback}</span>
                  </motion.div>
                )}
              </AnimatePresence>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>

      {/* Pied de page sécurité */}
      <div className="bg-[#EFECE4]/60 border-t border-[#DFDAD0] px-5 py-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-[#78655A]">
        <span className="inline-flex items-center gap-1.5">
          <Lock className="w-3.5 h-3.5" />
          Attribution des rôles côté serveur uniquement · Aucune auto-élévation de privilège
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Shield className="w-3.5 h-3.5" />
          Conformité Loi n°025/2023 (Gabon)
        </span>
      </div>
    </div>
  );
};
