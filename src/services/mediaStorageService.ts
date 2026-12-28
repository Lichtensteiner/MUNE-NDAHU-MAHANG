import { ENV_CONFIG } from '../config/env';
import { logSafeActivity, sanitizeTextField } from './memberService';
import { supabase } from './supabaseClient';
import {
  buildOrganizedMediaPath,
  inferMediaKindFromMime,
  validateBrowserFileForUpload,
  validatePublicationImageFile,
} from '../utils/fileValidation';
import { richTextToPlainText, sanitizeRichTextHtml } from '../utils/richText';
import type {
  EditorialValidationStatus,
  HomeSectionSlot,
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

export const HOME_SECTION_SLOT_OPTIONS: { value: HomeSectionSlot; label: string }[] = [
  { value: 'featured_gallery', label: 'Publication mise en avant (À la une)' },
  { value: 'hero_banner', label: 'Bannière principale (Haut de page)' },
  { value: 'hero_papa_eli', label: 'Portrait officiel Papa Eli (Accueil)' },
  { value: 'card_temple', label: 'Carte découverte — Le Temple à Ntoum' },
  { value: 'card_tradition', label: 'Carte découverte — Histoire & Tradition' },
  { value: 'card_activites', label: 'Carte découverte — Activités & Services' },
  { value: 'card_evenements', label: 'Carte découverte — Événements & Annonces' },
  { value: 'section_ngombi', label: 'Section Harpe sacrée Ngombi' },
  { value: 'section_mission', label: 'Section Notre mission et nos valeurs' },
];

export const HOME_SECTION_SLOT_LABELS: Record<HomeSectionSlot, string> =
  HOME_SECTION_SLOT_OPTIONS.reduce(
    (acc, item) => {
      acc[item.value] = item.label;
      return acc;
    },
    {} as Record<HomeSectionSlot, string>
  );

export interface HomeMediaCatalogEntry {
  slot: Exclude<HomeSectionSlot, 'featured_gallery'>;
  title: string;
  subtitle: string;
  descriptionHtml: string;
  category: MediaCategory;
  mediaUrl: string;
  altText: string;
  homeDisplayOrder: number;
}

export const HOME_DEFAULT_MEDIA_CATALOG: HomeMediaCatalogEntry[] = [
  {
    slot: 'hero_banner',
    title: 'Paysage naturel de l’Estuaire à l’aube',
    subtitle: 'Bannière principale de la page d’accueil',
    descriptionHtml:
      '<h3>Bannière d’accueil</h3><p>Paysage naturel de l’Estuaire à l’aube accompagnant la présentation officielle de <strong>MUNE NDAHU MAHANG (C.I.T.R.A.B.)</strong>.</p>',
    category: 'vie_temple',
    mediaUrl: '/src/assets/images/gabon_river_mist_hero_1797519133130.jpg',
    altText: 'Paysage naturel gabonais à l’aube dans l’Estuaire',
    homeDisplayOrder: 1,
  },
  {
    slot: 'hero_papa_eli',
    title: 'Photographie officielle avec Papa Eli',
    subtitle: 'Visuel principal de présentation',
    descriptionHtml:
      '<h3>Papa Eli</h3><p>Photographie officielle conservée dans son intégrité d’origine pour l’accueil et la page dédiée à <strong>Papa Eli</strong>.</p>',
    category: 'culture_traditions',
    mediaUrl: '/assets/aistudio/Accueil_mystique_du_temple_Bwiti_au_Gabon_39c0e28d.png',
    altText: 'Photographie officielle avec Papa Eli',
    homeDisplayOrder: 2,
  },
  {
    slot: 'card_temple',
    title: 'Le Temple à Ntoum',
    subtitle: 'Architecture d’accueil et cadre naturel au cœur de l’Estuaire.',
    descriptionHtml:
      '<h3>Le Temple à Ntoum</h3><p>Architecture d’accueil et cadre naturel au cœur de l’Estuaire.</p><p>Ce visuel illustre la carte découverte dédiée au sanctuaire sur la page d’accueil.</p>',
    category: 'vie_temple',
    mediaUrl: '/src/assets/images/ntoum_sanctuary_pavilion_1797515991533.jpg',
    altText: 'Pavillon architectural en bois entouré de forêt à Ntoum',
    homeDisplayOrder: 3,
  },
  {
    slot: 'card_tradition',
    title: 'Histoire & Tradition',
    subtitle: 'Transmission culturelle et repères publics validés.',
    descriptionHtml:
      '<h3>Histoire &amp; Tradition</h3><p>Transmission culturelle et repères publics validés sous l’autorité de <strong>Papa Eli</strong>.</p>',
    category: 'culture_traditions',
    mediaUrl: '/src/assets/images/culture_transmission_editorial_1797519133530.jpg',
    altText: 'Table de travail en bois sombre et ouvrages d’archives',
    homeDisplayOrder: 4,
  },
  {
    slot: 'card_activites',
    title: 'Activités & Services',
    subtitle: 'Rencontres ouvertes et modalités d’accompagnement.',
    descriptionHtml:
      '<h3>Activités &amp; Services</h3><p>Rencontres ouvertes et modalités d’accompagnement du sanctuaire.</p>',
    category: 'activites_communautaires',
    mediaUrl: '/src/assets/images/community_gathering_pavilion_1797519134167.jpg',
    altText: 'Pavillon ouvert en bois naturel pour l’accueil des rencontres',
    homeDisplayOrder: 5,
  },
  {
    slot: 'card_evenements',
    title: 'Événements & Annonces',
    subtitle: 'Calendrier officiel et actualités du sanctuaire.',
    descriptionHtml:
      '<h3>Événements &amp; Annonces</h3><p>Calendrier officiel et actualités publiés après validation du responsable.</p>',
    category: 'ceremonies_evenements',
    mediaUrl: '/src/assets/images/ntoum_calendar_events_banner_1797519134086.jpg',
    altText: 'Cour en pierre et bois du temple en fin d’après-midi',
    homeDisplayOrder: 6,
  },
  {
    slot: 'section_ngombi',
    title: 'Harpe sacrée Ngombi',
    subtitle: 'Patrimoine visuel officiel C.I.T.R.A.B. conservé dans son intégrité originale.',
    descriptionHtml:
      '<h2>LA HARPE SACRÉE</h2><h3>Présentation</h3><p>La harpe sacrée occupe une place importante dans les traditions et les cérémonies du Bwiti.</p><h3>Signification spirituelle</h3><p>Elle accompagne les chants et les moments de communion spirituelle.</p><p>Ses principales dimensions symboliques :</p><ul><li>La transmission des traditions.</li><li>La mémoire ancestrale.</li><li>L’unité et le partage.</li></ul>',
    category: 'culture_traditions',
    mediaUrl: '/assets/aistudio/Accueil_mystique_du_temple_Bwiti_au_Gabon_39c0e28d.png',
    altText: 'Harpe sacrée Ngombi — visuel officiel C.I.T.R.A.B.',
    homeDisplayOrder: 7,
  },
  {
    slot: 'section_mission',
    title: 'Notre mission et nos valeurs',
    subtitle: 'Cour ombragée et botanique naturelle du temple.',
    descriptionHtml:
      '<h3>Notre mission et nos valeurs</h3><p>Unité, partage, confidentialité et respect strict des personnes dans un cadre transparent conforme à la législation gabonaise (Loi n°025/2023).</p>',
    category: 'vie_temple',
    mediaUrl: '/src/assets/images/estuaire_courtyard_nature_1797515992935.jpg',
    altText: 'Cour ombragée et botanique naturelle du temple',
    homeDisplayOrder: 8,
  },
];

export const OFFICIAL_BOARD_GALLERY_ENTRY = {
  title: 'Planche officielle C.I.T.R.A.B.',
  subtitle: 'Référence institutionnelle complète',
  descriptionHtml:
    '<h3>Planche officielle C.I.T.R.A.B.</h3><p>Référence institutionnelle complète présentant l’identité visuelle et les repères officiels de <strong>MUNE NDAHU MAHANG (C.I.T.R.A.B.)</strong> à Ntoum, dans la province de l’Estuaire au Gabon.</p><p>Ce document visuel est conservé dans son intégrité originale au sein de la galerie photographique.</p>',
  category: 'archives' as MediaCategory,
  mediaUrl: '/assets/aistudio/Accueil_mystique_du_temple_Bwiti_au_Gabon_39c0e28d.png',
  altText: 'Planche officielle C.I.T.R.A.B. — référence institutionnelle complète',
  displayOrder: 9,
};

/**
 * Détecte si la publication « Planche officielle C.I.T.R.A.B. » est déjà présente
 * dans media_items afin d'éviter tout doublon.
 */
export function isOfficialBoardMediaItem(
  item: Pick<MediaItem, 'title' | 'alt_text' | 'subtitle'>
): boolean {
  const hay = `${item.title ?? ''} ${item.alt_text ?? ''} ${item.subtitle ?? ''}`.toLowerCase();
  return hay.includes('planche officielle') || hay.includes('référence institutionnelle complète');
}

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
    xhr.setRequestHeader('Content-Type', validation.resolvedMimeType || 'application/octet-stream');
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
    mimeType: validation.resolvedMimeType,
    sizeBytes: params.file.size,
    mediaType: inferMediaKindFromMime(validation.resolvedMimeType),
    originalFilename: params.file.name.slice(0, 260),
  };
}

