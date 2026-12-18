export type SecureBucketId = 'public-media' | 'member-docs' | 'patient-docs';

interface BucketPolicy {
  maxBytes: number;
  allowedMimeTypes: readonly string[];
  allowedExtensions: readonly string[];
}

export const BUCKET_UPLOAD_POLICIES: Record<SecureBucketId, BucketPolicy> = {
  'public-media': {
    maxBytes: 15 * 1024 * 1024, // 15 Mo
    allowedMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/webm'],
    allowedExtensions: ['.jpg', '.jpeg', '.png', '.webp', '.mp4', '.webm'],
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
  if (params.sizeBytes > policy.maxBytes) {
    const maxMb = Math.round(policy.maxBytes / (1024 * 1024));
    return { ok: false, reason: `Fichier trop volumineux (maximum ${maxMb} Mo).` };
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

export async function validateBrowserFileForUpload(
  bucket: SecureBucketId,
  file: File
): Promise<{ ok: true; safeExtension: string } | { ok: false; reason: string }> {
  const headerBuf = await file.slice(0, 16).arrayBuffer();
  const result = validateUploadMetadata({
    bucket,
    fileName: file.name,
    mimeType: file.type,
    sizeBytes: file.size,
    headerBytes: new Uint8Array(headerBuf),
  });
  if (!result.ok) return result;
  return { ok: true, safeExtension: result.extension };
}
