import { ENV_CONFIG } from '../config/env';
import { logSafeActivity, sanitizeTextField } from './memberService';
import { supabase } from './supabaseClient';
import {
  buildOrganizedMediaPath,
  inferMediaKindFromMime,
  validateBrowserFileForUpload,
} from '../utils/fileValidation';
import type {
  EditorialValidationStatus,
  MediaCategory,
  MediaItem,
  MediaType,
} from '../types/domain';

export const PUBLIC_MEDIA_BUCKET = 'public-media' as const;

export const MEDIA_CATEGORY_OPTIONS: { value: MediaCategory; label: string }[] = [
  { value: 'vie_temple', label: 'Vie du temple' },
  { value: 'ceremonies_evenements', label: 'Cérémonies et événements' },
  { value: 'activites_communautaires', label: 'Activités communautaires' },
  { value: 'culture_traditions', label: 'Culture et traditions' },
  { value: 'actualites', label: 'Actualités' },
  { value: 'galerie_photo', label: 'Galerie photographique' },
  { value: 'archives', label: 'Archives' },
];

export const MEDIA_CATEGORY_LABELS: Record<MediaCategory, string> = MEDIA_CATEGORY_OPTIONS.reduce(
  (acc, item) => {
    acc[item.value] = item.label;
    return acc;
  },
  {} as Record<MediaCategory, string>
);

export interface StorageUsageSnapshot {
  available: boolean;
  fileCount: number;
  totalBytes: number;
  maxFileBytes: number;
  measuredAt: string | null;
}

export interface UploadProgressInfo {
  loaded: number;
  total: number;
  percent: number;
}

function isMissingColumnOrFunctionError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code) : '';
  const message =
    'message' in error ? String((error as { message?: unknown }).message).toLowerCase() : '';
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    code === 'PGRST202' ||
    code === '42883' ||
    message.includes('column') ||
    message.includes('could not find the function') ||
    message.includes('does not exist')
  );
}

/**
 * Téléverse un fichier réel dans Supabase Storage (bucket public-media)
 * via XMLHttpRequest afin d'exposer la vraie progression (%) et l'annulation réelle.
 * Utilise le JWT de la session utilisateur (aucune clé service_role côté navigateur).
 */
export async function uploadMediaFileToStorage(params: {
  file: File;
  category: MediaCategory;
  onProgress?: (progress: UploadProgressInfo) => void;
  abortSignal?: AbortSignal;
}): Promise<{
  bucket: typeof PUBLIC_MEDIA_BUCKET;
  storagePath: string;
  publicUrl: string;
  mimeType: string;
  sizeBytes: number;
  mediaType: MediaType;
  originalFilename: string;
}> {
  if (!supabase) {
    throw new Error('Client Supabase non initialisé.');
  }
  if (!ENV_CONFIG.supabaseUrl || !ENV_CONFIG.supabaseAnonKey) {
    throw new Error('Configuration Supabase publique manquante.');
  }

  const validation = await validateBrowserFileForUpload(PUBLIC_MEDIA_BUCKET, params.file);
  if (!validation.ok) {
    throw new Error(validation.reason);
  }

  const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (sessionErr || !accessToken) {
    throw new Error('Session authentifiée requise pour téléverser un média.');
  }

  const storagePath = buildOrganizedMediaPath(
    params.category,
    params.file.name,
    validation.safeExtension
  );
  const encodedPath = storagePath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/');
  const uploadUrl = `${ENV_CONFIG.supabaseUrl}/storage/v1/object/${PUBLIC_MEDIA_BUCKET}/${encodedPath}`;

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();

    const handleAbort = () => {
      xhr.abort();
    };

    if (params.abortSignal) {
      if (params.abortSignal.aborted) {
        reject(new DOMException('Téléversement annulé.', 'AbortError'));
        return;
      }
      params.abortSignal.addEventListener('abort', handleAbort, { once: true });
    }

    const cleanup = () => {
      if (params.abortSignal) {
        params.abortSignal.removeEventListener('abort', handleAbort);
      }
    };

    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable && params.onProgress) {
        params.onProgress({
          loaded: event.loaded,
          total: event.total,
          percent: Math.min(100, Math.round((event.loaded / event.total) * 100)),
        });
      }
    });

    xhr.addEventListener('load', () => {
      cleanup();
      if (xhr.status >= 200 && xhr.status < 300) {
        params.onProgress?.({ loaded: params.file.size, total: params.file.size, percent: 100 });
        resolve();
        return;
      }
      let detail = `Échec du téléversement Storage (HTTP ${xhr.status}).`;
      try {
        const parsed = JSON.parse(xhr.responseText) as { message?: string; error?: string };
        if (parsed.message || parsed.error) {
          detail = parsed.message || parsed.error || detail;
        }
      } catch {
        // Garde le message HTTP générique
      }
      if (xhr.status === 403 || detail.toLowerCase().includes('policy')) {
        detail =
          'Accès Storage refusé : vérifiez votre rôle et que la migration SQL 202612200001 est appliquée dans Supabase.';
      }
      reject(new Error(detail));
    });

    xhr.addEventListener('error', () => {
      cleanup();
      reject(new Error('Erreur réseau pendant le téléversement du fichier.'));
    });

    xhr.addEventListener('abort', () => {
      cleanup();
      reject(new DOMException('Téléversement annulé par l’utilisateur.', 'AbortError'));
    });

    xhr.open('POST', uploadUrl, true);
    xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
    xhr.setRequestHeader('apikey', ENV_CONFIG.supabaseAnonKey);
    xhr.setRequestHeader('Content-Type', params.file.type || 'application/octet-stream');
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.setRequestHeader('Cache-Control', '3600');
    xhr.send(params.file);
  });

  const { data: pub } = supabase.storage.from(PUBLIC_MEDIA_BUCKET).getPublicUrl(storagePath);
  if (!pub?.publicUrl) {
    throw new Error('Impossible de générer l’URL publique du fichier téléversé.');
  }

  return {
    bucket: PUBLIC_MEDIA_BUCKET,
    storagePath,
    publicUrl: pub.publicUrl,
    mimeType: params.file.type,
    sizeBytes: params.file.size,
    mediaType: inferMediaKindFromMime(params.file.type),
    originalFilename: params.file.name.slice(0, 260),
  };
}

