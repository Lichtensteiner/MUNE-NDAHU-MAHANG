import type { User } from '@supabase/supabase-js';
import { ENV_CONFIG } from '../config/env';
import { logSafeActivity } from '../services/memberService';
import { supabase } from '../services/supabaseClient';
import {
  getFirstZodErrorMessage,
  loginFormSchema,
  registerFormSchema,
  safeEmailSchema,
  strongPasswordSchema,
} from '../utils/validation';

export function sanitizeRedirectPath(rawPath?: string | null): string {
  if (!rawPath) return '/espace-client';
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) {
    return '/espace-client';
  }
  if (trimmed.includes('\\') || /[\r\n]/.test(trimmed)) {
    return '/espace-client';
  }
  const pathOnly = trimmed.split(/[?#]/, 1)[0];
  if (
    pathOnly === '/connexion' ||
    pathOnly === '/inscription' ||
    pathOnly === '/reinitialiser-mot-de-passe'
  ) {
    return '/espace-client';
  }
  return trimmed;
}

export function translateAuthError(error: unknown): string {
  const rawMessage =
    error instanceof Error
      ? error.message
      : typeof error === 'object' && error !== null && 'message' in error
      ? String((error as { message: unknown }).message)
      : String(error ?? '');

  const rawCode =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code ?? '')
      : '';

  const normalized = `${rawCode} ${rawMessage}`.toLowerCase().trim();

  if (normalized.includes('invalid api key')) {
    return (
      ENV_CONFIG.configDiagnostic ??
      'Clé API Supabase publique invalide. Vérifiez que VITE_SUPABASE_URL pointe vers la racine du projet et que VITE_SUPABASE_ANON_KEY contient la clé publique (sb_publishable_... ou anon JWT).'
    );
  }

  if (normalized.includes('database error granting user')) {
    return 'Erreur de synchronisation du profil membre côté Supabase lors de la connexion. Exécutez la migration corrective supabase/migrations/202612170002_fix_signin_trigger_and_backfill.sql dans votre SQL Editor Supabase puis réessayez.';
  }

  if (normalized.includes('missing oauth secret')) {
    return 'Le fournisseur Google est activé dans Supabase, mais le Client ID ou le Client Secret Google Cloud n’est pas encore enregistré dans Supabase → Authentication → Providers → Google.';
  }

  if (
    normalized.includes('provider is not enabled') ||
    normalized.includes('unsupported provider')
  ) {
    return 'La connexion Google n’est pas encore activée dans votre projet Supabase. Consultez le guide supabase/GOOGLE_OAUTH_SETUP.md pour activer le fournisseur Google (Client ID / Client Secret).';
  }

  if (
    normalized.includes('invalid login credentials') ||
    normalized.includes('invalid_credentials')
  ) {
    // Message sobre pour éviter de révéler l'existence d'un compte
    return 'Adresse e-mail ou mot de passe incorrect.';
  }

  if (
    normalized.includes('user not found') ||
    normalized.includes('user_not_found')
  ) {
    return 'Votre compte n’existe pas. Veuillez créer un compte.';
  }

  if (
    normalized.includes('email not confirmed') ||
    normalized.includes('email_not_confirmed')
  ) {
    return 'Ce compte ancien n’est pas encore activé dans le système d’authentification. Demandez sa régularisation à l’administration ou utilisez « Mot de passe oublié ? » pour réactiver votre accès sans perdre vos données.';
  }

  if (normalized.includes('user already registered')) {
    return 'Impossible de créer ce compte avec cette adresse. Si vous êtes déjà inscrit(e), utilisez Connexion ou la réinitialisation de mot de passe.';
  }

  if (normalized.includes('access_denied') || normalized.includes('user cancelled')) {
    return 'L’authentification Google a été annulée avant son terme.';
  }

  if (normalized.includes('rate limit') || normalized.includes('too many requests')) {
    return 'Trop de tentatives rapprochées. Veuillez patienter quelques minutes avant de réessayer.';
  }

  if (normalized.includes('same password') || normalized.includes('different from the old')) {
    return 'Le nouveau mot de passe doit être différent de l’ancien.';
  }

  if (
    normalized.includes('otp_expired') ||
    normalized.includes('token has expired') ||
    normalized.includes('link is invalid or has expired') ||
    normalized.includes('invalid recovery')
  ) {
    return 'Ce lien de réinitialisation est invalide ou a expiré. Veuillez demander un nouveau lien par e-mail.';
  }

  if (normalized.includes('weak_password') || normalized.includes('weak password')) {
    return 'Ce mot de passe est jugé trop faible par le serveur d’authentification. Ajoutez de la longueur et des caractères variés.';
  }

  if (normalized.includes('auth session missing')) {
    return 'Votre session de récupération n’est plus active ou le lien a expiré. Demandez un nouveau lien de réinitialisation.';
  }

  if (normalized.includes('network') || normalized.includes('fetch')) {
    return 'Connexion réseau interrompue vers le serveur d’authentification. Vérifiez votre accès internet.';
  }

  return 'Une erreur est survenue. Veuillez réessayer.';
}

