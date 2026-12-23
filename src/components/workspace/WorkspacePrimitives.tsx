import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Info,
  X,
} from 'lucide-react';

/**
 * Bandeau éditorial calme (1 seul point focal, sans dégradé artificiel ni surcharge).
 */
export const WorkspaceHeroHeader: React.FC<{
  kicker?: string;
  title: string;
  subtitle?: string;
  avatar?: React.ReactNode;
  actions?: React.ReactNode;
}> = ({ kicker, title, subtitle, avatar, actions }) => (
  <section className="bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
    <div className="flex items-start sm:items-center gap-4 min-w-0">
      {avatar && <div className="shrink-0">{avatar}</div>}
      <div className="space-y-1 min-w-0">
        {kicker && (
          <p className="text-xs font-medium text-[var(--ws-accent)] tracking-wide">
            {kicker}
          </p>
        )}
        <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-[var(--ws-text)] leading-tight">
          {title}
        </h2>
        {subtitle && (
          <p className="text-xs sm:text-sm text-[var(--ws-text-muted)] max-w-2xl leading-relaxed">
            {subtitle}
          </p>
        )}
      </div>
    </div>
    {actions && (
      <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
    )}
  </section>
);

/**
 * Bande horizontale d'indicateurs séparés par de fins filets (évite la répétition de cartes flottantes).
 */
export interface WorkspaceStatItem {
  label: string;
  value: string | number;
  detail?: string;
  icon?: React.ReactNode;
  onClick?: () => void;
}

export const WorkspaceStatRow: React.FC<{ items: WorkspaceStatItem[] }> = ({ items }) => {
  const colsClass =
    items.length <= 2
      ? 'sm:grid-cols-2'
      : items.length === 3
      ? 'sm:grid-cols-3'
      : 'sm:grid-cols-2 xl:grid-cols-4';

  return (
    <div
      className={`bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-2xl grid grid-cols-1 ${colsClass} divide-y sm:divide-y-0 sm:divide-x divide-[var(--ws-border)] overflow-hidden`}
    >
      {items.map((item) => {
        const content = (
          <>
            <div className="flex items-center justify-between gap-2 text-xs text-[var(--ws-text-subtle)]">
              <span className="truncate font-medium">{item.label}</span>
              {item.icon && (
                <span className="text-[var(--ws-accent)] shrink-0 opacity-85">{item.icon}</span>
              )}
            </div>
            <p className="font-serif text-2xl sm:text-3xl font-semibold text-[var(--ws-text)] tabular-nums mt-1.5 leading-none">
              {item.value}
            </p>
            {item.detail && (
              <p className="text-xs text-[var(--ws-text-muted)] mt-2 truncate">{item.detail}</p>
            )}
          </>
        );

        if (item.onClick) {
          return (
            <button
              key={item.label}
              type="button"
              onClick={item.onClick}
              className="text-left p-5 hover:bg-[var(--ws-surface-muted)]/60 transition-colors cursor-pointer"
            >
              {content}
            </button>
          );
        }

        return (
          <div key={item.label} className="p-5">
            {content}
          </div>
        );
      })}
    </div>
  );
};

/**
 * Conteneur de section plat à élévation unique.
 */
export const WorkspaceSectionCard: React.FC<{
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  noPadding?: boolean;
}> = ({ title, subtitle, action, children, className = '', noPadding = false }) => (
  <section
    className={`bg-[var(--ws-surface)] border border-[var(--ws-border)] rounded-2xl overflow-hidden ${className}`}
  >
    {(title || action) && (
      <div className="px-5 sm:px-6 py-4 border-b border-[var(--ws-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="min-w-0">
          {title && (
            <h3 className="font-serif text-lg sm:text-xl font-semibold text-[var(--ws-text)] leading-snug">
              {title}
            </h3>
          )}
          {subtitle && (
            <p className="text-xs text-[var(--ws-text-muted)] mt-0.5">{subtitle}</p>
          )}
        </div>
        {action && <div className="shrink-0 flex items-center gap-2">{action}</div>}
      </div>
    )}
    <div className={noPadding ? '' : 'p-5 sm:p-6'}>{children}</div>
  </section>
);

/**
 * Statut textuel sobre (sans pilule colorée) associant icône + libellé explicite.
 */
