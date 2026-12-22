import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { signOutUser } from '../services/authService';
import { triggerAdminLoginNotification } from '../services/loginNotificationService';
import { fetchMemberBundle } from '../services/memberService';
import { supabase } from '../services/supabaseClient';
import { normalizeLanguageCode, switchAppLanguage } from '../i18n/config';
import { useTheme } from './ThemeContext';
import {
  getAccessibleSpaces,
  hasPermission as checkRolePermission,
  inferActiveRoleFromPath,
  normalizeRoleList,
  type PermissionKey,
  type SpaceDescriptor,
} from '../config/permissions';
import type {
  AppRole,
  MemberBundle,
  MemberProfile,
  OfficialRole,
  UserActivityLog,
  UserConsent,
  UserPreferences,
  UserRoleRecord,
} from '../types/domain';

const ACTIVE_ROLE_STORAGE_KEY = 'citrab_active_role_v1';

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  profile: MemberProfile | null;
  roles: AppRole[];
  officialRoles: OfficialRole[];
  activeRole: OfficialRole;
  setActiveRole: (role: OfficialRole) => void;
  accessibleSpaces: SpaceDescriptor[];
  hasPermission: (permission: PermissionKey) => boolean;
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
  officialRoles: [],
  activeRole: 'member',
  setActiveRole: () => {},
  accessibleSpaces: [],
  hasPermission: () => false,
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
  const [activeRoleState, setActiveRoleState] = useState<OfficialRole>(() => {
    try {
      const saved = sessionStorage.getItem(ACTIVE_ROLE_STORAGE_KEY);
      if (
        saved === 'member' ||
        saved === 'patient' ||
        saved === 'editor' ||
        saved === 'spiritual_responsible' ||
        saved === 'administrator'
      ) {
        return saved;
      }
    } catch {
      // sessionStorage indisponible
    }
    return 'member';
  });
  const [loading, setLoading] = useState<boolean>(Boolean(supabase));
  const [memberLoading, setMemberLoading] = useState<boolean>(false);
  const [rolesLoaded, setRolesLoaded] = useState<boolean>(!supabase);
  const { setThemeMode } = useTheme();
  const loadedUserIdRef = useRef<string | null>(null);
  const bundleRequestIdRef = useRef<number>(0);

  const loadBundleForUser = useCallback(
    async (activeUser: User | null, options?: { background?: boolean }) => {
      const requestId = ++bundleRequestIdRef.current;

      if (!activeUser) {
        loadedUserIdRef.current = null;
        setBundle(null);
        setMemberLoading(false);
        setRolesLoaded(true);
        return;
      }

      const isSameUserAlreadyLoaded = loadedUserIdRef.current === activeUser.id;
      const runSilently = Boolean(options?.background && isSameUserAlreadyLoaded);

      // Ne jamais réinitialiser rolesLoaded lors d'un rafraîchissement d'arrière-plan
      // (ex: retour depuis la galerie photo Android déclenchant visibilitychange / TOKEN_REFRESHED),
      // afin d'éviter le démontage de ProtectedRoute et la perte des formulaires ouverts.
      if (!runSilently) {
        setMemberLoading(true);
        if (!isSameUserAlreadyLoaded) {
          setRolesLoaded(false);
        }
      }

      try {
        const nextBundle = await fetchMemberBundle(activeUser);
        if (requestId !== bundleRequestIdRef.current) return;
        loadedUserIdRef.current = activeUser.id;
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
        if (requestId === bundleRequestIdRef.current) {
          if (!runSilently) {
            setMemberLoading(false);
          }
          setRolesLoaded(true);
        }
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

      const nextUser = nextSession?.user ?? null;
      const isSameLoadedUser = Boolean(nextUser && loadedUserIdRef.current === nextUser.id);

      // TOKEN_REFRESHED ou SIGNED_IN émis au retour en premier plan pour le même utilisateur :
      // actualisation silencieuse sans démonter la page active.
      if (event === 'SIGNED_OUT' || !nextUser) {
        void loadBundleForUser(null);
      } else if (event === 'TOKEN_REFRESHED' && isSameLoadedUser) {
        // Le jeton d'accès a été renouvelé silencieusement : aucun rechargement bloquant requis.
      } else {
        void loadBundleForUser(nextUser, { background: isSameLoadedUser });
      }

      if (event === 'SIGNED_IN' && nextSession?.user && !isSameLoadedUser) {
        void triggerAdminLoginNotification(nextSession);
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
    setActiveRoleState('member');
    try {
      sessionStorage.removeItem(ACTIVE_ROLE_STORAGE_KEY);
    } catch {
      // ignore
    }
    setRolesLoaded(true);
  }, []);

  const user = session?.user ?? null;
  const officialRoles: OfficialRole[] = user
    ? normalizeRoleList(bundle?.roles ?? ['member'])
    : [];
  const roles: AppRole[] = user
    ? officialRoles.length > 0
      ? officialRoles
      : ['member']
    : ['visitor'];
  const accessibleSpaces = user ? getAccessibleSpaces(roles) : [];

  const activeRole: OfficialRole =
    officialRoles.includes(activeRoleState)
      ? activeRoleState
      : inferActiveRoleFromPath(
          typeof window !== 'undefined' ? window.location.pathname : '/',
          roles
        );

  const setActiveRole = useCallback((role: OfficialRole) => {
    setActiveRoleState(role);
    try {
      sessionStorage.setItem(ACTIVE_ROLE_STORAGE_KEY, role);
    } catch {
      // ignore
    }
  }, []);

  const hasPermission = useCallback(
    (permission: PermissionKey) => (user ? checkRolePermission(roles, permission) : false),
    [roles, user]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        profile: bundle?.profile ?? null,
        roles,
        officialRoles,
        activeRole,
        setActiveRole,
        accessibleSpaces,
        hasPermission,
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
