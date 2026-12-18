import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { ENV_CONFIG } from '../config/env';

let clientInstance: SupabaseClient | null = null;

if (ENV_CONFIG.isSupabaseConfigured) {
  clientInstance = createClient(ENV_CONFIG.supabaseUrl, ENV_CONFIG.supabaseAnonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
}

export const supabase: SupabaseClient | null = clientInstance;

export function getSupabaseStatus(): {
  configured: boolean;
  environment: string;
  message: string;
} {
  if (!ENV_CONFIG.isSupabaseConfigured) {
    return {
      configured: false,
      environment: ENV_CONFIG.appEnv,
      message:
        'Variables VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY en attente de configuration pour l’environnement actif.',
    };
  }

  return {
    configured: true,
    environment: ENV_CONFIG.appEnv,
    message: 'Client Supabase initialisé côté frontend (Auth + RLS actifs en Phase 4).',
  };
}
