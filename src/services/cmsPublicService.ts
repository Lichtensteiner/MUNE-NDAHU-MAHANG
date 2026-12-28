import { supabase } from './supabaseClient';
import type {
  ContentCategory,
  MediaItem,
  MediaType,
  SiteContentItem,
  SiteFeatureFlag,
  SiteSetting,
  TempleEvent,
} from '../types/domain';

export function sanitizeMediaOrLocalUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/assets/') || trimmed.startsWith('/src/assets/')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function isMissingCmsTableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code) : '';
  const message =
    'message' in error ? String((error as { message?: unknown }).message).toLowerCase() : '';
  return (
    code === 'PGRST205' ||
    code === '42P01' ||
    message.includes('could not find the table') ||
    message.includes('does not exist')
  );
}

export const DEFAULT_FEATURE_FLAGS: Record<string, boolean> = {
  public_news: true,
  public_publications: true,
  public_events: true,
  public_gallery: true,
  public_videos: true,
  member_registration: true,
  consultation_requests: true,
  contact_form: true,
  dynamic_footer: true,
  temple_geolocation: true,
  member_location_share: true,
  realtime_notifications: true,
  maintenance_mode: false,
};

export interface PublicSiteConfig {
  features: Record<string, boolean>;
  featureList: SiteFeatureFlag[];
  settings: Record<string, string>;
  cmsReady: boolean;
}

export async function fetchPublicSiteConfig(): Promise<PublicSiteConfig> {
  if (!supabase) {
    return {
      features: { ...DEFAULT_FEATURE_FLAGS },
      featureList: [],
      settings: {},
      cmsReady: false,
    };
  }

  const [featuresRes, settingsRes] = await Promise.all([
    supabase
      .from('site_features')
      .select('key, label, description, category, is_enabled, updated_by, updated_at'),
    supabase
      .from('site_settings')
      .select('key, label, value, updated_by, updated_at'),
  ]);

  if (
    isMissingCmsTableError(featuresRes.error) ||
    isMissingCmsTableError(settingsRes.error)
  ) {
    return {
      features: { ...DEFAULT_FEATURE_FLAGS },
      featureList: [],
      settings: {},
      cmsReady: false,
    };
  }

  const featureList = (featuresRes.data ?? []) as SiteFeatureFlag[];
  const features: Record<string, boolean> = { ...DEFAULT_FEATURE_FLAGS };
  for (const item of featureList) {
    features[item.key] = Boolean(item.is_enabled);
  }

  const settingsList = (settingsRes.data ?? []) as SiteSetting[];
  const settings: Record<string, string> = {};
  for (const item of settingsList) {
    settings[item.key] = item.value;
  }

  return {
    features,
    featureList,
    settings,
    cmsReady: true,
  };
}

export const NON_PUBLICATION_CATEGORIES: ReadonlySet<ContentCategory> = new Set([
  'page_section',
  'service',
]);

/**
 * Filtre et trie les publications publiques à afficher automatiquement sur la page d'accueil.
 * - Statut 'published' uniquement
 * - Exclut les sections techniques ('page_section', 'service')
 * - Respecte show_on_home !== false (les publications historiques restent visibles par défaut)
 * - Ignore les dates de publication futures si définies
 * - Déduplique par id et trie des plus récentes aux plus anciennes
 */
export function filterHomePublications(
  items: SiteContentItem[],
  nowMs = Date.now()
): SiteContentItem[] {
  const seen = new Set<string>();
  const filtered: SiteContentItem[] = [];

  for (const item of items) {
    if (!item || !item.id || seen.has(item.id)) continue;
    if (item.status !== 'published') continue;
    if (NON_PUBLICATION_CATEGORIES.has(item.category)) continue;
    if (item.show_on_home === false) continue;
    if (item.published_at) {
      const pubTime = new Date(item.published_at).getTime();
      if (Number.isFinite(pubTime) && pubTime > nowMs) continue;
    }
    seen.add(item.id);
    filtered.push(item);
  }

  return filtered.sort((a, b) => {
    const aTime = new Date(a.published_at ?? a.created_at).getTime();
    const bTime = new Date(b.published_at ?? b.created_at).getTime();
    const safeA = Number.isFinite(aTime) ? aTime : 0;
    const safeB = Number.isFinite(bTime) ? bTime : 0;
    if (safeB !== safeA) return safeB - safeA;
    return (a.display_order ?? 0) - (b.display_order ?? 0);
  });
}

/**
 * Retourne les annonces/publications pour le bandeau défilant de la page d'accueil,
 * à partir des mêmes enregistrements public.site_contents (aucune source dupliquée).
 */
export function filterTickerAnnouncements(
  items: SiteContentItem[],
  maxItems = 12,
  nowMs = Date.now()
): SiteContentItem[] {
  const homeItems = filterHomePublications(items, nowMs);
  return homeItems.slice(0, Math.max(1, maxItems));
}

const SITE_CONTENTS_SELECT_V2 =
  'id, slug, category, title, subtitle, body, image_url, image_storage_path, show_on_home, status, display_order, created_by, updated_by, published_at, created_at, updated_at';
const SITE_CONTENTS_SELECT_LEGACY =
  'id, slug, category, title, subtitle, body, image_url, status, display_order, created_by, updated_by, published_at, created_at, updated_at';

