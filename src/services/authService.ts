import { ENV_CONFIG } from '../config/env';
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
  if (trimmed === '/connexion' || trimmed === '/inscription') {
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

  const normalized = rawMessage.toLowerCase();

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
    normalized.includes('email not confirmed')
  ) {
    // Message sobre pour limiter l'énumération des comptes existants
    return 'Identifiants invalides ou adresse e-mail en attente de confirmation.';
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

  if (normalized.includes('same password')) {
    return 'Le nouveau mot de passe doit être différent de l’ancien.';
  }

  if (normalized.includes('network') || normalized.includes('fetch')) {
    return 'Connexion réseau interrompue vers le serveur d’authentification. Vérifiez votre accès internet.';
  }

  return 'Une erreur d’authentification est survenue. Veuillez réessayer ultérieurement.';
}

export function extractOAuthErrorFromUrl(search: string, hash: string): string | null {
  const searchParams = new URLSearchParams(search);
  const hashParams = new URLSearchParams(hash.startsWith('#') ? hash.slice(1) : hash);

  const errorDesc =
    searchParams.get('error_description') ??
    hashParams.get('error_description') ??
    searchParams.get('error') ??
    hashParams.get('error');

  if (!errorDesc) return null;
  return translateAuthError(decodeURIComponent(errorDesc.replace(/\+/g, ' ')));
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
  fullName: string;
  isAdultAttested: boolean;
  apdpvpAccepted: boolean;
}

export async function signUpWithEmail(params: EmailSignUpParams): Promise<{
  needsEmailConfirmation: boolean;
}> {
  if (!supabase) {
    throw new Error(ENV_CONFIG.configDiagnostic ?? 'Client Supabase non initialisé.');
  }

  const parsed = registerFormSchema.safeParse(params);
  if (!parsed.success) {
    throw new Error(getFirstZodErrorMessage(parsed.error));
  }

  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      emailRedirectTo: `${window.location.origin}/espace-client`,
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
    needsEmailConfirmation: !data.session,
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

export async function updatePasswordAndRevokeSessions(newPassword: string): Promise<void> {
  if (!supabase) {
    throw new Error(ENV_CONFIG.configDiagnostic ?? 'Client Supabase non initialisé.');
  }

  const parsed = strongPasswordSchema.safeParse(newPassword);
  if (!parsed.success) {
    throw new Error(getFirstZodErrorMessage(parsed.error));
  }

  const { error } = await supabase.auth.updateUser({
    password: parsed.data,
  });

  if (error) {
    throw new Error(translateAuthError(error));
  }

  // Révocation globale des autres sessions actives après changement de mot de passe
  await supabase.auth.signOut({ scope: 'global' });
}

export async function signOutUser(): Promise<void> {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) {
    throw new Error(translateAuthError(error));
  }
}