export function extractOAuthErrorFromUrl(search: string, hash: string): string | null {
  const searchParams = new URLSearchParams(search);
  const hashParams = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);

  const errorDesc =
    searchParams.get('error_code') ??
    hashParams.get('error_code') ??
    searchParams.get('error_description') ??
    hashParams.get('error_description') ??
    searchParams.get('error') ??
    hashParams.get('error');

  if (!errorDesc) return null;
  return translateAuthError(decodeURIComponent(errorDesc.replace(/\+/g, ' ')));
}

export interface LinkedAuthMethods {
  hasGoogleIdentity: boolean;
  hasEmailIdentity: boolean;
  providers: string[];
}

/**
 * Inspecte de façon non sensible les méthodes d'authentification liées au compte Supabase Auth.
 * Utilise exclusivement les métadonnées publiques de l'objet User (aucun secret / mot de passe).
 */
export function inspectLinkedAuthMethods(user: Pick<User, 'identities' | 'app_metadata'> | null | undefined): LinkedAuthMethods {
  if (!user) {
    return { hasGoogleIdentity: false, hasEmailIdentity: false, providers: [] };
  }
  const set = new Set<string>();
  const metaProviders = Array.isArray(user.app_metadata?.providers)
    ? (user.app_metadata.providers as unknown[])
    : [];
  for (const p of metaProviders) {
    if (typeof p === 'string' && p.trim()) set.add(p.toLowerCase());
  }
  if (typeof user.app_metadata?.provider === 'string' && user.app_metadata.provider.trim()) {
    set.add(user.app_metadata.provider.toLowerCase());
  }
  if (Array.isArray(user.identities)) {
    for (const id of user.identities) {
      if (id?.provider) set.add(id.provider.toLowerCase());
    }
  }
  return {
    hasGoogleIdentity: set.has('google'),
    hasEmailIdentity: set.has('email'),
    providers: Array.from(set),
  };
}

export async function signInWithGoogle(
  redirectPath?: string | null,
  options?: { skipBrowserRedirect?: boolean }
): Promise<string | null> {
  if (!supabase) {
    throw new Error(
      ENV_CONFIG.configDiagnostic ??
        'Le client Supabase n’est pas encore configuré dans l’environnement actif.'
    );
  }

  const safePath = sanitizeRedirectPath(redirectPath);
  const redirectTo = `${window.location.origin}${safePath}`;

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo,
      skipBrowserRedirect: options?.skipBrowserRedirect,
      queryParams: {
        prompt: 'select_account',
      },
    },
  });

  if (error) {
    throw new Error(translateAuthError(error));
  }

  return data?.url ?? null;
}

export async function signInWithEmail(email: string, password: string): Promise<void> {
  if (!supabase) {
    throw new Error(ENV_CONFIG.configDiagnostic ?? 'Client Supabase non initialisé.');
  }

  const parsed = loginFormSchema.safeParse({ email, password });
  if (!parsed.success) {
    throw new Error(getFirstZodErrorMessage(parsed.error));
  }

  const { error } = await supabase.auth.signInWithPassword({
    email: parsed.data.email,
    password: parsed.data.password,
  });

  if (error) {
    throw new Error(translateAuthError(error));
  }
}

export interface EmailSignUpParams {
  email: string;
  password: string;
  confirmPassword?: string;
  fullName: string;
  isAdultAttested: boolean;
  apdpvpAccepted: boolean;
}

export async function signUpWithEmail(params: EmailSignUpParams): Promise<{
  sessionCreated: boolean;
}> {
  if (!supabase) {
    throw new Error(ENV_CONFIG.configDiagnostic ?? 'Client Supabase non initialisé.');
  }

  const parsed = registerFormSchema.safeParse(params);
  if (!parsed.success) {
    throw new Error(getFirstZodErrorMessage(parsed.error));
  }

  if (params.confirmPassword !== undefined && params.password !== params.confirmPassword) {
    throw new Error('La confirmation du mot de passe ne correspond pas.');
  }

  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      data: {
        full_name: parsed.data.fullName,
        is_adult_attested: parsed.data.isAdultAttested,
        apdpvp_accepted: parsed.data.apdpvpAccepted,
      },
    },
  });

  if (error) {
    throw new Error(translateAuthError(error));
  }

  return {
    sessionCreated: Boolean(data.session),
  };
}

export async function requestPasswordReset(email: string): Promise<void> {
  if (!supabase) {
    throw new Error(ENV_CONFIG.configDiagnostic ?? 'Client Supabase non initialisé.');
  }

  const parsed = safeEmailSchema.safeParse(email);
  if (!parsed.success) {
    throw new Error(getFirstZodErrorMessage(parsed.error));
  }

  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data, {
    redirectTo: `${window.location.origin}/connexion?recovery=1`,
  });

  if (error) {
    throw new Error(translateAuthError(error));
  }
}

