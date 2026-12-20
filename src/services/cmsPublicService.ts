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

export async function fetchPublishedContents(
  category?: ContentCategory
): Promise<SiteContentItem[]> {
  if (!supabase) return [];

  let query = supabase
    .from('site_contents')
    .select(
      'id, slug, category, title, subtitle, body, image_url, status, display_order, created_by, updated_by, published_at, created_at, updated_at'
    )
    .eq('status', 'published')
    .order('display_order', { ascending: true })
    .order('created_at', { ascending: false });

  if (category) {
    query = query.eq('category', category);
  }

  const { data, error } = await query;
  if (error || !data) return [];
  return data as SiteContentItem[];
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

export async function fetchPublishedMedia(mediaType?: MediaType): Promise<MediaItem[]> {
  if (!supabase) return [];

  const extendedSelect =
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

  const extendedRes = await runQuery(extendedSelect);
  if (!extendedRes.error) {
    return (extendedRes.data ?? []) as unknown as MediaItem[];
  }
  if (!isMissingColumnError(extendedRes.error)) {
    return [];
  }

  const fallbackRes = await runQuery(legacySelect);
  if (fallbackRes.error || !fallbackRes.data) return [];
  return fallbackRes.data as unknown as MediaItem[];
}