/**
 * Téléverse une image de publication (JPG, JPEG, PNG, WEBP, max 10 Mo)
 * dans le bucket public-media existant sous le dossier publications/
 * avec vraie progression XHR (%) et annulation réelle.
 */
export async function uploadPublicationImageToStorage(params: {
  file: File;
  onProgress?: (progress: UploadProgressInfo) => void;
  abortSignal?: AbortSignal;
}): Promise<{
  bucket: typeof PUBLIC_MEDIA_BUCKET;
  storagePath: string;
  publicUrl: string;
  mimeType: string;
  sizeBytes: number;
  originalFilename: string;
}> {
  if (!supabase) {
    throw new Error('Client Supabase non initialisé.');
  }
  if (!ENV_CONFIG.supabaseUrl || !ENV_CONFIG.supabaseAnonKey) {
    throw new Error('Configuration Supabase publique manquante.');
  }

  const validation = await validatePublicationImageFile(params.file);
  if (!validation.ok) {
    throw new Error(validation.reason);
  }

  const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
  const accessToken = sessionData.session?.access_token;
  if (sessionErr || !accessToken) {
    throw new Error('Session authentifiée requise pour téléverser une image.');
  }

  const storagePath = buildOrganizedMediaPath(
    'publications',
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
          'Accès au stockage refusé : vérifiez que votre compte dispose des droits d’édition.';
      }
      reject(new Error(detail));
    });

    xhr.addEventListener('error', () => {
      cleanup();
      reject(new Error('Erreur réseau pendant le téléversement de l’image.'));
    });

    xhr.addEventListener('abort', () => {
      cleanup();
      reject(new DOMException('Téléversement annulé par l’utilisateur.', 'AbortError'));
    });

    xhr.open('POST', uploadUrl, true);
    xhr.setRequestHeader('Authorization', `Bearer ${accessToken}`);
    xhr.setRequestHeader('apikey', ENV_CONFIG.supabaseAnonKey);
    xhr.setRequestHeader('Content-Type', validation.resolvedMimeType);
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.setRequestHeader('Cache-Control', '3600');
    xhr.send(params.file);
  });

  const { data: pub } = supabase.storage.from(PUBLIC_MEDIA_BUCKET).getPublicUrl(storagePath);
  if (!pub?.publicUrl) {
    throw new Error('Impossible de générer l’URL publique de l’image téléversée.');
  }

  return {
    bucket: PUBLIC_MEDIA_BUCKET,
    storagePath,
    publicUrl: pub.publicUrl,
    mimeType: validation.resolvedMimeType,
    sizeBytes: params.file.size,
    originalFilename: params.file.name.slice(0, 260),
  };
}