export async function updatePasswordAndRevokeSessions(
  newPassword: string,
  confirmPassword?: string
): Promise<void> {
  if (!supabase) {
    throw new Error(ENV_CONFIG.configDiagnostic ?? 'Client Supabase non initialisé.');
  }

  const parsed = strongPasswordSchema.safeParse(newPassword);
  if (!parsed.success) {
    throw new Error(getFirstZodErrorMessage(parsed.error));
  }

  if (confirmPassword !== undefined && newPassword !== confirmPassword) {
    throw new Error('Les deux mots de passe ne correspondent pas.');
  }

  const { data, error } = await supabase.auth.updateUser({
    password: parsed.data,
  });

  if (error) {
    throw new Error(translateAuthError(error));
  }

  if (data.user?.id) {
    await logSafeActivity(
      data.user.id,
      'password_reset',
      'Mot de passe réinitialisé via le lien de récupération Supabase Auth.'
    ).catch(() => {});
  }

  // Révocation globale des sessions actives après réinitialisation de mot de passe
  await supabase.auth.signOut({ scope: 'global' });
}

/**
 * Définit un mot de passe personnel pour un compte authentifié (ex. compte Google OAuth)
 * via Supabase Auth updateUser() : conserve l'identité Google, le même UUID, le profil et les rôles.
 * Aucun mot de passe n'est jamais stocké dans public.profiles, localStorage ou les journaux.
 */
export async function setPasswordForCurrentUser(params: {
  newPassword: string;
  confirmPassword: string;
  signOutOthers?: boolean;
}): Promise<void> {
  if (!supabase) {
    throw new Error(ENV_CONFIG.configDiagnostic ?? 'Client Supabase non initialisé.');
  }

  const parsed = strongPasswordSchema.safeParse(params.newPassword);
  if (!parsed.success) {
    throw new Error(getFirstZodErrorMessage(parsed.error));
  }
  if (params.newPassword !== params.confirmPassword) {
    throw new Error('Les deux mots de passe ne correspondent pas.');
  }

  const { data, error } = await supabase.auth.updateUser({
    password: parsed.data,
  });

  if (error) {
    throw new Error(translateAuthError(error));
  }

  if (data.user?.id) {
    await logSafeActivity(
      data.user.id,
      'password_configured',
      'Mot de passe personnel ajouté à la méthode de connexion du compte.'
    ).catch(() => {});
  }

  if (params.signOutOthers) {
    await supabase.auth.signOut({ scope: 'others' }).catch(() => {});
  }
}

/**
 * Modifie le mot de passe d'un compte disposant déjà d'une connexion e-mail/mot de passe.
 * Vérifie d'abord l'identité de l'utilisateur via signInWithPassword() avec son mot de passe actuel.
 */
export async function changePasswordWithVerification(params: {
  email: string;
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
  signOutOthers?: boolean;
}): Promise<void> {
  if (!supabase) {
    throw new Error(ENV_CONFIG.configDiagnostic ?? 'Client Supabase non initialisé.');
  }

  const emailParsed = safeEmailSchema.safeParse(params.email);
  if (!emailParsed.success) {
    throw new Error(getFirstZodErrorMessage(emailParsed.error));
  }
  if (!params.currentPassword) {
    throw new Error('Veuillez saisir votre mot de passe actuel pour confirmer votre identité.');
  }
  const newParsed = strongPasswordSchema.safeParse(params.newPassword);
  if (!newParsed.success) {
    throw new Error(getFirstZodErrorMessage(newParsed.error));
  }
  if (params.newPassword !== params.confirmPassword) {
    throw new Error('La confirmation du nouveau mot de passe ne correspond pas.');
  }
  if (params.newPassword === params.currentPassword) {
    throw new Error('Le nouveau mot de passe doit être différent de l’ancien.');
  }

  const { error: verifyError } = await supabase.auth.signInWithPassword({
    email: emailParsed.data,
    password: params.currentPassword,
  });
  if (verifyError) {
    throw new Error('Mot de passe actuel incorrect. Vérification d’identité refusée.');
  }

  const { data, error } = await supabase.auth.updateUser({
    password: newParsed.data,
  });
  if (error) {
    throw new Error(translateAuthError(error));
  }

  if (data.user?.id) {
    await logSafeActivity(
      data.user.id,
      'password_changed',
      'Mot de passe personnel modifié après vérification d’identité.'
    ).catch(() => {});
  }

  if (params.signOutOthers) {
    await supabase.auth.signOut({ scope: 'others' }).catch(() => {});
  }
}

export async function signOutUser(): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) {
    throw new Error(translateAuthError(error));
  }
}
