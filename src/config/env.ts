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

function stripWrappingQuotes(value: string): string {
  return value.trim().replace(/^(['"])(.*)\1$/, '$2').trim();
}

const rawUrl = stripWrappingQuotes((metaEnv?.VITE_SUPABASE_URL as string | undefined) ?? '');
const rawAnonKey = stripWrappingQuotes((metaEnv?.VITE_SUPABASE_ANON_KEY as string | undefined) ?? '');
const rawEnv = stripWrappingQuotes((metaEnv?.VITE_APP_ENV as string | undefined) ?? 'development');

export function normalizeSupabaseUrl(url: string): string {
  const cleaned = stripWrappingQuotes(url);
  if (!cleaned || cleaned.includes('votre-projet')) return '';
  const candidate =
    !/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(cleaned) && /^[a-z0-9-]+\.supabase\.co(\/.*)?$/i.test(cleaned)
      ? `https://${cleaned}`
      : cleaned;
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'https:') return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

export function isValidPublicSupabaseKey(key: string): boolean {
  const cleaned = stripWrappingQuotes(key);
  if (!cleaned || cleaned.length < 20) return false;
  if (cleaned.includes('votre-cle-publique')) return false;
  if (cleaned.startsWith('postgresql://') || cleaned.startsWith('postgres://')) return false;
  if (cleaned.startsWith('sb_secret_')) return false;
  return cleaned.startsWith('sb_publishable_') || cleaned.startsWith('eyJ');
}

const normalizedUrl = normalizeSupabaseUrl(rawUrl);
const validKey = isValidPublicSupabaseKey(rawAnonKey);

let configDiagnostic: string | null = null;
if (!normalizedUrl) {
  configDiagnostic = !rawUrl
    ? 'VITE_SUPABASE_URL est absente dans ce build. Sur Netlify, ajoutez-la (portée Builds + contexte Production/Deploy Previews) puis relancez un déploiement avec « Clear cache and deploy site ».'
    : 'VITE_SUPABASE_URL est invalide. Elle doit être l’URL racine HTTPS du projet (ex. https://ocasrgnvtimqytiqegkc.supabase.co, sans guillemets ni /rest/v1/).';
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