/**
 * Fonction pure : ne retourne que les chemins Storage candidats qui ne sont
 * référencés par aucune autre publication encore présente dans media_items.
 */
export function computeUnreferencedPaths(
  candidatePaths: string[],
  stillReferencedPaths: Iterable<string>
): string[] {
  const referenced = new Set<string>();
  for (const raw of stillReferencedPaths) {
    const clean = raw.trim();
    if (clean) referenced.add(clean);
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of candidatePaths) {
    const clean = raw.trim();
    if (!clean || clean.includes('..') || seen.has(clean) || referenced.has(clean)) {
      continue;
    }
    seen.add(clean);
    result.push(clean);
  }
  return result;
}

export async function filterUnreferencedStoragePaths(
  candidatePaths: string[],
  excludeIds: string[],
  options?: { excludeContentIds?: string[] }
): Promise<{ safeToRemove: string[]; skippedCount: number; checkFailed: boolean }> {
  const uniqueCandidates = computeUnreferencedPaths(candidatePaths, []);
  if (uniqueCandidates.length === 0) {
    return { safeToRemove: [], skippedCount: 0, checkFailed: false };
  }
  if (!supabase) {
    return { safeToRemove: [], skippedCount: uniqueCandidates.length, checkFailed: true };
  }

  const [mediaRes, contentsRes] = await Promise.all([
    supabase.from('media_items').select('id, storage_path, thumbnail_storage_path'),
    supabase.from('site_contents').select('id, image_storage_path'),
  ]);

  if (mediaRes.error) {
    return { safeToRemove: [], skippedCount: uniqueCandidates.length, checkFailed: true };
  }
  if (contentsRes.error && !isMissingColumnOrFunctionError(contentsRes.error)) {
    return { safeToRemove: [], skippedCount: uniqueCandidates.length, checkFailed: true };
  }

  const excludeSet = new Set(excludeIds);
  const excludeContentSet = new Set(options?.excludeContentIds ?? []);
  const stillReferenced = new Set<string>();
  for (const row of (mediaRes.data ?? []) as Array<{
    id: string;
    storage_path?: string | null;
    thumbnail_storage_path?: string | null;
  }>) {
    if (excludeSet.has(row.id)) continue;
    if (row.storage_path) stillReferenced.add(row.storage_path);
    if (row.thumbnail_storage_path) stillReferenced.add(row.thumbnail_storage_path);
  }
  if (!contentsRes.error) {
    for (const row of (contentsRes.data ?? []) as Array<{
      id: string;
      image_storage_path?: string | null;
    }>) {
      if (excludeContentSet.has(row.id)) continue;
      if (row.image_storage_path) stillReferenced.add(row.image_storage_path);
    }
  }

  const safeToRemove = computeUnreferencedPaths(uniqueCandidates, stillReferenced);
  return {
    safeToRemove,
    skippedCount: uniqueCandidates.length - safeToRemove.length,
    checkFailed: false,
  };
}

