import React from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  FileEdit,
  Lock,
  LogOut,
  ShieldCheck,
  Sparkles,
  User,
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import {
  getRoleLabel,
  ROLE_METADATA,
  type SpaceId,
} from '../config/permissions';
import type { OfficialRole } from '../types/domain';

const SPACE_ICONS: Record<SpaceId, React.ReactNode> = {
  member: <User className="w-5 h-5" />,
  patient: <Lock className="w-5 h-5" />,
  editor: <FileEdit className="w-5 h-5" />,
  spiritual_responsible: <Sparkles className="w-5 h-5" />,
  administrator: <ShieldCheck className="w-5 h-5" />,
};

export const SpaceSelectorPage: React.FC = () => {
  const {
    user,
    profile,
    officialRoles,
    accessibleSpaces,
    setActiveRole,
    rolesLoaded,
    loading,
    signOut,
  } = useAuth();
  const navigate = useNavigate();

  if (loading || (user && !rolesLoaded)) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center text-xs text-[#5C4033] dark:text-[#C9C2B2]">
        Chargement de vos habilitations sécurisées…
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/connexion" replace />;
  }

  // Si un seul espace est autorisé, redirection directe sans écran superflu
  if (accessibleSpaces.length === 1) {
    const only = accessibleSpaces[0];
    return <Navigate to={only.route} replace />;
  }

  const handleEnterSpace = (role: OfficialRole, route: string) => {
    setActiveRole(role);
    navigate(route);
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-8 py-10 sm:py-16 space-y-8">
      <section className="bg-[#111411] text-[#F8F6F0] border border-[#253B2F] rounded-2xl p-6 sm:p-10 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-2">
            <p className="text-[11px] uppercase tracking-[0.2em] text-[#A68438] flex items-center gap-2">
              <ShieldCheck className="w-3.5 h-3.5" />
              MUNE NDAHU MAHANG · C.I.T.R.A.B.
            </p>
            <h1 className="text-3xl sm:text-4xl font-serif font-semibold">
              Sélectionnez votre espace de travail
            </h1>
            <p className="text-xs sm:text-sm text-[#F8F6F0]/75 max-w-2xl">
              Bienvenue <strong className="text-[#F8F6F0]">{profile?.full_name || profile?.email}</strong>.
              Votre compte unique cumule {officialRoles.length} rôle{officialRoles.length > 1 ? 's' : ''} officiel{officialRoles.length > 1 ? 's' : ''}.
              Vous pourrez changer d’espace à tout moment sans vous déconnecter.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-[#F8F6F0]/25 rounded-lg hover:bg-[#FFFFFF]/10 shrink-0 self-start sm:self-center cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Déconnexion
          </button>
        </div>

        <div className="flex flex-wrap gap-2 pt-2">
          {officialRoles.map((role) => (
            <span
              key={role}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium ${ROLE_METADATA[role].accentBadgeClass}`}
            >
              {getRoleLabel(role)}
            </span>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
        {accessibleSpaces.map((space) => {
          const isDirection =
            space.id === 'administrator' || space.id === 'spiritual_responsible';
          return (
            <button
              key={space.id}
              type="button"
              onClick={() => handleEnterSpace(space.role, space.route)}
              className={`group text-left rounded-2xl p-6 border transition-all duration-200 flex flex-col justify-between gap-5 cursor-pointer ${
                isDirection
                  ? 'bg-[#FFFFFF] dark:bg-[#161B16] border-[#A68438]/55 hover:border-[#A68438] hover:shadow-lg'
                  : 'bg-[#FFFFFF] dark:bg-[#161B16] border-[#DFDAD0] dark:border-[#2C3F33] hover:border-[#1B4332] dark:hover:border-[#A68438] hover:shadow-md'
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div
                    className={`w-11 h-11 rounded-xl flex items-center justify-center ${
                      isDirection
                        ? 'bg-[#111411] text-[#E7CA7C] border border-[#A68438]/40'
                        : 'bg-[#1B4332]/12 dark:bg-[#1B4332]/35 text-[#1B4332] dark:text-[#C9E4D3]'
                    }`}
                  >
                    {SPACE_ICONS[space.id]}
                  </div>
                  <span className="text-[10px] font-semibold uppercase tracking-widest px-2.5 py-1 rounded bg-[#F8F6F0] dark:bg-[#111411] text-[#A68438] border border-[#DFDAD0] dark:border-[#253B2F]">
                    {space.badge}
                  </span>
                </div>
                <div className="space-y-1">
                  <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                    {space.title}
                  </h2>
                  <p className="text-xs text-[#5C4033] dark:text-[#C9C2B2] leading-relaxed">
                    {space.subtitle}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs font-medium text-[#1B4332] dark:text-[#A68438] pt-3 border-t border-[#EFECE4] dark:border-[#253B2F]">
                <span className="font-mono text-[11px] opacity-75">{space.route}</span>
                <span className="inline-flex items-center gap-1 group-hover:translate-x-0.5 transition-transform">
                  Ouvrir
                  <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </div>
            </button>
          );
        })}
      </div>

      <p className="text-center text-[11px] text-[#78655A] dark:text-[#C9C2B2]">
        Les autorisations sont systématiquement vérifiées côté serveur (Supabase RLS &amp; fonctions sécurisées).
        Les dossiers patients et conversations privées restent cloisonnés.
      </p>
    </div>
  );
};
