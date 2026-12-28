import { isProtectedDirectionRole, normalizeAppRole, normalizeRoleList } from '../config/permissions';
import { sanitizeMediaOrLocalUrl } from './cmsPublicService';
import { filterUnreferencedStoragePaths, removeStorageFiles } from './mediaStorageService';
import { logSafeActivity, sanitizeTextField } from './memberService';
import { supabase } from './supabaseClient';
import {
  contentInputSchema,
  eventInputSchema,
  getFirstZodErrorMessage,
  mediaInputSchema,
} from '../utils/validation';
import type {
  AccountStatus,
  AdminMemberSummary,
  AppRole,
  ContentCategory,
  EditorialValidationStatus,
  EventStatus,
  MediaItem,
  MediaType,
  MemberProfile,
  SiteContentItem,
  SiteFeatureFlag,
  SiteSetting,
  TempleEvent,
  UserDeletionPreview,
  UserDeletionResult,
  UserRoleRecord,
} from '../types/domain';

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

export function slugifyTitle(title: string): string {
  const base = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90);
  return base || `element-${Date.now()}`;
}

export function inferSettingCategory(key: string): string {
  const k = key.toLowerCase();
  if (k.startsWith('official_name') || k.startsWith('institution_') || k.startsWith('hero_') || k.startsWith('footer_presentation')) {
    return 'identity';
  }
  if (k.includes('logo') || k.startsWith('brand')) return 'branding';
  if (k.includes('theme') || k.startsWith('appearance')) return 'appearance';
  if (k.includes('color') || k.includes('font') || k.startsWith('typo')) return 'typography';
  if (k.startsWith('nav_')) return 'navigation';
  if (k.startsWith('footer_')) return 'footer';
  if (k.startsWith('contact_') || k.startsWith('official_email') || k.startsWith('official_phone') || k.startsWith('official_address')) {
    return 'contact';
  }
  if (k.startsWith('geo_')) return 'geolocation';
  if (k.startsWith('social_')) return 'social';
  if (k.startsWith('notif_')) return 'notifications';
  if (k.startsWith('seo_')) return 'seo';
  if (k.startsWith('modules_')) return 'modules';
  if (k.startsWith('roles_')) return 'roles';
  if (k.startsWith('security_')) return 'security';
  if (k.startsWith('maintenance_')) return 'maintenance';
  if (k.startsWith('backup_')) return 'backups';
  return 'identity';
}

function isMissingColumnError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code) : '';
  const message =
    'message' in error ? String((error as { message?: unknown }).message).toLowerCase() : '';
  return code === '42703' || code === 'PGRST204' || message.includes('column');
}

export interface AdminWorkspaceData {
  contents: SiteContentItem[];
  events: TempleEvent[];
  media: MediaItem[];
  features: SiteFeatureFlag[];
  settings: SiteSetting[];
  members: AdminMemberSummary[];
  cmsMigrationPending: boolean;
  extendedSettingsReady: boolean;
}