export async function removeStorageFiles(storagePaths: string[]): Promise<{
  removedCount: number;
  errorMessage: string | null;
}> {
  if (!supabase) return { removedCount: 0, errorMessage: 'Client Supabase non initialisé.' };
  const cleanPaths = computeUnreferencedPaths(storagePaths, []);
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
  descriptionHtml?: string | null;
  category: MediaCategory;
  mediaType: MediaType;
  status: EditorialValidationStatus;
  publishedAt?: string | null;
  altText?: string | null;
  displayOrder?: number;
  showOnHome?: boolean;
  homeDisplayOrder?: number;
  homeSectionSlot?: HomeSectionSlot | null;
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
): Promise<{ item: MediaItem; usedExtendedSchema: boolean; schemaLevel: 'v3' | 'v2' | 'legacy' }> {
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

  const cleanDescHtml = input.descriptionHtml
    ? sanitizeRichTextHtml(input.descriptionHtml, 24000) || null
    : input.description
      ? sanitizeRichTextHtml(input.description, 24000) || null
      : null;
  const plainFromHtml = cleanDescHtml ? richTextToPlainText(cleanDescHtml, 8000) : '';
  const cleanDesc = sanitizeTextField(plainFromHtml || input.description, 8000);
  const cleanSubtitle = cleanDesc
    ? cleanDesc.replace(/\s+/g, ' ').trim().slice(0, 280)
    : existing?.subtitle ?? null;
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

  const baseOrder = Number.isFinite(input.displayOrder) ? Math.trunc(Number(input.displayOrder)) : 0;
  const showOnHome = Boolean(input.showOnHome);
  const homeDisplayOrder = Number.isFinite(input.homeDisplayOrder)
    ? Math.trunc(Number(input.homeDisplayOrder))
    : baseOrder;
  const homeSectionSlot = showOnHome ? input.homeSectionSlot ?? 'featured_gallery' : null;

  const v2Payload = {
    title: cleanTitle,
    subtitle: cleanSubtitle,
    description: cleanDesc ? cleanDesc.slice(0, 4000) : null,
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
    display_order: baseOrder,
    published_at: publishedAtIso,
    updated_by: input.adminId,
  };

  const v3Payload = {
    ...v2Payload,
    description: cleanDesc,
    description_html: cleanDescHtml,
    show_on_home: showOnHome,
    home_display_order: homeDisplayOrder,
    home_section_slot: homeSectionSlot,
  };

  const legacyPayload = {
    title: cleanTitle,
    subtitle: cleanSubtitle,
    media_type: input.mediaType === 'document' ? 'photo' : input.mediaType,
    media_url: mediaUrl,
    thumbnail_url: thumbnailUrl,
    status: input.status,
    display_order: baseOrder,
    updated_by: input.adminId,
  };

  let schemaLevel: 'v3' | 'v2' | 'legacy' = 'v3';
  let savedRow: MediaItem | null = null;
  let dbError: unknown = null;

  const runWrite = async (payload: Record<string, unknown>) => {
    if (existing) {
      return supabase!.from('media_items').update(payload).eq('id', existing.id).select('*').single();
    }
    return supabase!
      .from('media_items')
      .insert({ ...payload, created_by: input.adminId })
      .select('*')
      .single();
  };

  const v3Res = await runWrite(v3Payload);
  if (!v3Res.error) {
    savedRow = v3Res.data as MediaItem;
  } else if (isMissingColumnOrFunctionError(v3Res.error)) {
    schemaLevel = 'v2';
    const v2Res = await runWrite(v2Payload);
    if (!v2Res.error) {
      savedRow = v2Res.data as MediaItem;
    } else if (isMissingColumnOrFunctionError(v2Res.error)) {
      schemaLevel = 'legacy';
      const legRes = await runWrite(legacyPayload);
      if (legRes.error) dbError = legRes.error;
      else savedRow = legRes.data as MediaItem;
    } else {
      dbError = v2Res.error;
    }
  } else {
    dbError = v3Res.error;
  }

  const usedExtendedSchema = schemaLevel === 'v3';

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
  // uniquement s'il n'est plus référencé par aucune autre publication.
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
      const check = await filterUnreferencedStoragePaths(stalePaths, [existing.id]);
      if (!check.checkFailed && check.safeToRemove.length > 0) {
        await removeStorageFiles(check.safeToRemove);
      }
    }
  }

  await logSafeActivity(
    input.adminId,
    existing ? 'admin_media_updated' : 'admin_media_uploaded',
    `${existing ? 'Média mis à jour' : 'Média téléversé'} : ${cleanTitle}`
  );

  return { item: savedRow, usedExtendedSchema, schemaLevel };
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
 * Supprime les médias sélectionnés en base PostgreSQL et retire du bucket
 * public-media uniquement les fichiers qui ne sont plus référencés par
 * aucune autre publication.
 */