export async function fetchPublishedContents(
  category?: ContentCategory
): Promise<SiteContentItem[]> {
  if (!supabase) return [];

  const runQuery = (selectFields: string) => {
    let query = supabase!
      .from('site_contents')
      .select(selectFields)
      .eq('status', 'published')
      .order('published_at', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false });

    if (category) {
      query = query.eq('category', category);
    }
    return query;
  };

  const v2Res = await runQuery(SITE_CONTENTS_SELECT_V2);
  if (!v2Res.error && v2Res.data) {
    return v2Res.data as unknown as SiteContentItem[];
  }
  if (v2Res.error && isMissingColumnError(v2Res.error)) {
    const legacyRes = await runQuery(SITE_CONTENTS_SELECT_LEGACY);
    if (legacyRes.error || !legacyRes.data) return [];
    return legacyRes.data as unknown as SiteContentItem[];
  }
  return [];
}

/**
 * Charge les publications récentes destinées à la page d'accueil et au bandeau défilant.
 */
export async function fetchHomePublications(): Promise<SiteContentItem[]> {
  const allPublished = await fetchPublishedContents();
  return filterHomePublications(allPublished);
}

export async function fetchPublishedEvents(): Promise<TempleEvent[]> {
  if (!supabase) return [];
  const { data, error } = await supabase
    .from('temple_events')
    .select(
      'id, title, description, event_date, location, capacity, registration_open, status, created_by, updated_by, created_at, updated_at'
    )
    .eq('status', 'published')
    .order('event_date', { ascending: true });

  if (error || !data) return [];
  return data as TempleEvent[];
}

function isMissingColumnError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code) : '';
  const message =
    'message' in error ? String((error as { message?: unknown }).message).toLowerCase() : '';
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    message.includes('column') ||
    message.includes('does not exist')
  );
}

export function filterEligibleHomeFeaturedMedia(
  items: MediaItem[],
  nowMs = Date.now()
): MediaItem[] {
  return items
    .filter((item) => {
      if (item.status !== 'published') return false;
      if (!item.show_on_home) return false;
      if (item.published_at) {
        const pubTime = new Date(item.published_at).getTime();
        if (Number.isFinite(pubTime) && pubTime > nowMs) return false;
      }
      return Boolean(sanitizeMediaOrLocalUrl(item.media_url));
    })
    .sort((a, b) => {
      const orderDiff = (a.home_display_order ?? a.display_order ?? 0) - (b.home_display_order ?? b.display_order ?? 0);
      if (orderDiff !== 0) return orderDiff;
      const aTime = new Date(a.published_at ?? a.created_at).getTime();
      const bTime = new Date(b.published_at ?? b.created_at).getTime();
      return bTime - aTime;
    });
}

export async function fetchPublishedMedia(mediaType?: MediaType): Promise<MediaItem[]> {
  if (!supabase) return [];

  const v3Select =
    'id, title, subtitle, description, description_html, category, media_type, media_url, thumbnail_url, alt_text, status, display_order, show_on_home, home_display_order, home_section_slot, published_at, created_by, updated_by, created_at, updated_at';
  const v2Select =
    'id, title, subtitle, description, category, media_type, media_url, thumbnail_url, alt_text, status, display_order, published_at, created_by, updated_by, created_at, updated_at';
  const legacySelect =
    'id, title, subtitle, media_type, media_url, thumbnail_url, status, display_order, created_by, updated_by, created_at, updated_at';

  const runQuery = (selectFields: string) => {
    let query = supabase!
      .from('media_items')
      .select(selectFields)
      .eq('status', 'published')
      .order('display_order', { ascending: true })
      .order('created_at', { ascending: false });

    if (mediaType) {
      query = query.eq('media_type', mediaType);
    }
    return query;
  };

  const v3Res = await runQuery(v3Select);
  let rows: MediaItem[] = [];
  if (!v3Res.error) {
    rows = (v3Res.data ?? []) as unknown as MediaItem[];
  } else if (isMissingColumnError(v3Res.error)) {
    const v2Res = await runQuery(v2Select);
    if (!v2Res.error) {
      rows = (v2Res.data ?? []) as unknown as MediaItem[];
    } else if (isMissingColumnError(v2Res.error)) {
      const fallbackRes = await runQuery(legacySelect);
      if (fallbackRes.error || !fallbackRes.data) return [];
      rows = fallbackRes.data as unknown as MediaItem[];
    } else {
      return [];
    }
  } else {
    return [];
  }

  const nowMs = Date.now();
  return rows.filter((item) => {
    if (!item.published_at) return true;
    const t = new Date(item.published_at).getTime();
    return !Number.isFinite(t) || t <= nowMs;
  });
}

export async function fetchHomeFeaturedMedia(): Promise<MediaItem[]> {
  if (!supabase) return [];

  const selectFields =
    'id, title, subtitle, description, description_html, category, media_type, media_url, thumbnail_url, alt_text, status, display_order, show_on_home, home_display_order, home_section_slot, published_at, created_by, updated_by, created_at, updated_at';

  const { data, error } = await supabase
    .from('media_items')
    .select(selectFields)
    .eq('status', 'published')
    .eq('show_on_home', true)
    .order('home_display_order', { ascending: true })
    .order('published_at', { ascending: false });

  if (error || !data) {
    return [];
  }

  return filterEligibleHomeFeaturedMedia(data as unknown as MediaItem[]);
}