export async function fetchAdminWorkspace(): Promise<AdminWorkspaceData> {
  if (!supabase) {
    return {
      contents: [],
      events: [],
      media: [],
      features: [],
      settings: [],
      members: [],
      cmsMigrationPending: true,
      extendedSettingsReady: false,
    };
  }

  const [
    contentsRes,
    eventsRes,
    mediaRes,
    featuresRes,
    settingsExtendedRes,
    profilesRes,
    rolesRes,
  ] = await Promise.all([
    supabase
      .from('site_contents')
      .select(
        'id, slug, category, title, subtitle, body, image_url, image_storage_path, show_on_home, status, display_order, created_by, updated_by, published_at, created_at, updated_at'
      )
      .order('display_order', { ascending: true })
      .order('updated_at', { ascending: false }),
    supabase
      .from('temple_events')
      .select(
        'id, title, description, event_date, location, capacity, registration_open, status, created_by, updated_by, created_at, updated_at'
      )
      .order('event_date', { ascending: true }),
    supabase
      .from('media_items')
      .select('*')
      .order('display_order', { ascending: true })
      .order('created_at', { ascending: false }),
    supabase
      .from('site_features')
      .select('key, label, description, category, is_enabled, updated_by, updated_at')
      .order('category', { ascending: true })
      .order('label', { ascending: true }),
    supabase
      .from('site_settings')
      .select(
        'key, label, value, category, value_type, is_sensitive, requires_confirmation, version, updated_by, updated_at'
      )
      .order('key', { ascending: true }),
    supabase
      .from('profiles')
      .select(
        'id, full_name, email, avatar_url, phone, country, city, account_status, profile_completed, auth_provider, created_at, updated_at, last_login_at, member_number'
      )
      .order('created_at', { ascending: false }),
    supabase
      .from('user_roles')
      .select('id, user_id, role, granted_by, created_at'),
  ]);

  let profilesData = (profilesRes.data ?? []) as MemberProfile[];
  if (profilesRes.error && isMissingColumnError(profilesRes.error)) {
    const fallbackProfiles = await supabase
      .from('profiles')
      .select(
        'id, full_name, email, avatar_url, phone, country, city, account_status, profile_completed, auth_provider, created_at, updated_at, last_login_at'
      )
      .order('created_at', { ascending: false });
    profilesData = (fallbackProfiles.data ?? []) as MemberProfile[];
  }

  let effectiveContentsRes = contentsRes;
  if (contentsRes.error && isMissingColumnError(contentsRes.error)) {
    const fallbackContents = await supabase
      .from('site_contents')
      .select(
        'id, slug, category, title, subtitle, body, image_url, status, display_order, created_by, updated_by, published_at, created_at, updated_at'
      )
      .order('display_order', { ascending: true })
      .order('updated_at', { ascending: false });
    effectiveContentsRes = fallbackContents as typeof contentsRes;
  }

  let settingsError = settingsExtendedRes.error;
  let extendedSettingsReady = !settingsError;
  let settingsRows = (settingsExtendedRes.data ?? []) as SiteSetting[];

  if (settingsError && isMissingColumnError(settingsError)) {
    const fallbackRes = await supabase
      .from('site_settings')
      .select('key, label, value, updated_by, updated_at')
      .order('key', { ascending: true });
    settingsError = fallbackRes.error;
    extendedSettingsReady = false;
    settingsRows = ((fallbackRes.data ?? []) as SiteSetting[]).map((row) => ({
      ...row,
      category: row.category ?? inferSettingCategory(row.key),
      value_type: row.value_type ?? 'text',
      is_sensitive: row.is_sensitive ?? false,
      requires_confirmation: row.requires_confirmation ?? false,
      version: row.version ?? 1,
    }));
  } else {
    settingsRows = settingsRows.map((row) => ({
      ...row,
      category: row.category ?? inferSettingCategory(row.key),
      version: row.version ?? 1,
    }));
  }

  const cmsMissing =
    isMissingCmsTableError(effectiveContentsRes.error) ||
    isMissingCmsTableError(eventsRes.error) ||
    isMissingCmsTableError(mediaRes.error) ||
    isMissingCmsTableError(featuresRes.error) ||
    isMissingCmsTableError(settingsError);

  const profiles = profilesData;
  const roleRows = (rolesRes.data ?? []) as UserRoleRecord[];
  const rolesByUser = new Map<string, AppRole[]>();
  for (const row of roleRows) {
    const normalized = normalizeAppRole(row.role);
    if (!normalized) continue;
    const existing = rolesByUser.get(row.user_id) ?? [];
    if (!existing.includes(normalized)) {
      existing.push(normalized);
    }
    rolesByUser.set(row.user_id, existing);
  }

  const members: AdminMemberSummary[] = profiles.map((profile) => {
    const norm = normalizeRoleList(rolesByUser.get(profile.id) ?? ['member']);
    return {
      profile,
      roles: norm.length > 0 ? norm : ['member'],
    };
  });

  return {
    contents: cmsMissing ? [] : ((effectiveContentsRes.data ?? []) as SiteContentItem[]),
    events: cmsMissing ? [] : ((eventsRes.data ?? []) as TempleEvent[]),
    media: cmsMissing ? [] : ((mediaRes.data ?? []) as MediaItem[]),
    features: cmsMissing ? [] : ((featuresRes.data ?? []) as SiteFeatureFlag[]),
    settings: cmsMissing ? [] : settingsRows,
    members,
    cmsMigrationPending: cmsMissing,
    extendedSettingsReady,
  };
}

