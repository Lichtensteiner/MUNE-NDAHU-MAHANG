import React, { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeftRight,
  Check,
  ChevronDown,
  Compass,
  FileEdit,
  LayoutDashboard,
  Lock,
  ShieldCheck,
  User,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import {
  getRoleLabel,
  getRoleShortLabel,
  ROLE_METADATA,
  type SpaceId,
} from '../../config/permissions';
import type { OfficialRole } from '../../types/domain';

const SPACE_ICONS: Record<SpaceId, React.ReactNode> = {
  member: <User className="w-4 h-4" />,
  patient: <Lock className="w-4 h-4" />,
  editor: <FileEdit className="w-4 h-4" />,
  spiritual_responsible: <Compass className="w-4 h-4" />,
  administrator: <ShieldCheck className="w-4 h-4" />,
};

const SPACE_ACCENTS: Record<SpaceId, { bg: string; text: string }> = {
  member: { bg: '#1B4332', text: '#F8F6F0' },
  patient: { bg: '#1D3557', text: '#F8F9FA' },
  editor: { bg: '#087E8B', text: '#FFFFFF' },
  spiritual_responsible: { bg: '#722F37', text: '#F8F6F0' },
  administrator: { bg: '#252B33', text: '#F1F3F5' },
};

interface SpaceSwitcherProps {
  variant?: 'light' | 'dark' | 'compact';
  className?: string;
}

export const SpaceSwitcher: React.FC<SpaceSwitcherProps> = ({
  variant = 'dark',
  className = '',
}) => {
  const { user, officialRoles, activeRole, setActiveRole, accessibleSpaces } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  if (!user) return null;

  const canSwitch = accessibleSpaces.length > 1;
  const activeMeta = ROLE_METADATA[activeRole] ?? ROLE_METADATA.member;

  const buttonClasses =
    variant === 'light'
      ? 'bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] text-[#111411] dark:text-[#F8F6F0] hover:border-[#A68438]/60'
      : variant === 'compact'
      ? 'bg-[#1B4332]/10 dark:bg-[#1B4332]/30 border border-[#1B4332]/25 dark:border-[#A68438]/40 text-[#1B4332] dark:text-[#E7CA7C] hover:bg-[#1B4332]/15'
      : 'bg-[#1B4332] border border-[#A68438]/55 text-[#F8F6F0] hover:bg-[#143326]';

  const handleSelectSpace = (role: OfficialRole, route: string) => {
    setActiveRole(role);
    setOpen(false);
    if (location.pathname !== route) {
      navigate(route);
    }
  };

  return (
    <div ref={rootRef} className={`relative inline-block ${className}`}>
      <button
        type="button"
        onClick={() => (canSwitch ? setOpen((v) => !v) : undefined)}
        aria-expanded={canSwitch ? open : undefined}
        aria-label={`Rôle actif : ${getRoleLabel(activeRole)}`}
        className={`inline-flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors ${buttonClasses} ${
          canSwitch ? 'cursor-pointer' : 'cursor-default'
        }`}
      >
        <span
          className="w-6 h-6 rounded-md inline-flex items-center justify-center shrink-0"
          style={{ backgroundColor: SPACE_ACCENTS[activeRole].bg, color: SPACE_ACCENTS[activeRole].text }}
        >
          {SPACE_ICONS[activeRole]}
        </span>
        <span className="flex flex-col items-start leading-tight text-left">
          <span className="text-[10px] opacity-70">Rôle actif</span>
          <span className="font-semibold whitespace-nowrap">
            {getRoleShortLabel(activeRole)}
          </span>
        </span>
        {canSwitch && (
          <ChevronDown
            className={`w-3.5 h-3.5 opacity-80 transition-transform ${
              open ? 'rotate-180' : ''
            }`}
          />
        )}
      </button>

      {open && canSwitch && (
        <div
          role="menu"
          className="absolute right-0 mt-2 w-72 rounded-xl bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] shadow-xl z-50 overflow-hidden"
        >
          <div className="px-3.5 py-2.5 bg-[#F8F6F0] dark:bg-[#111411] border-b border-[#DFDAD0] dark:border-[#253B2F] flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5C4033] dark:text-[#C9C2B2] flex items-center gap-1.5">
              <ArrowLeftRight className="w-3.5 h-3.5 text-[#A68438]" />
              Changer d’espace
            </span>
            <span className="text-[10px] text-[#78655A] dark:text-[#A68438] font-mono">
              {officialRoles.length} rôle{officialRoles.length > 1 ? 's' : ''}
            </span>
          </div>

          <div className="p-1.5 space-y-0.5">
            {accessibleSpaces.map((space) => {
              const isCurrent =
                location.pathname.startsWith(space.route) ||
                (space.id === activeRole && activeMeta.route === space.route);
              return (
                <button
                  key={space.id}
                  type="button"
                  role="menuitem"
                  onClick={() => handleSelectSpace(space.role, space.route)}
                  className={`w-full flex items-start gap-3 px-3 py-2.5 rounded-lg text-left transition-colors cursor-pointer ${
                    isCurrent
                      ? 'bg-[#1B4332]/10 dark:bg-[#1B4332]/30 text-[#111411] dark:text-[#F8F6F0]'
                      : 'hover:bg-[#F8F6F0] dark:hover:bg-[#1E261E] text-[#111411] dark:text-[#F8F6F0]'
                  }`}
                >
                  <span
                    className="mt-0.5 p-1.5 rounded-lg shrink-0"
                    style={{
                      backgroundColor: isCurrent
                        ? SPACE_ACCENTS[space.id].bg
                        : `${SPACE_ACCENTS[space.id].bg}1A`,
                      color: isCurrent
                        ? SPACE_ACCENTS[space.id].text
                        : SPACE_ACCENTS[space.id].bg,
                    }}
                  >
                    {SPACE_ICONS[space.id]}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold truncate">{space.title}</span>
                      {isCurrent && <Check className="w-3.5 h-3.5 text-[#1B4332] dark:text-[#A68438] shrink-0" />}
                    </div>
                    <p className="text-[11px] text-[#78655A] dark:text-[#C9C2B2] line-clamp-2 mt-0.5">
                      {space.subtitle}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="px-3 py-2 border-t border-[#DFDAD0] dark:border-[#253B2F] bg-[#F8F6F0]/60 dark:bg-[#111411]/60">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                navigate('/choisir-espace');
              }}
              className="w-full inline-flex items-center justify-center gap-1.5 text-[11px] font-medium text-[#1B4332] dark:text-[#A68438] hover:underline cursor-pointer"
            >
              <LayoutDashboard className="w-3.5 h-3.5" />
              Vue d’ensemble de mes espaces
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