export async function removeStorageFiles(storagePaths: string[]): Promise<{
  removedCount: number;
  errorMessage: string | null;
}> {
  if (!supabase) return { removedCount: 0, errorMessage: 'Client Supabase non initialisé.' };
  const cleanPaths = storagePaths
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && !p.includes('..'));
  if (cleanPaths.length === 0) return { removedCount: 0, errorMessage: null };

  const { data, error } = await supabase.storage.from(PUBLIC_MEDIA_BUCKET).remove(cleanPaths);
  if (error) {
    return { removedCount: 0, errorMessage: error.message };
  }
  return { removedCount: data?.length ?? cleanPaths.length, errorMessage: null };
}

export async function fetchPublicMediaStorageUsage(): Promise<StorageUsageSnapshot> {
  if (!supabase) {
    return {
      available: false,
      fileCount: 0,
      totalBytes: 0,
      maxFileBytes: 52428800,
      measuredAt: null,
    };
  }
  const { data, error } = await supabase.rpc('get_public_media_storage_usage');
  if (error || !data) {
    return {
      available: false,
      fileCount: 0,
      totalBytes: 0,
      maxFileBytes: 52428800,
      measuredAt: null,
    };
  }
  const payload = data as {
    file_count?: number;
    total_bytes?: number;
    max_file_bytes?: number;
    measured_at?: string;
  };
  return {
    available: true,
    fileCount: Number(payload.file_count ?? 0),
    totalBytes: Number(payload.total_bytes ?? 0),
    maxFileBytes: Number(payload.max_file_bytes ?? 52428800),
    measuredAt: payload.measured_at ?? null,
  };
}

export interface SaveUploadedMediaInput {
  adminId: string;
  existingItem?: MediaItem | null;
  title: string;
  description?: string | null;
  category: MediaCategory;
  mediaType: MediaType;
  status: EditorialValidationStatus;
  publishedAt?: string | null;
  altText?: string | null;
  displayOrder?: number;
  uploadedFile?: {
    bucket: typeof PUBLIC_MEDIA_BUCKET;
    storagePath: string;
    publicUrl: string;
    mimeType: string;
    sizeBytes: number;
    originalFilename: string;
  } | null;
  uploadedCover?: {
    storagePath: string;
    publicUrl: string;
  } | null;
}

