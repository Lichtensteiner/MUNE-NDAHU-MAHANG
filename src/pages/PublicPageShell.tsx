import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ArrowRight,
  Calendar,
  ChevronDown,
  Compass,
  Expand,
  Mail,
  MapPin,
  Phone,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  CitragLogo,
  NgombiHarpPhoto,
  OFFICIAL_ASSETS,
  PapaEliOriginalPhoto,
} from '../components/CitragMedia';
import { GoogleAuthButton } from '../components/GoogleAuthButton';
import { ParallaxFrame, ScrollReveal, TEMPLE_EASE } from '../components/MotionPrimitives';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { RichTextRenderer } from '../components/RichTextRenderer';
import { TempleMapSection } from '../components/TempleMapSection';
import { useAuth } from '../contexts/AuthContext';
import { useSiteConfig } from '../contexts/SiteConfigContext';
import { normalizeLanguageCode } from '../i18n/config';
import {
  fetchHomeFeaturedMedia,
  fetchHomePublications,
  fetchPublishedContents,
  fetchPublishedEvents,
  fetchPublishedMedia,
  sanitizeMediaOrLocalUrl,
} from '../services/cmsPublicService';
import {
  MEDIA_CATEGORY_LABELS,
  isOfficialBoardMediaItem,
} from '../services/mediaStorageService';
import { submitSupportRequest } from '../services/platformService';
import { supabase } from '../services/supabaseClient';
import {
  fetchPublishedTranslations,
  resolveTranslatedFields,
} from '../services/translationService';
import { AnnouncementsTicker } from '../components/public/AnnouncementsTicker';
import {
  HomePublicationsSection,
  PublicationDetailModal,
} from '../components/public/HomePublicationsSection';
import { CommunityReviewsSection } from '../components/community/CommunityReviewsSection';
import { PostCommentsSection } from '../components/community/PostCommentsSection';
import { PostReactionBar } from '../components/community/PostReactionBar';
import {
  fetchPostEngagementCounts,
  isValidCommunityUuid,
} from '../services/communityService';
import type {
  ContentTranslation,
  HomeSectionSlot,
  MediaCategory,
  MediaItem,
  PostEngagementCounts,
  SiteContentItem,
  TempleEvent,
} from '../types/domain';
import { formatGabonDateTime } from '../utils/formatters';
import { getRichTextPreviewExcerpt } from '../utils/richText';

export type PublicPageKey =
  | 'accueil'
  | 'temple'
  | 'tradition'
  | 'papa-eli'
  | 'mission'
  | 'activites'
  | 'comment-consulter'
  | 'visiteurs-etranger'
  | 'services'
  | 'galerie'
  | 'videos'
  | 'publications'
  | 'actualites'
  | 'calendrier'
  | 'evenements'
  | 'annonces'
  | 'faq'
  | 'contact';

interface PublicPageShellProps {
  page: PublicPageKey;
}

const SECTION_IMAGES = {
  accueilHero: '/src/assets/images/gabon_river_mist_hero_1797519133130.jpg',
  temple: '/src/assets/images/ntoum_sanctuary_pavilion_1797515991533.jpg',
  tradition: '/src/assets/images/culture_transmission_editorial_1797519133530.jpg',
  mission: '/src/assets/images/estuaire_courtyard_nature_1797515992935.jpg',
  activites: '/src/assets/images/community_gathering_pavilion_1797519134167.jpg',
  evenements: '/src/assets/images/ntoum_calendar_events_banner_1797519134086.jpg',
  contact: '/src/assets/images/ntoum_estuaire_road_location_1797519134101.jpg',
  forestCanopy: '/src/assets/images/gabon_forest_canopy_1797515993307.jpg',
};

