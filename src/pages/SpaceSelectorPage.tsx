import React from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Compass,
  FileEdit,
  Globe,
  Lock,
  LogOut,
  ShieldCheck,
  User,
} from 'lucide-react';
import { CitragLogo } from '../components/CitragMedia';
import { useAuth } from '../contexts/AuthContext';
import { getRoleLabel, type SpaceId } from '../config/permissions';
import type { OfficialRole } from '../types/domain';

const SPACE_THEME: Record<
  SpaceId,
  {
    icon: React.ReactNode;
    accent: string;
    accentSoft: string;
    accentText: string;
    label: string;
  }
> = {
  member: {
    icon: <User className="w-5 h-5" />,
    accent: '#1B4332',
    accentSoft: '#1B4332',
    accentText: '#F8F6F0',
    label: 'Communauté & tradition',
  },
  patient: {
    icon: <Lock className="w-5 h-5" />,
    accent: '#1D3557',
    accentSoft: '#457B9D',
    accentText: '#F8F9FA',
    label: 'Suivi confidentiel',
  },
  editor: {
    icon: <FileEdit className="w-5 h-5" />,
    accent: '#087E8B',
    accentSoft: '#087E8B',
    accentText: '#FFFFFF',
    label: 'Studio éditorial',
  },
  spiritual_responsible: {
    icon: <Compass className="w-5 h-5" />,
    accent: '#722F37',
    accentSoft: '#A68438',
    accentText: '#F8F6F0',
    label: 'Autorité spirituelle',
  },
  administrator: {
    icon: <ShieldCheck className="w-5 h-5" />,
    accent: '#252B33',
    accentSoft: '#1B4332',
    accentText: '#F1F3F5',
    label: 'Pilotage & gouvernance',
  },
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

  if (accessibleSpaces.length === 1) {
    return <Navigate to={accessibleSpaces[0].route} replace />;
  }

  const handleEnterSpace = (role: OfficialRole, route: string) => {
    setActiveRole(role);
    navigate(route);
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-8 py-10 sm:py-14 space-y-8">
      <section className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-2xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
        <div className="flex items-start gap-4 min-w-0">
          <CitragLogo className="w-11 h-11 shrink-0 hidden sm:block" />
          <div className="space-y-1.5 min-w-0">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#A68438]">
              MUNE NDAHU MAHANG · C.I.T.R.A.B.
            </p>
            <h1 className="text-2xl sm:text-3xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
              Choisissez votre espace
            </h1>
            <p className="text-xs sm:text-sm text-[#5C4033] dark:text-[#C9C2B2] max-w-2xl leading-relaxed">
              Bienvenue{' '}
              <strong className="text-[#111411] dark:text-[#F8F6F0]">
                {profile?.full_name || profile?.email}
              </strong>
              . Votre compte dispose de {officialRoles.length} habilitation
              {officialRoles.length > 1 ? 's' : ''} active{officialRoles.length > 1 ? 's' : ''} ({officialRoles.map((r) => getRoleLabel(r)).join(', ')}).
              Vous pouvez basculer d’un espace à l’autre à tout moment depuis le menu latéral.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0 self-start sm:self-center">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-[#DFDAD0] dark:border-[#2C3F33] rounded-lg text-[#5C4033] dark:text-[#D5CFC2] hover:bg-[#F8F6F0] dark:hover:bg-[#1E251F] transition-colors cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5" />
            Site public
          </button>
          <button
            type="button"
            onClick={() => void signOut()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-[#DFDAD0] dark:border-[#2C3F33] rounded-lg text-[#8B261D] dark:text-[#FCA5A5] hover:bg-[#8B261D]/6 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Déconnexion
          </button>
        </div>
      </section>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-5">
        {accessibleSpaces.map((space) => {
          const theme = SPACE_THEME[space.id];
          return (
            <button
              key={space.id}
              type="button"
              onClick={() => handleEnterSpace(space.role, space.route)}
              className="group text-left bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-2xl overflow-hidden flex flex-col justify-between transition-colors hover:border-[#A68438] cursor-pointer"
            >
              <div
                className="h-1.5 w-full"
                style={{ backgroundColor: theme.accent }}
              />
              <div className="p-6 flex-1 flex flex-col justify-between gap-5">
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between gap-3">
                    <div
                      className="w-11 h-11 rounded-xl flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: theme.accent,
                        color: theme.accentText,
                      }}
                    >
                      {theme.icon}
                    </div>
                    <span className="text-[11px] font-medium text-[#78655A] dark:text-[#C9C2B2]">
                      {theme.label}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
                      {space.title}
                    </h2>
                    <p className="text-xs text-[#5C4033] dark:text-[#C9C2B2] leading-relaxed">
                      {space.subtitle}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs font-medium pt-3.5 border-t border-[#EFECE4] dark:border-[#253B2F]">
                  <span className="text-[#78655A] dark:text-[#A8A093]">
                    {space.badge}
                  </span>
                  <span
                    className="inline-flex items-center gap-1.5 group-hover:translate-x-0.5 transition-transform"
                    style={{ color: theme.accent }}
                  >
                    Accéder
                    <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      <p className="text-center text-[11px] text-[#78655A] dark:text-[#C9C2B2]">
        Les autorisations sont systématiquement vérifiées côté serveur. Les dossiers patients et conversations privées restent strictement cloisonnés.
      </p>
    </div>
  );
};