export async function deleteMediaItemsWithStorage(
  adminId: string,
  items: MediaItem[]
): Promise<{ deletedIds: string[]; storageWarning: string | null; skippedSharedFiles: number }> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  if (items.length === 0) return { deletedIds: [], storageWarning: null, skippedSharedFiles: 0 };

  const ids = items.map((i) => i.id);

  // Supprimer d'abord en base (garantit que les RLS admin/responsable sont vérifiées avant Storage)
  const { data: deletedRows, error: dbError } = await supabase
    .from('media_items')
    .delete()
    .in('id', ids)
    .select('id');
  if (dbError) {
    throw new Error(dbError.message);
  }
  const deletedIds = (deletedRows ?? []).map((row) => String((row as { id: string }).id));
  if (deletedIds.length === 0) {
    throw new Error(
      'Aucune publication supprimée : vérifiez vos autorisations (action réservée aux administrateurs et responsables).'
    );
  }

  const deletedIdSet = new Set(deletedIds);
  const verifiedCandidatePaths: string[] = [];
  for (const item of items) {
    if (!deletedIdSet.has(item.id)) continue;
    if (item.storage_path) verifiedCandidatePaths.push(item.storage_path);
    if (item.thumbnail_storage_path) verifiedCandidatePaths.push(item.thumbnail_storage_path);
  }

  let storageWarning: string | null = null;
  let skippedSharedFiles = 0;
  if (verifiedCandidatePaths.length > 0) {
    const check = await filterUnreferencedStoragePaths(verifiedCandidatePaths, deletedIds);
    skippedSharedFiles = check.skippedCount;
    if (check.checkFailed) {
      storageWarning =
        'Publication(s) supprimée(s) en base, mais les fichiers Storage ont été conservés par sécurité car la vérification de partage a échoué.';
    } else if (check.safeToRemove.length > 0) {
      const rm = await removeStorageFiles(check.safeToRemove);
      if (rm.errorMessage) {
        storageWarning = `Métadonnées supprimées, mais un ou plusieurs fichiers Storage n’ont pas pu être retirés : ${rm.errorMessage}`;
      }
    }
  }

  await logSafeActivity(
    adminId,
    'admin_media_deleted',
    `${deletedIds.length} média(s) supprimé(s) (${items
      .filter((i) => deletedIdSet.has(i.id))
      .slice(0, 3)
      .map((i) => i.title)
      .join(', ')}${deletedIds.length > 3 ? '…' : ''}).`
  );

  return { deletedIds, storageWarning, skippedSharedFiles };
}

