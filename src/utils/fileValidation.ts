export type SecureBucketId = 'public-media' | 'member-docs' | 'patient-docs';

interface BucketPolicy {
  maxBytes: number;
  allowedMimeTypes: readonly string[];
  allowedExtensions: readonly string[];
}

export const BUCKET_UPLOAD_POLICIES: Record<SecureBucketId, BucketPolicy> = {
  'public-media': {
    maxBytes: 50 * 1024 * 1024, // 50 Mo max (vidéos MP4/WEBM)
    allowedMimeTypes: [
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/gif',
      'video/mp4',
      'video/webm',
      'application/pdf',
    ],
    allowedExtensions: ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.mp4', '.webm', '.pdf'],
  },
  'member-docs': {
    maxBytes: 10 * 1024 * 1024, // 10 Mo
    allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
    allowedExtensions: ['.pdf', '.jpg', '.jpeg', '.png', '.webp'],
  },
  'patient-docs': {
    maxBytes: 10 * 1024 * 1024, // 10 Mo
    allowedMimeTypes: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
    allowedExtensions: ['.pdf', '.jpg', '.jpeg', '.png', '.webp'],
  },
};

export const PUBLIC_MEDIA_SIZE_LIMITS_BY_KIND = {
  image: 10 * 1024 * 1024, // 10 Mo
  document: 20 * 1024 * 1024, // 20 Mo
  video: 50 * 1024 * 1024, // 50 Mo
} as const;

export function inferMediaKindFromMime(mimeType: string): 'photo' | 'video' | 'document' {
  if (mimeType.startsWith('video/')) return 'video';
  if (mimeType === 'application/pdf') return 'document';
  return 'photo';
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} o`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} Go`;
}

const FORBIDDEN_EXTENSIONS = new Set([
  '.exe',
  '.dll',
  '.bat',
  '.cmd',
  '.sh',
  '.ps1',
  '.js',
  '.mjs',
  '.ts',
  '.php',
  '.py',
  '.rb',
  '.pl',
  '.html',
  '.htm',
  '.svg',
  '.xml',
  '.jar',
  '.zip',
  '.rar',
  '.7z',
]);

function getExtension(filename: string): string {
  const clean = filename.trim().toLowerCase();
  const idx = clean.lastIndexOf('.');
  if (idx === -1) return '';
  return clean.slice(idx);
}

/** Vérification des octets magiques réels pour contrer les faux types MIME. */
export function matchesMagicBytes(mime: string, header: Uint8Array): boolean {
  if (header.length < 4) return false;
  if (mime === 'application/pdf') {
    return header[0] === 0x25 && header[1] === 0x50 && header[2] === 0x44 && header[3] === 0x46; // %PDF
  }
  if (mime === 'image/png') {
    return (
      header.length >= 8 &&
      header[0] === 0x89 &&
      header[1] === 0x50 &&
      header[2] === 0x4e &&
      header[3] === 0x47
    );
  }
  if (mime === 'image/jpeg') {
    return header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff;
  }
  if (mime === 'image/gif') {
    return (
      header.length >= 6 &&
      header[0] === 0x47 && // G
      header[1] === 0x49 && // I
      header[2] === 0x46 && // F
      header[3] === 0x38 && // 8
      (header[4] === 0x37 || header[4] === 0x39) && // 7 or 9
      header[5] === 0x61 // a
    );
  }
  if (mime === 'image/webp') {
    return (
      header.length >= 12 &&
      header[0] === 0x52 &&
      header[1] === 0x49 &&
      header[2] === 0x46 &&
      header[3] === 0x46 &&
      header[8] === 0x57 &&
      header[9] === 0x45 &&
      header[10] === 0x42 &&
      header[11] === 0x50
    );
  }
  if (mime === 'video/mp4') {
    return (
      header.length >= 8 &&
      header[4] === 0x66 &&
      header[5] === 0x74 &&
      header[6] === 0x79 &&
      header[7] === 0x70
    ); // ftyp
  }
  if (mime === 'video/webm') {
    return header[0] === 0x1a && header[1] === 0x45 && header[2] === 0xdf && header[3] === 0xa3;
  }
  return false;
}

