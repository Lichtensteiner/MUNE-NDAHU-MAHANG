import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { signOutUser } from '../services/authService';
import { triggerAdminLoginNotification } from '../services/loginNotificationService';
import { fetchMemberBundle } from '../services/memberService';
import { supabase } from '../services/supabaseClient';
import { normalizeLanguageCode, switchAppLanguage } from '../i18n/config';
import { useTheme } from './ThemeContext';
import type {
  AppRole,
  MemberBundle,
  MemberProfile,
  UserActivityLog,
  UserConsent,
  UserPreferences,
  UserRoleRecord,
} from '../types/domain';

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  profile: MemberProfile | null;
  roles: AppRole[];
  rolesLoaded: boolean;
  roleRecords: UserRoleRecord[];
  preferences: UserPreferences | null;
  activities: UserActivityLog[];
  consents: UserConsent[];
  loading: boolean;
  memberLoading: boolean;
  migrationPending: boolean;
  isSupabaseReady: boolean;
  refreshMemberData: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  session: null,
  profile: null,
  roles: ['visitor'],
  rolesLoaded: true,
  roleRecords: [],
  preferences: null,
  activities: [],
  consents: [],
  loading: false,
  memberLoading: false,
  migrationPending: false,
  isSupabaseReady: false,
  refreshMemberData: async () => {},
  signOut: async () => {},
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [bundle, setBundle] = useState<MemberBundle | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(supabase));
  const [memberLoading, setMemberLoading] = useState<boolean>(false);
  const [rolesLoaded, setRolesLoaded] = useState<boolean>(!supabase);
  const { setThemeMode } = useTheme();

  const loadBundleForUser = useCallback(
    async (activeUser: User | null) => {
      if (!activeUser) {
        setBundle(null);
        setMemberLoading(false);
        setRolesLoaded(true);
        return;
      }

      setMemberLoading(true);
      setRolesLoaded(false);
      try {
        const nextBundle = await fetchMemberBundle(activeUser);
        setBundle(nextBundle);
        if (nextBundle.preferences?.theme) {
          setThemeMode(nextBundle.preferences.theme);
        }
        if (nextBundle.preferences?.id && nextBundle.preferences?.language) {
          const savedLang = normalizeLanguageCode(nextBundle.preferences.language);
          void switchAppLanguage(savedLang);
        }
      } catch {
        // Conservation silencieuse de l'état de session même en cas d'erreur transitoire réseau
      } finally {
        setMemberLoading(false);
        setRolesLoaded(true);
      }
    },
    [setThemeMode]
  );

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      setRolesLoaded(true);
      return;
    }

    let mounted = true;

    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      const initialSession = data.session ?? null;
      setSession(initialSession);
      setLoading(false);
      void loadBundleForUser(initialSession?.user ?? null);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      setLoading(false);
      void loadBundleForUser(nextSession?.user ?? null);
      if (event === 'SIGNED_IN' && nextSession?.user) {
        const provider =
          typeof nextSession.user.app_metadata?.provider === 'string'
            ? nextSession.user.app_metadata.provider.toLowerCase()
            : 'email';
        void triggerAdminLoginNotification(
          nextSession,
          provider === 'google' ? 'oauth_login' : 'login'
        );
      }
    });

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [loadBundleForUser]);

  const refreshMemberData = useCallback(async () => {
    await loadBundleForUser(session?.user ?? null);
  }, [loadBundleForUser, session?.user]);

  const signOut = useCallback(async () => {
    await signOutUser();
    setSession(null);
    setBundle(null);
    setRolesLoaded(true);
  }, []);

  const user = session?.user ?? null;
  const roles: AppRole[] = user ? bundle?.roles ?? ['member'] : ['visitor'];

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        profile: bundle?.profile ?? null,
        roles,
        rolesLoaded,
        roleRecords: bundle?.roleRecords ?? [],
        preferences: bundle?.preferences ?? null,
        activities: bundle?.activities ?? [],
        consents: bundle?.consents ?? [],
        loading,
        memberLoading,
        migrationPending: bundle?.migrationPending ?? false,
        isSupabaseReady: Boolean(supabase),
        refreshMemberData,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
