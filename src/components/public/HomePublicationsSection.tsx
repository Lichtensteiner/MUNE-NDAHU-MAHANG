import React, { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Calendar, FileText, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { TEMPLE_EASE } from '../MotionPrimitives';
import { PostCommentsSection } from '../community/PostCommentsSection';
import { PostReactionBar } from '../community/PostReactionBar';
import { sanitizeMediaOrLocalUrl } from '../../services/cmsPublicService';
import { isValidCommunityUuid } from '../../services/communityService';
import type { ContentCategory, PostEngagementCounts, SiteContentItem } from '../../types/domain';
import { formatGabonDateTime } from '../../utils/formatters';

export const PUBLICATION_CATEGORY_LABELS: Partial<Record<ContentCategory, string>> = {
  news: 'Actualité',
  announcement: 'Annonce officielle',
  publication: 'Publication',
  faq: 'FAQ',
  service: 'Service autorisé',
  page_section: 'Section',
};

const EXCERPT_THRESHOLD = 190;

function getPublicationExcerpt(body: string, limit = EXCERPT_THRESHOLD): {
  text: string;
  isTruncated: boolean;
} {
  const clean = body.replace(/\s+/g, ' ').trim();
  if (clean.length <= limit) return { text: clean, isTruncated: false };
  const slice = clean.slice(0, limit);
  const lastSpace = slice.lastIndexOf(' ');
  const cut = lastSpace > limit * 0.6 ? slice.slice(0, lastSpace) : slice;
  return { text: `${cut.trimEnd()}…`, isTruncated: true };
}

interface PublicationImageFrameProps {
  src: string;
  alt: string;
  aspectClass?: string;
}

const PublicationImageFrame: React.FC<PublicationImageFrameProps> = ({
  src,
  alt,
  aspectClass = 'aspect-[16/10]',
}) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div
        className={`${aspectClass} bg-[#EFECE4] border-b border-[#DFDAD0] flex flex-col items-center justify-center gap-1.5 text-[#78655A]`}
      >
        <FileText className="w-6 h-6 text-[#A68438]" />
        <span className="text-[11px]">Image momentanément indisponible</span>
      </div>
    );
  }

  return (
    <div className={`${aspectClass} bg-[#111411] overflow-hidden`}>
      <img
        src={src}
        alt={alt}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
      />
    </div>
  );
};

interface HomePublicationsSectionProps {
  items: SiteContentItem[];
  engagement: Record<string, PostEngagementCounts>;
  onEngagementChange: (targetId: string, counts: PostEngagementCounts) => void;
  onSelect: (item: SiteContentItem) => void;
}

