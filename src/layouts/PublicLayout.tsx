import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Bell,
  BookOpen,
  Calendar,
  CalendarDays,
  ChevronDown,
  Compass,
  FileText,
  Film,
  HeartHandshake,
  History,
  IdCard,
  Image,
  Info,
  Landmark,
  Lock,
  LogIn,
  LogOut,
  Megaphone,
  Menu,
  Monitor,
  Moon,
  Newspaper,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  User,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { CitragLogo } from '../components/CitragMedia';
import { DynamicFooter } from '../components/DynamicFooter';
import { GoogleAuthButton } from '../components/GoogleAuthButton';
import { LanguageSelector } from '../components/LanguageSelector';
import { MemberAvatar } from '../components/MemberAvatar';
import { TEMPLE_EASE } from '../components/MotionPrimitives';
import { OfflineBanner } from '../components/OfflineBanner';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { PWAInstallPrompt } from '../components/PWAInstallPrompt';
import { SmartSearchModal } from '../components/SmartSearchModal';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';

interface DropdownSubItem {
  to: string;
  label: string;
  description: string;
  icon: React.ReactNode;
}

interface NavDropdownGroup {
  id: string;
  label: string;
  alignRight?: boolean;
  items: DropdownSubItem[];
}

const DROPDOWN_GROUPS: NavDropdownGroup[] = [
  {
    id: 'temple',
    label: 'Le Temple',
    items: [
      {
        to: '/temple',
        label: 'Présentation du temple',
        description: 'Découvrir le sanctuaire de Ntoum et son cadre d’accueil',
        icon: <Landmark className="w-4 h-4 text-[#A68438]" />,
      },
      {
        to: '/tradition',
        label: 'Histoire et tradition',
        description: 'Repères historiques, lignée et enseignements validés',
        icon: <History className="w-4 h-4 text-[#A68438]" />,
      },
      {
        to: '/papa-eli',
        label: 'Responsable spirituel Papa Eli',
        description: 'Parcours officiel et autorité spirituelle du temple',
        icon: <UserCheck className="w-4 h-4 text-[#A68438]" />,
      },
      {
        to: '/mission',
        label: 'Notre mission et nos valeurs',
        description: 'Éthique, respect de la tradition et transparence',
        icon: <HeartHandshake className="w-4 h-4 text-[#A68438]" />,
      },
    ],
  },
  {
    id: 'activites',
    label: 'Nos Activités',
    items: [
      {
        to: '/activites',
        label: 'Activités du temple',
        description: 'Rencontres communautaires et programme officiel',
        icon: <Sparkles className="w-4 h-4 text-[#A68438]" />,
      },
      {
        to: '/comment-consulter',
        label: 'Accompagnement et consultations',
        description: 'Démarche encadrée en présentiel ou à distance',
        icon: <Compass className="w-4 h-4 text-[#A68438]" />,
      },
      {
        to: '/visiteurs-etranger',
        label: 'Informations pratiques',
        description: 'Accueil à Ntoum et orientation depuis l’étranger',
        icon: <Info className="w-4 h-4 text-[#A68438]" />,
      },
      {
        to: '/services',
        label: 'Services autorisés et validés',
        description: 'Prestations soumises à validation de Papa Eli',
        icon: <ShieldCheck className="w-4 h-4 text-[#A68438]" />,
      },
    ],
  },
  {
    id: 'mediatheque',
    label: 'Médiathèque',
    items: [
      {
        to: '/galerie',
        label: 'Galerie photographique',
        description: 'Photographies officielles et cadres naturels de Ntoum',
        icon: <Image className="w-4 h-4 text-[#A68438]" />,
      },
      {
        to: '/videos',
        label: 'Vidéos',
        description: 'Séquences audiovisuelles autorisées par le temple',
        icon: <Film className="w-4 h-4 text-[#A68438]" />,
      },
      {
        to: '/publications',
        label: 'Publications',
        description: 'Textes institutionnels et communiqués validés',
        icon: <BookOpen className="w-4 h-4 text-[#A68438]" />,
      },
      {
        to: '/actualites',
        label: 'Actualités',
        description: 'Vie de MUNE NDAHU MAHANG et informations récentes',
        icon: <Newspaper className="w-4 h-4 text-[#A68438]" />,
      },
    ],
  },
  {
    id: 'evenements',
    label: 'Événements',
    alignRight: true,
    items: [
      {
        to: '/calendrier',
        label: 'Calendrier',
        description: 'Dates officielles programmées et validées',
        icon: <CalendarDays className="w-4 h-4 text-[#A68438]" />,
      },
      {
        to: '/evenements',
        label: 'Événements à venir',
        description: 'Rencontres ouvertes et modalités d’inscription',
        icon: <Calendar className="w-4 h-4 text-[#A68438]" />,
      },
      {
        to: '/annonces',
        label: 'Annonces',
        description: 'Communications officielles du sanctuaire',
        icon: <Megaphone className="w-4 h-4 text-[#A68438]" />,
      },
    ],
  },
];