/**
 * Charge exclusivement les ressources éditoriales (contenus, événements, médias).
 * Ne lit jamais profiles, user_roles, site_settings ni site_features.
 */
export async function fetchEditorWorkspace(): Promise<{
  contents: SiteContentItem[];
  events: TempleEvent[];
  media: MediaItem[];
  cmsMigrationPending: boolean;
}> {
  if (!supabase) {
    return { contents: [], events: [], media: [], cmsMigrationPending: true };
  }
  const [contentsRes, eventsRes, mediaRes] = await Promise.all([
    supabase
      .from('site_contents')
      .select(
        'id, slug, category, title, subtitle, body, image_url, image_storage_path, show_on_home, status, display_order, created_by, updated_by, published_at, created_at, updated_at'
      )
      .order('display_order', { ascending: true })
      .order('created_at', { ascending: false }),
    supabase
      .from('temple_events')
      .select('id, title, description, event_date, location, capacity, registration_open, status, created_by, updated_by, created_at, updated_at')
      .order('event_date', { ascending: false }),
    supabase
      .from('media_items')
      .select('id, title, subtitle, media_type, media_url, thumbnail_url, status, display_order, created_by, updated_by, created_at, updated_at')
      .order('display_order', { ascending: true })
      .order('created_at', { ascending: false }),
  ]);

  let effectiveContentsRes = contentsRes;
  if (contentsRes.error && isMissingColumnError(contentsRes.error)) {
    const fallbackContents = await supabase
      .from('site_contents')
      .select(
        'id, slug, category, title, subtitle, body, image_url, status, display_order, created_by, updated_by, published_at, created_at, updated_at'
      )
      .order('display_order', { ascending: true })
      .order('created_at', { ascending: false });
    effectiveContentsRes = fallbackContents as typeof contentsRes;
  }

  const cmsMissing =
    isMissingCmsTableError(effectiveContentsRes.error) ||
    isMissingCmsTableError(eventsRes.error) ||
    isMissingCmsTableError(mediaRes.error);

  return {
    contents: cmsMissing ? [] : ((effectiveContentsRes.data ?? []) as SiteContentItem[]),
    events: cmsMissing ? [] : ((eventsRes.data ?? []) as TempleEvent[]),
    media: cmsMissing ? [] : ((mediaRes.data ?? []) as MediaItem[]),
    cmsMigrationPending: cmsMissing,
  };
}

export interface ContentFormInput {
  category: ContentCategory;
  title: string;
  subtitle?: string | null;
  body: string;
  image_url?: string | null;
  image_storage_path?: string | null;
  show_on_home?: boolean;
  status: EditorialValidationStatus;
  display_order?: number;
}

export interface SaveSiteContentOptions {
  existingPublishedAt?: string | null;
  previousStoragePath?: string | null;
}

