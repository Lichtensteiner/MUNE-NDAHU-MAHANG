import type {
  EditorialValidationStatus,
  HomeSectionSlot,
  MediaCategory,
  MediaType,
} from '../types/domain';

export const MEDIA_DRAFT_TTL_MS = 30 * 60 * 1000; // 30 minutes
const DRAFT_KEY_PREFIX = 'mnm_media_form_draft:';
export const ADMIN_SECTION_STORAGE_KEY = 'mnm_admin_active_section';

export interface MediaFormDraft {
  formOpen: boolean;
  editingItemId: string | null;
  title: string;
  description: string;
  descriptionHtml?: string;
  category: MediaCategory;
  mediaType: MediaType;
  publishedAt: string;
  status: EditorialValidationStatus;
  altText: string;
  displayOrder: string;
  showOnHome?: boolean;
  homeDisplayOrder?: string;
  homeSectionSlot?: HomeSectionSlot | '';
  lastSelectedFileName: string | null;
  lastSelectedFileSize: number | null;
  updatedAt: number;
}

const VALID_CATEGORIES = new Set<string>([
  'vie_temple',
  'ceremonies_evenements',
  'activites_communautaires',
  'culture_traditions',
  'actualites',
  'galerie_photo',
  'archives',
]);

const VALID_MEDIA_TYPES = new Set<string>(['photo', 'video', 'document']);
const VALID_STATUSES = new Set<string>([
  'draft',
  'pending_validation',
  'validated',
  'scheduled',
  'published',
]);

export function buildMediaDraftStorageKey(adminId: string): string {
  return `${DRAFT_KEY_PREFIX}${adminId || 'anon'}`;
}

export function isValidMediaFormDraft(raw: unknown, now = Date.now()): raw is MediaFormDraft {
  if (!raw || typeof raw !== 'object') return false;
  const d = raw as Record<string, unknown>;
  if (typeof d.formOpen !== 'boolean') return false;
  if (d.editingItemId !== null && typeof d.editingItemId !== 'string') return false;
  if (typeof d.title !== 'string' || typeof d.description !== 'string') return false;
  if (typeof d.category !== 'string' || !VALID_CATEGORIES.has(d.category)) return false;
  if (typeof d.mediaType !== 'string' || !VALID_MEDIA_TYPES.has(d.mediaType)) return false;
  if (typeof d.publishedAt !== 'string') return false;
  if (typeof d.status !== 'string' || !VALID_STATUSES.has(d.status)) return false;
  if (typeof d.altText !== 'string' || typeof d.displayOrder !== 'string') return false;
  if (typeof d.updatedAt !== 'number' || !Number.isFinite(d.updatedAt)) return false;
  if (now - d.updatedAt > MEDIA_DRAFT_TTL_MS || d.updatedAt > now + 60_000) return false;
  return true;
}

export function saveMediaFormDraft(adminId: string, draft: Omit<MediaFormDraft, 'updatedAt'>): void {
  if (typeof window === 'undefined' || !adminId) return;
  try {
    const payload: MediaFormDraft = {
      ...draft,
      title: draft.title.slice(0, 160),
      description: draft.description.slice(0, 8000),
      descriptionHtml: draft.descriptionHtml ? draft.descriptionHtml.slice(0, 24000) : '',
      altText: draft.altText.slice(0, 400),
      displayOrder: draft.displayOrder.slice(0, 10),
      homeDisplayOrder: draft.homeDisplayOrder ? draft.homeDisplayOrder.slice(0, 10) : '0',
      lastSelectedFileName: draft.lastSelectedFileName
        ? draft.lastSelectedFileName.slice(0, 200)
        : null,
      lastSelectedFileSize:
        typeof draft.lastSelectedFileSize === 'number' && Number.isFinite(draft.lastSelectedFileSize)
          ? draft.lastSelectedFileSize
          : null,
      updatedAt: Date.now(),
    };
    window.sessionStorage.setItem(buildMediaDraftStorageKey(adminId), JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private mode failures
  }
}

export function loadMediaFormDraft(adminId: string, now = Date.now()): MediaFormDraft | null {
  if (typeof window === 'undefined' || !adminId) return null;
  try {
    const raw = window.sessionStorage.getItem(buildMediaDraftStorageKey(adminId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isValidMediaFormDraft(parsed, now)) {
      window.sessionStorage.removeItem(buildMediaDraftStorageKey(adminId));
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearMediaFormDraft(adminId: string): void {
  if (typeof window === 'undefined' || !adminId) return;
  try {
    window.sessionStorage.removeItem(buildMediaDraftStorageKey(adminId));
  } catch {
    // ignore
  }
}

export function resolveRestoredAdminSection(
  searchParamSection: string | null,
  storedSection: string | null,
  validSections: readonly string[]
): string {
  const validSet = new Set(validSections);
  if (searchParamSection && validSet.has(searchParamSection)) {
    return searchParamSection;
  }
  if (storedSection && validSet.has(storedSection)) {
    return storedSection;
  }
  return 'overview';
}