export const WorkspaceStatusText: React.FC<{
  tone: 'success' | 'warning' | 'danger' | 'neutral' | 'accent';
  label: string;
}> = ({ tone, label }) => {
  const toneStyles: Record<typeof tone, string> = {
    success: 'text-[#1B4332] dark:text-[#74C69D]',
    warning: 'text-[#8F6816] dark:text-[#E9C46A]',
    danger: 'text-[#8B261D] dark:text-[#F2A6A0]',
    neutral: 'text-[var(--ws-text-subtle)]',
    accent: 'text-[var(--ws-accent)]',
  };

  const Icon =
    tone === 'success'
      ? CheckCircle2
      : tone === 'warning'
      ? Clock
      : tone === 'danger'
      ? AlertTriangle
      : Info;

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${toneStyles[tone]}`}>
      <Icon className="w-3.5 h-3.5 shrink-0" />
      <span>{label}</span>
    </span>
  );
};

/**
 * État vide élégant avec icône discrète et appel à l'action éventuel.
 */
export const WorkspaceEmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="py-10 px-4 flex flex-col items-center justify-center text-center gap-2.5">
    <div className="w-11 h-11 rounded-xl bg-[var(--ws-surface-muted)] text-[var(--ws-text-subtle)] flex items-center justify-center">
      {icon}
    </div>
    <p className="font-serif text-lg font-semibold text-[var(--ws-text)]">{title}</p>
    <p className="text-xs text-[var(--ws-text-muted)] max-w-md leading-relaxed">{description}</p>
    {action && <div className="mt-2">{action}</div>}
  </div>
);

/**
 * Squelette de chargement respectant la géométrie des lignes.
 */
export const WorkspaceLoadingRows: React.FC<{ rows?: number }> = ({ rows = 4 }) => (
  <div className="divide-y divide-[var(--ws-border)]" aria-busy="true" aria-label="Chargement en cours">
    {Array.from({ length: rows }).map((_, i) => (
      <div key={i} className="py-3.5 flex items-center justify-between gap-4 animate-pulse">
        <div className="space-y-2 flex-1 max-w-sm">
          <div className="h-3.5 bg-[var(--ws-surface-muted)] rounded w-2/3" />
          <div className="h-2.5 bg-[var(--ws-surface-muted)] rounded w-1/2" />
        </div>
        <div className="h-6 bg-[var(--ws-surface-muted)] rounded w-20 shrink-0" />
      </div>
    ))}
  </div>
);

/**
 * Bannière de retour (succès / erreur / information) accessible et sobre.
 */
export const WorkspaceAlertBanner: React.FC<{
  tone: 'success' | 'error' | 'warning' | 'info';
  title?: string;
  message: string;
  onDismiss?: () => void;
  action?: React.ReactNode;
}> = ({ tone, title, message, onDismiss, action }) => {
  const styles: Record<typeof tone, string> = {
    success:
      'bg-[var(--ws-surface)] border-[#1B4332]/35 text-[#1B4332] dark:text-[#95D5B2]',
    error:
      'bg-[#FFF7F6] dark:bg-[#231414] border-[#8B261D]/35 text-[#8B261D] dark:text-[#F5B7B1]',
    warning:
      'bg-[#FBF8F1] dark:bg-[#211C12] border-[#A68438]/45 text-[#6F5317] dark:text-[#E7CA7C]',
    info:
      'bg-[var(--ws-surface)] border-[var(--ws-border)] text-[var(--ws-text)]',
  };

  const Icon =
    tone === 'success' ? CheckCircle2 : tone === 'error' || tone === 'warning' ? AlertTriangle : Info;

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`px-4 py-3.5 rounded-xl border text-xs flex items-start justify-between gap-3 ${styles[tone]}`}
    >
      <div className="flex items-start gap-2.5 min-w-0">
        <Icon className="w-4 h-4 shrink-0 mt-0.5" />
        <div className="space-y-0.5 min-w-0">
          {title && <p className="font-semibold">{title}</p>}
          <p className="leading-relaxed opacity-95">{message}</p>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {action}
        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Fermer le message"
            className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
};

/**
 * Contrôles de pagination tabulaires pour tableaux et listes.
 */
export const WorkspacePagination: React.FC<{
  page: number;
  totalPages: number;
  totalItems: number;
  onPageChange: (nextPage: number) => void;
}> = ({ page, totalPages, totalItems, onPageChange }) => {
  if (totalPages <= 1) return null;

  return (
    <div className="pt-4 mt-4 border-t border-[var(--ws-border)] flex flex-wrap items-center justify-between gap-3 text-xs text-[var(--ws-text-muted)]">
      <span className="tabular-nums">
        Page <strong className="text-[var(--ws-text)]">{page}</strong> sur{' '}
        <strong className="text-[var(--ws-text)]">{totalPages}</strong> · {totalItems} élément
        {totalItems > 1 ? 's' : ''}
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(Math.max(1, page - 1))}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--ws-border)] text-[var(--ws-text)] hover:bg-[var(--ws-surface-muted)] disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          Précédent
        </button>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[var(--ws-border)] text-[var(--ws-text)] hover:bg-[var(--ws-surface-muted)] disabled:opacity-45 cursor-pointer disabled:cursor-not-allowed"
        >
          Suivant
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