export async function saveSiteContent(
  adminId: string,
  input: ContentFormInput,
  existingId?: string,
  options?: SaveSiteContentOptions
): Promise<SiteContentItem> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');

  const parsed = contentInputSchema.safeParse({
    category: input.category,
    title: input.title,
    subtitle: input.subtitle ?? null,
    body: input.body,
    image_url: input.image_url ?? '',
    image_storage_path: input.image_storage_path ?? null,
    show_on_home: typeof input.show_on_home === 'boolean' ? input.show_on_home : undefined,
    status: input.status,
    display_order: Number.isFinite(input.display_order) ? Math.trunc(Number(input.display_order)) : 0,
  });
  if (!parsed.success) {
    throw new Error(getFirstZodErrorMessage(parsed.error));
  }

  const title = parsed.data.title;
  const body = parsed.data.body;
  const subtitle = sanitizeTextField(parsed.data.subtitle, 300);
  const safeImageUrl = parsed.data.image_url ? sanitizeMediaOrLocalUrl(parsed.data.image_url) : null;
  if (parsed.data.image_url && !safeImageUrl) {
    throw new Error('L’URL de l’image doit commencer par https:// ou /assets/.');
  }
  const safeStoragePath = safeImageUrl ? parsed.data.image_storage_path ?? null : null;
  const publishedAt =
    parsed.data.status === 'published'
      ? options?.existingPublishedAt ?? new Date().toISOString()
      : null;

  const legacyPayload = {
    category: parsed.data.category,
    title,
    subtitle,
    body,
    image_url: safeImageUrl,
    status: parsed.data.status,
    display_order: parsed.data.display_order ?? 0,
    updated_by: adminId,
    published_at: publishedAt,
  };

  const extendedPayload = {
    ...legacyPayload,
    image_storage_path: safeStoragePath,
    show_on_home:
      typeof parsed.data.show_on_home === 'boolean'
        ? parsed.data.show_on_home
        : parsed.data.category !== 'page_section' && parsed.data.category !== 'service',
  };

  const runWrite = async (payload: Record<string, unknown>) => {
    if (existingId) {
      return supabase!
        .from('site_contents')
        .update(payload)
        .eq('id', existingId)
        .select()
        .single();
    }
    const slug = `${slugifyTitle(title)}-${Date.now().toString(36).slice(-4)}`;
    return supabase!
      .from('site_contents')
      .insert({
        ...payload,
        slug,
        created_by: adminId,
      })
      .select()
      .single();
  };

  let writeRes = await runWrite(extendedPayload);
  if (writeRes.error && isMissingColumnError(writeRes.error)) {
    writeRes = await runWrite(legacyPayload);
  }
  if (writeRes.error || !writeRes.data) {
    throw new Error(writeRes.error?.message || 'Erreur lors de l’enregistrement du contenu.');
  }

  // Si l'image a été remplacée ou retirée, nettoyer l'ancien fichier Storage
  // uniquement après succès SQL et s'il n'est plus référencé ailleurs.
  const prevPath = options?.previousStoragePath?.trim() || null;
  if (existingId && prevPath && prevPath !== safeStoragePath) {
    try {
      const check = await filterUnreferencedStoragePaths([prevPath], [], {
        excludeContentIds: [existingId],
      });
      if (!check.checkFailed && check.safeToRemove.length > 0) {
        await removeStorageFiles(check.safeToRemove);
      }
    } catch {
      // Le nettoyage best-effort ne doit jamais bloquer la sauvegarde (ex. rôle éditeur)
    }
  }

  await logSafeActivity(
    adminId,
    existingId ? 'admin_content_updated' : 'admin_content_created',
    existingId ? `Contenu modifié : ${title}` : `Contenu ajouté : ${title}`
  );
  return writeRes.data as SiteContentItem;
}

export async function toggleSiteContentHomeVisibility(
  adminId: string,
  item: SiteContentItem,
  showOnHome: boolean
): Promise<SiteContentItem> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { data, error } = await supabase
    .from('site_contents')
    .update({ show_on_home: showOnHome, updated_by: adminId })
    .eq('id', item.id)
    .select()
    .single();
  if (error) {
    if (isMissingColumnError(error)) {
      throw new Error(
        'Exécutez la migration SQL 202701080001 dans Supabase pour activer le contrôle d’affichage sur la page d’accueil.'
      );
    }
    throw new Error(error.message);
  }
  await logSafeActivity(
    adminId,
    'admin_content_home_visibility_updated',
    `${showOnHome ? 'Affiché' : 'Masqué'} sur la page d’accueil : ${item.title}`
  );
  return data as SiteContentItem;
}

