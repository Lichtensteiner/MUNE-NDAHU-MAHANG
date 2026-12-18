export type AppEnvironment = 'development' | 'staging' | 'production';

export interface PublicEnvConfig {
  appEnv: AppEnvironment;
  supabaseUrl: string;
  supabaseAnonKey: string;
  videoProvider: 'daily' | 'jitsi';
  isSupabaseConfigured: boolean;
  configDiagnostic: string | null;
}

const metaEnv = (import.meta as { env?: Record<string, unknown> }).env;
const rawUrl = (metaEnv?.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
const rawAnonKey = (metaEnv?.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? '';
const rawEnv = (metaEnv?.VITE_APP_ENV as string | undefined)?.trim() ?? 'development';

export function normalizeSupabaseUrl(url: string): string {
  if (!url || url.includes('votre-projet')) return '';
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

export function isValidPublicSupabaseKey(key: string): boolean {
  if (!key || key.length < 20) return false;
  if (key.includes('votre-cle-publique')) return false;
  if (key.startsWith('postgresql://') || key.startsWith('postgres://')) return false;
  if (key.startsWith('sb_secret_')) return false;
  return key.startsWith('sb_publishable_') || key.startsWith('eyJ');
}

const normalizedUrl = normalizeSupabaseUrl(rawUrl);
const validKey = isValidPublicSupabaseKey(rawAnonKey);

let configDiagnostic: string | null = null;
if (!normalizedUrl) {
  configDiagnostic =
    'VITE_SUPABASE_URL doit être l’URL racine du projet (ex. https://ocasrgnvtimqytiqegkc.supabase.co, sans /rest/v1/).';
} else if (!validKey) {
  if (rawAnonKey.startsWith('postgresql://') || rawAnonKey.startsWith('postgres://')) {
    configDiagnostic =
      'VITE_SUPABASE_ANON_KEY contient une URL PostgreSQL au lieu de la clé publique Supabase (sb_publishable_... ou anon JWT).';
  } else if (rawAnonKey.startsWith('sb_secret_')) {
    configDiagnostic =
      'Une clé secrète Supabase ne doit jamais être placée dans VITE_SUPABASE_ANON_KEY.';
  } else {
    configDiagnostic =
      'VITE_SUPABASE_ANON_KEY est absente ou invalide (clé publique sb_publishable_... ou anon JWT requise).';
  }
}

export const ENV_CONFIG: PublicEnvConfig = {
  appEnv:
    rawEnv === 'production' || rawEnv === 'staging' ? rawEnv : 'development',
  supabaseUrl: normalizedUrl,
  supabaseAnonKey: validKey ? rawAnonKey : '',
  videoProvider:
    metaEnv?.VITE_VIDEO_PROVIDER === 'jitsi' ? 'jitsi' : 'daily',
  isSupabaseConfigured: Boolean(normalizedUrl && validKey),
  configDiagnostic,
};