export const HomePublicationsSection: React.FC<HomePublicationsSectionProps> = ({
  items,
  engagement,
  onEngagementChange,
  onSelect,
}) => {
  if (items.length === 0) return null;

  return (
    <section className="space-y-6" aria-labelledby="home-publications-heading">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-[#DFDAD0] pb-4">
        <div>
          <p className="text-xs uppercase tracking-widest text-[#A68438]">
            Publications officielles
          </p>
          <h2
            id="home-publications-heading"
            className="mt-1 text-3xl font-serif font-semibold text-[#111411]"
          >
            Actualités &amp; Publications récentes
          </h2>
        </div>
        <Link
          to="/publications"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1B4332] hover:text-[#A68438] transition-colors shrink-0"
        >
          Toutes les publications <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {items.map((item) => {
          const safeImg = sanitizeMediaOrLocalUrl(item.image_url);
          const categoryLabel = PUBLICATION_CATEGORY_LABELS[item.category] ?? 'Publication';
          const dateValue = item.published_at ?? item.created_at;
          const excerpt = getPublicationExcerpt(item.body, EXCERPT_THRESHOLD);
          const canEngage = isValidCommunityUuid(item.id);

          return (
            <article
              key={item.id}
              className="group bg-[#FFFFFF] border border-[#DFDAD0] hover:border-[#A68438] rounded-xl overflow-hidden flex flex-col transition-colors"
            >
              {safeImg && (
                <button
                  type="button"
                  onClick={() => onSelect(item)}
                  className="block w-full text-left cursor-pointer focus:outline-none"
                  aria-label={`Ouvrir la publication : ${item.title}`}
                >
                  <PublicationImageFrame src={safeImg} alt={item.title} />
                </button>
              )}

              <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                <div className="space-y-2.5">
                  <p className="text-[11px] uppercase tracking-wider text-[#78655A] flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
                    <span className="text-[#A68438] font-medium">{categoryLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="w-3 h-3" aria-hidden="true" />
                      {formatGabonDateTime(dateValue)}
                    </span>
                  </p>

                  <h3 className="text-xl font-serif font-semibold text-[#111411] leading-snug">
                    {item.title}
                  </h3>

                  {item.subtitle && (
                    <p className="text-xs font-medium text-[#1B4332] leading-relaxed">
                      {item.subtitle}
                    </p>
                  )}

                  <p className="text-xs sm:text-sm text-[#5C4033] leading-relaxed">
                    {excerpt.text}
                  </p>
                </div>

                <div className="space-y-3 pt-2 border-t border-[#EFECE4]">
                  {canEngage && (
                    <PostReactionBar
                      targetType="site_content"
                      targetId={item.id}
                      counts={engagement[item.id]}
                      onCountsChange={(next) => onEngagementChange(item.id, next)}
                      onCommentClick={() => onSelect(item)}
                      compact
                    />
                  )}

                  <button
                    type="button"
                    onClick={() => onSelect(item)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1B4332] hover:text-[#A68438] transition-colors cursor-pointer w-fit"
                  >
                    {excerpt.isTruncated ? 'Lire la suite' : 'Consulter la publication'}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
};

interface PublicationDetailModalProps {
  item: SiteContentItem | null;
  onClose: () => void;
  engagement: Record<string, PostEngagementCounts>;
  onEngagementChange: (targetId: string, counts: PostEngagementCounts) => void;
  onCommentCountChange: (targetId: string, count: number) => void;
}

export const PublicationDetailModal: React.FC<PublicationDetailModalProps> = ({
  item,
  onClose,
  engagement,
  onEngagementChange,
  onCommentCountChange,
}) => {
  const safeImg = item ? sanitizeMediaOrLocalUrl(item.image_url) : null;

  return (
    <AnimatePresence>
      {item && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 bg-[#111411]/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 safe-top safe-bottom safe-x"
        >
          <motion.article
            role="dialog"
            aria-modal="true"
            aria-labelledby="publication-modal-title"
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.22, ease: TEMPLE_EASE }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[90dvh] overflow-y-auto bg-[#FFFFFF] border border-[#A68438]/50 rounded-2xl shadow-2xl"
          >
            <div className="px-6 py-4 border-b border-[#EFECE4] flex items-start justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <p className="text-[11px] uppercase tracking-wider text-[#A68438] tabular-nums">
                  {PUBLICATION_CATEGORY_LABELS[item.category] ?? 'Publication'} ·{' '}
                  {formatGabonDateTime(item.published_at ?? item.created_at)}
                </p>
                <h3
                  id="publication-modal-title"
                  className="text-2xl font-serif font-semibold text-[#111411]"
                >
                  {item.title}
                </h3>
                {item.subtitle && (
                  <p className="text-xs text-[#5C4033]">{item.subtitle}</p>
                )}
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fermer la publication"
                className="p-2 rounded-md hover:bg-[#EFECE4] text-[#111411] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {safeImg && (
              <div className="bg-[#111411] flex justify-center p-4">
                <img
                  src={safeImg}
                  alt={item.title}
                  referrerPolicy="no-referrer"
                  className="max-h-[55vh] w-auto max-w-full object-contain rounded-lg"
                />
              </div>
            )}

            <div className="p-6 sm:p-8 space-y-6">
              <div className="max-w-prose text-sm sm:text-[15px] text-[#5C4033] leading-relaxed whitespace-pre-line">
                {item.body}
              </div>

              {isValidCommunityUuid(item.id) && (
                <div className="space-y-4 pt-4 border-t border-[#EFECE4]">
                  <PostReactionBar
                    targetType="site_content"
                    targetId={item.id}
                    counts={engagement[item.id]}
                    onCountsChange={(next) => onEngagementChange(item.id, next)}
                  />
                  <PostCommentsSection
                    targetType="site_content"
                    targetId={item.id}
                    onTotalCountChange={(count) => onCommentCountChange(item.id, count)}
                  />
                </div>
              )}
            </div>
          </motion.article>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