export async function deleteSiteContent(
  adminId: string,
  contentId: string,
  options?: { storagePath?: string | null }
): Promise<void> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { error } = await supabase.from('site_contents').delete().eq('id', contentId);
  if (error) throw new Error(error.message);

  const storagePath = options?.storagePath?.trim() || null;
  if (storagePath) {
    try {
      const check = await filterUnreferencedStoragePaths([storagePath], [], {
        excludeContentIds: [contentId],
      });
      if (!check.checkFailed && check.safeToRemove.length > 0) {
        await removeStorageFiles(check.safeToRemove);
      }
    } catch {
      // Ne bloque pas la suppression SQL si le fichier Storage est déjà retiré ou restreint
    }
  }

  await logSafeActivity(adminId, 'admin_content_deleted', `Contenu supprimé (${contentId}).`);
}

export interface EventFormInput {
  title: string;
  description: string;
  event_date: string;
  location: string;
  capacity?: number | null;
  registration_open: boolean;
  status: EventStatus;
}

export async function saveTempleEvent(
  adminId: string,
  input: EventFormInput,
  existingId?: string
): Promise<TempleEvent> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');

  const capacityInput =
    input.capacity && Number(input.capacity) > 0 ? Math.floor(Number(input.capacity)) : null;

  const parsed = eventInputSchema.safeParse({
    title: input.title,
    description: input.description,
    event_date: input.event_date,
    location: input.location,
    capacity: capacityInput,
    registration_open: Boolean(input.registration_open),
    status: input.status,
  });
  if (!parsed.success) {
    throw new Error(getFirstZodErrorMessage(parsed.error));
  }

  const title = parsed.data.title;
  const parsedDate = new Date(parsed.data.event_date);

  const payload = {
    title,
    description: parsed.data.description,
    event_date: parsedDate.toISOString(),
    location: parsed.data.location,
    capacity: parsed.data.capacity ?? null,
    registration_open: parsed.data.registration_open,
    status: parsed.data.status,
    updated_by: adminId,
  };

  if (existingId) {
    const { data, error } = await supabase
      .from('temple_events')
      .update(payload)
      .eq('id', existingId)
      .select()
      .single();
    if (error) throw new Error(error.message);
    await logSafeActivity(adminId, 'admin_event_updated', `Événement modifié : ${title}`);
    return data as TempleEvent;
  }

  const { data, error } = await supabase
    .from('temple_events')
    .insert({ ...payload, created_by: adminId })
    .select()
    .single();
  if (error) throw new Error(error.message);
  await logSafeActivity(adminId, 'admin_event_created', `Événement créé : ${title}`);
  return data as TempleEvent;
}

export async function deleteTempleEvent(adminId: string, eventId: string): Promise<void> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { error } = await supabase.from('temple_events').delete().eq('id', eventId);
  if (error) throw new Error(error.message);
  await logSafeActivity(adminId, 'admin_event_deleted', `Événement supprimé (${eventId}).`);
}

export interface MediaFormInput {
  title: string;
  subtitle?: string | null;
  media_type: MediaType;
  media_url: string;
  thumbnail_url?: string | null;
  status: EditorialValidationStatus;
  display_order?: number;
}