/**
 * Enregistre ou met à jour un média dans media_items avec rollback Storage automatique
 * en cas d'échec d'écriture SQL afin d'éviter les fichiers orphelins.
 */
export async function saveUploadedMediaRecord(
  input: SaveUploadedMediaInput
): Promise<{ item: MediaItem; usedExtendedSchema: boolean }> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');

  const cleanTitle = sanitizeTextField(input.title, 160);
  if (!cleanTitle || cleanTitle.length < 2) {
    throw new Error('Le titre du média doit contenir au moins 2 caractères.');
  }

  const existing = input.existingItem ?? null;
  const mediaUrl = input.uploadedFile?.publicUrl ?? existing?.media_url ?? '';
  if (!mediaUrl) {
    throw new Error('Veuillez sélectionner un fichier à téléverser depuis votre appareil.');
  }

  const cleanDesc = sanitizeTextField(input.description, 4000);
  const cleanSubtitle = cleanDesc ? cleanDesc.slice(0, 280) : existing?.subtitle ?? null;
  const cleanAlt = sanitizeTextField(input.altText, 400);
  const thumbnailUrl = input.uploadedCover?.publicUrl ?? existing?.thumbnail_url ?? null;
  const publishedAtIso =
    input.status === 'published'
      ? input.publishedAt
        ? new Date(input.publishedAt).toISOString()
        : existing?.published_at ?? new Date().toISOString()
      : input.publishedAt
        ? new Date(input.publishedAt).toISOString()
        : null;

  const extendedPayload = {
    title: cleanTitle,
    subtitle: cleanSubtitle,
    description: cleanDesc,
    category: input.category,
    media_type: input.mediaType,
    media_url: mediaUrl,
    thumbnail_url: thumbnailUrl,
    storage_bucket: input.uploadedFile?.bucket ?? existing?.storage_bucket ?? null,
    storage_path: input.uploadedFile?.storagePath ?? existing?.storage_path ?? null,
    thumbnail_storage_path:
      input.uploadedCover?.storagePath ?? existing?.thumbnail_storage_path ?? null,
    original_filename: input.uploadedFile?.originalFilename ?? existing?.original_filename ?? null,
    mime_type: input.uploadedFile?.mimeType ?? existing?.mime_type ?? null,
    file_size_bytes: input.uploadedFile?.sizeBytes ?? existing?.file_size_bytes ?? null,
    alt_text: cleanAlt,
    status: input.status,
    display_order: Number.isFinite(input.displayOrder) ? Math.trunc(Number(input.displayOrder)) : 0,
    published_at: publishedAtIso,
    updated_by: input.adminId,
  };

  let usedExtendedSchema = true;
  let savedRow: MediaItem | null = null;
  let dbError: unknown = null;

  if (existing) {
    const res = await supabase
      .from('media_items')
      .update(extendedPayload)
      .eq('id', existing.id)
      .select('*')
      .single();
    if (!res.error) {
      savedRow = res.data as MediaItem;
    } else if (isMissingColumnOrFunctionError(res.error)) {
      usedExtendedSchema = false;
      const legacyPayload = {
        title: cleanTitle,
        subtitle: cleanSubtitle,
        media_type: input.mediaType === 'document' ? 'photo' : input.mediaType,
        media_url: mediaUrl,
        thumbnail_url: thumbnailUrl,
        status: input.status,
        display_order: extendedPayload.display_order,
        updated_by: input.adminId,
      };
      const fallback = await supabase
        .from('media_items')
        .update(legacyPayload)
        .eq('id', existing.id)
        .select('*')
        .single();
      if (fallback.error) dbError = fallback.error;
      else savedRow = fallback.data as MediaItem;
    } else {
      dbError = res.error;
    }
  } else {
    const res = await supabase
      .from('media_items')
      .insert({ ...extendedPayload, created_by: input.adminId })
      .select('*')
      .single();
    if (!res.error) {
      savedRow = res.data as MediaItem;
    } else if (isMissingColumnOrFunctionError(res.error)) {
      usedExtendedSchema = false;
      const legacyPayload = {
        title: cleanTitle,
        subtitle: cleanSubtitle,
        media_type: input.mediaType === 'document' ? 'photo' : input.mediaType,
        media_url: mediaUrl,
        thumbnail_url: thumbnailUrl,
        status: input.status,
        display_order: extendedPayload.display_order,
        created_by: input.adminId,
        updated_by: input.adminId,
      };
      const fallback = await supabase
        .from('media_items')
        .insert(legacyPayload)
        .select('*')
        .single();
      if (fallback.error) dbError = fallback.error;
      else savedRow = fallback.data as MediaItem;
    } else {
      dbError = res.error;
    }
  }

  if (dbError || !savedRow) {
    // Rollback des fichiers nouvellement téléversés pour éviter les orphelins Storage
    const rollbackPaths: string[] = [];
    if (input.uploadedFile?.storagePath) rollbackPaths.push(input.uploadedFile.storagePath);
    if (input.uploadedCover?.storagePath) rollbackPaths.push(input.uploadedCover.storagePath);
    if (rollbackPaths.length > 0) {
      await removeStorageFiles(rollbackPaths);
    }
    const message =
      dbError && typeof dbError === 'object' && 'message' in dbError
        ? String((dbError as { message?: unknown }).message)
        : 'Erreur lors de l’enregistrement des métadonnées média.';
    throw new Error(message);
  }

  // En cas de remplacement de fichier sur un média existant, supprimer l'ancien fichier Storage
  if (existing) {
    const stalePaths: string[] = [];
    if (
      input.uploadedFile?.storagePath &&
      existing.storage_path &&
      existing.storage_path !== input.uploadedFile.storagePath
    ) {
      stalePaths.push(existing.storage_path);
    }
    if (
      input.uploadedCover?.storagePath &&
      existing.thumbnail_storage_path &&
      existing.thumbnail_storage_path !== input.uploadedCover.storagePath
    ) {
      stalePaths.push(existing.thumbnail_storage_path);
    }
    if (stalePaths.length > 0) {
      await removeStorageFiles(stalePaths);
    }
  }

  await logSafeActivity(
    input.adminId,
    existing ? 'admin_media_updated' : 'admin_media_uploaded',
    `${existing ? 'Média mis à jour' : 'Média téléversé'} : ${cleanTitle}`
  );

  return { item: savedRow, usedExtendedSchema };
}