export async function updateMediaHomeVisibilityAndOrder(
  adminId: string,
  item: MediaItem,
  updates: {
    showOnHome?: boolean;
    homeDisplayOrder?: number;
    homeSectionSlot?: HomeSectionSlot | null;
  }
): Promise<MediaItem> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const payload: Record<string, unknown> = { updated_by: adminId };
  if (typeof updates.showOnHome === 'boolean') {
    payload.show_on_home = updates.showOnHome;
    if (updates.showOnHome && !item.home_section_slot && !updates.homeSectionSlot) {
      payload.home_section_slot = 'featured_gallery';
    }
  }
  if (typeof updates.homeDisplayOrder === 'number' && Number.isFinite(updates.homeDisplayOrder)) {
    payload.home_display_order = Math.trunc(updates.homeDisplayOrder);
  }
  if (updates.homeSectionSlot !== undefined) {
    payload.home_section_slot = updates.homeSectionSlot;
  }

  const { data, error } = await supabase
    .from('media_items')
    .update(payload)
    .eq('id', item.id)
    .select('*')
    .single();
  if (error) {
    if (isMissingColumnOrFunctionError(error)) {
      throw new Error(
        'Exécutez la migration SQL 202612220001 dans Supabase pour activer la mise en avant sur la page d’accueil.'
      );
    }
    throw new Error(error.message);
  }
  await logSafeActivity(
    adminId,
    'admin_media_home_updated',
    `Paramètres d’accueil mis à jour : ${item.title}`
  );
  return data as MediaItem;
}