export async function saveMediaItem(
  adminId: string,
  input: MediaFormInput,
  existingId?: string
): Promise<MediaItem> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');

  const parsed = mediaInputSchema.safeParse({
    title: input.title,
    subtitle: input.subtitle ?? null,
    media_type: input.media_type,
    media_url: input.media_url,
    thumbnail_url: input.thumbnail_url ?? '',
    status: input.status,
    display_order: Number.isFinite(input.display_order) ? Math.trunc(Number(input.display_order)) : 0,
  });
  if (!parsed.success) {
    throw new Error(getFirstZodErrorMessage(parsed.error));
  }

  const title = parsed.data.title;
  const safeMediaUrl = sanitizeMediaOrLocalUrl(parsed.data.media_url);
  if (!safeMediaUrl) {
    throw new Error('Une URL média valide (https:// ou /assets/) est obligatoire.');
  }

  const safeThumb = parsed.data.thumbnail_url
    ? sanitizeMediaOrLocalUrl(parsed.data.thumbnail_url)
    : null;
  if (parsed.data.thumbnail_url && !safeThumb) {
    throw new Error('La miniature doit être une URL https:// ou /assets/.');
  }

  const payload = {
    title,
    subtitle: sanitizeTextField(parsed.data.subtitle, 280),
    media_type: parsed.data.media_type,
    media_url: safeMediaUrl,
    thumbnail_url: safeThumb,
    status: parsed.data.status,
    display_order: parsed.data.display_order ?? 0,
    updated_by: adminId,
  };

  if (existingId) {
    const { data, error } = await supabase
      .from('media_items')
      .update(payload)
      .eq('id', existingId)
      .select()
      .single();
    if (error) throw new Error(error.message);
    await logSafeActivity(adminId, 'admin_media_updated', `Média modifié : ${title}`);
    return data as MediaItem;
  }

  const { data, error } = await supabase
    .from('media_items')
    .insert({ ...payload, created_by: adminId })
    .select()
    .single();
  if (error) throw new Error(error.message);
  await logSafeActivity(adminId, 'admin_media_created', `Média ajouté : ${title}`);
  return data as MediaItem;
}

export async function deleteMediaItem(adminId: string, mediaId: string): Promise<void> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { error } = await supabase.from('media_items').delete().eq('id', mediaId);
  if (error) throw new Error(error.message);
  await logSafeActivity(adminId, 'admin_media_deleted', `Média supprimé (${mediaId}).`);
}

export async function toggleSiteFeature(
  adminId: string,
  key: string,
  isEnabled: boolean
): Promise<SiteFeatureFlag> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { data, error } = await supabase
    .from('site_features')
    .update({ is_enabled: isEnabled, updated_by: adminId })
    .eq('key', key)
    .select()
    .single();

  if (error) throw new Error(error.message);
  await logSafeActivity(
    adminId,
    'admin_feature_toggled',
    `Fonctionnalité ${key} ${isEnabled ? 'activée' : 'désactivée'}.`
  );
  return data as SiteFeatureFlag;
}

export async function updateSiteSetting(
  adminId: string,
  key: string,
  value: string
): Promise<SiteSetting> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const cleanValue = value.trim().slice(0, 2000);
  const { data, error } = await supabase
    .from('site_settings')
    .update({ value: cleanValue, updated_by: adminId })
    .eq('key', key)
    .select()
    .single();

  if (error) throw new Error(error.message);
  await logSafeActivity(adminId, 'admin_setting_updated', `Paramètre ${key} mis à jour.`);
  return data as SiteSetting;
}

export async function grantUserRole(
  adminId: string,
  targetUserId: string,
  role: AppRole
): Promise<void> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const normalizedRole = normalizeAppRole(role);
  if (!normalizedRole) return;

  const { error: rpcError } = await supabase.rpc('direction_manage_user_role', {
    _target_user_id: targetUserId,
    _role: normalizedRole,
    _operation: 'grant',
    _justification: null,
  });

  if (rpcError) {
    throw new Error(rpcError.message);
  }
  await logSafeActivity(
    adminId,
    'admin_action',
    `Attribution du rôle ${normalizedRole} à l’utilisateur ${targetUserId}.`
  ).catch(() => {});
}