export const PublicPageShell: React.FC<PublicPageShellProps> = ({ page }) => {
  const { t, i18n } = useTranslation();
  const activeLang = normalizeLanguageCode(i18n.language);
  const { user, signOut } = useAuth();
  const { isFeatureEnabled, getSetting } = useSiteConfig();
  const [heroAuthError, setHeroAuthError] = useState<string | null>(null);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [contactSent, setContactSent] = useState(false);
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactMessage, setContactMessage] = useState('');
  const [contactSubmitting, setContactSubmitting] = useState(false);
  const [contactError, setContactError] = useState<string | null>(null);
  const [dynamicContents, setDynamicContents] = useState<SiteContentItem[]>([]);
  const [dynamicEvents, setDynamicEvents] = useState<TempleEvent[]>([]);
  const [dynamicMedia, setDynamicMedia] = useState<MediaItem[]>([]);
  const [contentTranslations, setContentTranslations] = useState<ContentTranslation[]>([]);
  const [eventTranslations, setEventTranslations] = useState<ContentTranslation[]>([]);
  const [mediaTranslations, setMediaTranslations] = useState<ContentTranslation[]>([]);
  const [lightboxItem, setLightboxItem] = useState<{
    id: string;
    title: string;
    subtitle: string;
    descriptionHtml?: string | null;
    type: 'papa' | 'ngombi' | 'img';
    src?: string;
    altText?: string;
    categoryLabel?: string;
    publishedAt?: string;
  } | null>(null);
  const [selectedHomePublication, setSelectedHomePublication] = useState<MediaItem | null>(null);
  const [homePublications, setHomePublications] = useState<SiteContentItem[]>([]);
  const [selectedSiteContent, setSelectedSiteContent] = useState<SiteContentItem | null>(null);
  const [mediaEngagement, setMediaEngagement] = useState<Record<string, PostEngagementCounts>>({});
  const [contentEngagement, setContentEngagement] = useState<Record<string, PostEngagementCounts>>({});
  const [expandedCommentsId, setExpandedCommentsId] = useState<string | null>(null);
  const [mediaLoaded, setMediaLoaded] = useState(false);

  const handleMediaCommentCountChange = useCallback((targetId: string, count: number) => {
    setMediaEngagement((prev) => {
      const existing = prev[targetId] ?? {
        target_id: targetId,
        like_count: 0,
        comment_count: 0,
        liked_by_me: false,
      };
      if (existing.comment_count === count) return prev;
      return { ...prev, [targetId]: { ...existing, comment_count: count } };
    });
  }, []);

  const handleContentCommentCountChange = useCallback((targetId: string, count: number) => {
    setContentEngagement((prev) => {
      const existing = prev[targetId] ?? {
        target_id: targetId,
        like_count: 0,
        comment_count: 0,
        liked_by_me: false,
      };
      if (existing.comment_count === count) return prev;
      return { ...prev, [targetId]: { ...existing, comment_count: count } };
    });
  }, []);

  const loadPublishedMediaForPage = useCallback(async () => {
    if (page === 'accueil') {
      return fetchHomeFeaturedMedia();
    }
    if (page !== 'galerie' && page !== 'videos') return [];
    return fetchPublishedMedia(page === 'videos' ? 'video' : 'photo');
  }, [page]);

  useEffect(() => {
    let active = true;
    const categoryMap: Partial<Record<PublicPageKey, SiteContentItem['category']>> = {
      actualites: 'news',
      annonces: 'announcement',
      publications: 'publication',
      services: 'service',
      faq: 'faq',
    };
    const cat = categoryMap[page];
    const refreshContentsForPage = () => {
      if (cat) {
        void fetchPublishedContents(cat).then((rows) => {
          if (active) setDynamicContents(rows);
        });
      } else {
        setDynamicContents([]);
      }
      if (page === 'accueil') {
        void fetchHomePublications().then((rows) => {
          if (active) setHomePublications(rows);
        });
      } else {
        setHomePublications([]);
      }
    };

    refreshContentsForPage();

    if (page === 'evenements' || page === 'calendrier') {
      fetchPublishedEvents().then((rows) => {
        if (active) setDynamicEvents(rows);
      });
    } else {
      setDynamicEvents([]);
    }

    let mediaChannel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
    if (page === 'accueil' || page === 'galerie' || page === 'videos') {
      setMediaLoaded(false);
      void loadPublishedMediaForPage()
        .then((rows) => {
          if (active) {
            setDynamicMedia(rows);
            setMediaLoaded(true);
          }
        })
        .catch(() => {
          if (active) setMediaLoaded(true);
        });

      if (supabase) {
        mediaChannel = supabase
          .channel(`public-media-sync-${page}`)
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'media_items' },
            () => {
              void loadPublishedMediaForPage().then((rows) => {
                if (active) setDynamicMedia(rows);
              });
            }
          )
          .subscribe();
      }
    } else {
      setDynamicMedia([]);
    }

    let contentSyncTimer: number | null = null;
    const scheduleContentSync = () => {
      if (contentSyncTimer !== null) window.clearTimeout(contentSyncTimer);
      contentSyncTimer = window.setTimeout(() => {
        refreshContentsForPage();
      }, 250);
    };

    let contentChannel: ReturnType<NonNullable<typeof supabase>['channel']> | null = null;
    if (supabase && (page === 'accueil' || cat)) {
      contentChannel = supabase
        .channel(`public-site-contents-sync-${page}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'site_contents' },
          scheduleContentSync
        )
        .subscribe();
    }

    const handleVisibilityOrOnline = () => {
      if (document.visibilityState === 'visible') {
        scheduleContentSync();
      }
    };
    if (page === 'accueil' || cat) {
      document.addEventListener('visibilitychange', handleVisibilityOrOnline);
      window.addEventListener('online', handleVisibilityOrOnline);
    }

    return () => {
      active = false;
      if (contentSyncTimer !== null) window.clearTimeout(contentSyncTimer);
      if (mediaChannel && supabase) {
        void supabase.removeChannel(mediaChannel);
      }
      if (contentChannel && supabase) {
        void supabase.removeChannel(contentChannel);
      }
      document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      window.removeEventListener('online', handleVisibilityOrOnline);
    };
  }, [loadPublishedMediaForPage, page]);

  useEffect(() => {
    let active = true;
    if (activeLang === 'fr') {
      setContentTranslations([]);
      setEventTranslations([]);
      setMediaTranslations([]);
      return;
    }

    if (dynamicContents.length > 0) {
      fetchPublishedTranslations('site_content', activeLang).then((rows) => {
        if (active) setContentTranslations(rows);
      });
    }
    if (dynamicEvents.length > 0) {
      fetchPublishedTranslations('temple_event', activeLang).then((rows) => {
        if (active) setEventTranslations(rows);
      });
    }
    if (dynamicMedia.length > 0) {
      fetchPublishedTranslations('media_item', activeLang).then((rows) => {
        if (active) setMediaTranslations(rows);
      });
    }

    return () => {
      active = false;
    };
  }, [activeLang, dynamicContents.length, dynamicEvents.length, dynamicMedia.length]);

  // Chargement groupé des compteurs communautaires (J'aime + commentaires) fiables depuis Supabase
  const refreshMediaEngagement = useCallback(async () => {
    const ids = dynamicMedia.map((m) => m.id).filter(isValidCommunityUuid);
    if (ids.length === 0) {
      setMediaEngagement({});
      return;
    }
    const res = await fetchPostEngagementCounts('media_item', ids);
    setMediaEngagement(res.map);
  }, [dynamicMedia]);

  const refreshContentEngagement = useCallback(async () => {
    const sourceItems =
      page === 'accueil'
        ? homePublications
        : page === 'publications' || page === 'actualites'
        ? dynamicContents
        : [];
    const ids = sourceItems.map((c) => c.id).filter(isValidCommunityUuid);
    if (ids.length === 0) {
      setContentEngagement({});
      return;
    }
    const res = await fetchPostEngagementCounts('site_content', ids);
    setContentEngagement(res.map);
  }, [dynamicContents, homePublications, page]);

  useEffect(() => {
    void refreshMediaEngagement();
  }, [refreshMediaEngagement, user?.id]);

  useEffect(() => {
    void refreshContentEngagement();
  }, [refreshContentEngagement, user?.id]);

  useEffect(() => {
    if (!supabase) return;
    if (
      page !== 'accueil' &&
      page !== 'galerie' &&
      page !== 'videos' &&
      page !== 'publications' &&
      page !== 'actualites'
    ) {
      return;
    }
    const channel = supabase
      .channel(`public-engagement-${page}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'post_likes' }, () => {
        if (page === 'accueil') {
          void refreshMediaEngagement();
          void refreshContentEngagement();
        } else if (page === 'publications' || page === 'actualites') {
          void refreshContentEngagement();
        } else {
          void refreshMediaEngagement();
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'post_comments' }, () => {
        if (page === 'accueil') {
          void refreshMediaEngagement();
          void refreshContentEngagement();
        } else if (page === 'publications' || page === 'actualites') {
          void refreshContentEngagement();
        } else {
          void refreshMediaEngagement();
        }
      })
      .subscribe();

    return () => {
      void supabase?.removeChannel(channel);
    };
  }, [page, refreshContentEngagement, refreshMediaEngagement]);

  if (page === 'accueil') {
    const slotMap = new Map<HomeSectionSlot, MediaItem>();
    for (const item of dynamicMedia) {
      if (item.home_section_slot && item.home_section_slot !== 'featured_gallery') {
        if (!slotMap.has(item.home_section_slot)) {
          slotMap.set(item.home_section_slot, item);
        }
      }
    }

    const getSlotImage = (slot: HomeSectionSlot, fallbackUrl: string) => {
      const record = slotMap.get(slot);
      return sanitizeMediaOrLocalUrl(record?.media_url) ?? fallbackUrl;
    };

    const getSlotAlt = (slot: HomeSectionSlot, fallbackAlt: string) =>
      slotMap.get(slot)?.alt_text?.trim() || fallbackAlt;

    const heroPapaRecord = slotMap.get('hero_papa_eli');
    const heroPapaUrl = sanitizeMediaOrLocalUrl(heroPapaRecord?.media_url);
    const useCustomHeroPapa = Boolean(heroPapaUrl && heroPapaUrl !== OFFICIAL_ASSETS.accueilRef);

    const ngombiRecord = slotMap.get('section_ngombi');
    const ngombiUrl = sanitizeMediaOrLocalUrl(ngombiRecord?.media_url);
    const useCustomNgombi = Boolean(ngombiUrl && ngombiUrl !== OFFICIAL_ASSETS.accueilRef);

    const featuredPublications = dynamicMedia.filter(
      (item) => !item.home_section_slot || item.home_section_slot === 'featured_gallery'
    );

    return (
      <div>
        {/* Bannière d'accueil immersive avec paysage gabonais en parallaxe et intro progressive */}
        <section className="relative bg-[#111411] text-[#F8F6F0] overflow-hidden border-b border-[#253B2F]">
          <ParallaxFrame className="absolute inset-0 opacity-35">
            <img
              src={getSlotImage('hero_banner', SECTION_IMAGES.accueilHero)}
              alt={getSlotAlt('hero_banner', 'Paysage naturel gabonais à l’aube dans l’Estuaire')}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </ParallaxFrame>
          <div className="absolute inset-0 bg-gradient-to-r from-[#111411] via-[#111411]/85 to-[#111411]/60" />

          <div className="relative max-w-7xl mx-auto px-4 sm:px-8 py-12 sm:py-16 lg:py-20">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center">
              <motion.div
                initial="hidden"
                animate="visible"
                variants={{
                  hidden: {},
                  visible: { transition: { staggerChildren: 0.1 } },
                }}
                className="lg:col-span-7 space-y-5"
              >
                <motion.div
                  variants={{
                    hidden: { opacity: 0, scale: 0.92 },
                    visible: { opacity: 1, scale: 1, transition: { duration: 0.5, ease: TEMPLE_EASE } },
                  }}
                  className="flex items-center gap-3 sm:gap-4 min-w-0"
                >
                  <CitragLogo className="w-14 h-14 sm:w-20 sm:h-20 shrink-0" />
                  <div className="text-xs space-y-0.5 min-w-0">
                    <p className="uppercase tracking-widest text-[#A68438] font-medium">
                      {t('home.badge')}
                    </p>
                    <p className="text-[#F8F6F0]/85">
                      {t('common.location')}
                    </p>
                  </div>
                </motion.div>

                <motion.h1
                  variants={{
                    hidden: { opacity: 0, y: 14 },
                    visible: { opacity: 1, y: 0, transition: { duration: 0.5, ease: TEMPLE_EASE } },
                  }}
                  className="text-3xl sm:text-5xl lg:text-6xl font-serif font-semibold leading-[1.08] text-[#F8F6F0] break-words"
                >
                  MUNE NDAHU MAHANG
                </motion.h1>
                <p className="text-xs uppercase tracking-widest text-[#F8F6F0]/80">
                  {t('footer.institutionLabel')} C.I.T.R.A.B.
                </p>

                <motion.p
                  variants={{
                    hidden: { opacity: 0, y: 10 },
                    visible: { opacity: 1, y: 0, transition: { duration: 0.45, ease: TEMPLE_EASE } },
                  }}
                  className="font-serif italic text-xl text-[#A68438]"
                >
                  {activeLang === 'fr'
                    ? getSetting('temple_slogan', t('home.quote'))
                    : t('home.quote')}
                </motion.p>

                <motion.p
                  variants={{
                    hidden: { opacity: 0, y: 10 },
                    visible: { opacity: 1, y: 0, transition: { duration: 0.45, ease: TEMPLE_EASE } },
                  }}
                  className="text-sm sm:text-base text-[#F8F6F0]/85 max-w-xl leading-relaxed"
                >
                  {t('home.subtitle')}
                </motion.p>

                <motion.div
                  variants={{
                    hidden: { opacity: 0, y: 10 },
                    visible: { opacity: 1, y: 0, transition: { duration: 0.4, ease: TEMPLE_EASE } },
                  }}
                  className="space-y-3 pt-2"
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <Link
                      to="/temple"
                      className="inline-flex items-center gap-2 px-5 py-3 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] border border-[#A68438]/50 rounded-md hover:bg-[#143326] transition-colors"
                    >
                      {t('home.ctaTemple')}
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                    <Link
                      to="/comment-consulter"
                      className="inline-flex items-center gap-2 px-5 py-3 text-xs font-medium border border-[#F8F6F0]/30 text-[#F8F6F0] rounded-md hover:bg-[#F8F6F0]/10 transition-colors"
                    >
                      <Compass className="w-3.5 h-3.5 text-[#A68438]" />
                      {t('home.ctaConsult')}
                    </Link>
                    <PWAInstallButton variant="hero" />
                  </div>

                  {!user ? (
                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      <GoogleAuthButton
                        redirectTo="/espace-membre"
                        size="sm"
                        variant="light"
                        label="Continuer avec Google"
                        onError={(msg) => setHeroAuthError(msg)}
                      />
                      <Link
                        to="/connexion"
                        className="px-3.5 py-2 text-xs font-medium border border-[#A68438]/55 text-[#F8F6F0] rounded-md hover:bg-[#1B4332]/40 transition-colors"
                      >
                        Se connecter
                      </Link>
                      <Link
                        to="/inscription"
                        className="px-3.5 py-2 text-xs font-medium text-[#F8F6F0]/85 hover:text-[#A68438] transition-colors"
                      >
                        Créer un compte
                      </Link>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2.5 pt-1">
                      <Link
                        to="/espace-membre"
                        className="px-4 py-2 text-xs font-medium bg-[#A68438] text-[#111411] rounded-md hover:bg-[#B89548] transition-colors"
                      >
                        Accéder à Mon espace membre
                      </Link>
                      <button
                        type="button"
                        onClick={() => void signOut()}
                        className="px-3.5 py-2 text-xs font-medium border border-[#F8F6F0]/30 text-[#F8F6F0] rounded-md hover:bg-[#F8F6F0]/10 transition-colors cursor-pointer"
                      >
                        Déconnexion
                      </button>
                    </div>
                  )}

                  {heroAuthError && (
                    <p className="text-xs text-[#F2B8B5] max-w-lg leading-relaxed">
                      {heroAuthError}
                    </p>
                  )}
                </motion.div>
              </motion.div>

              <motion.div
                initial={{ opacity: 0, scale: 0.97 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ duration: 0.6, delay: 0.15, ease: TEMPLE_EASE }}
                className="lg:col-span-5"
              >
                <div className="rounded-xl overflow-hidden border border-[#A68438]/40 bg-[#161B16] shadow-xl">
                  {useCustomHeroPapa && heroPapaUrl ? (
                    <div className="aspect-[5/4] overflow-hidden bg-[#111411]">
                      <img
                        src={heroPapaUrl}
                        alt={getSlotAlt('hero_papa_eli', 'Photographie officielle avec Papa Eli')}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ) : (
                    <PapaEliOriginalPhoto className="w-full" />
                  )}
                  <div className="p-4 border-t border-[#253B2F] flex flex-wrap items-center justify-between gap-2 text-xs text-[#F8F6F0]/80">
                    <span>{heroPapaRecord?.title ?? 'Photographie officielle avec Papa Eli'}</span>
                    <Link to="/papa-eli" className="text-[#A68438] hover:underline whitespace-nowrap">
                      Parcours officiel →
                    </Link>
                  </div>
                </div>
              </motion.div>
            </div>
          </div>
        </section>

        {/* Bandeau défilant d'annonces & publications récentes (source unique : site_contents) */}
        <AnnouncementsTicker
          items={homePublications}
          onSelect={(item) => setSelectedSiteContent(item)}
        />

        {/* Corps éditorial de la page d'accueil */}
        <div className="max-w-7xl mx-auto px-4 sm:px-8 py-14 space-y-16">
          {/* 4 cartes de découverte avec images dédiées et zoom doux au survol */}
          <ScrollReveal>
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                <div>
                  <p className="text-xs uppercase tracking-widest text-[#A68438]">
                    Découvrir le C.I.T.R.A.B.
                  </p>
                  <h2 className="mt-1 text-3xl font-serif font-semibold text-[#111411]">
                    Le sanctuaire, ses activités et ses événements
                  </h2>
                </div>
                <p className="text-xs text-[#5C4033] max-w-sm">
                  Tous les textes traditionnels, tarifs et calendriers sont publiés uniquement après validation de Papa Eli.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                {[
                  {
                    slot: 'card_temple' as HomeSectionSlot,
                    title: slotMap.get('card_temple')?.title ?? 'Le Temple à Ntoum',
                    desc:
                      getRichTextPreviewExcerpt(
                        slotMap.get('card_temple')?.description_html ||
                          slotMap.get('card_temple')?.subtitle ||
                          slotMap.get('card_temple')?.description,
                        110
                      ) || 'Architecture d’accueil et cadre naturel au cœur de l’Estuaire.',
                    to: '/temple',
                    img: getSlotImage('card_temple', SECTION_IMAGES.temple),
                    alt: getSlotAlt('card_temple', 'Le Temple à Ntoum'),
                  },
                  {
                    slot: 'card_tradition' as HomeSectionSlot,
                    title: slotMap.get('card_tradition')?.title ?? 'Histoire & Tradition',
                    desc:
                      getRichTextPreviewExcerpt(
                        slotMap.get('card_tradition')?.description_html ||
                          slotMap.get('card_tradition')?.subtitle ||
                          slotMap.get('card_tradition')?.description,
                        110
                      ) || 'Transmission culturelle et repères publics validés.',
                    to: '/tradition',
                    img: getSlotImage('card_tradition', SECTION_IMAGES.tradition),
                    alt: getSlotAlt('card_tradition', 'Histoire & Tradition'),
                  },
                  {
                    slot: 'card_activites' as HomeSectionSlot,
                    title: slotMap.get('card_activites')?.title ?? 'Activités & Services',
                    desc:
                      getRichTextPreviewExcerpt(
                        slotMap.get('card_activites')?.description_html ||
                          slotMap.get('card_activites')?.subtitle ||
                          slotMap.get('card_activites')?.description,
                        110
                      ) || 'Rencontres ouvertes et modalités d’accompagnement.',
                    to: '/activites',
                    img: getSlotImage('card_activites', SECTION_IMAGES.activites),
                    alt: getSlotAlt('card_activites', 'Activités & Services'),
                  },
                  {
                    slot: 'card_evenements' as HomeSectionSlot,
                    title: slotMap.get('card_evenements')?.title ?? 'Événements & Annonces',
                    desc:
                      getRichTextPreviewExcerpt(
                        slotMap.get('card_evenements')?.description_html ||
                          slotMap.get('card_evenements')?.subtitle ||
                          slotMap.get('card_evenements')?.description,
                        110
                      ) || 'Calendrier officiel et actualités du sanctuaire.',
                    to: '/evenements',
                    img: getSlotImage('card_evenements', SECTION_IMAGES.evenements),
                    alt: getSlotAlt('card_evenements', 'Événements & Annonces'),
                  },
                ].map((card) => (
                  <Link
                    key={card.to}
                    to={card.to}
                    className="group bg-[#FFFFFF] border border-[#DFDAD0] rounded-xl overflow-hidden flex flex-col hover:border-[#1B4332] transition-colors"
                  >
                    <div className="aspect-[16/10] overflow-hidden bg-[#111411]">
                      <img
                        src={card.img}
                        alt={card.alt}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover transition-transform duration-300 ease-out group-hover:scale-105"
                      />
                    </div>
                    <div className="p-5 flex-1 flex flex-col justify-between space-y-3">
                      <div>
                        <h3 className="text-xl font-serif font-semibold text-[#111411]">
                          {card.title}
                        </h3>
                        <p className="mt-1.5 text-xs text-[#5C4033] leading-relaxed">
                          {card.desc}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1B4332]">
                        Explorer <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                      </span>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </ScrollReveal>

          {/* Section Harpe Ngombi + Mission + Accès rapide */}
          <ScrollReveal>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
              <div className="lg:col-span-4 bg-[#111411] text-[#F8F6F0] border border-[#253B2F] rounded-xl overflow-hidden flex flex-col justify-between">
                {useCustomNgombi && ngombiUrl ? (
                  <div className="aspect-[4/5] overflow-hidden bg-[#111411]">
                    <img
                      src={ngombiUrl}
                      alt={getSlotAlt('section_ngombi', 'Harpe sacrée Ngombi')}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                ) : (
                  <NgombiHarpPhoto className="w-full" />
                )}
                <div className="p-5 border-t border-[#253B2F] space-y-2">
                  <p className="text-sm font-serif font-semibold text-[#A68438]">
                    {ngombiRecord?.title ?? 'Harpe sacrée Ngombi'}
                  </p>
                  <p className="text-xs text-[#F8F6F0]/75 leading-relaxed">
                    {getRichTextPreviewExcerpt(
                      ngombiRecord?.subtitle || ngombiRecord?.description_html || ngombiRecord?.description,
                      120
                    ) || 'Patrimoine visuel officiel C.I.T.R.A.B. conservé dans son intégrité originale.'}
                  </p>
                  {ngombiRecord && (
                    <button
                      type="button"
                      onClick={() => setSelectedHomePublication(ngombiRecord)}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-[#A68438] hover:underline cursor-pointer pt-1"
                    >
                      Lire la présentation <ArrowRight className="w-3 h-3" />
                    </button>
                  )}
                </div>
              </div>

              <div className="lg:col-span-8 bg-[#FFFFFF] border border-[#DFDAD0] rounded-xl overflow-hidden grid grid-cols-1 md:grid-cols-12">
                <div className="md:col-span-5 h-60 md:h-auto overflow-hidden">
                  <ParallaxFrame className="w-full h-full">
                    <img
                      src={getSlotImage('section_mission', SECTION_IMAGES.mission)}
                      alt={getSlotAlt('section_mission', 'Cour ombragée et botanique naturelle du temple')}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </ParallaxFrame>
                </div>
                <div className="md:col-span-7 p-6 sm:p-8 flex flex-col justify-between space-y-5">
                  <div className="space-y-3">
                    <p className="text-xs uppercase tracking-widest text-[#A68438]">
                      Notre mission et nos valeurs
                    </p>
                    <h2 className="text-3xl font-serif font-semibold text-[#111411]">
                      Unité, partage et respect strict des personnes
                    </h2>
                    <p className="text-sm text-[#5C4033] leading-relaxed">
                      MUNE NDAHU MAHANG (C.I.T.R.A.B.) accueille les visiteurs du Gabon et de la diaspora dans un
                      cadre transparent, confidentiel pour les consultants majeurs (18+) et respectueux de la
                      législation gabonaise (Loi n°025/2023).
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-3 pt-2">
                    <Link
                      to="/mission"
                      className="px-4 py-2 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md hover:bg-[#143326] transition-colors"
                    >
                      Découvrir nos valeurs
                    </Link>
                    <Link
                      to="/contact"
                      className="px-4 py-2 text-xs font-medium border border-[#DFDAD0] text-[#111411] rounded-md hover:bg-[#EFECE4] transition-colors"
                    >
                      Contacter le temple
                    </Link>
                  </div>
                </div>
              </div>
            </div>
          </ScrollReveal>

          {/* Section automatique : Publications & Actualités récentes (site_contents) */}
          {homePublications.length > 0 && (
            <ScrollReveal>
              <HomePublicationsSection
                items={homePublications}
                engagement={contentEngagement}
                onEngagementChange={(targetId, next) =>
                  setContentEngagement((prev) => ({ ...prev, [targetId]: next }))
                }
                onSelect={(item) => setSelectedSiteContent(item)}
              />
            </ScrollReveal>
          )}

          {/* Section dynamique : Publications & Médias mis en avant sur l'accueil */}
          {featuredPublications.length > 0 && (
            <ScrollReveal>
              <section className="space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
                  <div>
                    <p className="text-xs uppercase tracking-widest text-[#A68438]">
                      Sélection officielle
                    </p>
                    <h2 className="mt-1 text-3xl font-serif font-semibold text-[#111411]">
                      À la une &amp; Médiathèque
                    </h2>
                  </div>
                  <Link
                    to="/galerie"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1B4332] hover:text-[#A68438] transition-colors"
                  >
                    Voir toute la galerie <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  {featuredPublications.map((pub) => {
                    const safeUrl = sanitizeMediaOrLocalUrl(pub.media_url);
                    const catKey = pub.category as MediaCategory | null | undefined;
                    const resolved = resolveTranslatedFields(
                      {
                        id: pub.id,
                        title: pub.title,
                        subtitle: pub.subtitle,
                        body: pub.description ?? null,
                      },
                      'media_item',
                      mediaTranslations,
                      activeLang
                    );
                    const excerpt = getRichTextPreviewExcerpt(
                      activeLang === 'fr'
                        ? pub.description_html || pub.description || pub.subtitle
                        : resolved.body || resolved.subtitle,
                      150
                    );
                    return (
                      <article
                        key={pub.id}
                        className="group bg-[#FFFFFF] border border-[#DFDAD0] hover:border-[#A68438] rounded-xl overflow-hidden flex flex-col transition-colors"
                      >
                        <div className="aspect-[16/10] bg-[#111411] overflow-hidden relative">
                          {pub.media_type === 'photo' && safeUrl ? (
                            <img
                              src={safeUrl}
                              alt={pub.alt_text?.trim() || resolved.title}
                              loading="lazy"
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                            />
                          ) : pub.media_type === 'video' && safeUrl ? (
                            <video
                              src={safeUrl}
                              poster={sanitizeMediaOrLocalUrl(pub.thumbnail_url) ?? undefined}
                              controls
                              preload="metadata"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-[#A68438] text-xs uppercase tracking-wider">
                              Document officiel
                            </div>
                          )}
                        </div>
                        <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                          <div className="space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#A68438]">
                              <span>{catKey ? MEDIA_CATEGORY_LABELS[catKey] : 'Médiathèque'}</span>
                              <span className="text-[#78655A] tabular-nums">
                                {formatGabonDateTime(pub.published_at ?? pub.created_at)}
                              </span>
                            </div>
                            <h3 className="text-xl font-serif font-semibold text-[#111411]">
                              {resolved.title}
                            </h3>
                            {excerpt && (
                              <p className="text-xs text-[#5C4033] leading-relaxed line-clamp-3">
                                {excerpt}
                              </p>
                            )}
                          </div>
                          <div className="space-y-3 pt-1">
                            <PostReactionBar
                              targetType="media_item"
                              targetId={pub.id}
                              counts={mediaEngagement[pub.id]}
                              onCountsChange={(next) =>
                                setMediaEngagement((prev) => ({ ...prev, [pub.id]: next }))
                              }
                              onCommentClick={() => setSelectedHomePublication(pub)}
                              compact
                            />
                            <button
                              type="button"
                              onClick={() => setSelectedHomePublication(pub)}
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#1B4332] hover:text-[#A68438] transition-colors cursor-pointer w-fit"
                            >
                              Lire la publication <ArrowRight className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            </ScrollReveal>
          )}

          {/* Section dédiée aux avis vérifiés de la communauté (distincte des commentaires) */}
          <ScrollReveal>
            <CommunityReviewsSection />
          </ScrollReveal>
        </div>

        {/* Modale de lecture complète d'une publication mise en avant sur l'accueil */}
        <AnimatePresence>
          {selectedHomePublication && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSelectedHomePublication(null)}
              className="fixed inset-0 z-50 bg-[#111411]/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 safe-top safe-bottom safe-x"
            >
              <motion.article
                role="dialog"
                aria-modal="true"
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.22, ease: TEMPLE_EASE }}
                onClick={(e) => e.stopPropagation()}
                className="w-full max-w-3xl max-h-[90dvh] overflow-y-auto bg-[#FFFFFF] border border-[#A68438]/50 rounded-2xl shadow-2xl"
              >
                <div className="px-6 py-4 border-b border-[#EFECE4] flex items-start justify-between gap-4">
                  <div className="space-y-1 min-w-0">
                    <p className="text-[11px] uppercase tracking-wider text-[#A68438]">
                      {selectedHomePublication.category
                        ? MEDIA_CATEGORY_LABELS[selectedHomePublication.category as MediaCategory]
                        : 'Médiathèque'}{' '}
                      · {formatGabonDateTime(selectedHomePublication.published_at ?? selectedHomePublication.created_at)}
                    </p>
                    <h3 className="text-2xl font-serif font-semibold text-[#111411]">
                      {selectedHomePublication.title}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedHomePublication(null)}
                    aria-label="Fermer la publication"
                    className="p-2 rounded-md hover:bg-[#EFECE4] text-[#111411] cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {sanitizeMediaOrLocalUrl(selectedHomePublication.media_url) && (
                  <div className="bg-[#111411] flex justify-center p-4">
                    {selectedHomePublication.home_section_slot === 'section_ngombi' &&
                    selectedHomePublication.media_url === OFFICIAL_ASSETS.accueilRef ? (
                      <NgombiHarpPhoto className="w-full max-w-xs rounded-lg" />
                    ) : selectedHomePublication.media_type === 'photo' ? (
                      <img
                        src={sanitizeMediaOrLocalUrl(selectedHomePublication.media_url) ?? ''}
                        alt={selectedHomePublication.alt_text ?? selectedHomePublication.title}
                        referrerPolicy="no-referrer"
                        className="max-h-[50vh] w-auto object-contain rounded-lg"
                      />
                    ) : selectedHomePublication.media_type === 'video' ? (
                      <video
                        src={sanitizeMediaOrLocalUrl(selectedHomePublication.media_url) ?? ''}
                        poster={sanitizeMediaOrLocalUrl(selectedHomePublication.thumbnail_url) ?? undefined}
                        controls
                        preload="metadata"
                        className="w-full max-h-[50vh] rounded-lg"
                      />
                    ) : null}
                  </div>
                )}

                <div className="p-6 sm:p-8 space-y-6">
                  <RichTextRenderer
                    html={selectedHomePublication.description_html}
                    fallbackText={selectedHomePublication.description ?? selectedHomePublication.subtitle}
                  />
                  {isValidCommunityUuid(selectedHomePublication.id) && (
                    <div className="space-y-4 pt-4 border-t border-[#EFECE4]">
                      <PostReactionBar
                        targetType="media_item"
                        targetId={selectedHomePublication.id}
                        counts={mediaEngagement[selectedHomePublication.id]}
                        onCountsChange={(next) =>
                          setMediaEngagement((prev) => ({
                            ...prev,
                            [selectedHomePublication.id]: next,
                          }))
                        }
                      />
                      <PostCommentsSection
                        targetType="media_item"
                        targetId={selectedHomePublication.id}
                        onTotalCountChange={(count) =>
                          handleMediaCommentCountChange(selectedHomePublication.id, count)
                        }
                      />
                    </div>
                  )}
                </div>
              </motion.article>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Modale de lecture complète d'une publication site_contents (accueil & bandeau) */}
        <PublicationDetailModal
          item={selectedSiteContent}
          onClose={() => setSelectedSiteContent(null)}
          engagement={contentEngagement}
          onEngagementChange={(targetId, next) =>
            setContentEngagement((prev) => ({ ...prev, [targetId]: next }))
          }
          onCommentCountChange={handleContentCommentCountChange}
        />
      </div>
    );
  }

  if (page === 'papa-eli') {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-12 space-y-10">
        <ScrollReveal>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-7 bg-[#FFFFFF] border border-[#DFDAD0] rounded-xl p-6 sm:p-10 space-y-5">
              <p className="text-xs uppercase tracking-widest text-[#A68438]">
                Responsable spirituel · C.I.T.R.A.B.
              </p>
              <h1 className="text-3xl sm:text-5xl font-serif font-semibold text-[#111411]">
                Papa Eli
              </h1>
              <p className="text-sm sm:text-base text-[#5C4033] leading-relaxed">
                Responsable spirituel du Centre Initiatique Traditionnel « Bwiti » — MUNE NDAHU MAHANG (C.I.T.R.A.B.),
                situé dans la Zone d’Estuaire à Ntoum (République Gabonaise).
              </p>
              <div className="p-4 bg-[#EFECE4] border border-[#DFDAD0] rounded-lg text-xs text-[#5C4033] space-y-1.5">
                <p className="font-semibold text-[#111411]">Biographie officielle en attente de validation</p>
                <p>
                  Conformément à la charte éditoriale du temple, le parcours détaillé et les titres traditionnels
                  ne sont pas inventés et seront publiés ici dès remise du texte officiel validé par Papa Eli.
                </p>
              </div>
              <div className="pt-2 flex flex-wrap gap-3">
                <Link
                  to="/comment-consulter"
                  className="px-4 py-2.5 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md"
                >
                  Modalités de consultation
                </Link>
                <Link
                  to="/contact"
                  className="px-4 py-2.5 text-xs font-medium border border-[#DFDAD0] rounded-md"
                >
                  Écrire au temple
                </Link>
              </div>
            </div>

            <div className="lg:col-span-5 space-y-3">
              <div className="rounded-xl overflow-hidden border border-[#DFDAD0] bg-[#111411]">
                <PapaEliOriginalPhoto className="w-full" />
              </div>
              <p className="text-xs font-serif italic text-[#78655A]">
                Photographie officielle fournie avec Papa Eli — intégrée dans son intégrité d’origine.
              </p>
            </div>
          </div>
        </ScrollReveal>
      </div>
    );
  }

  if (page === 'galerie') {
    type GalleryCardItem = {
      id: string;
      title: string;
      subtitle: string;
      descriptionHtml?: string | null;
      type: 'papa' | 'ngombi' | 'img';
      src?: string;
      altText?: string;
      categoryLabel?: string;
      publishedAt?: string;
      slot?: HomeSectionSlot | null;
      fitContain?: boolean;
    };

    const existingSlots = new Set(
      dynamicMedia.map((m) => m.home_section_slot).filter((s): s is HomeSectionSlot => Boolean(s))
    );

    const baseItems: GalleryCardItem[] = [
      {
        id: '1',
        slot: 'hero_papa_eli' as HomeSectionSlot,
        title: 'Photographie officielle avec Papa Eli',
        subtitle: 'Visages originaux préservés sans retouche',
        type: 'papa' as const,
      },
      {
        id: '2',
        slot: 'section_ngombi' as HomeSectionSlot,
        title: 'Harpe sacrée Ngombi',
        subtitle: 'Visuel officiel C.I.T.R.A.B.',
        type: 'ngombi' as const,
      },
      {
        id: '3',
        slot: 'hero_banner' as HomeSectionSlot,
        title: 'Paysage naturel de l’Estuaire à l’aube',
        subtitle: 'Environnement gabonais',
        type: 'img' as const,
        src: SECTION_IMAGES.accueilHero,
      },
      {
        id: '4',
        slot: 'card_temple' as HomeSectionSlot,
        title: 'Sanctuaire architectural en bois',
        subtitle: 'Illustration sobre de présentation',
        type: 'img' as const,
        src: SECTION_IMAGES.temple,
      },
      {
        id: '5',
        slot: 'card_activites' as HomeSectionSlot,
        title: 'Espace d’accueil et de rencontre',
        subtitle: 'Pavillon naturel',
        type: 'img' as const,
        src: SECTION_IMAGES.activites,
      },
      {
        id: '6',
        title: 'Planche officielle C.I.T.R.A.B.',
        subtitle: 'Référence institutionnelle complète',
        type: 'img' as const,
        src: OFFICIAL_ASSETS.accueilRef,
      },
    ].filter((b) => !b.slot || !existingSlots.has(b.slot));

    const adminPhotoItems: GalleryCardItem[] = dynamicMedia
      .map((m): GalleryCardItem | null => {
        const safeUrl = sanitizeMediaOrLocalUrl(m.media_url);
        if (!safeUrl) return null;
        const catKey = m.category as MediaCategory | null | undefined;
        const resolved = resolveTranslatedFields(
          {
            id: m.id,
            title: m.title,
            subtitle: m.subtitle,
            body: m.description ?? null,
          },
          'media_item',
          mediaTranslations,
          activeLang
        );
        const isOriginalPapa =
          m.home_section_slot === 'hero_papa_eli' && safeUrl === OFFICIAL_ASSETS.accueilRef;
        const isOriginalNgombi =
          m.home_section_slot === 'section_ngombi' && safeUrl === OFFICIAL_ASSETS.accueilRef;
        const isOriginalBoard =
          isOfficialBoardMediaItem(m) && safeUrl === OFFICIAL_ASSETS.accueilRef;
        return {
          id: m.id,
          title: resolved.title,
          subtitle:
            getRichTextPreviewExcerpt(
              activeLang === 'fr'
                ? m.description_html || m.description || m.subtitle
                : resolved.body || resolved.subtitle,
              140
            ) || t('publicPages.galleryAdminFallback'),
          descriptionHtml:
            activeLang === 'fr'
              ? m.description_html ?? m.description ?? m.subtitle
              : resolved.body ?? resolved.subtitle,
          altText: m.alt_text?.trim() || resolved.title,
          categoryLabel: catKey ? MEDIA_CATEGORY_LABELS[catKey] : undefined,
          publishedAt: m.published_at ?? m.created_at,
          type: isOriginalPapa ? 'papa' : isOriginalNgombi ? 'ngombi' : 'img',
          src: safeUrl,
          fitContain: isOriginalBoard,
        };
      })
      .filter((x): x is GalleryCardItem => x !== null);

    // N'utilise les visuels de repli que si la table media_items est entièrement vide.
    // Dès qu'elle contient des enregistrements, la galerie reflète strictement Supabase
    // (aucun doublon, aucune résurrection après suppression administrateur).
    const items: GalleryCardItem[] =
      adminPhotoItems.length > 0 ? adminPhotoItems : baseItems;

    if (!isFeatureEnabled('public_gallery')) {
      return (
        <div className="max-w-4xl mx-auto px-4 sm:px-8 py-12">
          <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-xl p-8 text-sm text-[#5C4033]">
            {t('publicPages.galleryDisabled')}
          </div>
        </div>
      );
    }

    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-8 py-12 space-y-8">
        <div>
          <p className="text-xs uppercase tracking-widest text-[#A68438]">{t('publicPages.galleryKicker')}</p>
          <h1 className="mt-2 text-3xl sm:text-4xl font-serif font-semibold text-[#111411]">
            {t('publicPages.galleryTitle')}
          </h1>
          <p className="mt-2 text-sm text-[#5C4033]">
            {t('publicPages.gallerySubtitle')}
          </p>
        </div>

        {!mediaLoaded ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {[0, 1, 2, 3, 4, 5].map((skeleton) => (
              <div
                key={skeleton}
                className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-xl overflow-hidden animate-pulse"
              >
                <div className="aspect-[4/3] w-full bg-[#EFECE4]" />
                <div className="p-4 space-y-2">
                  <div className="h-3 w-20 bg-[#EFECE4] rounded" />
                  <div className="h-4 w-3/4 bg-[#EFECE4] rounded" />
                  <div className="h-3 w-full bg-[#EFECE4] rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {items.map((item) => {
            const altLabel = item.altText || item.title;
            const categoryLabel = item.categoryLabel;
            const publishedAt = item.publishedAt;
            const isCommunityEnabled = isValidCommunityUuid(item.id);
            return (
              <motion.article
                key={item.id}
                whileHover={{ y: -3 }}
                className="group text-left bg-[#FFFFFF] border border-[#DFDAD0] rounded-xl overflow-hidden flex flex-col"
              >
                <button
                  type="button"
                  onClick={() => setLightboxItem(item)}
                  className="text-left cursor-pointer flex-1 flex flex-col"
                >
                  <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#111411]">
                    <div className="w-full h-full transition-transform duration-300 group-hover:scale-[1.04]">
                      {item.type === 'papa' && <PapaEliOriginalPhoto className="w-full h-full" />}
                      {item.type === 'ngombi' && <NgombiHarpPhoto className="w-full h-full" />}
                      {item.type === 'img' && (
                        <img
                          src={item.src}
                          alt={altLabel}
                          referrerPolicy="no-referrer"
                          className={`w-full h-full ${item.fitContain ? 'object-contain bg-[#111411]' : 'object-cover'}`}
                        />
                      )}
                    </div>
                    <span className="absolute bottom-2.5 right-2.5 p-2 rounded-md bg-[#111411]/80 text-[#F8F6F0] opacity-0 group-hover:opacity-100 transition-opacity">
                      <Expand className="w-3.5 h-3.5" />
                    </span>
                  </div>
                  <div className="p-4 space-y-1 flex-1 flex flex-col">
                    {categoryLabel && (
                      <p className="text-[11px] uppercase tracking-wider text-[#A68438]">
                        {categoryLabel}
                      </p>
                    )}
                    <p className="text-sm font-semibold text-[#111411]">{item.title}</p>
                    <p className="text-xs text-[#78655A] line-clamp-2">{item.subtitle}</p>
                    {publishedAt && (
                      <p className="pt-1 mt-auto text-[11px] text-[#78655A] tabular-nums">
                        {formatGabonDateTime(publishedAt)}
                      </p>
                    )}
                  </div>
                </button>
                {isCommunityEnabled && (
                  <div className="px-4 pb-3.5 pt-2 border-t border-[#EFECE4]">
                    <PostReactionBar
                      targetType="media_item"
                      targetId={item.id}
                      counts={mediaEngagement[item.id]}
                      onCountsChange={(next) =>
                        setMediaEngagement((prev) => ({ ...prev, [item.id]: next }))
                      }
                      onCommentClick={() => setLightboxItem(item)}
                      compact
                    />
                  </div>
                )}
              </motion.article>
            );
          })}
        </div>
        )}

        <AnimatePresence>
          {lightboxItem && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setLightboxItem(null)}
              className="fixed inset-0 z-50 bg-[#111411]/85 flex items-center justify-center p-3 sm:p-4 safe-top safe-bottom safe-x"
            >
              <motion.div
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.96 }}
                transition={{ duration: 0.22, ease: TEMPLE_EASE }}
                onClick={(e) => e.stopPropagation()}
                className="bg-[#161B16] border border-[#2C3F33] rounded-xl max-w-3xl w-full max-h-[90dvh] overflow-y-auto text-[#F8F6F0]"
              >
                <div className="px-5 py-3.5 border-b border-[#2C3F33] flex items-center justify-between gap-4">
                  <div className="space-y-0.5 min-w-0">
                    {lightboxItem.categoryLabel && (
                      <p className="text-[10px] uppercase tracking-wider text-[#A68438]">
                        {lightboxItem.categoryLabel}
                        {lightboxItem.publishedAt
                          ? ` · ${formatGabonDateTime(lightboxItem.publishedAt)}`
                          : ''}
                      </p>
                    )}
                    <p className="text-sm font-serif font-semibold">{lightboxItem.title}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setLightboxItem(null)}
                    aria-label={t('publicPages.closePreview')}
                    className="p-2 rounded-md hover:bg-[#1B4332]/40 cursor-pointer shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="p-4 flex justify-center bg-[#111411]">
                  {lightboxItem.type === 'papa' && <PapaEliOriginalPhoto className="w-full max-w-md rounded" />}
                  {lightboxItem.type === 'ngombi' && <NgombiHarpPhoto className="w-full max-w-xs rounded" />}
                  {lightboxItem.type === 'img' && (
                    <img
                      src={lightboxItem.src}
                      alt={lightboxItem.altText ?? lightboxItem.title}
                      referrerPolicy="no-referrer"
                      className="max-h-[65vh] w-auto object-contain rounded"
                    />
                  )}
                </div>
                <div className="px-6 py-4 border-t border-[#2C3F33] space-y-5">
                  <RichTextRenderer
                    html={lightboxItem.descriptionHtml}
                    fallbackText={lightboxItem.subtitle}
                    variant="light"
                  />
                  {isValidCommunityUuid(lightboxItem.id) && (
                    <div className="space-y-4 pt-3 border-t border-[#2C3F33]">
                      <PostReactionBar
                        targetType="media_item"
                        targetId={lightboxItem.id}
                        counts={mediaEngagement[lightboxItem.id]}
                        onCountsChange={(next) =>
                          setMediaEngagement((prev) => ({
                            ...prev,
                            [lightboxItem.id]: next,
                          }))
                        }
                        variant="dark"
                      />
                      <PostCommentsSection
                        targetType="media_item"
                        targetId={lightboxItem.id}
                        variant="dark"
                        onTotalCountChange={(count) =>
                          handleMediaCommentCountChange(lightboxItem.id, count)
                        }
                      />
                    </div>
                  )}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  }

  if (page === 'contact') {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-12 space-y-10">
        <ScrollReveal>
          <div className="rounded-xl overflow-hidden border border-[#DFDAD0] bg-[#111411] text-[#F8F6F0] relative">
            <ParallaxFrame className="h-52 sm:h-64 opacity-50">
              <img
                src={SECTION_IMAGES.contact}
                alt="Chemin naturel menant au sanctuaire dans la forêt de Ntoum, Gabon"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </ParallaxFrame>
            <div className="absolute inset-0 bg-gradient-to-t from-[#111411] via-[#111411]/55 to-transparent flex items-end p-5 sm:p-8">
              <div className="min-w-0">
                <p className="text-xs uppercase tracking-widest text-[#A68438]">{t('publicPages.contactKicker')}</p>
                <h1 className="mt-1 text-2xl sm:text-4xl font-serif font-semibold break-words">
                  {t('publicPages.contactTitle')}
                </h1>
              </div>
            </div>
          </div>
        </ScrollReveal>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-5 bg-[#FFFFFF] border border-[#DFDAD0] rounded-xl p-6 sm:p-8 space-y-5">
            <h2 className="text-2xl font-serif font-semibold text-[#111411]">Coordonnées officielles</h2>
            <div className="space-y-4 text-sm text-[#5C4033]">
              <p className="flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-[#1B4332] shrink-0 mt-1" />
                <span>
                  <strong className="text-[#111411] block">Localisation</strong>
                  {getSetting(
                    'temple_location',
                    'Zone d’Estuaire – Ntoum, République Gabonaise. L’itinéraire précis est transmis après confirmation de rendez-vous.'
                  )}
                </span>
              </p>
              <p className="flex items-start gap-2.5">
                <Phone className="w-4 h-4 text-[#1B4332] shrink-0 mt-1" />
                <span>
                  <strong className="text-[#111411] block">Téléphone &amp; Relais à l’étranger</strong>
                  {getSetting(
                    'official_phone_notice',
                    'Numéros officiels et contacts relais en attente de validation écrite par Papa Eli.'
                  )}
                </span>
              </p>
            </div>
          </div>

          <div className="lg:col-span-7 bg-[#FFFFFF] border border-[#DFDAD0] rounded-xl p-6 sm:p-8 space-y-5">
            <h2 className="text-2xl font-serif font-semibold text-[#111411]">{t('publicPages.contactFormTitle')}</h2>
            {!isFeatureEnabled('contact_form') ? (
              <p className="text-xs text-[#5C4033]">
                {t('publicPages.contactDisabled')}
              </p>
            ) : contactSent ? (
              <div className="p-4 bg-[#EFECE4] rounded-md text-sm text-[#1B4332] space-y-2">
                <p className="font-medium">{t('publicPages.contactSent')}</p>
                <button type="button" onClick={() => setContactSent(false)} className="text-xs underline cursor-pointer">
                  {t('publicPages.contactSend')}
                </button>
              </div>
            ) : (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setContactError(null);
                  setContactSubmitting(true);
                  try {
                    await submitSupportRequest({
                      userId: user?.id ?? null,
                      senderName: contactName,
                      senderEmail: contactEmail,
                      subject: 'Contact public MUNE NDAHU MAHANG',
                      message: contactMessage,
                      category: 'contact',
                    });
                    setContactName('');
                    setContactEmail('');
                    setContactMessage('');
                    setContactSent(true);
                  } catch (err) {
                    setContactError(
                      err instanceof Error ? err.message : 'Impossible d’envoyer le message.'
                    );
                  } finally {
                    setContactSubmitting(false);
                  }
                }}
                className="space-y-4 text-sm"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-[#5C4033] mb-1">{t('publicPages.contactName')}</label>
                    <input
                      type="text"
                      required
                      maxLength={120}
                      value={contactName}
                      onChange={(e) => setContactName(e.target.value)}
                      placeholder={t('publicPages.contactName')}
                      className="w-full px-3 py-2 border border-[#DFDAD0] rounded-md bg-[#F8F6F0] text-[#111411]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#5C4033] mb-1">{t('publicPages.contactEmail')}</label>
                    <input
                      type="email"
                      required
                      maxLength={180}
                      value={contactEmail}
                      onChange={(e) => setContactEmail(e.target.value)}
                      placeholder="nom@exemple.ga"
                      className="w-full px-3 py-2 border border-[#DFDAD0] rounded-md bg-[#F8F6F0] text-[#111411]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5C4033] mb-1">{t('publicPages.contactMessage')}</label>
                  <textarea
                    rows={4}
                    required
                    maxLength={3000}
                    value={contactMessage}
                    onChange={(e) => setContactMessage(e.target.value)}
                    placeholder={t('publicPages.contactMessage')}
                    className="w-full px-3 py-2 border border-[#DFDAD0] rounded-md bg-[#F8F6F0] text-[#111411]"
                  />
                </div>
                {contactError && (
                  <p className="text-xs text-[#8B261D]">{contactError}</p>
                )}
                <button
                  type="submit"
                  disabled={contactSubmitting}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md hover:bg-[#143326] cursor-pointer disabled:opacity-50"
                >
                  <Mail className="w-3.5 h-3.5" />
                  {contactSubmitting ? t('publicPages.contactSending') : t('publicPages.contactSend')}
                </button>
              </form>
            )}
          </div>
        </div>

        <TempleMapSection />
      </div>
    );
  }

  if (page === 'faq') {
    const baseQuestions = [
      {
        q: 'Comment demander une consultation auprès de MUNE NDAHU MAHANG ?',
        a: 'La demande s’effectue depuis votre Espace Patient (réservé aux personnes majeures 18+) après lecture des conditions et remplissage du questionnaire préalable.',
      },
      {
        q: 'Les consultations remplacent-elles un avis médical ?',
        a: 'Non. Le C.I.T.R.A.B. ne formule aucune promesse de guérison et ses consultations ne remplacent jamais un avis ou un suivi médical.',
      },
      {
        q: 'La plateforme vend-elle ou expédie-t-elle de l’iboga ?',
        a: 'Non. Aucune vente ni expédition d’iboga ou de dérivés n’est proposée sur le site.',
      },
    ];

    const questions = [
      ...dynamicContents.map((item) => ({ q: item.title, a: item.body })),
      ...baseQuestions,
    ];

    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-8 py-12 space-y-6">
        <h1 className="text-3xl sm:text-4xl font-serif font-semibold text-[#111411]">Questions fréquentes</h1>
        <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-xl divide-y divide-[#EFECE4]">
          {questions.map((item, idx) => (
            <div key={`${item.q}-${idx}`} className="p-5">
              <button
                type="button"
                onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                className="w-full flex items-center justify-between gap-3 text-left text-sm font-semibold text-[#111411] cursor-pointer"
              >
                <span className="min-w-0">{item.q}</span>
                <ChevronDown className={`w-4 h-4 shrink-0 transition-transform ${openFaq === idx ? 'rotate-180' : ''}`} />
              </button>
              {openFaq === idx && <p className="mt-2 text-xs text-[#5C4033] leading-relaxed">{item.a}</p>}
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Pages éditoriales avec bannière photographique dédiée et sans jargon technique
  const editorialConfigs: Record<
    Exclude<PublicPageKey, 'accueil' | 'papa-eli' | 'galerie' | 'contact' | 'faq'>,
    { kicker: string; title: string; lead: string; image: string; imageAlt: string; validationNote: string; ctaLabel?: string; ctaTo?: string }
  > = {
    temple: {
      kicker: 'Le Temple · Ntoum, Gabon',
      title: 'Présentation de MUNE NDAHU MAHANG',
      lead: 'Sanctuaire situé dans la Zone d’Estuaire à Ntoum, dédié à l’accueil sobre et organisé des visiteurs et consultants sous l’autorité de Papa Eli.',
      image: SECTION_IMAGES.temple,
      imageAlt: 'Pavillon architectural en bois entouré de forêt à Ntoum',
      validationNote: 'La présentation historique officielle et le statut juridique validés seront affichés ici après confirmation par Papa Eli.',
      ctaLabel: 'Découvrir Papa Eli',
      ctaTo: '/papa-eli',
    },
    tradition: {
      kicker: 'Histoire et tradition',
      title: 'Lignée et enseignements publics du temple',
      lead: 'Transmission culturelle encadrée dans le respect intégral de la tradition Bwiti Fang, sans divulgation de secrets initiatiques.',
      image: SECTION_IMAGES.tradition,
      imageAlt: 'Table de travail en bois sombre et ouvrages d’archives',
      validationNote: 'Aucun texte traditionnel n’est publié sans validation écrite préalable de Papa Eli.',
      ctaLabel: 'Notre mission et nos valeurs',
      ctaTo: '/mission',
    },
    mission: {
      kicker: 'Notre mission et nos valeurs',
      title: 'Unité, partage, confidentialité et respect',
      lead: 'Offrir un accueil digne, protéger la confidentialité absolue des dossiers personnels et veiller à la transparence envers les membres et visiteurs.',
      image: SECTION_IMAGES.mission,
      imageAlt: 'Cour naturelle ombragée dans l’Estuaire',
      validationNote: 'Aucune promesse de guérison ni vente d’iboga. Conformité avec la Loi n°025/2023 au Gabon.',
      ctaLabel: 'Comment consulter ?',
      ctaTo: '/comment-consulter',
    },
    activites: {
      kicker: 'Nos Activités',
      title: 'Activités du temple',
      lead: 'Rencontres communautaires, journées d’accueil et programmes ouverts organisés à Ntoum selon le calendrier validé.',
      image: SECTION_IMAGES.activites,
      imageAlt: 'Pavillon ouvert en bois naturel pour l’accueil des rencontres',
      validationNote: 'Seules les activités confirmées et autorisées par Papa Eli apparaissent dans le programme public.',
      ctaLabel: 'Voir le calendrier',
      ctaTo: '/calendrier',
    },
    'comment-consulter': {
      kicker: 'Accompagnement et consultations',
      title: 'Modalités en présentiel à Ntoum ou à distance',
      lead: 'Un parcours en 11 étapes réservé aux personnes majeures (18+) : création du compte patient, questionnaire préalable, proposition de date, validation par Papa Eli et règlement vérifié en FCFA.',
      image: SECTION_IMAGES.mission,
      imageAlt: 'Cadre paisible d’entretien et d’accueil',
      validationNote: 'Les consultations ne remplacent jamais un avis médical. Tarifs en FCFA en attente de validation par Papa Eli.',
      ctaLabel: 'Créer un compte patient (18+)',
      ctaTo: '/inscription',
    },
    'visiteurs-etranger': {
      kicker: 'Informations pratiques',
      title: 'Accueil des visiteurs venant de l’étranger',
      lead: 'Préparer votre venue depuis la diaspora ou l’international vers Ntoum (Estuaire, Gabon) ou planifier un échange à distance.',
      image: SECTION_IMAGES.forestCanopy,
      imageAlt: 'Canopée de la forêt équatoriale dans la province de l’Estuaire',
      validationNote: 'Les coordonnées des relais à l’étranger seront publiées après validation officielle par Papa Eli.',
      ctaLabel: 'Contacter l’accueil',
      ctaTo: '/contact',
    },
    services: {
      kicker: 'Services autorisés et validés',
      title: 'Prestations validées par le responsable spirituel',
      lead: 'Consultations en présentiel ou en visioconférence privée et inscriptions aux activités ouvertes.',
      image: SECTION_IMAGES.activites,
      imageAlt: 'Espace de réception naturel au temple',
      validationNote: 'Aucun service traditionnel ni tarif en FCFA n’est publié sans accord explicite de Papa Eli.',
      ctaLabel: 'Demander une consultation',
      ctaTo: '/comment-consulter',
    },
    videos: {
      kicker: 'Médiathèque · Vidéos',
      title: 'Séquences audiovisuelles autorisées',
      lead: 'Vidéos officielles optimisées pour les connexions mobiles au Gabon, diffusées à la demande sans lecture automatique.',
      image: SECTION_IMAGES.forestCanopy,
      imageAlt: 'Paysage naturel de l’Estuaire',
      validationNote: 'Les vidéos autorisées par Papa Eli seront publiées dans cette section dès leur remise.',
      ctaLabel: 'Voir la galerie photo',
      ctaTo: '/galerie',
    },
    publications: {
      kicker: 'Médiathèque · Publications',
      title: 'Publications et textes de référence',
      lead: 'Documents institutionnels, notes d’information et textes culturels validés pour le public.',
      image: SECTION_IMAGES.tradition,
      imageAlt: 'Ouvrages et archives en bois naturel',
      validationNote: 'Espace réservé aux publications approuvées par Papa Eli.',
    },
    actualites: {
      kicker: 'Médiathèque · Actualités',
      title: 'Actualités de MUNE NDAHU MAHANG',
      lead: 'Suivez la vie institutionnelle de MUNE NDAHU MAHANG (C.I.T.R.A.B.) à Ntoum et les communications officielles.',
      image: SECTION_IMAGES.evenements,
      imageAlt: 'Cour en pierre et bois du temple en fin d’après-midi',
      validationNote: 'Les articles et communiqués officiels seront publiés après validation du responsable.',
    },
    calendrier: {
      kicker: 'Événements · Calendrier',
      title: 'Calendrier officiel du temple',
      lead: 'Vue chronologique des rencontres ouvertes et des journées d’accueil programmées à Ntoum.',
      image: SECTION_IMAGES.evenements,
      imageAlt: 'Cour architecturale calme au soleil couchant',
      validationNote: 'Les dates définitives seront affichées dès confirmation écrite par Papa Eli.',
      ctaLabel: 'Événements à venir',
      ctaTo: '/evenements',
    },
    evenements: {
      kicker: 'Événements à venir',
      title: 'Rencontres et inscriptions',
      lead: 'Découvrez les prochaines rencontres ouvertes et inscrivez-vous depuis votre espace membre.',
      image: SECTION_IMAGES.evenements,
      imageAlt: 'Cour du sanctuaire en bois et pierre',
      validationNote: 'Aucune cérémonie ni date n’est publiée sans validation préalable de Papa Eli.',
      ctaLabel: 'Accéder à Mon Espace',
      ctaTo: '/connexion',
    },
    annonces: {
      kicker: 'Événements · Annonces',
      title: 'Annonces officielles',
      lead: 'Informations pratiques, horaires d’accueil exceptionnels et communiqués adressés aux membres.',
      image: SECTION_IMAGES.temple,
      imageAlt: 'Sanctuaire architectural de Ntoum',
      validationNote: 'Les annonces officielles sont publiées exclusivement après validation du responsable.',
    },
  };

  const cfg = editorialConfigs[page];

  const pageFeatureMap: Partial<Record<PublicPageKey, string>> = {
    videos: 'public_videos',
    publications: 'public_publications',
    actualites: 'public_news',
    annonces: 'public_news',
    evenements: 'public_events',
    calendrier: 'public_events',
    'comment-consulter': 'consultation_requests',
  };
  const requiredFeatureKey = pageFeatureMap[page];
  if (requiredFeatureKey && !isFeatureEnabled(requiredFeatureKey)) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-8 py-12">
        <div className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-xl p-8 space-y-2 text-sm text-[#5C4033]">
          <h1 className="text-2xl font-serif font-semibold text-[#111411]">{cfg.title}</h1>
          <p>Cette rubrique est momentanément désactivée par l’administration du C.I.T.R.A.B.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-8 py-12 space-y-10">
      <ScrollReveal>
        <div className="rounded-xl overflow-hidden border border-[#DFDAD0] bg-[#FFFFFF]">
          <div className="h-64 sm:h-80 overflow-hidden bg-[#111411]">
            <ParallaxFrame className="w-full h-full">
              <img
                src={cfg.image}
                alt={cfg.imageAlt}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            </ParallaxFrame>
          </div>
          <div className="p-6 sm:p-10 space-y-5">
            <p className="text-xs uppercase tracking-widest text-[#A68438]">{cfg.kicker}</p>
            <h1 className="text-2xl sm:text-4xl lg:text-5xl font-serif font-semibold text-[#111411] leading-tight break-words">
              {cfg.title}
            </h1>
            <p className="text-sm sm:text-base text-[#5C4033] max-w-2xl leading-relaxed">
              {cfg.lead}
            </p>
            <div className="p-4 bg-[#EFECE4] border border-[#DFDAD0] rounded-lg flex items-start gap-2.5 text-xs text-[#5C4033]">
              <ShieldCheck className="w-4 h-4 text-[#1B4332] shrink-0 mt-0.5" />
              <span>{cfg.validationNote}</span>
            </div>
            {cfg.ctaLabel && cfg.ctaTo && (
              <div className="pt-2">
                <Link
                  to={cfg.ctaTo}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-medium bg-[#1B4332] text-[#F8F6F0] rounded-md hover:bg-[#143326] transition-colors"
                >
                  <Calendar className="w-3.5 h-3.5" />
                  {cfg.ctaLabel}
                </Link>
              </div>
            )}
          </div>
        </div>
      </ScrollReveal>

      {dynamicContents.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {dynamicContents.map((item) => {
            const safeImg = sanitizeMediaOrLocalUrl(item.image_url);
            const resolved = resolveTranslatedFields(
              {
                id: item.id,
                title: item.title,
                subtitle: item.subtitle,
                body: item.body,
              },
              'site_content',
              contentTranslations,
              activeLang
            );
            return (
              <article
                key={item.id}
                className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-xl overflow-hidden flex flex-col"
              >
                {safeImg && (
                  <div className="aspect-[16/9] bg-[#111411] overflow-hidden">
                    <img
                      src={safeImg}
                      alt={resolved.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}
                <div className="p-6 space-y-2 flex-1 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    {resolved.subtitle && (
                      <p className="text-[11px] uppercase tracking-wider text-[#A68438]">
                        {resolved.subtitle}
                      </p>
                    )}
                    <h2 className="text-xl font-serif font-semibold text-[#111411]">
                      {resolved.title}
                    </h2>
                    <p className="text-xs sm:text-sm text-[#5C4033] leading-relaxed whitespace-pre-line">
                      {resolved.body}
                    </p>
                  </div>
                  {(page === 'publications' || page === 'actualites') &&
                    isValidCommunityUuid(item.id) && (
                      <div className="pt-3 border-t border-[#EFECE4] space-y-3">
                        <PostReactionBar
                          targetType="site_content"
                          targetId={item.id}
                          counts={contentEngagement[item.id]}
                          onCountsChange={(next) =>
                            setContentEngagement((prev) => ({ ...prev, [item.id]: next }))
                          }
                          onCommentClick={() =>
                            setExpandedCommentsId((prev) => (prev === item.id ? null : item.id))
                          }
                        />
                        {expandedCommentsId === item.id && (
                          <PostCommentsSection
                            targetType="site_content"
                            targetId={item.id}
                            onTotalCountChange={(count) =>
                              handleContentCommentCountChange(item.id, count)
                            }
                          />
                        )}
                      </div>
                    )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {dynamicEvents.length > 0 && (
        <div className="space-y-4">
          <h2 className="text-2xl font-serif font-semibold text-[#111411]">
            {t('publicPages.calendarTitle')}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {dynamicEvents.map((ev) => {
              const resolved = resolveTranslatedFields(
                {
                  id: ev.id,
                  title: ev.title,
                  subtitle: ev.location,
                  body: ev.description,
                },
                'temple_event',
                eventTranslations,
                activeLang
              );
              return (
                <div
                  key={ev.id}
                  className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-xl p-6 space-y-2"
                >
                  <p className="text-xs font-medium text-[#A68438] tabular-nums">
                    {formatGabonDateTime(ev.event_date)}
                  </p>
                  <h3 className="text-xl font-serif font-semibold text-[#111411]">{resolved.title}</h3>
                  <p className="text-xs text-[#5C4033]">{resolved.subtitle ?? ev.location}</p>
                  <p className="text-xs sm:text-sm text-[#5C4033] leading-relaxed pt-1">
                    {resolved.body ?? ev.description}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {page === 'videos' && dynamicMedia.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {dynamicMedia.map((m) => {
            const safeVideoUrl = sanitizeMediaOrLocalUrl(m.media_url);
            if (!safeVideoUrl) return null;
            const desc = m.description ?? m.subtitle;
            return (
              <div
                key={m.id}
                className="bg-[#FFFFFF] border border-[#DFDAD0] rounded-xl p-5 space-y-3"
              >
                <video
                  controls
                  preload="metadata"
                  aria-label={m.alt_text?.trim() || m.title}
                  poster={sanitizeMediaOrLocalUrl(m.thumbnail_url) ?? undefined}
                  className="w-full rounded-lg bg-[#111411] aspect-video"
                >
                  <source src={safeVideoUrl} />
                </video>
                <div className="space-y-1.5">
                  <h3 className="text-lg font-serif font-semibold text-[#111411]">{m.title}</h3>
                  <RichTextRenderer
                    html={m.description_html}
                    fallbackText={desc}
                    variant="compact"
                  />
                </div>
                {isValidCommunityUuid(m.id) && (
                  <div className="pt-3 border-t border-[#EFECE4] space-y-3">
                    <PostReactionBar
                      targetType="media_item"
                      targetId={m.id}
                      counts={mediaEngagement[m.id]}
                      onCountsChange={(next) =>
                        setMediaEngagement((prev) => ({ ...prev, [m.id]: next }))
                      }
                      onCommentClick={() =>
                        setExpandedCommentsId((prev) => (prev === m.id ? null : m.id))
                      }
                    />
                    {expandedCommentsId === m.id && (
                      <PostCommentsSection
                        targetType="media_item"
                        targetId={m.id}
                        onTotalCountChange={(count) =>
                          handleMediaCommentCountChange(m.id, count)
                        }
                      />
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
