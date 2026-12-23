import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import {
  ChevronDown,
  ChevronRight,
  ExternalLink,
  LogOut,
  Menu,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Sun,
  X,
} from 'lucide-react';
import type { SpaceId } from '../../config/permissions';
import { useAuth } from '../../contexts/AuthContext';
import { useTheme } from '../../contexts/ThemeContext';
import { CitragLogo } from '../CitragMedia';
import { MemberAvatar } from '../MemberAvatar';
import { TEMPLE_EASE } from '../MotionPrimitives';
import { SpaceSwitcher } from '../rbac/SpaceSwitcher';

export interface WorkspaceNavItem {
  id: string;
  label: string;
  icon: React.ReactNode;
  group: string;
  badge?: number;
  badgeTone?: 'accent' | 'neutral';
  description?: string;
}

export interface WorkspaceNavGroup {
  id: string;
  label: string;
  collapsible?: boolean;
  defaultOpen?: boolean;
}

export interface WorkspaceShellProps {
  spaceId: SpaceId;
  spaceLabel: string;
  spaceSubtitle: string;
  pageTitle: string;
  pageBreadcrumb?: string;
  navItems: WorkspaceNavItem[];
  navGroups?: WorkspaceNavGroup[];
  activeId: string;
  onSelect: (id: string) => void;
  onOpenProfile?: () => void;
  headerCenter?: React.ReactNode;
  headerActions?: React.ReactNode;
  footerLinks?: React.ReactNode;
  children: React.ReactNode;
}

const SIDEBAR_STORAGE_PREFIX = 'mune-sidebar-collapsed-';