/**
 * Centralise dans public.media_items les images éditoriales de la page d'accueil
 * qui ne sont pas encore enregistrées en base (aucun doublon, aucune suppression).
 */
export async function seedMissingHomepageMedia(
  adminId: string,
  existingMedia: MediaItem[]
): Promise<{ insertedCount: number }> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const existingSlots = new Set(
    existingMedia.map((m) => m.home_section_slot).filter((s): s is HomeSectionSlot => Boolean(s))
  );
  const missingHome = HOME_DEFAULT_MEDIA_CATALOG.filter((entry) => !existingSlots.has(entry.slot));
  const hasOfficialBoard = existingMedia.some((m) => isOfficialBoardMediaItem(m));

  const nowIso = new Date().toISOString();
  const rows: Array<Record<string, unknown>> = missingHome.map((entry) => ({
    title: entry.title,
    subtitle: entry.subtitle,
    description: richTextToPlainText(entry.descriptionHtml, 8000),
    description_html: sanitizeRichTextHtml(entry.descriptionHtml, 24000),
    category: entry.category,
    media_type: 'photo',
    media_url: entry.mediaUrl,
    alt_text: entry.altText,
    status: 'published',
    show_on_home: true,
    home_display_order: entry.homeDisplayOrder,
    home_section_slot: entry.slot,
    display_order: entry.homeDisplayOrder,
    published_at: nowIso,
    created_by: adminId,
    updated_by: adminId,
  }));

  if (!hasOfficialBoard) {
    rows.push({
      title: OFFICIAL_BOARD_GALLERY_ENTRY.title,
      subtitle: OFFICIAL_BOARD_GALLERY_ENTRY.subtitle,
      description: richTextToPlainText(OFFICIAL_BOARD_GALLERY_ENTRY.descriptionHtml, 8000),
      description_html: sanitizeRichTextHtml(OFFICIAL_BOARD_GALLERY_ENTRY.descriptionHtml, 24000),
      category: OFFICIAL_BOARD_GALLERY_ENTRY.category,
      media_type: 'photo',
      media_url: OFFICIAL_BOARD_GALLERY_ENTRY.mediaUrl,
      alt_text: OFFICIAL_BOARD_GALLERY_ENTRY.altText,
      status: 'published',
      show_on_home: false,
      home_display_order: 0,
      home_section_slot: 'featured_gallery',
      display_order: OFFICIAL_BOARD_GALLERY_ENTRY.displayOrder,
      published_at: nowIso,
      created_by: adminId,
      updated_by: adminId,
    });
  }

  if (rows.length === 0) return { insertedCount: 0 };

  const { data, error } = await supabase.from('media_items').insert(rows).select('id');
  if (error) {
    if (isMissingColumnOrFunctionError(error)) {
      throw new Error(
        'La migration SQL 202612220001 doit être exécutée dans Supabase SQL Editor avant de centraliser les images officielles.'
      );
    }
    throw new Error(error.message);
  }

  const insertedCount = data?.length ?? rows.length;
  await logSafeActivity(
    adminId,
    'admin_media_home_seeded',
    `${insertedCount} image(s) officielle(s) centralisée(s) dans la médiathèque.`
  );
  return { insertedCount };
}

