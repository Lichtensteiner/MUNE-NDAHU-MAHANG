import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { AlertCircle, CheckCircle2, KeyRound, Lock, Mail } from 'lucide-react';
import { CitragLogo } from '../components/CitragMedia';
import { GoogleAuthButton } from '../components/GoogleAuthButton';
import { TEMPLE_EASE } from '../components/MotionPrimitives';
import { ENV_CONFIG } from '../config/env';
import { useAuth } from '../contexts/AuthContext';
import { useSiteConfig } from '../contexts/SiteConfigContext';
import {
  extractOAuthErrorFromUrl,
  requestPasswordReset,
  sanitizeRedirectPath,
  signInWithEmail,
  signUpWithEmail,
  updatePasswordAndRevokeSessions,
} from '../services/authService';
import { supabase } from '../services/supabaseClient';

interface AuthPageProps {
  mode: 'login' | 'register';
}

export const AuthPage: React.FC<AuthPageProps> = ({ mode }) => {
  const location = useLocation();
  const { user, loading, isSupabaseReady } = useAuth();
  const { isFeatureEnabled } = useSiteConfig();
  const registrationOpen = mode !== 'register' || isFeatureEnabled('member_registration');
  const requestedFrom = (location.state as { from?: string } | null)?.from;
  const safeRedirectTo = sanitizeRedirectPath(requestedFrom);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [isAdult, setIsAdult] = useState(false);
  const [apdpvpAccepted, setApdpvpAccepted] = useState(false);
  const [forgotMode, setForgotMode] = useState(false);
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const oauthErr = extractOAuthErrorFromUrl(location.search, location.hash);
    const isRecoveryUrl =
      location.search.includes('recovery=1') || location.hash.includes('type=recovery');
    setErrorMessage(oauthErr ?? null);
    setStatusMessage(null);
    setForgotMode(false);
    if (isRecoveryUrl) {
      setRecoveryMode(true);
    }
  }, [mode, location.hash, location.search]);

  useEffect(() => {
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        setRecoveryMode(true);
        setForgotMode(false);
        setErrorMessage(null);
      }
    });
    return () => data.subscription.unsubscribe();
  }, []);

  if (!loading && user && !recoveryMode) {
    return <Navigate to={safeRedirectTo} replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    if (!isSupabaseReady) {
      setErrorMessage(
        ENV_CONFIG.configDiagnostic ??
          'Le service d’authentification Supabase attend la configuration des variables publiques de votre projet.'
      );
      return;
    }

    setSubmitting(true);
    try {
      if (recoveryMode) {
        if (password !== confirmPassword) {
          throw new Error('Les deux mots de passe ne correspondent pas.');
        }
        await updatePasswordAndRevokeSessions(password);
        setRecoveryMode(false);
        setPassword('');
        setConfirmPassword('');
        setStatusMessage(
          'Mot de passe mis à jour et toutes les sessions précédentes révoquées. Vous pouvez maintenant vous reconnecter.'
        );
      } else if (forgotMode) {
        await requestPasswordReset(email);
        setStatusMessage(
          'Un lien de réinitialisation vient d’être envoyé si cette adresse existe dans notre base.'
        );
      } else if (mode === 'login') {
        await signInWithEmail(email, password);
        setStatusMessage('Session ouverte avec succès. Redirection vers votre espace membre…');
      } else {
        const result = await signUpWithEmail({
          email,
          password,
          fullName,
          isAdultAttested: isAdult,
          apdpvpAccepted,
        });
        setStatusMessage(
          result.needsEmailConfirmation
            ? 'Compte créé. Veuillez confirmer votre adresse via le courrier envoyé avant de vous connecter.'
            : 'Compte membre créé et activé. Redirection en cours…'
        );
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'Erreur d’authentification.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-lg mx-auto px-4 py-12 sm:py-16">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3, ease: TEMPLE_EASE }}
        className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 sm:p-8 space-y-6 shadow-xs"
      >
        <div className="flex items-center gap-3.5">
          <CitragLogo className="w-11 h-11 sm:w-12 sm:h-12 shrink-0" />
          <div className="min-w-0">
            <h1 className="text-xl sm:text-3xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] break-words">
              {recoveryMode
                ? 'Définir un nouveau mot de passe'
                : forgotMode
                ? 'Réinitialiser votre accès'
                : mode === 'login'
                ? 'Connexion à Mon Espace'
                : 'Créer un compte membre'}
            </h1>
            <p className="text-xs text-[#5C4033] dark:text-[#C9C2B2]">
              MUNE NDAHU MAHANG · Institution C.I.T.R.A.G. · Ntoum, Gabon
            </p>
          </div>
        </div>

        {requestedFrom && !recoveryMode && (
          <div className="p-3 bg-[#EFECE4] dark:bg-[#111411] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md text-xs text-[#5C4033] dark:text-[#C9C2B2] flex items-start gap-2">
            <AlertCircle className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
            <span>
              Veuillez vous authentifier pour accéder à l’espace protégé demandé (
              <span className="font-mono text-[#111411] dark:text-[#F8F6F0] break-all">{safeRedirectTo}</span>).
            </span>
          </div>
        )}

        {!registrationOpen && (
          <div className="p-4 bg-[#EFECE4] border border-[#A68438]/40 rounded-md text-xs text-[#5C4033] space-y-1">
            <p className="font-semibold text-[#111411]">
              Inscriptions temporairement fermées par l’administration
            </p>
            <p>
              Les nouvelles créations de comptes sont momentanément suspendues. Les membres déjà
              inscrits peuvent toujours se connecter via <Link to="/connexion" className="underline text-[#1B4332]">Connexion</Link>.
            </p>
          </div>
        )}

        {!forgotMode && !recoveryMode && registrationOpen && (
          <div className="space-y-3">
            <GoogleAuthButton
              redirectTo={safeRedirectTo}
              fullWidth
              label="Continuer avec Google"
              onStarted={() => {
                setErrorMessage(null);
                setStatusMessage(null);
              }}
              onError={(msg) => setErrorMessage(msg)}
            />
            <p className="text-[11px] text-[#78655A] text-center leading-relaxed">
              Connexion sécurisée via Google OAuth (Supabase). Aucun mot de passe Google n’est
              demandé ni conservé par le temple.
            </p>

            <div className="relative py-2 flex items-center">
              <div className="flex-1 border-t border-[#EFECE4]" />
              <span className="px-3 text-[11px] uppercase tracking-widest text-[#78655A]">
                ou par e-mail
              </span>
              <div className="flex-1 border-t border-[#EFECE4]" />
            </div>
          </div>
        )}

        {(registrationOpen || recoveryMode) && (
          <form onSubmit={handleSubmit} className="space-y-4 text-sm">
          {!forgotMode && !recoveryMode && mode === 'register' && (
            <div>
              <label className="block text-xs font-medium text-[#5C4033] dark:text-[#C9C2B2] mb-1">
                Nom complet
              </label>
              <input
                type="text"
                required
                maxLength={120}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Votre nom et prénom"
                className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411] text-[#111411] dark:text-[#F8F6F0]"
              />
            </div>
          )}

          {!recoveryMode && (
            <div>
              <label className="block text-xs font-medium text-[#5C4033] dark:text-[#C9C2B2] mb-1">
                Adresse e-mail
              </label>
              <input
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="membre@exemple.ga"
                className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411] text-[#111411] dark:text-[#F8F6F0]"
              />
            </div>
          )}

          {!forgotMode && (
            <div>
              <div className="flex flex-wrap items-center justify-between gap-1.5 mb-1">
                <label className="block text-xs font-medium text-[#5C4033] dark:text-[#C9C2B2]">
                  {recoveryMode ? 'Nouveau mot de passe' : 'Mot de passe'}
                </label>
                {!recoveryMode && mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => {
                      setForgotMode(true);
                      setErrorMessage(null);
                      setStatusMessage(null);
                    }}
                    className="text-[11px] text-[#1B4332] dark:text-[#A68438] hover:underline cursor-pointer"
                  >
                    Mot de passe oublié ?
                  </button>
                )}
              </div>
              <input
                type="password"
                required
                minLength={mode === 'register' || recoveryMode ? 10 : 1}
                autoComplete={mode === 'login' && !recoveryMode ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411] text-[#111411] dark:text-[#F8F6F0]"
              />
              {(mode === 'register' || recoveryMode) && (
                <p className="mt-1 text-[11px] text-[#78655A] dark:text-[#B9B0A0]">
                  10 caractères minimum : majuscule, minuscule, chiffre et caractère spécial.
                </p>
              )}
            </div>
          )}

          {recoveryMode && (
            <div>
              <label className="block text-xs font-medium text-[#5C4033] dark:text-[#C9C2B2] mb-1">
                Confirmer le nouveau mot de passe
              </label>
              <input
                type="password"
                required
                minLength={10}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#111411] text-[#111411] dark:text-[#F8F6F0]"
              />
            </div>
          )}

          {!forgotMode && !recoveryMode && mode === 'register' && (
            <div className="space-y-2.5 text-xs text-[#5C4033] dark:text-[#C9C2B2] pt-1">
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isAdult}
                  onChange={(e) => setIsAdult(e.target.checked)}
                  className="mt-0.5 accent-[#1B4332]"
                />
                <span>
                  Je certifie être majeur(e) (18+) pour toute demande ultérieure d’accès à
                  l’espace patient.
                </span>
              </label>
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  required
                  checked={apdpvpAccepted}
                  onChange={(e) => setApdpvpAccepted(e.target.checked)}
                  className="mt-0.5 accent-[#1B4332]"
                />
                <span>
                  J’accepte le traitement confidentiel de mes données conformément à la Loi
                  n°025/2023 (APDPVP Gabon).
                </span>
              </label>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md hover:bg-[#143326] transition-colors cursor-pointer disabled:opacity-50 inline-flex items-center justify-center gap-2"
          >
            {recoveryMode ? (
              <>
                <Lock className="w-3.5 h-3.5" />
                {submitting
                  ? 'Mise à jour sécurisée…'
                  : 'Enregistrer et déconnecter les autres sessions'}
              </>
            ) : forgotMode ? (
              <>
                <Mail className="w-3.5 h-3.5" />
                {submitting ? 'Envoi en cours…' : 'Envoyer le lien de réinitialisation'}
              </>
            ) : (
              <>
                <KeyRound className="w-3.5 h-3.5" />
                {submitting
                  ? 'Traitement…'
                  : mode === 'login'
                  ? 'Se connecter par e-mail'
                  : 'Créer mon compte membre'}
              </>
            )}
          </button>

          {(forgotMode || recoveryMode) && (
            <button
              type="button"
              onClick={() => {
                setForgotMode(false);
                setRecoveryMode(false);
                setConfirmPassword('');
                setErrorMessage(null);
              }}
              className="w-full text-xs text-[#5C4033] dark:text-[#C9C2B2] hover:text-[#111411] dark:hover:text-[#F8F6F0] underline cursor-pointer"
            >
              Revenir à la connexion
            </button>
          )}
        </form>
        )}

        {errorMessage && (
          <div className="p-3 bg-[#EFECE4] border border-[#8B261D]/35 rounded-md text-xs text-[#8B261D] flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMessage}</span>
          </div>
        )}

        {statusMessage && (
          <div className="p-3 bg-[#EFECE4] border border-[#1B4332]/35 rounded-md text-xs text-[#1B4332] flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{statusMessage}</span>
          </div>
        )}

        <div className="pt-4 border-t border-[#EFECE4] dark:border-[#2C3F33] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-xs text-[#5C4033] dark:text-[#C9C2B2]">
          <span>
            {mode === 'login' ? (
              <Link to="/inscription" className="text-[#1B4332] font-medium hover:underline">
                Pas encore inscrit ? Créer un compte
              </Link>
            ) : (
              <Link to="/connexion" className="text-[#1B4332] font-medium hover:underline">
                Déjà membre ? Se connecter
              </Link>
            )}
          </span>
          <span className="inline-flex items-center gap-1 text-[#78655A]">
            <Lock className="w-3 h-3" />
            Session chiffrée
          </span>
        </div>
      </motion.div>
    </div>
  );
};