export const WorkspaceShell: React.FC<WorkspaceShellProps> = ({
  spaceId,
  spaceLabel,
  spaceSubtitle,
  pageTitle,
  pageBreadcrumb,
  navItems,
  navGroups,
  activeId,
  onSelect,
  onOpenProfile,
  headerCenter,
  headerActions,
  footerLinks,
  children,
}) => {
  const { user, profile, signOut } = useAuth();
  const { themeMode, setThemeMode } = useTheme();
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(`${SIDEBAR_STORAGE_PREFIX}${spaceId}`) === '1';
    } catch {
      return false;
    }
  });
  const [mobileOpen, setMobileOpen] = useState(false);

  const orderedGroups: WorkspaceNavGroup[] = React.useMemo(() => {
    if (navGroups && navGroups.length > 0) return navGroups;
    const seen = new Set<string>();
    const out: WorkspaceNavGroup[] = [];
    for (const item of navItems) {
      if (!seen.has(item.group)) {
        seen.add(item.group);
        out.push({ id: item.group, label: item.group, collapsible: false, defaultOpen: true });
      }
    }
    return out;
  }, [navGroups, navItems]);

  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const grp of orderedGroups) {
      initial[grp.id] = grp.defaultOpen !== false;
    }
    return initial;
  });

  useEffect(() => {
    const activeItem = navItems.find((item) => item.id === activeId);
    if (activeItem) {
      setOpenGroups((prev) =>
        prev[activeItem.group] === false ? { ...prev, [activeItem.group]: true } : prev
      );
    }
  }, [activeId, navItems]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMobileOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(`${SIDEBAR_STORAGE_PREFIX}${spaceId}`, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const toggleGroup = (groupId: string) => {
    setOpenGroups((prev) => ({ ...prev, [groupId]: prev[groupId] === false }));
  };

  const cycleTheme = () => {
    setThemeMode(themeMode === 'ivory' ? 'dark' : themeMode === 'dark' ? 'auto' : 'ivory');
  };

  const isLightSidebar = spaceId === 'editor';
  const displayName =
    profile?.full_name || user?.email?.split('@')[0] || 'Utilisateur';

  const handleSelectItem = (id: string) => {
    onSelect(id);
    setMobileOpen(false);
  };

  const renderSidebarContent = (isCollapsed: boolean, isMobile: boolean) => (
    <div className="flex flex-col h-full select-none">
      {/* En-tête de marque */}
      <div
        className={`h-16 px-3.5 flex items-center border-b border-[var(--ws-sidebar-border)] shrink-0 ${
          isCollapsed ? 'justify-center' : 'justify-between gap-2'
        }`}
      >
        <Link
          to="/"
          title="Retour au site public MUNE NDAHU MAHANG"
          className={`flex items-center gap-2.5 min-w-0 group ${isCollapsed ? 'justify-center' : ''}`}
        >
          <CitragLogo className="w-8 h-8 shrink-0 transition-transform duration-200 group-hover:scale-105" />
          {!isCollapsed && (
            <div className="min-w-0">
              <p className="font-serif text-[13px] font-semibold tracking-tight text-[var(--ws-sidebar-text)] truncate leading-tight">
                MUNE NDAHU MAHANG
              </p>
              <p className="text-[11px] font-medium text-[var(--ws-sidebar-active-accent)] truncate leading-tight mt-0.5">
                {spaceLabel}
              </p>
            </div>
          )}
        </Link>

        {!isMobile && !isCollapsed && (
          <button
            type="button"
            onClick={toggleCollapsed}
            title="Réduire la barre latérale"
            aria-label="Réduire la barre latérale"
            className="p-1.5 rounded-lg text-[var(--ws-sidebar-muted)] hover:text-[var(--ws-sidebar-text)] hover:bg-[var(--ws-sidebar-surface)] transition-colors cursor-pointer shrink-0"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        )}

        {isMobile && (
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Fermer le menu"
            className="p-2 rounded-lg text-[var(--ws-sidebar-muted)] hover:text-[var(--ws-sidebar-text)] hover:bg-[var(--ws-sidebar-surface)] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        )}
      </div>

      {isCollapsed && !isMobile && (
        <div className="px-2 pt-2.5 flex justify-center">
          <button
            type="button"
            onClick={toggleCollapsed}
            title="Déplier la barre latérale"
            aria-label="Déplier la barre latérale"
            className="w-10 h-9 flex items-center justify-center rounded-lg text-[var(--ws-sidebar-muted)] hover:text-[var(--ws-sidebar-text)] hover:bg-[var(--ws-sidebar-surface)] transition-colors cursor-pointer"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Navigation principale */}
      <nav
        aria-label={`Navigation ${spaceLabel}`}
        className="flex-1 overflow-y-auto overscroll-contain px-2.5 py-4 space-y-5"
      >
        {orderedGroups.map((group) => {
          const items = navItems.filter((item) => item.group === group.id);
          if (items.length === 0) return null;
          const isOpen = isCollapsed ? true : openGroups[group.id] !== false;
          const groupUnread = items.reduce((sum, item) => sum + (item.badge ?? 0), 0);

          return (
            <div key={group.id} className="space-y-1">
              {!isCollapsed && (
                group.collapsible ? (
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.id)}
                    className="w-full px-2.5 py-1 flex items-center justify-between text-[11px] font-semibold tracking-wide text-[var(--ws-sidebar-muted)] hover:text-[var(--ws-sidebar-text)] transition-colors cursor-pointer"
                  >
                    <span className="truncate">{group.label}</span>
                    <span className="inline-flex items-center gap-1.5 shrink-0">
                      {!isOpen && groupUnread > 0 && (
                        <span className="tabular-nums text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[var(--ws-badge-bg)] text-[var(--ws-badge-text)]">
                          {groupUnread}
                        </span>
                      )}
                      <ChevronDown
                        className={`w-3.5 h-3.5 transition-transform duration-200 ${
                          isOpen ? '' : '-rotate-90'
                        }`}
                      />
                    </span>
                  </button>
                ) : (
                  <p className="px-2.5 pb-1 text-[11px] font-semibold tracking-wide text-[var(--ws-sidebar-muted)] truncate">
                    {group.label}
                  </p>
                )
              )}

              {isOpen && (
                <div className="space-y-0.5">
                  {items.map((item) => {
                    const active = item.id === activeId;
                    const badgeValue =
                      typeof item.badge === 'number' && item.badge > 0 ? item.badge : 0;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelectItem(item.id)}
                        title={isCollapsed ? item.label : undefined}
                        aria-current={active ? 'page' : undefined}
                        className={`relative w-full flex items-center rounded-lg text-[13px] font-medium transition-colors duration-150 cursor-pointer ${
                          isCollapsed
                            ? 'justify-center h-10 px-0'
                            : 'justify-between gap-2.5 min-h-[40px] px-2.5 py-2'
                        } ${
                          active
                            ? 'bg-[var(--ws-sidebar-active-bg)] text-[var(--ws-sidebar-active-text)]'
                            : 'text-[var(--ws-sidebar-muted)] hover:text-[var(--ws-sidebar-text)] hover:bg-[var(--ws-sidebar-surface)]'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`shrink-0 ${
                              active
                                ? 'text-[var(--ws-sidebar-active-accent)]'
                                : 'opacity-80'
                            }`}
                          >
                            {item.icon}
                          </span>
                          {!isCollapsed && (
                            <span className="truncate whitespace-nowrap">{item.label}</span>
                          )}
                        </span>

                        {!isCollapsed && badgeValue > 0 && (
                          <span
                            className={`shrink-0 tabular-nums text-[11px] font-semibold min-w-[20px] h-5 px-1.5 rounded-md inline-flex items-center justify-center ${
                              item.badgeTone === 'neutral'
                                ? 'bg-[var(--ws-sidebar-surface)] text-[var(--ws-sidebar-text)]'
                                : 'bg-[var(--ws-badge-bg)] text-[var(--ws-badge-text)]'
                            }`}
                          >
                            {badgeValue > 99 ? '99+' : badgeValue}
                          </span>
                        )}

                        {isCollapsed && badgeValue > 0 && (
                          <span className="absolute top-1.5 right-1.5 min-w-[14px] h-3.5 px-0.5 rounded-full bg-[var(--ws-badge-bg)] text-[var(--ws-badge-text)] text-[9px] font-bold leading-none inline-flex items-center justify-center tabular-nums">
                            {badgeValue > 9 ? '9+' : badgeValue}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {/* Liens complémentaires & Pied de barre latérale */}
      <div className="p-3 border-t border-[var(--ws-sidebar-border)] space-y-2 shrink-0">
        {footerLinks && !isCollapsed && (
          <div className="space-y-1 pb-2 border-b border-[var(--ws-sidebar-border)]">
            {footerLinks}
          </div>
        )}

        <Link
          to="/"
          title="Site public"
          className={`flex items-center gap-2.5 px-2.5 min-h-[38px] rounded-lg text-xs font-medium text-[var(--ws-sidebar-muted)] hover:text-[var(--ws-sidebar-text)] hover:bg-[var(--ws-sidebar-surface)] transition-colors ${
            isCollapsed ? 'justify-center px-0' : ''
          }`}
        >
          <ExternalLink className="w-4 h-4 shrink-0" />
          {!isCollapsed && <span className="truncate">Site public</span>}
        </Link>

        {/* Profil utilisateur & déconnexion */}
        <div
          className={`flex items-center gap-2 pt-1 ${
            isCollapsed ? 'flex-col justify-center' : 'justify-between'
          }`}
        >
          <button
            type="button"
            onClick={() => {
              if (onOpenProfile) {
                onOpenProfile();
                setMobileOpen(false);
              }
            }}
            disabled={!onOpenProfile}
            title={isCollapsed ? displayName : 'Mon profil'}
            className={`flex items-center gap-2.5 min-w-0 flex-1 rounded-lg px-2 py-1.5 text-left transition-colors ${
              onOpenProfile ? 'hover:bg-[var(--ws-sidebar-surface)] cursor-pointer' : ''
            } ${isCollapsed ? 'justify-center px-0 flex-none' : ''}`}
          >
            <MemberAvatar
              src={profile?.avatar_url}
              name={profile?.full_name}
              email={profile?.email ?? user?.email}
              size="sm"
            />
            {!isCollapsed && (
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-semibold text-[var(--ws-sidebar-text)] truncate leading-snug">
                  {displayName}
                </span>
                <span className="block text-[11px] text-[var(--ws-sidebar-muted)] truncate leading-snug">
                  {spaceSubtitle}
                </span>
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => void signOut()}
            title="Se déconnecter"
            aria-label="Se déconnecter"
            className="w-9 h-9 shrink-0 inline-flex items-center justify-center rounded-lg text-[var(--ws-sidebar-muted)] hover:text-[#FCA5A5] hover:bg-[var(--ws-sidebar-surface)] transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div
      data-space={spaceId}
      className="workspace-theme min-h-[100dvh] flex overflow-x-clip transition-colors duration-200"
    >
      {/* Barre latérale ordinateur */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 bg-[var(--ws-sidebar-bg)] border-r border-[var(--ws-sidebar-border)] transition-[width] duration-200 sticky top-0 h-[100dvh] ${
          collapsed ? 'w-[72px]' : 'w-[264px]'
        }`}
      >
        {renderSidebarContent(collapsed, false)}
      </aside>

      {/* Tiroir mobile / tablette */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 bg-black/55 backdrop-blur-[2px]"
              onClick={() => setMobileOpen(false)}
            />
            <motion.aside
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.22, ease: TEMPLE_EASE }}
              className="relative z-10 w-[284px] max-w-[86vw] h-[100dvh] bg-[var(--ws-sidebar-bg)] border-r border-[var(--ws-sidebar-border)] flex flex-col shadow-2xl"
            >
              {renderSidebarContent(false, true)}
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      {/* Colonne principale */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Barre supérieure contextuelle (<= 60px pour respecter le plafond mobile) */}
        <header className="sticky top-0 z-30 h-14 sm:h-16 safe-top bg-[var(--ws-surface)]/95 backdrop-blur border-b border-[var(--ws-border)] px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Ouvrir la navigation"
              className="lg:hidden w-10 h-10 shrink-0 inline-flex items-center justify-center rounded-lg border border-[var(--ws-border)] text-[var(--ws-text)] hover:bg-[var(--ws-surface-muted)] cursor-pointer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              {pageBreadcrumb && (
                <div className="hidden sm:flex items-center gap-1 text-[11px] text-[var(--ws-text-subtle)] truncate">
                  <span className="truncate">{spaceLabel}</span>
                  <ChevronRight className="w-3 h-3 shrink-0" />
                  <span className="truncate">{pageBreadcrumb}</span>
                </div>
              )}
              <h1 className="font-serif text-lg sm:text-xl font-semibold text-[var(--ws-text)] truncate leading-tight">
                {pageTitle}
              </h1>
            </div>
          </div>

          {headerCenter && (
            <div className="hidden md:flex flex-1 justify-center max-w-md min-w-0">
              {headerCenter}
            </div>
          )}

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div className="hidden sm:block">
              <SpaceSwitcher variant={isLightSidebar ? 'light' : 'light'} />
            </div>
            {headerActions}
            <button
              type="button"
              onClick={cycleTheme}
              title="Changer de thème d’affichage"
              aria-label="Changer de thème d’affichage"
              className="w-9 h-9 shrink-0 inline-flex items-center justify-center rounded-lg border border-[var(--ws-border)] text-[var(--ws-text-muted)] hover:text-[var(--ws-text)] hover:bg-[var(--ws-surface-muted)] transition-colors cursor-pointer"
            >
              {themeMode === 'dark' ? (
                <Moon className="w-4 h-4" />
              ) : themeMode === 'auto' ? (
                <Monitor className="w-4 h-4" />
              ) : (
                <Sun className="w-4 h-4" />
              )}
            </button>
          </div>
        </header>

        {/* Contenu de l’espace */}
        <main className="flex-1 min-w-0 w-full px-4 sm:px-6 lg:px-8 py-5 sm:py-7 safe-bottom">
          <div className="max-w-[1400px] mx-auto w-full space-y-6">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
};
