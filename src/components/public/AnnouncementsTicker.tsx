import React, { useEffect, useMemo, useState } from 'react';
import { Megaphone, Pause, Play } from 'lucide-react';
import { filterTickerAnnouncements } from '../../services/cmsPublicService';
import type { ContentCategory, SiteContentItem } from '../../types/domain';

const TICKER_CATEGORY_LABELS: Partial<Record<ContentCategory, string>> = {
  news: 'Actualité',
  announcement: 'Annonce',
  publication: 'Publication',
  faq: 'FAQ',
};

function buildShortPreview(text: string, maxLen = 78): string {
  const normalized = text.replace(/\s+/g, ' ').trim();
  if (normalized.length <= maxLen) return normalized;
  return `${normalized.slice(0, maxLen).trimEnd()}…`;
}

interface AnnouncementsTickerProps {
  items: SiteContentItem[];
  onSelect: (item: SiteContentItem) => void;
}

export const AnnouncementsTicker: React.FC<AnnouncementsTickerProps> = ({
  items,
  onSelect,
}) => {
  const [userPaused, setUserPaused] = useState(false);
  const [interactionPaused, setInteractionPaused] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setPrefersReducedMotion(mq.matches);
    const handleChange = (event: MediaQueryListEvent) => {
      setPrefersReducedMotion(event.matches);
    };
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  const tickerItems = useMemo(() => filterTickerAnnouncements(items, 12), [items]);

  if (tickerItems.length === 0) return null;

  const isPaused = userPaused || interactionPaused || prefersReducedMotion;
  const durationSeconds = Math.max(26, tickerItems.length * 11);

  const renderGroup = (isDuplicate: boolean) => (
    <div
      aria-hidden={isDuplicate || undefined}
      className="flex items-center shrink-0 pr-8 gap-8"
    >
      {tickerItems.map((item) => {
        const preview = buildShortPreview(item.subtitle?.trim() || item.body, 74);
        const categoryLabel = TICKER_CATEGORY_LABELS[item.category] ?? 'Information';
        return (
          <button
            key={isDuplicate ? `dup-${item.id}` : item.id}
            type="button"
            tabIndex={isDuplicate ? -1 : 0}
            onClick={() => onSelect(item)}
            className="group inline-flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 cursor-pointer focus:outline-none focus-visible:underline"
          >
            <span className="text-[10px] uppercase tracking-widest text-[#E0C170] font-semibold">
              {categoryLabel}
            </span>
            <span className="text-xs sm:text-[13px] font-medium text-[#F8F6F0] group-hover:text-[#E0C170] transition-colors">
              {item.title}
            </span>
            {preview && (
              <span className="text-xs text-[#F8F6F0]/72 hidden sm:inline">
                — {preview}
              </span>
            )}
            <span className="text-[#A68438]/70 pl-5" aria-hidden="true">
              ·
            </span>
          </button>
        );
      })}
    </div>
  );

  return (
    <section
      aria-label="Bandeau d’annonces et publications récentes"
      className="bg-[#1B4332] text-[#F8F6F0] border-b border-[#A68438]/35"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-8 h-11 flex items-center gap-3">
        <div className="flex items-center gap-2 shrink-0 pr-3 border-r border-[#F8F6F0]/20">
          <Megaphone className="w-3.5 h-3.5 text-[#E0C170]" aria-hidden="true" />
          <span className="text-[10px] sm:text-[11px] font-semibold uppercase tracking-widest text-[#E0C170] whitespace-nowrap">
            Annonces
          </span>
        </div>

        <div
          className="citrag-ticker-viewport flex-1 overflow-hidden min-w-0"
          onMouseEnter={() => setInteractionPaused(true)}
          onMouseLeave={() => setInteractionPaused(false)}
          onTouchStart={() => setInteractionPaused(true)}
          onTouchEnd={() => setInteractionPaused(false)}
          onTouchCancel={() => setInteractionPaused(false)}
          onFocusCapture={() => setInteractionPaused(true)}
          onBlurCapture={() => setInteractionPaused(false)}
        >
          <div
            className="citrag-ticker-track"
            data-paused={isPaused ? 'true' : 'false'}
            style={{ '--ticker-duration': `${durationSeconds}s` } as React.CSSProperties}
          >
            {renderGroup(false)}
            {!prefersReducedMotion && renderGroup(true)}
          </div>
        </div>

        {!prefersReducedMotion && (
          <button
            type="button"
            onClick={() => setUserPaused((prev) => !prev)}
            aria-pressed={userPaused}
            aria-label={
              userPaused
                ? 'Reprendre le défilement des annonces'
                : 'Mettre en pause le défilement des annonces'
            }
            title={userPaused ? 'Reprendre' : 'Pause'}
            className="shrink-0 inline-flex items-center justify-center w-7 h-7 rounded border border-[#F8F6F0]/25 text-[#F8F6F0] hover:bg-[#F8F6F0]/10 transition-colors cursor-pointer"
          >
            {userPaused ? (
              <Play className="w-3 h-3 fill-current" />
            ) : (
              <Pause className="w-3 h-3 fill-current" />
            )}
          </button>
        )}
      </div>
    </section>
  );
};
