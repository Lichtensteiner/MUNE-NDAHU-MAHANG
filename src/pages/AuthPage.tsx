import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Link, Navigate, useLocation } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  ShieldCheck,
  User,
  UserPlus,
} from 'lucide-react';
import { CitragLogo } from '../components/CitragMedia';
import { GoogleAuthButton } from '../components/GoogleAuthButton';
import { TEMPLE_EASE } from '../components/MotionPrimitives';
import { PasswordField, PasswordStrengthMeter } from '../components/PasswordControls';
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
import { MIN_PASSWORD_LENGTH, safeEmailSchema } from '../utils/validation';

interface AuthPageProps {
  mode: 'login' | 'register';
  initialRecovery?: boolean;
}

interface FieldErrors {
  fullName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
  apdpvp?: string;
}

export const AuthPage: React.FC<AuthPageProps> = ({ mode, initialRecovery = false }) => {
  const location = useLocation();
  const { user, loading, isSupabaseReady } = useAuth();
  const { isFeatureEnabled } = useSiteConfig();
  const registrationOpen = mode !== 'register' || isFeatureEnabled('member_registration');
  const requestedFrom = (location.state as { from?: string } | null)?.from;
  // Redirection interne conservée strictement à l'arrière-plan, jamais affichée à l'écran
  const safeRedirectTo = sanitizeRedirectPath(requestedFrom);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [isAdult, setIsAdult] = useState(false);
  const [apdpvpAccepted, setApdpvpAccepted] = useState(false);
  const [forgotMode, setForgotMode] = useState(false);
  const [recoveryMode, setRecoveryMode] = useState(initialRecovery);
  const [recoveryLinkInvalid, setRecoveryLinkInvalid] = useState(false);
  const [recoveryChecked, setRecoveryChecked] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const oauthErr = extractOAuthErrorFromUrl(location.search, location.hash);
    const isRecoveryUrl =
      initialRecovery ||
      location.search.includes('recovery=1') ||
      location.hash.includes('type=recovery');

    setErrorMessage(oauthErr ?? null);
    setStatusMessage(null);
    setFieldErrors({});
    setForgotMode(false);
    setRecoveryLinkInvalid(false);
    setRecoveryChecked(false);

    if (isRecoveryUrl) {
      setRecoveryMode(true);
      if (oauthErr) {
        setRecoveryLinkInvalid(true);
        setRecoveryChecked(true);
      }
    } else {
      setRecoveryMode(false);
    }
  }, [mode, initialRecovery, location.hash, location.search]);

  useEffect(() => {
    if (!supabase) return;
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') {
        setRecoveryMode(true);
        setForgotMode(false);
        setRecoveryLinkInvalid(false);
        setRecoveryChecked(true);
        setErrorMessage(null);
        setFieldErrors({});
      }
    });
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!recoveryMode || recoveryChecked || loading) return;
    if (!supabase) {
      setRecoveryChecked(true);
      return;
    }

    const client = supabase;
    let active = true;
    const hasRecoveryTokenInUrl =
      location.hash.includes('access_token=') || location.search.includes('code=');
    const timer = window.setTimeout(async () => {
      const { data } = await client.auth.getSession();
      if (!active) return;
      if (!data.session && !hasRecoveryTokenInUrl) {
        setRecoveryLinkInvalid(true);
        setErrorMessage(
          'Ce lien de réinitialisation est invalide, déjà utilisé ou a expiré. Veuillez demander un nouveau lien.'
        );
      }
      setRecoveryChecked(true);
    }, hasRecoveryTokenInUrl ? 1200 : 350);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [recoveryMode, recoveryChecked, loading, location.hash, location.search]);

  if (!loading && user && !recoveryMode) {
    return <Navigate to={safeRedirectTo} replace />;
  }

  const clearRecoveryUrl = () => {
    if (typeof window !== 'undefined' && window.history?.replaceState) {
      window.history.replaceState({}, '', '/connexion');
    }
  };

  const clearFieldError = (field: keyof FieldErrors) => {
    setFieldErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev));
  };

  const validateBeforeSubmit = (): boolean => {
    const next: FieldErrors = {};

    if (!recoveryMode && !safeEmailSchema.safeParse(email).success) {
      next.email = 'Veuillez saisir une adresse e-mail valide.';
    }

    if (!forgotMode && !recoveryMode && mode === 'register') {
      if (fullName.trim().length < 2) {
        next.fullName = 'Veuillez indiquer votre nom complet (2 caractères minimum).';
      }
      if (!password || password.length < MIN_PASSWORD_LENGTH) {
        next.password = `Le mot de passe doit contenir au moins ${MIN_PASSWORD_LENGTH} caractères.`;
      }
      if (confirmPassword !== password) {
        next.confirmPassword = 'Les deux mots de passe ne correspondent pas.';
      }
      if (!apdpvpAccepted) {
        next.apdpvp = 'Veuillez accepter la politique de confidentialité pour continuer.';
      }
    } else if (!forgotMode && !recoveryMode && mode === 'login') {
      if (!password) {
        next.password = 'Veuillez saisir votre mot de passe.';
      }
    } else if (recoveryMode) {
      if (!password || password.length < MIN_PASSWORD_LENGTH) {
        next.password = `Le mot de passe doit contenir au moins ${MIN_PASSWORD_LENGTH} caractères.`;
      }
      if (confirmPassword !== password) {
        next.confirmPassword = 'Les deux mots de passe ne correspondent pas.';
      }
    }

    setFieldErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);
    setStatusMessage(null);

    if (!validateBeforeSubmit()) {
      return;
    }

    if (!isSupabaseReady) {
      setErrorMessage(
        ENV_CONFIG.configDiagnostic ??
          'Le service d’authentification est momentanément indisponible. Veuillez réessayer.'
      );
      return;
    }

    setSubmitting(true);
    try {
      if (recoveryMode) {
        await updatePasswordAndRevokeSessions(password, confirmPassword);
        setRecoveryMode(false);
        setRecoveryLinkInvalid(false);
        setPassword('');
        setConfirmPassword('');
        clearRecoveryUrl();
        setStatusMessage(
          'Mot de passe mis à jour avec succès. Vous pouvez maintenant vous reconnecter.'
        );
      } else if (forgotMode) {
        await requestPasswordReset(email);
        setStatusMessage(
          'Si cette adresse correspond à un compte existant, un lien de réinitialisation vient de vous être envoyé.'
        );
      } else if (mode === 'login') {
        await signInWithEmail(email, password);
        setPassword('');
        setStatusMessage('Connexion réussie. Bienvenue dans votre espace.');
      } else {
        const result = await signUpWithEmail({
          email,
          password,
          confirmPassword,
          fullName,
          isAdultAttested: isAdult,
          apdpvpAccepted,
        });
        setPassword('');
        setConfirmPassword('');
        setStatusMessage(
          result.sessionCreated
            ? 'Connexion réussie. Bienvenue dans votre espace.'
            : 'Votre compte a été enregistré, mais aucune session automatique n’a pu être ouverte. Si vous êtes déjà inscrit(e), connectez-vous ou réinitialisez votre mot de passe.'
        );
      }
    } catch (err) {
      setErrorMessage(
        err instanceof Error ? err.message : 'Une erreur est survenue. Veuillez réessayer.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const headingTitle = recoveryMode
    ? 'Nouveau mot de passe'
    : forgotMode
    ? 'Mot de passe oublié'
    : mode === 'login'
    ? 'Connexion à votre espace'
    : 'Créer un compte';

  const welcomeSubtitle = recoveryMode
    ? 'Choisissez un nouveau mot de passe robuste pour sécuriser l’accès à votre compte.'
    : forgotMode
    ? 'Indiquez votre adresse e-mail afin de recevoir un lien sécurisé de récupération.'
    : mode === 'login'
    ? 'Heureux de vous retrouver. Connectez-vous pour accéder à votre espace personnel.'
    : 'Rejoignez la plateforme MUNE NDAHU MAHANG et créez votre espace personnel.';

  return (
    <div className="relative py-8 sm:py-14 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-4">
        <div className="flex items-center justify-between">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-xs font-medium text-[#5C4033] dark:text-[#C9C2B2] hover:text-[#1B4332] dark:hover:text-[#A68438] transition-colors group"
          >
            <ArrowLeft className="w-4 h-4 transition-transform group-hover:-translate-x-0.5" />
            <span>Retour à l’accueil</span>
          </Link>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: TEMPLE_EASE }}
          className="grid grid-cols-1 lg:grid-cols-12 rounded-2xl overflow-hidden border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] shadow-[0_20px_55px_-28px_rgba(17,20,17,0.28)]"
        >
          {/* Panneau institutionnel latéral (ordinateur) */}
          <aside className="hidden lg:flex lg:col-span-5 flex-col justify-between p-10 bg-[#111411] text-[#F8F6F0] relative overflow-hidden border-r border-[#253B2F]">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_15%_18%,rgba(27,67,50,0.68),transparent_58%),radial-gradient(circle_at_88%_92%,rgba(166,132,56,0.16),transparent_48%)]"
            />

            <div className="relative space-y-8">
              <div className="flex items-center gap-3.5">
                <div className="p-2 rounded-xl bg-[#FFFFFF]/5 border border-[#A68438]/30 shadow-xs">
                  <CitragLogo className="w-12 h-12 shrink-0" />
                </div>
                <div className="min-w-0">
                  <p className="font-serif text-lg font-semibold tracking-wide text-[#F8F6F0] leading-tight">
                    MUNE NDAHU MAHANG
                  </p>
                  <p className="text-[11px] uppercase tracking-[0.18em] text-[#A68438] mt-0.5">
                    C.I.T.R.A.G. · Ntoum, Gabon
                  </p>
                </div>
              </div>

              <div className="space-y-3">
                <h2 className="font-serif text-2xl xl:text-3xl font-semibold text-[#F8F6F0] leading-snug">
                  Un espace personnel pensé pour la sérénité et la confidentialité.
                </h2>
                <p className="text-sm text-[#C9C2B2] leading-relaxed">
                  Retrouvez vos informations, vos échanges et vos démarches au sein de la
                  plateforme institutionnelle officielle.
                </p>
              </div>
            </div>

            <div className="relative pt-8 border-t border-[#F8F6F0]/10 space-y-4">
              <div className="flex items-start gap-3 text-xs text-[#E4DFD5]">
                <ShieldCheck className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
                <span>Accès protégé et confidentialité respectée selon vos autorisations.</span>
              </div>
              <div className="flex items-start gap-3 text-xs text-[#E4DFD5]">
                <Lock className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
                <span>Sessions chiffrées et protection individuelle de vos identifiants.</span>
              </div>
              <div className="flex items-start gap-3 text-xs text-[#E4DFD5]">
                <KeyRound className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
                <span>Récupération simple et sécurisée de votre mot de passe à tout moment.</span>
              </div>
            </div>
          </aside>

          {/* Carte formulaire principale */}
          <div className="lg:col-span-7 p-6 sm:p-10 space-y-6">
            <div className="flex items-start gap-3.5">
              <div className="lg:hidden p-1.5 rounded-xl bg-[#F8F6F0] dark:bg-[#111411] border border-[#DFDAD0] dark:border-[#2C3F33] shrink-0">
                <CitragLogo className="w-10 h-10 sm:w-11 sm:h-11" />
              </div>
              <div className="min-w-0 space-y-1.5">
                <p className="lg:hidden text-[11px] uppercase tracking-[0.16em] text-[#A68438] font-medium">
                  MUNE NDAHU MAHANG · C.I.T.R.A.G.
                </p>
                <h1 className="text-2xl sm:text-3xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] leading-tight">
                  {headingTitle}
                </h1>
                <p className="text-xs sm:text-sm text-[#5C4033] dark:text-[#C9C2B2] leading-relaxed">
                  {welcomeSubtitle}
                </p>
              </div>
            </div>

            {!registrationOpen && (
              <div className="p-4 bg-[#EFECE4] dark:bg-[#111411] border border-[#A68438]/40 rounded-lg text-xs text-[#5C4033] dark:text-[#C9C2B2] space-y-1">
                <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                  Inscriptions temporairement fermées
                </p>
                <p>
                  Les nouvelles créations de comptes sont momentanément suspendues. Les membres
                  déjà inscrits peuvent toujours accéder à la{' '}
                  <Link
                    to="/connexion"
                    className="underline font-medium text-[#1B4332] dark:text-[#A68438]"
                  >
                    page de connexion
                  </Link>
                  .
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
                <p className="text-[11px] text-[#78655A] dark:text-[#A8A093] text-center leading-relaxed">
                  Connexion rapide et sécurisée via votre compte Google.
                </p>

                <div className="relative py-1.5 flex items-center" aria-hidden="true">
                  <div className="flex-1 border-t border-[#EFECE4] dark:border-[#2C3F33]" />
                  <span className="px-3 text-[11px] uppercase tracking-[0.14em] text-[#78655A] dark:text-[#A8A093]">
                    ou par e-mail
                  </span>
                  <div className="flex-1 border-t border-[#EFECE4] dark:border-[#2C3F33]" />
                </div>
              </div>
            )}

            <AnimatePresence mode="wait">
              {recoveryMode && recoveryLinkInvalid && !forgotMode ? (
                <motion.div
                  key="recovery-invalid"
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: TEMPLE_EASE }}
                  className="space-y-4 text-xs"
                >
                  <div
                    role="alert"
                    className="p-4 bg-[#EFECE4] dark:bg-[#111411] border border-[#8B261D]/40 rounded-lg text-[#8B261D] dark:text-[#F2B8B5] flex items-start gap-2.5 leading-relaxed"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      {errorMessage ??
                        'Ce lien de réinitialisation est invalide, déjà utilisé ou a expiré. Veuillez demander un nouveau lien.'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setRecoveryMode(false);
                      setRecoveryLinkInvalid(false);
                      setForgotMode(true);
                      setErrorMessage(null);
                      setStatusMessage(null);
                      clearRecoveryUrl();
                    }}
                    className="w-full py-3 px-4 text-xs sm:text-sm font-medium bg-[#1B4332] text-[#F8F6F0] rounded-lg hover:bg-[#143326] transition-colors cursor-pointer inline-flex items-center justify-center gap-2 shadow-xs"
                  >
                    <KeyRound className="w-4 h-4" />
                    <span>Demander un nouveau lien</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRecoveryMode(false);
                      setRecoveryLinkInvalid(false);
                      setErrorMessage(null);
                      clearRecoveryUrl();
                    }}
                    className="w-full py-2 text-xs font-medium text-[#5C4033] dark:text-[#C9C2B2] hover:text-[#111411] dark:hover:text-[#F8F6F0] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Revenir à la connexion</span>
                  </button>
                </motion.div>
              ) : (registrationOpen || recoveryMode) ? (
                <motion.form
                  key={recoveryMode ? 'recovery' : forgotMode ? 'forgot' : mode}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.2, ease: TEMPLE_EASE }}
                  noValidate
                  onSubmit={handleSubmit}
                  className="space-y-4 text-sm"
                >
                  {!forgotMode && !recoveryMode && mode === 'register' && (
                    <div>
                      <label
                        htmlFor="auth-fullname"
                        className="block text-xs font-medium text-[#5C4033] dark:text-[#C9C2B2] mb-1.5"
                      >
                        Nom complet
                      </label>
                      <div className="relative">
                        <User
                          aria-hidden="true"
                          className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none transition-colors ${
                            fieldErrors.fullName
                              ? 'text-[#8B261D] dark:text-[#F2B8B5]'
                              : 'text-[#78655A] dark:text-[#A8A093]'
                          }`}
                        />
                        <input
                          id="auth-fullname"
                          type="text"
                          required
                          maxLength={120}
                          autoComplete="name"
                          disabled={submitting}
                          aria-invalid={Boolean(fieldErrors.fullName) || undefined}
                          value={fullName}
                          onChange={(e) => {
                            setFullName(e.target.value);
                            clearFieldError('fullName');
                          }}
                          placeholder="Votre nom et prénom"
                          className={`w-full pl-10 pr-3.5 py-2.5 text-sm border rounded-lg bg-[#F8F6F0] dark:bg-[#111411] text-[#111411] dark:text-[#F8F6F0] placeholder:text-[#78655A]/70 transition-all focus:outline-none focus:ring-2 disabled:opacity-60 disabled:cursor-not-allowed ${
                            fieldErrors.fullName
                              ? 'border-[#8B261D] focus:border-[#8B261D] focus:ring-[#8B261D]/20'
                              : 'border-[#DFDAD0] dark:border-[#2C3F33] focus:border-[#1B4332] dark:focus:border-[#A68438] focus:ring-[#1B4332]/20 dark:focus:ring-[#A68438]/25'
                          }`}
                        />
                      </div>
                      {fieldErrors.fullName && (
                        <p className="mt-1 text-[11px] text-[#8B261D] dark:text-[#F2B8B5]">
                          {fieldErrors.fullName}
                        </p>
                      )}
                    </div>
                  )}

                  {!recoveryMode && (
                    <div>
                      <label
                        htmlFor="auth-email"
                        className="block text-xs font-medium text-[#5C4033] dark:text-[#C9C2B2] mb-1.5"
                      >
                        Adresse e-mail
                      </label>
                      <div className="relative">
                        <User
                          aria-hidden="true"
                          className={`w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none transition-colors ${
                            fieldErrors.email
                              ? 'text-[#8B261D] dark:text-[#F2B8B5]'
                              : 'text-[#78655A] dark:text-[#A8A093]'
                          }`}
                        />
                        <input
                          id="auth-email"
                          type="email"
                          required
                          autoComplete="email"
                          disabled={submitting}
                          aria-invalid={Boolean(fieldErrors.email) || undefined}
                          value={email}
                          onChange={(e) => {
                            setEmail(e.target.value);
                            clearFieldError('email');
                          }}
                          placeholder="nom@exemple.ga"
                          className={`w-full pl-10 pr-3.5 py-2.5 text-sm border rounded-lg bg-[#F8F6F0] dark:bg-[#111411] text-[#111411] dark:text-[#F8F6F0] placeholder:text-[#78655A]/70 transition-all focus:outline-none focus:ring-2 disabled:opacity-60 disabled:cursor-not-allowed ${
                            fieldErrors.email
                              ? 'border-[#8B261D] focus:border-[#8B261D] focus:ring-[#8B261D]/20'
                              : 'border-[#DFDAD0] dark:border-[#2C3F33] focus:border-[#1B4332] dark:focus:border-[#A68438] focus:ring-[#1B4332]/20 dark:focus:ring-[#A68438]/25'
                          }`}
                        />
                      </div>
                      {fieldErrors.email && (
                        <p className="mt-1 text-[11px] text-[#8B261D] dark:text-[#F2B8B5]">
                          {fieldErrors.email}
                        </p>
                      )}
                    </div>
                  )}

                  {!forgotMode && (
                    <PasswordField
                      id="auth-password"
                      label={recoveryMode ? 'Nouveau mot de passe' : 'Mot de passe'}
                      value={password}
                      onChange={(val) => {
                        setPassword(val);
                        clearFieldError('password');
                      }}
                      disabled={submitting}
                      required
                      minLength={mode === 'register' || recoveryMode ? MIN_PASSWORD_LENGTH : 1}
                      autoComplete={
                        mode === 'login' && !recoveryMode ? 'current-password' : 'new-password'
                      }
                      placeholder={
                        mode === 'register' || recoveryMode
                          ? `${MIN_PASSWORD_LENGTH} caractères minimum`
                          : 'Votre mot de passe'
                      }
                      leftIcon={<Lock className="w-4 h-4" />}
                      invalid={Boolean(fieldErrors.password)}
                      errorText={fieldErrors.password}
                      headerRight={
                        !recoveryMode && mode === 'login' ? (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => {
                              setForgotMode(true);
                              setErrorMessage(null);
                              setStatusMessage(null);
                              setFieldErrors({});
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-medium text-[#1B4332] dark:text-[#A68438] hover:underline cursor-pointer disabled:opacity-50"
                          >
                            <KeyRound className="w-3 h-3" />
                            <span>Mot de passe oublié ?</span>
                          </button>
                        ) : undefined
                      }
                    />
                  )}

                  {!forgotMode && (mode === 'register' || recoveryMode) && (
                    <>
                      <PasswordField
                        id="auth-password-confirm"
                        label={
                          recoveryMode
                            ? 'Confirmer le nouveau mot de passe'
                            : 'Confirmer votre mot de passe'
                        }
                        value={confirmPassword}
                        onChange={(val) => {
                          setConfirmPassword(val);
                          clearFieldError('confirmPassword');
                        }}
                        disabled={submitting}
                        required
                        minLength={MIN_PASSWORD_LENGTH}
                        autoComplete="new-password"
                        placeholder="Retapez le mot de passe"
                        leftIcon={<Lock className="w-4 h-4" />}
                        invalid={Boolean(fieldErrors.confirmPassword)}
                        errorText={fieldErrors.confirmPassword}
                      />
                      <PasswordStrengthMeter
                        password={password}
                        confirmPassword={confirmPassword}
                      />
                    </>
                  )}

                  {!forgotMode && !recoveryMode && mode === 'register' && (
                    <div className="space-y-2.5 text-xs text-[#5C4033] dark:text-[#C9C2B2] pt-1">
                      <label className="flex items-start gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={submitting}
                          checked={isAdult}
                          onChange={(e) => setIsAdult(e.target.checked)}
                          className="mt-0.5 accent-[#1B4332]"
                        />
                        <span>
                          Je certifie être majeur(e) (18+) pour toute demande ultérieure d’accès à
                          l’espace patient.
                        </span>
                      </label>
                      <div>
                        <label className="flex items-start gap-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            disabled={submitting}
                            required
                            checked={apdpvpAccepted}
                            onChange={(e) => {
                              setApdpvpAccepted(e.target.checked);
                              clearFieldError('apdpvp');
                            }}
                            className="mt-0.5 accent-[#1B4332]"
                          />
                          <span>
                            J’accepte le traitement confidentiel de mes données conformément à la
                            Loi n°025/2023 (APDPVP Gabon).
                          </span>
                        </label>
                        {fieldErrors.apdpvp && (
                          <p className="mt-1 pl-6 text-[11px] text-[#8B261D] dark:text-[#F2B8B5]">
                            {fieldErrors.apdpvp}
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="space-y-2.5 pt-1">
                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full py-3 px-4 text-xs sm:text-sm font-medium bg-[#1B4332] text-[#F8F6F0] rounded-lg hover:bg-[#143326] transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed inline-flex items-center justify-center gap-2 shadow-xs focus:outline-none focus:ring-2 focus:ring-[#1B4332]/30"
                    >
                      {submitting ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>
                            {recoveryMode
                              ? 'Mise à jour en cours…'
                              : forgotMode
                              ? 'Envoi en cours…'
                              : mode === 'login'
                              ? 'Connexion en cours…'
                              : 'Création du compte…'}
                          </span>
                        </>
                      ) : recoveryMode ? (
                        <>
                          <Lock className="w-4 h-4" />
                          <span>Enregistrer le nouveau mot de passe</span>
                        </>
                      ) : forgotMode ? (
                        <>
                          <KeyRound className="w-4 h-4" />
                          <span>Envoyer le lien de réinitialisation</span>
                        </>
                      ) : mode === 'login' ? (
                        <>
                          <LogIn className="w-4 h-4" />
                          <span>Se connecter</span>
                        </>
                      ) : (
                        <>
                          <UserPlus className="w-4 h-4" />
                          <span>Créer un compte</span>
                        </>
                      )}
                    </button>

                    {!forgotMode && !recoveryMode && mode === 'login' && (
                      <Link
                        to="/inscription"
                        className="w-full py-2.5 px-4 text-xs sm:text-sm font-medium border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0]/60 dark:bg-[#111411] text-[#111411] dark:text-[#F8F6F0] rounded-lg hover:bg-[#EFECE4] dark:hover:bg-[#1E261E] transition-colors inline-flex items-center justify-center gap-2"
                      >
                        <UserPlus className="w-4 h-4 text-[#1B4332] dark:text-[#A68438]" />
                        <span>Créer un compte</span>
                      </Link>
                    )}

                    {!forgotMode && !recoveryMode && mode === 'register' && (
                      <Link
                        to="/connexion"
                        className="w-full py-2.5 px-4 text-xs sm:text-sm font-medium border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0]/60 dark:bg-[#111411] text-[#111411] dark:text-[#F8F6F0] rounded-lg hover:bg-[#EFECE4] dark:hover:bg-[#1E261E] transition-colors inline-flex items-center justify-center gap-2"
                      >
                        <LogIn className="w-4 h-4 text-[#1B4332] dark:text-[#A68438]" />
                        <span>Déjà inscrit ? Se connecter</span>
                      </Link>
                    )}

                    {(forgotMode || recoveryMode) && (
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => {
                          setForgotMode(false);
                          setRecoveryMode(false);
                          setRecoveryLinkInvalid(false);
                          setConfirmPassword('');
                          setErrorMessage(null);
                          setStatusMessage(null);
                          setFieldErrors({});
                          clearRecoveryUrl();
                        }}
                        className="w-full py-2 text-xs font-medium text-[#5C4033] dark:text-[#C9C2B2] hover:text-[#111411] dark:hover:text-[#F8F6F0] inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Revenir à la connexion</span>
                      </button>
                    )}
                  </div>
                </motion.form>
              ) : null}
            </AnimatePresence>

            {errorMessage && !(recoveryMode && recoveryLinkInvalid && !forgotMode) && (
              <motion.div
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                role="alert"
                className="p-3.5 bg-[#EFECE4] dark:bg-[#111411] border border-[#8B261D]/40 rounded-lg text-xs text-[#8B261D] dark:text-[#F2B8B5] flex items-start gap-2.5 leading-relaxed"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMessage}</span>
              </motion.div>
            )}

            {statusMessage && (
              <motion.div
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                role="status"
                className="p-3.5 bg-[#EFECE4] dark:bg-[#111411] border border-[#1B4332]/40 rounded-lg text-xs text-[#1B4332] dark:text-[#7FB79A] flex items-start gap-2.5 leading-relaxed"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{statusMessage}</span>
              </motion.div>
            )}

            <div className="pt-4 border-t border-[#EFECE4] dark:border-[#2C3F33] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#78655A] dark:text-[#A8A093]">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-[#1B4332] dark:text-[#A68438]" />
                <span>Authentification sécurisée et chiffrée</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Lock className="w-3 h-3 text-[#A68438]" />
                <span>Données protégées</span>
              </span>
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  );
};