export async function toggleMediaPublishStatus(
  adminId: string,
  item: MediaItem,
  publish: boolean
): Promise<MediaItem> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const nextStatus: EditorialValidationStatus = publish ? 'published' : 'draft';
  const { data, error } = await supabase
    .from('media_items')
    .update({ status: nextStatus, updated_by: adminId })
    .eq('id', item.id)
    .select('*')
    .single();
  if (error) throw new Error(error.message);
  await logSafeActivity(
    adminId,
    publish ? 'admin_media_published' : 'admin_media_unpublished',
    `Média ${publish ? 'publié' : 'dépublié'} : ${item.title}`
  );
  return data as MediaItem;
}

/**
 * Supprime les médias sélectionnés en base PostgreSQL et dans Supabase Storage
 * afin d'éviter tout enregistrement ou fichier orphelin.
 */
export async function deleteMediaItemsWithStorage(
  adminId: string,
  items: MediaItem[]
): Promise<{ deletedIds: string[]; storageWarning: string | null }> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  if (items.length === 0) return { deletedIds: [], storageWarning: null };

  const ids = items.map((i) => i.id);
  const pathsToRemove: string[] = [];
  for (const item of items) {
    if (item.storage_path) pathsToRemove.push(item.storage_path);
    if (item.thumbnail_storage_path) pathsToRemove.push(item.thumbnail_storage_path);
  }

  // Supprimer d'abord en base (garantit que les RLS admin sont vérifiées avant d'effacer Storage)
  const { error: dbError } = await supabase.from('media_items').delete().in('id', ids);
  if (dbError) {
    throw new Error(dbError.message);
  }

  let storageWarning: string | null = null;
  if (pathsToRemove.length > 0) {
    const rm = await removeStorageFiles(pathsToRemove);
    if (rm.errorMessage) {
      storageWarning = `Métadonnées supprimées, mais un ou plusieurs fichiers Storage n’ont pas pu être retirés : ${rm.errorMessage}`;
    }
  }

  await logSafeActivity(
    adminId,
    'admin_media_deleted',
    `${items.length} média(s) supprimé(s) (${items
      .slice(0, 3)
      .map((i) => i.title)
      .join(', ')}${items.length > 3 ? '…' : ''}).`
  );

  return { deletedIds: ids, storageWarning };
}
