import React from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { Home, Lock, LogOut, ShieldAlert, WifiOff } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  hasAnyRole,
  hasPermission,
  type PermissionKey,
} from '../config/permissions';
import type { AccountStatus, AppRole } from '../types/domain';

interface ProtectedRouteProps {
  children: React.ReactNode;
  requiredRoles?: AppRole[];
  requiredPermission?: PermissionKey;
}

export function evaluateRouteAccess(params: {
  isAuthenticated: boolean;
  accountStatus?: AccountStatus | null;
  userRoles: AppRole[];
  requiredRoles?: AppRole[];
  requiredPermission?: PermissionKey;
}): { allowed: boolean; reason: 'unauthenticated' | 'account_inactive' | 'insufficient_role' | 'ok' } {
  if (!params.isAuthenticated) {
    return { allowed: false, reason: 'unauthenticated' };
  }
  if (params.accountStatus && params.accountStatus !== 'active') {
    return { allowed: false, reason: 'account_inactive' };
  }
  if (params.requiredPermission && !hasPermission(params.userRoles, params.requiredPermission)) {
    return { allowed: false, reason: 'insufficient_role' };
  }
  if (params.requiredRoles && params.requiredRoles.length > 0) {
    if (!hasAnyRole(params.userRoles, params.requiredRoles)) {
      return { allowed: false, reason: 'insufficient_role' };
    }
  }
  return { allowed: true, reason: 'ok' };
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({
  children,
  requiredRoles,
  requiredPermission,
}) => {
  const { user, profile, roles, rolesLoaded, loading, signOut } = useAuth();
  const isOnline = useOnlineStatus();
  const location = useLocation();

  if (!isOnline) {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-8 py-16">
        <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#A68438]/60 rounded-xl p-6 sm:p-8 space-y-5">
          <div className="inline-flex items-center gap-2 text-xs font-medium text-[#A68438]">
            <WifiOff className="w-4 h-4" />
            <span>Connexion Internet requise</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
            Espace privé indisponible hors connexion
          </h1>
          <p className="text-sm text-[#5C4033] dark:text-[#C9C2B2] leading-relaxed">
            Par mesure de sécurité et de confidentialité, les espaces membres, patients,
            responsables et administrateurs de{' '}
            <strong className="text-[#111411] dark:text-[#F8F6F0]">MUNE NDAHU MAHANG</strong>{' '}
            ne sont jamais mis en cache ni accessibles sans connexion active.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <Link
              to="/"
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md hover:bg-[#143326] transition-colors"
            >
              <Home className="w-3.5 h-3.5" />
              Revenir à l’accueil
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (loading || (user && !rolesLoaded)) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-2 text-sm text-[#5C4033] dark:text-[#C9C2B2]">
        <Lock className="w-5 h-5 text-[#1B4332] dark:text-[#A68438] animate-pulse" />
        <span>MUNE NDAHU MAHANG · Vérification des autorisations sécurisées en cours…</span>
      </div>
    );
  }

  const evaluation = evaluateRouteAccess({
    isAuthenticated: Boolean(user),
    accountStatus: profile?.account_status,
    userRoles: roles,
    requiredRoles,
    requiredPermission,
  });

  if (evaluation.reason === 'unauthenticated') {
    const hasOAuthError =
      location.search.includes('error') || location.hash.includes('error');
    const loginTarget = hasOAuthError
      ? `/connexion${location.search}${location.hash}`
      : '/connexion';
    return (
      <Navigate
        to={loginTarget}
        state={{ from: `${location.pathname}${location.search}` }}
        replace
      />
    );
  }

  if (evaluation.reason === 'account_inactive') {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-8 py-16">
        <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 sm:p-8 space-y-5">
          <div className="inline-flex items-center gap-2 text-xs font-medium text-[#8B261D] dark:text-[#F2B8B5]">
            <ShieldAlert className="w-4 h-4" />
            <span>Compte restreint ({profile?.account_status})</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
            Accès temporairement suspendu ou archivé
          </h1>
          <p className="text-sm text-[#5C4033] dark:text-[#C9C2B2] leading-relaxed">
            Votre compte est actuellement marqué comme{' '}
            <strong className="text-[#111411] dark:text-[#F8F6F0]">
              {profile?.account_status}
            </strong>
            . Veuillez contacter l’accueil de MUNE NDAHU MAHANG (C.I.T.R.A.B.) pour toute
            vérification administrative.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md hover:bg-[#143326] transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Se déconnecter
            </button>
            <Link
              to="/contact"
              className="px-4 py-2.5 text-xs font-medium border border-[#DFDAD0] dark:border-[#2C3F33] text-[#111411] dark:text-[#F8F6F0] rounded-md hover:bg-[#EFECE4] dark:hover:bg-[#1E261E] transition-colors"
            >
              Contacter l’accueil
            </Link>
          </div>
        </div>
      </div>
    );
  }

  if (evaluation.reason === 'insufficient_role') {
    return (
      <div className="max-w-2xl mx-auto px-4 sm:px-8 py-16">
        <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-6 sm:p-8 space-y-5">
          <div className="inline-flex items-center gap-2 text-xs font-medium text-[#8B261D] dark:text-[#F2B8B5]">
            <ShieldAlert className="w-4 h-4" />
            <span>Autorisation spécifique requise</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
            Accès réservé aux profils habilités
          </h1>
          <p className="text-sm text-[#5C4033] dark:text-[#C9C2B2] leading-relaxed">
            Conformément à la politique de cloisonnement de{' '}
            <strong className="text-[#111411] dark:text-[#F8F6F0]">MUNE NDAHU MAHANG</strong>{' '}
            (C.I.T.R.A.B.), les espaces{' '}
            <strong className="text-[#111411] dark:text-[#F8F6F0]">Patient</strong>,{' '}
            <strong className="text-[#111411] dark:text-[#F8F6F0]">Responsable spirituel</strong>,{' '}
            <strong className="text-[#111411] dark:text-[#F8F6F0]">Éditeur</strong> et{' '}
            <strong className="text-[#111411] dark:text-[#F8F6F0]">Administration</strong> sont
            strictement séparés et nécessitent une habilitation dédiée.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <Link
              to="/espace-membre"
              className="px-4 py-2.5 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md hover:bg-[#143326] transition-colors"
            >
              Revenir à Mon espace membre
            </Link>
            <Link
              to="/comment-consulter"
              className="px-4 py-2.5 text-xs font-medium border border-[#DFDAD0] dark:border-[#2C3F33] text-[#111411] dark:text-[#F8F6F0] rounded-md hover:bg-[#EFECE4] dark:hover:bg-[#1E261E] transition-colors"
            >
              Procédure d’accès patient (18+)
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};