export function validateUploadMetadata(params: {
  bucket: SecureBucketId;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  headerBytes?: Uint8Array;
}): { ok: true; extension: string } | { ok: false; reason: string } {
  const policy = BUCKET_UPLOAD_POLICIES[params.bucket];
  const ext = getExtension(params.fileName);

  if (params.fileName.includes('..') || params.fileName.includes('/') || params.fileName.includes('\\')) {
    return { ok: false, reason: 'Nom de fichier invalide (caractères de chemin interdits).' };
  }
  if (FORBIDDEN_EXTENSIONS.has(ext) || !policy.allowedExtensions.includes(ext)) {
    return {
      ok: false,
      reason: `Extension de fichier refusée (${ext || 'absente'}). Formats autorisés : ${policy.allowedExtensions.join(', ')}.`,
    };
  }
  if (!policy.allowedMimeTypes.includes(params.mimeType)) {
    return {
      ok: false,
      reason: `Type MIME non autorisé (${params.mimeType || 'inconnu'}).`,
    };
  }
  if (!Number.isFinite(params.sizeBytes) || params.sizeBytes <= 0) {
    return { ok: false, reason: 'Fichier vide ou taille invalide.' };
  }

  let effectiveMax = policy.maxBytes;
  if (params.bucket === 'public-media') {
    if (params.mimeType.startsWith('image/')) {
      effectiveMax = PUBLIC_MEDIA_SIZE_LIMITS_BY_KIND.image;
    } else if (params.mimeType === 'application/pdf') {
      effectiveMax = PUBLIC_MEDIA_SIZE_LIMITS_BY_KIND.document;
    } else if (params.mimeType.startsWith('video/')) {
      effectiveMax = PUBLIC_MEDIA_SIZE_LIMITS_BY_KIND.video;
    }
  }

  if (params.sizeBytes > effectiveMax) {
    const maxMb = Math.round(effectiveMax / (1024 * 1024));
    return { ok: false, reason: `Fichier trop volumineux (maximum ${maxMb} Mo pour ce format).` };
  }
  if (params.headerBytes && !matchesMagicBytes(params.mimeType, params.headerBytes)) {
    return {
      ok: false,
      reason: 'Signature binaire incompatible avec le type déclaré (fichier rejeté par sécurité).',
    };
  }

  return { ok: true, extension: ext };
}

export function buildSafeStorageObjectPath(ownerId: string, extension: string): string {
  const safeOwner = ownerId.replace(/[^a-zA-Z0-9_-]/g, '');
  const safeExt = extension.startsWith('.') ? extension.toLowerCase().replace(/[^a-z0-9.]/g, '') : '';
  const randomId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  return `${safeOwner}/${randomId}${safeExt}`;
}

/**
 * Construit un chemin organisé et sûr dans public-media :
 * media/annee/mois/categorie/nom-sanitise-id.ext
 */
export function buildOrganizedMediaPath(
  category: string,
  originalFilename: string,
  safeExtension: string,
  now = new Date()
): string {
  const year = String(now.getUTCFullYear());
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  const safeCategory =
    category
      .toLowerCase()
      .replace(/[^a-z0-9_-]/g, '_')
      .slice(0, 40) || 'galerie_photo';

  const baseName = originalFilename.replace(/\.[^/.]+$/, '');
  const slug =
    baseName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 50) || 'media';

  const safeExt = safeExtension.startsWith('.')
    ? safeExtension.toLowerCase().replace(/[^a-z0-9.]/g, '')
    : '';
  const shortId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);

  return `media/${year}/${month}/${safeCategory}/${slug}-${shortId}${safeExt}`;
}

const EXTENSION_TO_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.pdf': 'application/pdf',
};

/**
 * Certains sélecteurs photo Android (content://) retournent parfois un `file.type` vide.
 * On déduit alors le type MIME attendu uniquement depuis une extension autorisée ;
 * la validation binaire (magic bytes) reste systématiquement exigée derrière.
 */