const MON_ESPACE_ITEMS: DropdownSubItem[] = [
  {
    to: '/connexion',
    label: 'Connexion',
    description: 'Accéder à votre espace personnel sécurisé',
    icon: <LogIn className="w-4 h-4 text-[#A68438]" />,
  },
  {
    to: '/inscription',
    label: 'Inscription',
    description: 'Créer un compte membre ou patient majeur (18+)',
    icon: <UserPlus className="w-4 h-4 text-[#A68438]" />,
  },
  {
    to: '/espace-membre',
    label: 'Espace membre',
    description: 'Inscriptions, paiements FCFA et reçus officiels',
    icon: <User className="w-4 h-4 text-[#A68438]" />,
  },
  {
    to: '/espace-patient',
    label: 'Espace patient',
    description: 'Dossier confidentiel, consultations et messagerie',
    icon: <Lock className="w-4 h-4 text-[#A68438]" />,
  },
  {
    to: '/administration',
    label: 'Accès responsable spirituel',
    description: 'Administration et validation selon les autorisations',
    icon: <FileText className="w-4 h-4 text-[#A68438]" />,
  },
];

interface PublicLayoutProps {
  children: React.ReactNode;
}

export const PublicLayout: React.FC<PublicLayoutProps> = ({ children }) => {
  const { t } = useTranslation();
  const [openDropdown, setOpenDropdown] = useState<string | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileExpandedGroup, setMobileExpandedGroup] = useState<string | null>(null);
  const [isScrolled, setIsScrolled] = useState(false);
  const [navAuthError, setNavAuthError] = useState<string | null>(null);
  const [smartSearchOpen, setSmartSearchOpen] = useState(false);

  const navContainerRef = useRef<HTMLElement | null>(null);
  const hoverTimerRef = useRef<number | null>(null);
  const location = useLocation();
  const { user, profile, roles, accessibleSpaces, signOut } = useAuth();
  const { themeMode, setThemeMode } = useTheme();

  const dropdownGroups: NavDropdownGroup[] = [
    {
      id: 'temple',
      label: t('nav.groups.temple'),
      items: [
        { to: '/temple', label: t('nav.items.temple.label'), description: t('nav.items.temple.description'), icon: <Landmark className="w-4 h-4 text-[#A68438]" /> },
        { to: '/tradition', label: t('nav.items.tradition.label'), description: t('nav.items.tradition.description'), icon: <History className="w-4 h-4 text-[#A68438]" /> },
        { to: '/papa-eli', label: t('nav.items.papaEli.label'), description: t('nav.items.papaEli.description'), icon: <UserCheck className="w-4 h-4 text-[#A68438]" /> },
        { to: '/mission', label: t('nav.items.mission.label'), description: t('nav.items.mission.description'), icon: <HeartHandshake className="w-4 h-4 text-[#A68438]" /> },
      ],
    },
    {
      id: 'activites',
      label: t('nav.groups.activities'),
      items: [
        { to: '/activites', label: t('nav.items.activities.label'), description: t('nav.items.activities.description'), icon: <Sparkles className="w-4 h-4 text-[#A68438]" /> },
        { to: '/comment-consulter', label: t('nav.items.consult.label'), description: t('nav.items.consult.description'), icon: <Compass className="w-4 h-4 text-[#A68438]" /> },
        { to: '/visiteurs-etranger', label: t('nav.items.foreignVisitors.label'), description: t('nav.items.foreignVisitors.description'), icon: <Info className="w-4 h-4 text-[#A68438]" /> },
        { to: '/services', label: t('nav.items.services.label'), description: t('nav.items.services.description'), icon: <ShieldCheck className="w-4 h-4 text-[#A68438]" /> },
      ],
    },
    {
      id: 'mediatheque',
      label: t('nav.groups.media'),
      items: [
        { to: '/galerie', label: t('nav.items.gallery.label'), description: t('nav.items.gallery.description'), icon: <Image className="w-4 h-4 text-[#A68438]" /> },
        { to: '/videos', label: t('nav.items.videos.label'), description: t('nav.items.videos.description'), icon: <Film className="w-4 h-4 text-[#A68438]" /> },
        { to: '/publications', label: t('nav.items.publications.label'), description: t('nav.items.publications.description'), icon: <BookOpen className="w-4 h-4 text-[#A68438]" /> },
        { to: '/actualites', label: t('nav.items.news.label'), description: t('nav.items.news.description'), icon: <Newspaper className="w-4 h-4 text-[#A68438]" /> },
      ],
    },
    {
      id: 'evenements',
      label: t('nav.groups.events'),
      alignRight: true,
      items: [
        { to: '/calendrier', label: t('nav.items.calendar.label'), description: t('nav.items.calendar.description'), icon: <CalendarDays className="w-4 h-4 text-[#A68438]" /> },
        { to: '/evenements', label: t('nav.items.events.label'), description: t('nav.items.events.description'), icon: <Calendar className="w-4 h-4 text-[#A68438]" /> },
        { to: '/annonces', label: t('nav.items.announcements.label'), description: t('nav.items.announcements.description'), icon: <Megaphone className="w-4 h-4 text-[#A68438]" /> },
      ],
    },
  ];

  const monEspaceItems: DropdownSubItem[] = [
    { to: '/connexion', label: t('nav.account.login.label'), description: t('nav.account.login.description'), icon: <LogIn className="w-4 h-4 text-[#A68438]" /> },
    { to: '/inscription', label: t('nav.account.register.label'), description: t('nav.account.register.description'), icon: <UserPlus className="w-4 h-4 text-[#A68438]" /> },
    { to: '/espace-membre', label: t('nav.account.memberSpace.label'), description: t('nav.account.memberSpace.description'), icon: <User className="w-4 h-4 text-[#A68438]" /> },
    { to: '/espace-patient', label: t('nav.account.patientSpace.label'), description: t('nav.account.patientSpace.description'), icon: <Lock className="w-4 h-4 text-[#A68438]" /> },
    { to: '/administration', label: t('nav.account.adminAccess.label'), description: t('nav.account.adminAccess.description'), icon: <FileText className="w-4 h-4 text-[#A68438]" /> },
  ];

  const cycleTheme = () => {
    const next =
      themeMode === 'ivory' ? 'dark' : themeMode === 'dark' ? 'auto' : 'ivory';
    setThemeMode(next);
  };

  const displayName =
    profile?.full_name ||
    (user?.user_metadata?.full_name as string | undefined) ||
    (user?.user_metadata?.name as string | undefined) ||
    user?.email?.split('@')[0] ||
    t('common.mySpace');

  const avatarSrc =
    profile?.avatar_url ||
    (user?.user_metadata?.avatar_url as string | undefined) ||
    (user?.user_metadata?.picture as string | undefined) ||
    null;

  // Ferme les menus lors d'un changement de route
  useEffect(() => {
    setOpenDropdown(null);
    setMobileMenuOpen(false);
    setNavAuthError(null);
  }, [location.pathname, location.search]);

  // Effet de transparence légère au défilement
  useEffect(() => {
    const onScroll = () => {
      setIsScrolled(window.scrollY > 18);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Fermeture au clic à l'extérieur ou touche Échap
  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        navContainerRef.current &&
        !navContainerRef.current.contains(event.target as Node)
      ) {
        setOpenDropdown(null);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenDropdown(null);
        setMobileMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const handleMouseEnter = (id: string) => {
    if (hoverTimerRef.current) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    setOpenDropdown(id);
  };

  const handleMouseLeave = () => {
    if (hoverTimerRef.current) {
      window.clearTimeout(hoverTimerRef.current);
    }
    hoverTimerRef.current = window.setTimeout(() => {
      setOpenDropdown(null);
    }, 140);
  };

  const isGroupActive = (items: DropdownSubItem[]) =>
    items.some((item) => location.pathname === item.to);

  const isMonEspaceActive = isGroupActive(monEspaceItems);

  const WORKSPACE_ROUTE_PREFIXES = [
    '/espace-membre',
    '/espace-patient',
    '/espace-editeur',
    '/espace-direction-spirituelle',
    '/administration',
    '/visioconference',
  ];
  const isWorkspaceRoute = WORKSPACE_ROUTE_PREFIXES.some(
    (prefix) =>
      location.pathname === prefix || location.pathname.startsWith(`${prefix}/`)
  );

  if (isWorkspaceRoute) {
    return (
      <div className="min-h-[100dvh] flex flex-col overflow-x-clip bg-[#F8F6F0] text-[#111411] dark:bg-[#0E120F] dark:text-[#F2EFE7]">
        <main className="flex-1 min-w-0">{children}</main>
        <PWAInstallPrompt />
        <SmartSearchModal
          open={smartSearchOpen}
          onClose={() => setSmartSearchOpen(false)}
        />
        <OfflineBanner />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col overflow-x-clip bg-[#F8F6F0] text-[#111411] dark:bg-[#0E120F] dark:text-[#F2EFE7] transition-colors duration-200">
      {/* Barre de navigation principale unique — Sticky avec transparence au défilement */}
      <header
        ref={navContainerRef}
        className={`sticky top-0 z-40 safe-top border-b transition-colors duration-200 ${
          isScrolled
            ? 'bg-[#111411]/90 backdrop-blur-md border-[#253B2F] shadow-sm'
            : 'bg-[#111411] border-[#253B2F]'
        } text-[#F8F6F0]`}
      >
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-16 lg:h-[70px] flex items-center justify-between gap-2 sm:gap-4 xl:gap-8">
          {/* Zone 1 : Identité officielle MUNE NDAHU MAHANG */}
          <Link
            to="/"
            className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1 lg:flex-initial lg:shrink-0 group"
          >
            <CitragLogo className="w-8 h-8 sm:w-10 sm:h-10 shrink-0 transition-transform duration-200 group-hover:scale-105" />
            <span className="font-serif text-sm sm:text-base xl:text-lg font-semibold tracking-tight text-[#F8F6F0] truncate">
              MUNE NDAHU MAHANG
            </span>
          </Link>

          {/* Zone 2 : Navigation horizontale principale (Ordinateur) */}
          <nav
            aria-label="Navigation principale"
            className="hidden lg:flex items-center gap-0.5 xl:gap-2"
          >
            <NavLink
              to="/"
              end
              className={({ isActive }) =>
                `px-2 xl:px-3 py-2 text-xs font-medium tracking-wide rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'text-[#A68438] bg-[#1B4332]/35'
                    : 'text-[#F8F6F0]/85 hover:text-[#F8F6F0] hover:bg-[#FFFFFF]/5'
                }`
              }
            >
              {t('nav.home')}
            </NavLink>

            {dropdownGroups.map((group) => {
              const isOpen = openDropdown === group.id;
              const active = isGroupActive(group.items);

              return (
                <div
                  key={group.id}
                  className="relative"
                  onMouseEnter={() => handleMouseEnter(group.id)}
                  onMouseLeave={handleMouseLeave}
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenDropdown(isOpen ? null : group.id)}
                    className={`inline-flex items-center gap-1 xl:gap-1.5 px-2 xl:px-3 py-2 text-xs font-medium tracking-wide rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      active || isOpen
                        ? 'text-[#A68438] bg-[#1B4332]/35'
                        : 'text-[#F8F6F0]/85 hover:text-[#F8F6F0] hover:bg-[#FFFFFF]/5'
                    }`}
                  >
                    <span>{group.label}</span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform duration-200 ${
                        isOpen ? 'rotate-180 text-[#A68438]' : ''
                      }`}
                    />
                  </button>

                  <AnimatePresence>
                    {isOpen && (
                      <motion.div
                        initial={{ opacity: 0, y: 8, scale: 0.98 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 4, scale: 0.98 }}
                        transition={{ duration: 0.18, ease: TEMPLE_EASE }}
                        className={`absolute top-full mt-2 w-80 bg-[#161B16] border border-[#2C3F33] rounded-xl shadow-xl p-2 z-50 ${
                          group.alignRight ? 'right-0' : 'left-0'
                        }`}
                      >
                        <div className="space-y-0.5">
                          {group.items.map((item) => {
                            const isCurrent = location.pathname === item.to;
                            return (
                              <Link
                                key={item.to}
                                to={item.to}
                                onClick={() => setOpenDropdown(null)}
                                className={`flex items-start gap-3 p-2.5 rounded-lg transition-colors ${
                                  isCurrent
                                    ? 'bg-[#1B4332] text-[#F8F6F0]'
                                    : 'hover:bg-[#1E261E] text-[#F8F6F0]'
                                }`}
                              >
                                <span className="mt-0.5 shrink-0">{item.icon}</span>
                                <span className="min-w-0">
                                  <span className="block text-xs font-semibold leading-snug">
                                    {item.label}
                                  </span>
                                  <span className="block text-[11px] text-[#F8F6F0]/65 leading-snug mt-0.5">
                                    {item.description}
                                  </span>
                                </span>
                              </Link>
                            );
                          })}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            })}

            <NavLink
              to="/contact"
              className={({ isActive }) =>
                `px-2 xl:px-3 py-2 text-xs font-medium tracking-wide rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'text-[#A68438] bg-[#1B4332]/35'
                    : 'text-[#F8F6F0]/85 hover:text-[#F8F6F0] hover:bg-[#FFFFFF]/5'
                }`
              }
            >
              {t('nav.contact')}
            </NavLink>
          </nav>

          {/* Zone 3 : Recherche IA + Langue + Installer + Thème + Mon Espace / Profil Membre connecté + Bouton Mobile */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setSmartSearchOpen(true)}
              title={t('nav.smartSearch')}
              aria-label={t('nav.smartSearch')}
              className="w-9 h-9 flex items-center justify-center rounded-md border border-[#2C3F33] bg-[#161B16] text-[#F8F6F0]/85 hover:text-[#A68438] hover:border-[#A68438]/60 transition-colors cursor-pointer"
            >
              <Search className="w-4 h-4" />
            </button>
            <LanguageSelector variant="navbar" />
            <PWAInstallButton variant="navbar" />
            <button
              type="button"
              onClick={cycleTheme}
              title={`${t('common.themeLabel')} : ${themeMode === 'ivory' ? t('common.themeLight') : themeMode === 'dark' ? t('common.themeDark') : t('common.themeAuto')}`}
              aria-label={t('common.changeTheme')}
              className="w-9 h-9 flex items-center justify-center rounded-md border border-[#2C3F33] bg-[#161B16] text-[#F8F6F0]/85 hover:text-[#A68438] hover:border-[#A68438]/60 transition-colors cursor-pointer"
            >
              {themeMode === 'dark' ? (
                <Moon className="w-4 h-4" />
              ) : themeMode === 'auto' ? (
                <Monitor className="w-4 h-4" />
              ) : (
                <Sun className="w-4 h-4" />
              )}
            </button>
            <div
              className="relative hidden lg:block"
              onMouseEnter={() => handleMouseEnter('mon-espace')}
              onMouseLeave={handleMouseLeave}
            >
              <button
                type="button"
                aria-expanded={openDropdown === 'mon-espace'}
                onClick={() =>
                  setOpenDropdown(openDropdown === 'mon-espace' ? null : 'mon-espace')
                }
                className={`inline-flex items-center gap-2 px-3.5 py-1.5 min-h-[38px] text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isMonEspaceActive || openDropdown === 'mon-espace'
                    ? 'bg-[#143326] border-[#A68438] text-[#F8F6F0]'
                    : 'bg-[#1B4332] border-[#A68438]/55 text-[#F8F6F0] hover:bg-[#143326]'
                }`}
              >
                {user ? (
                  <MemberAvatar
                    src={avatarSrc}
                    name={displayName}
                    email={user.email}
                    size="sm"
                  />
                ) : (
                  <User className="w-3.5 h-3.5 text-[#A68438]" />
                )}
                <span className="max-w-[140px] truncate">
                  {user ? displayName : t('common.mySpace')}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-200 ${
                    openDropdown === 'mon-espace' ? 'rotate-180' : ''
                  }`}
                />
              </button>

              <AnimatePresence>
                {openDropdown === 'mon-espace' && (
                  <motion.div
                    initial={{ opacity: 0, y: 8, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 4, scale: 0.98 }}
                    transition={{ duration: 0.18, ease: TEMPLE_EASE }}
                    className="absolute right-0 top-full mt-2 w-80 bg-[#161B16] border border-[#A68438]/40 rounded-xl shadow-xl p-2 z-50"
                  >
                    {user ? (
                      <div className="space-y-0.5">
                        <div className="px-3 py-2.5 mb-1 border-b border-[#253B2F] flex items-center gap-3">
                          <MemberAvatar
                            src={avatarSrc}
                            name={displayName}
                            email={user.email}
                            size="md"
                          />
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[#F8F6F0] truncate">
                              {displayName}
                            </p>
                            <p className="text-[11px] text-[#F8F6F0]/65 truncate">
                              {user.email}
                            </p>
                          </div>
                        </div>

                        <Link
                          to="/espace-membre?tab=profil"
                          onClick={() => setOpenDropdown(null)}
                          className="flex items-center gap-3 p-2.5 rounded-lg hover:bg-[#1E261E] text-[#F8F6F0] text-xs font-medium transition-colors"
                        >
                          <IdCard className="w-4 h-4 text-[#A68438] shrink-0" />
                          <span>{t('nav.account.profile')}</span>
                        </Link>
                        <Link
                          to="/espace-membre"
                          onClick={() => setOpenDropdown(null)}
                          className="flex items-center gap-3 p-2.5 rounded-lg hover:bg-[#1E261E] text-[#F8F6F0] text-xs font-medium transition-colors"
                        >
                          <User className="w-4 h-4 text-[#A68438] shrink-0" />
                          <span>{t('nav.account.memberSpace.label')}</span>
                        </Link>
                        <Link
                          to="/espace-membre?tab=notifications"
                          onClick={() => setOpenDropdown(null)}
                          className="flex items-center gap-3 p-2.5 rounded-lg hover:bg-[#1E261E] text-[#F8F6F0] text-xs font-medium transition-colors"
                        >
                          <Bell className="w-4 h-4 text-[#A68438] shrink-0" />
                          <span>{t('nav.account.notifications')}</span>
                        </Link>
                        <Link
                          to="/espace-membre?tab=parametres"
                          onClick={() => setOpenDropdown(null)}
                          className="flex items-center gap-3 p-2.5 rounded-lg hover:bg-[#1E261E] text-[#F8F6F0] text-xs font-medium transition-colors"
                        >
                          <Settings className="w-4 h-4 text-[#A68438] shrink-0" />
                          <span>{t('nav.account.settings')}</span>
                        </Link>

                        {accessibleSpaces.length > 1 && (
                          <Link
                            to="/choisir-espace"
                            onClick={() => setOpenDropdown(null)}
                            className="flex items-center gap-3 p-2.5 rounded-lg hover:bg-[#1E261E] text-[#A68438] text-xs font-semibold transition-colors border-t border-[#253B2F] mt-1 pt-2.5"
                          >
                            <ShieldCheck className="w-4 h-4 text-[#A68438] shrink-0" />
                            <span>Changer d’espace ({accessibleSpaces.length})</span>
                          </Link>
                        )}
                        {roles.includes('patient') && (
                          <Link
                            to="/espace-patient"
                            onClick={() => setOpenDropdown(null)}
                            className="flex items-center gap-3 p-2.5 rounded-lg hover:bg-[#1E261E] text-[#F8F6F0] text-xs font-medium transition-colors border-t border-[#253B2F] mt-1 pt-2.5"
                          >
                            <Lock className="w-4 h-4 text-[#A68438] shrink-0" />
                            <span>{t('nav.account.confidentialPatient')}</span>
                          </Link>
                        )}
                        {roles.includes('spiritual_responsible') && (
                          <Link
                            to="/espace-direction-spirituelle"
                            onClick={() => setOpenDropdown(null)}
                            className="flex items-center gap-3 p-2.5 rounded-lg hover:bg-[#1E261E] text-[#F8F6F0] text-xs font-medium transition-colors"
                          >
                            <UserCheck className="w-4 h-4 text-[#A68438] shrink-0" />
                            <span>{t('nav.account.responsibleSpace')}</span>
                          </Link>
                        )}
                        {roles.includes('editor') && (
                          <Link
                            to="/espace-editeur"
                            onClick={() => setOpenDropdown(null)}
                            className="flex items-center gap-3 p-2.5 rounded-lg hover:bg-[#1E261E] text-[#F8F6F0] text-xs font-medium transition-colors"
                          >
                            <Newspaper className="w-4 h-4 text-[#A68438] shrink-0" />
                            <span>{t('nav.account.editorSpace')}</span>
                          </Link>
                        )}
                        {(roles.includes('spiritual_responsible') || roles.includes('administrator')) && (
                          <Link
                            to="/administration"
                            onClick={() => setOpenDropdown(null)}
                            className="flex items-center gap-3 p-2.5 rounded-lg hover:bg-[#1E261E] text-[#F8F6F0] text-xs font-medium transition-colors"
                          >
                            <FileText className="w-4 h-4 text-[#A68438] shrink-0" />
                            <span>{t('nav.account.templeAdmin')}</span>
                          </Link>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            setOpenDropdown(null);
                            void signOut();
                          }}
                          className="w-full flex items-center gap-3 p-2.5 rounded-lg text-left text-xs font-medium text-[#F2B8B5] hover:bg-[#1E261E] border-t border-[#253B2F] mt-1 pt-2.5 cursor-pointer"
                        >
                          <LogOut className="w-4 h-4 shrink-0" />
                          <span>{t('common.signOut')}</span>
                        </button>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <div className="p-2 border-b border-[#253B2F] mb-1 space-y-2">
                          <GoogleAuthButton
                            redirectTo="/espace-membre"
                            size="sm"
                            fullWidth
                            variant="light"
                            label={t('common.continueWithGoogle')}
                            onError={(msg) => setNavAuthError(msg)}
                          />
                          {navAuthError && (
                            <p className="text-[11px] text-[#F2B8B5] leading-snug">
                              {navAuthError}
                            </p>
                          )}
                        </div>
                        {monEspaceItems.map((item) => {
                          const isCurrent = location.pathname === item.to;
                          return (
                            <Link
                              key={item.to}
                              to={item.to}
                              onClick={() => setOpenDropdown(null)}
                              className={`flex items-start gap-3 p-2.5 rounded-lg transition-colors ${
                                isCurrent
                                  ? 'bg-[#1B4332] text-[#F8F6F0]'
                                  : 'hover:bg-[#1E261E] text-[#F8F6F0]'
                              }`}
                            >
                              <span className="mt-0.5 shrink-0">{item.icon}</span>
                              <span className="min-w-0">
                                <span className="block text-xs font-semibold leading-snug">
                                  {item.label}
                                </span>
                                <span className="block text-[11px] text-[#F8F6F0]/65 leading-snug mt-0.5">
                                  {item.description}
                                </span>
                              </span>
                            </Link>
                          );
                        })}
                      </div>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="lg:hidden w-11 h-11 flex items-center justify-center rounded-md border border-[#2C3F33] bg-[#1B4332]/50 text-[#F8F6F0] cursor-pointer active:scale-95 transition-transform"
              aria-label={mobileMenuOpen ? 'Fermer le menu' : 'Ouvrir le menu'}
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Menu tactile Smartphone avec sous-menus accordéon animés */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <motion.nav
              aria-label="Navigation mobile"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.24, ease: TEMPLE_EASE }}
              className="lg:hidden overflow-hidden bg-[#161B16] border-t border-[#253B2F]"
            >
              <div className="px-4 py-4 pb-6 safe-bottom space-y-1.5 max-h-[calc(100dvh-4.5rem)] overflow-y-auto overscroll-contain">
                <NavLink
                  to="/"
                  end
                  className={({ isActive }) =>
                    `min-h-[44px] px-3.5 py-2.5 rounded-lg text-xs font-semibold flex items-center justify-between ${
                      isActive
                        ? 'bg-[#1B4332] text-[#F8F6F0]'
                        : 'text-[#F8F6F0]/90 hover:bg-[#1E261E]'
                    }`
                  }
                >
                  <span>{t('nav.home')}</span>
                </NavLink>

                {dropdownGroups.map((group) => {
                  const expanded = mobileExpandedGroup === group.id;
                  const active = isGroupActive(group.items);

                  return (
                    <div key={group.id} className="rounded-lg border border-[#253B2F]/80 overflow-hidden">
                      <button
                        type="button"
                        onClick={() =>
                          setMobileExpandedGroup(expanded ? null : group.id)
                        }
                        className={`w-full min-h-[44px] px-3.5 py-2.5 flex items-center justify-between text-xs font-semibold cursor-pointer ${
                          active ? 'text-[#A68438] bg-[#1B4332]/25' : 'text-[#F8F6F0]/90'
                        }`}
                      >
                        <span>{group.label}</span>
                        <ChevronDown
                          className={`w-4 h-4 transition-transform duration-200 ${
                            expanded ? 'rotate-180 text-[#A68438]' : ''
                          }`}
                        />
                      </button>

                      <AnimatePresence>
                        {expanded && (
                          <motion.div
                            initial={{ opacity: 0, height: 0 }}
                            animate={{ opacity: 1, height: 'auto' }}
                            exit={{ opacity: 0, height: 0 }}
                            transition={{ duration: 0.2, ease: TEMPLE_EASE }}
                            className="overflow-hidden bg-[#111411]/70 px-2 pb-2 space-y-1"
                          >
                            {group.items.map((item) => (
                              <NavLink
                                key={item.to}
                                to={item.to}
                                className={({ isActive }) =>
                                  `min-h-[44px] px-3 py-2 rounded-md flex items-center gap-3 text-xs ${
                                    isActive
                                      ? 'bg-[#1B4332] text-[#F8F6F0] font-medium'
                                      : 'text-[#F8F6F0]/80 hover:bg-[#1E261E]'
                                  }`
                                }
                              >
                                <span className="shrink-0">{item.icon}</span>
                                <span>{item.label}</span>
                              </NavLink>
                            ))}
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </div>
                  );
                })}

                <NavLink
                  to="/contact"
                  className={({ isActive }) =>
                    `min-h-[44px] px-3.5 py-2.5 rounded-lg text-xs font-semibold flex items-center justify-between ${
                      isActive
                        ? 'bg-[#1B4332] text-[#F8F6F0]'
                        : 'text-[#F8F6F0]/90 hover:bg-[#1E261E]'
                    }`
                  }
                >
                  <span>{t('nav.contact')}</span>
                </NavLink>

                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setSmartSearchOpen(true);
                  }}
                  className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg border border-[#A68438]/40 bg-[#1B4332]/25 text-[#F8F6F0] flex items-center gap-2.5 text-xs font-semibold cursor-pointer"
                >
                  <Search className="w-4 h-4 text-[#A68438]" />
                  <span>{t('nav.smartSearch')}</span>
                </button>

                <LanguageSelector variant="mobile" className="pt-2 pb-1" />

                <PWAInstallButton variant="mobile" className="mt-1" />

                {/* Section Mon Espace / Profil Membre distincte sur mobile */}
                <div className="pt-2 mt-2 border-t border-[#253B2F]">
                  <button
                    type="button"
                    onClick={() =>
                      setMobileExpandedGroup(
                        mobileExpandedGroup === 'mon-espace' ? null : 'mon-espace'
                      )
                    }
                    className="w-full min-h-[44px] px-3.5 py-2.5 rounded-lg bg-[#1B4332] border border-[#A68438]/50 text-[#F8F6F0] flex items-center justify-between text-xs font-semibold cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2 min-w-0">
                      {user ? (
                        <MemberAvatar
                          src={avatarSrc}
                          name={displayName}
                          email={user.email}
                          size="sm"
                        />
                      ) : (
                        <User className="w-4 h-4 text-[#A68438]" />
                      )}
                      <span className="truncate">{user ? displayName : t('common.mySpace')}</span>
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 shrink-0 transition-transform duration-200 ${
                        mobileExpandedGroup === 'mon-espace' ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  <AnimatePresence>
                    {mobileExpandedGroup === 'mon-espace' && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={{ opacity: 0, height: 0 }}
                        transition={{ duration: 0.2, ease: TEMPLE_EASE }}
                        className="overflow-hidden mt-1.5 space-y-1 pl-2"
                      >
                        {user ? (
                          <>
                            <NavLink
                              to="/espace-membre?tab=profil"
                              className="min-h-[44px] px-3 py-2 rounded-md flex items-center gap-3 text-xs text-[#F8F6F0]/90 hover:bg-[#1E261E]"
                            >
                              <IdCard className="w-4 h-4 text-[#A68438]" />
                              <span>{t('nav.account.profile')}</span>
                            </NavLink>
                            <NavLink
                              to="/espace-membre"
                              className="min-h-[44px] px-3 py-2 rounded-md flex items-center gap-3 text-xs text-[#F8F6F0]/90 hover:bg-[#1E261E]"
                            >
                              <User className="w-4 h-4 text-[#A68438]" />
                              <span>{t('nav.account.memberSpace.label')}</span>
                            </NavLink>
                            <NavLink
                              to="/espace-membre?tab=notifications"
                              className="min-h-[44px] px-3 py-2 rounded-md flex items-center gap-3 text-xs text-[#F8F6F0]/90 hover:bg-[#1E261E]"
                            >
                              <Bell className="w-4 h-4 text-[#A68438]" />
                              <span>{t('nav.account.notifications')}</span>
                            </NavLink>
                            <NavLink
                              to="/espace-membre?tab=parametres"
                              className="min-h-[44px] px-3 py-2 rounded-md flex items-center gap-3 text-xs text-[#F8F6F0]/90 hover:bg-[#1E261E]"
                            >
                              <Settings className="w-4 h-4 text-[#A68438]" />
                              <span>{t('nav.account.settings')}</span>
                            </NavLink>
                            {accessibleSpaces.length > 1 && (
                              <NavLink
                                to="/choisir-espace"
                                className="min-h-[44px] px-3 py-2 rounded-md flex items-center gap-3 text-xs text-[#A68438] font-semibold hover:bg-[#1E261E]"
                              >
                                <ShieldCheck className="w-4 h-4 text-[#A68438]" />
                                <span>Changer d’espace ({accessibleSpaces.length})</span>
                              </NavLink>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setMobileMenuOpen(false);
                                void signOut();
                              }}
                              className="w-full min-h-[44px] px-3 py-2 rounded-md flex items-center gap-3 text-xs text-[#F2B8B5] hover:bg-[#1E261E] cursor-pointer"
                            >
                              <LogOut className="w-4 h-4" />
                              <span>{t('common.signOut')}</span>
                            </button>
                          </>
                        ) : (
                          <>
                            <div className="py-1.5 space-y-2">
                              <GoogleAuthButton
                                redirectTo="/espace-membre"
                                size="sm"
                                fullWidth
                                label={t('common.continueWithGoogle')}
                                onError={(msg) => setNavAuthError(msg)}
                              />
                              {navAuthError && (
                                <p className="text-[11px] text-[#F2B8B5] leading-snug">
                                  {navAuthError}
                                </p>
                              )}
                            </div>
                            {monEspaceItems.map((item) => (
                              <NavLink
                                key={item.to}
                                to={item.to}
                                className={({ isActive }) =>
                                  `min-h-[44px] px-3 py-2 rounded-md flex items-center gap-3 text-xs ${
                                    isActive
                                      ? 'bg-[#1B4332] text-[#F8F6F0] font-medium'
                                      : 'text-[#F8F6F0]/80 hover:bg-[#1E261E]'
                                  }`
                                }
                              >
                                <span className="shrink-0">{item.icon}</span>
                                <span>{item.label}</span>
                              </NavLink>
                            ))}
                          </>
                        )}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            </motion.nav>
          )}
        </AnimatePresence>
      </header>

      {/* Contenu principal */}
      <main className="flex-1">{children}</main>

      {/* Pied de page dynamique à 6 zones */}
      <DynamicFooter />

      {/* Déclencheur automatique d'installation PWA */}
      <PWAInstallPrompt />

      {/* Recherche intelligente conversationnelle */}
      <SmartSearchModal
        open={smartSearchOpen}
        onClose={() => setSmartSearchOpen(false)}
      />

      {/* Indicateur discret hors connexion */}
      <OfflineBanner />
    </div>
  );
};