export async function revokeUserRole(
  adminId: string,
  targetUserId: string,
  role: AppRole
): Promise<void> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const normalizedRole = normalizeAppRole(role);
  if (!normalizedRole) return;

  if (adminId === targetUserId && isProtectedDirectionRole(normalizedRole)) {
    throw new Error(
      'Par sécurité, vous ne pouvez pas retirer votre propre rôle de direction.'
    );
  }
  if (isProtectedDirectionRole(normalizedRole)) {
    throw new Error(
      'Le retrait d’un rôle de direction (administrator / spiritual_responsible) exige la procédure exceptionnelle auditée.'
    );
  }
  if (normalizedRole === 'member') {
    throw new Error('Le rôle de base member est conservé pour tout compte actif.');
  }

  const { error: rpcError } = await supabase.rpc('direction_manage_user_role', {
    _target_user_id: targetUserId,
    _role: normalizedRole,
    _operation: 'revoke',
    _justification: null,
  });

  if (rpcError) {
    throw new Error(rpcError.message);
  }
  await logSafeActivity(
    adminId,
    'admin_action',
    `Retrait du rôle ${normalizedRole} pour l’utilisateur ${targetUserId}.`
  ).catch(() => {});
}

export async function updateMemberAccountStatus(
  adminId: string,
  targetUserId: string,
  status: AccountStatus
): Promise<void> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  if (adminId === targetUserId && status !== 'active') {
    throw new Error('Vous ne pouvez pas suspendre ou archiver votre propre compte.');
  }

  const { error: rpcError } = await supabase.rpc('direction_set_account_status', {
    _target_user_id: targetUserId,
    _new_status: status,
    _justification: null,
  });

  if (rpcError) {
    throw new Error(rpcError.message);
  }
  await logSafeActivity(
    adminId,
    'admin_action',
    `Statut du compte ${targetUserId} modifié vers ${status}.`
  ).catch(() => {});
}

// -----------------------------------------------------------------------------
// GESTION SÉCURISÉE CÔTÉ SERVEUR : APERÇU, ARCHIVAGE & SUPPRESSION DÉFINITIVE
// Passe exclusivement par l'Edge Function `admin-delete-user` (zéro service_role côté client).
// -----------------------------------------------------------------------------
async function invokeAdminDeleteUserFunction<T>(payload: {
  targetUserId: string;
  mode: 'preview' | 'archive' | 'permanent';
  confirmationText?: string;
  reason?: string;
}): Promise<T> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { data, error } = await supabase.functions.invoke('admin-delete-user', {
    body: payload,
  });
  if (error) {
    const contextBody =
      data && typeof data === 'object' && 'error' in data
        ? String((data as { error?: unknown }).error ?? '')
        : '';
    throw new Error(
      contextBody ||
        error.message ||
        'La fonction serveur admin-delete-user est inaccessible ou non déployée.'
    );
  }
  if (data && typeof data === 'object' && 'error' in data && (data as { error?: unknown }).error) {
    throw new Error(String((data as { error: unknown }).error));
  }
  return data as T;
}

export async function previewUserDeletion(targetUserId: string): Promise<UserDeletionPreview> {
  return invokeAdminDeleteUserFunction<UserDeletionPreview>({
    targetUserId,
    mode: 'preview',
  });
}

export async function archiveUserAccount(
  targetUserId: string,
  reason?: string
): Promise<UserDeletionResult> {
  return invokeAdminDeleteUserFunction<UserDeletionResult>({
    targetUserId,
    mode: 'archive',
    reason,
  });
}

export async function permanentlyDeleteUserAccount(
  targetUserId: string,
  confirmationText: string,
  reason?: string
): Promise<UserDeletionResult> {
  return invokeAdminDeleteUserFunction<UserDeletionResult>({
    targetUserId,
    mode: 'permanent',
    confirmationText,
    reason,
  });
}

