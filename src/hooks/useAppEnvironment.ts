import { ENV_CONFIG } from '../config/env';
import { getSupabaseStatus } from '../services/supabaseClient';

export function useAppEnvironment() {
  const supabaseStatus = getSupabaseStatus();
  return {
    appEnv: ENV_CONFIG.appEnv,
    videoProvider: ENV_CONFIG.videoProvider,
    supabaseConfigured: supabaseStatus.configured,
    supabaseMessage: supabaseStatus.message,
  };
}