export function resolveMimeTypeForUpload(fileName: string, rawMimeType: string): string {
  const trimmed = rawMimeType.trim().toLowerCase();
  if (trimmed === 'image/jpg') return 'image/jpeg';
  if (trimmed) return trimmed;
  const ext = getExtension(fileName);
  return EXTENSION_TO_MIME[ext] ?? '';
}

export async function validateBrowserFileForUpload(
  bucket: SecureBucketId,
  file: File
): Promise<{ ok: true; safeExtension: string; resolvedMimeType: string } | { ok: false; reason: string }> {
  const resolvedMimeType = resolveMimeTypeForUpload(file.name, file.type);
  const headerBuf = await file.slice(0, 16).arrayBuffer();
  const result = validateUploadMetadata({
    bucket,
    fileName: file.name,
    mimeType: resolvedMimeType,
    sizeBytes: file.size,
    headerBytes: new Uint8Array(headerBuf),
  });
  if (!result.ok) return result;
  return { ok: true, safeExtension: result.extension, resolvedMimeType };
}

export const PUBLICATION_IMAGE_ALLOWED_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export const PUBLICATION_IMAGE_ALLOWED_EXTENSIONS = [
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
] as const;

export const PUBLICATION_IMAGE_MAX_BYTES = PUBLIC_MEDIA_SIZE_LIMITS_BY_KIND.image; // 10 Mo

export function validatePublicationImageMetadata(params: {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  headerBytes?: Uint8Array;
}): { ok: true; extension: string; resolvedMimeType: string } | { ok: false; reason: string } {
  if (params.fileName.includes('..') || params.fileName.includes('/') || params.fileName.includes('\\')) {
    return { ok: false, reason: 'Nom de fichier invalide (caractères de chemin interdits).' };
  }
  const ext = getExtension(params.fileName);
  if (
    FORBIDDEN_EXTENSIONS.has(ext) ||
    !(PUBLICATION_IMAGE_ALLOWED_EXTENSIONS as readonly string[]).includes(ext)
  ) {
    return {
      ok: false,
      reason: 'Format non pris en charge. Choisissez une image JPG, JPEG, PNG ou WEBP.',
    };
  }
  const resolvedMimeType = resolveMimeTypeForUpload(params.fileName, params.mimeType);
  if (!(PUBLICATION_IMAGE_ALLOWED_MIME_TYPES as readonly string[]).includes(resolvedMimeType)) {
    return {
      ok: false,
      reason: 'Type de fichier non autorisé. Seules les images JPG, JPEG, PNG et WEBP sont acceptées.',
    };
  }
  if (!Number.isFinite(params.sizeBytes) || params.sizeBytes <= 0) {
    return { ok: false, reason: 'Le fichier sélectionné est vide ou invalide.' };
  }
  if (params.sizeBytes > PUBLICATION_IMAGE_MAX_BYTES) {
    return {
      ok: false,
      reason: 'Image trop volumineuse (taille maximale : 10 Mo).',
    };
  }
  if (params.headerBytes && !matchesMagicBytes(resolvedMimeType, params.headerBytes)) {
    return {
      ok: false,
      reason: 'Signature binaire incompatible avec une image JPG, PNG ou WEBP valide.',
    };
  }
  return { ok: true, extension: ext, resolvedMimeType };
}

export async function validatePublicationImageFile(
  file: File
): Promise<{ ok: true; safeExtension: string; resolvedMimeType: string } | { ok: false; reason: string }> {
  const headerBuf = await file.slice(0, 16).arrayBuffer();
  const result = validatePublicationImageMetadata({
    fileName: file.name,
    mimeType: file.type,
    sizeBytes: file.size,
    headerBytes: new Uint8Array(headerBuf),
  });
  if (!result.ok) return result;
  return { ok: true, safeExtension: result.extension, resolvedMimeType: result.resolvedMimeType };
}

