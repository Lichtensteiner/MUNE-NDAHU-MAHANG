import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Eye,
  EyeOff,
  FileText,
  Film,
  Grid,
  HardDrive,
  Home,
  Image as ImageIcon,
  Layers,
  List,
  Plus,
  RefreshCw,
  Search,
  Square,
  Star,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import { RichTextRenderer } from '../RichTextRenderer';
import { RichTextEditor } from './RichTextEditor';
import {
  HOME_DEFAULT_MEDIA_CATALOG,
  HOME_SECTION_SLOT_LABELS,
  HOME_SECTION_SLOT_OPTIONS,
  MEDIA_CATEGORY_LABELS,
  MEDIA_CATEGORY_OPTIONS,
  deleteMediaItemsWithStorage,
  fetchPublicMediaStorageUsage,
  isOfficialBoardMediaItem,
  saveUploadedMediaRecord,
  seedMissingHomepageMedia,
  toggleMediaPublishStatus,
  updateMediaHomeVisibilityAndOrder,
  uploadMediaFileToStorage,
  type StorageUsageSnapshot,
  type UploadProgressInfo,
} from '../../services/mediaStorageService';
import type {
  EditorialValidationStatus,
  HomeSectionSlot,
  MediaCategory,
  MediaItem,
  MediaType,
} from '../../types/domain';
import {
  formatFileSize,
  inferMediaKindFromMime,
  validateBrowserFileForUpload,
} from '../../utils/fileValidation';
import { formatGabonDateTime } from '../../utils/formatters';
import {
  clearMediaFormDraft,
  loadMediaFormDraft,
  saveMediaFormDraft,
} from '../../utils/mediaDraftStorage';
import {
  getRichTextPreviewExcerpt,
  plainTextToRichTextHtml,
  richTextToPlainText,
  sanitizeRichTextHtml,
} from '../../utils/richText';

interface MediaManagerSectionProps {
  adminId: string;
  media: MediaItem[];
  canDelete?: boolean;
  onRefresh: () => Promise<void>;
  onFeedback: (msg: { type: 'ok' | 'err'; text: string } | null) => void;
}

const ACCEPTED_MEDIA_TYPES =
  '.jpg,.jpeg,.png,.webp,.gif,.mp4,.webm,.pdf,image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,application/pdf';
const ACCEPTED_COVER_TYPES = '.jpg,.jpeg,.png,.webp,.gif,image/jpeg,image/png,image/webp,image/gif';

const PAGE_SIZE = 12;

export const MediaManagerSection: React.FC<MediaManagerSectionProps> = ({
  adminId,
  media,
  canDelete = true,
  onRefresh,
  onFeedback,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const coverInputRef = useRef<HTMLInputElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Formulaire / modal d'ajout ou édition
  const [formOpen, setFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MediaItem | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [selectedCoverFile, setSelectedCoverFile] = useState<File | null>(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [descriptionHtml, setDescriptionHtml] = useState('');
  const [category, setCategory] = useState<MediaCategory>('galerie_photo');
  const [mediaType, setMediaType] = useState<MediaType>('photo');
  const [publishedAt, setPublishedAt] = useState('');
  const [status, setStatus] = useState<EditorialValidationStatus>('draft');
  const [altText, setAltText] = useState('');
  const [displayOrder, setDisplayOrder] = useState('0');
  const [showOnHome, setShowOnHome] = useState(false);
  const [homeDisplayOrder, setHomeDisplayOrder] = useState('0');
  const [homeSectionSlot, setHomeSectionSlot] = useState<HomeSectionSlot>('featured_gallery');

  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<UploadProgressInfo | null>(null);
  const [uploadStage, setUploadStage] = useState<string>('');
  const [fileError, setFileError] = useState<string | null>(null);
  const [restoredFileHint, setRestoredFileHint] = useState<string | null>(null);
  const draftHydratedRef = useRef(false);
  const pendingEditingItemIdRef = useRef<string | null>(null);
  const previewUrlRef = useRef<string | null>(null);
  const coverPreviewUrlRef = useRef<string | null>(null);

  // Filtres, tri, vue et sélection
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | MediaCategory>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | EditorialValidationStatus>('all');
  const [homeFilter, setHomeFilter] = useState<'all' | 'home' | 'not_home'>('all');
  const [dateFilter, setDateFilter] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'title' | 'size' | 'home_order'>('newest');
  const [page, setPage] = useState(1);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmDeleteItems, setConfirmDeleteItems] = useState<MediaItem[] | null>(null);
  const [previewItem, setPreviewItem] = useState<MediaItem | null>(null);
  const [showHomeOrderPanel, setShowHomeOrderPanel] = useState(false);
  const [busyDelete, setBusyDelete] = useState(false);
  const [busyToggleId, setBusyToggleId] = useState<string | null>(null);
  const [busyHomeId, setBusyHomeId] = useState<string | null>(null);
  const [busySeed, setBusySeed] = useState(false);

  const [storageUsage, setStorageUsage] = useState<StorageUsageSnapshot | null>(null);

  const loadStorageUsage = useCallback(async () => {
    const snap = await fetchPublicMediaStorageUsage();
    setStorageUsage(snap);
  }, []);

  useEffect(() => {
    void loadStorageUsage();
  }, [loadStorageUsage, media.length]);

  useEffect(() => {
    previewUrlRef.current = previewUrl;
  }, [previewUrl]);

  useEffect(() => {
    coverPreviewUrlRef.current = coverPreviewUrl;
  }, [coverPreviewUrl]);

  // Nettoyage uniquement au démontage réel du composant (ne jamais avorter un upload
  // ou révoquer une prévisualisation lors d'un simple changement d'image).
  useEffect(() => {
    return () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
      if (coverPreviewUrlRef.current) URL.revokeObjectURL(coverPreviewUrlRef.current);
      abortControllerRef.current?.abort();
    };
  }, []);

  // Restauration automatique du brouillon si Android a suspendu/recréé la PWA
  useEffect(() => {
    if (draftHydratedRef.current) return;
    draftHydratedRef.current = true;
    const saved = loadMediaFormDraft(adminId);
    if (!saved || !saved.formOpen) return;

    setTitle(saved.title);
    setDescription(saved.description);
    setDescriptionHtml(
      saved.descriptionHtml && saved.descriptionHtml.trim().length > 0
        ? sanitizeRichTextHtml(saved.descriptionHtml)
        : plainTextToRichTextHtml(saved.description)
    );
    setCategory(saved.category);
    setMediaType(saved.mediaType);
    setPublishedAt(saved.publishedAt);
    setStatus(saved.status);
    setAltText(saved.altText);
    setDisplayOrder(saved.displayOrder);
    setShowOnHome(Boolean(saved.showOnHome));
    setHomeDisplayOrder(saved.homeDisplayOrder ?? '0');
    setHomeSectionSlot((saved.homeSectionSlot || 'featured_gallery') as HomeSectionSlot);
    if (saved.editingItemId) {
      pendingEditingItemIdRef.current = saved.editingItemId;
      const match = media.find((m) => m.id === saved.editingItemId) ?? null;
      if (match) {
        pendingEditingItemIdRef.current = null;
        setEditingItem(match);
      }
    }
    setFormOpen(true);
    if (saved.lastSelectedFileName) {
      setRestoredFileHint(
        `Brouillon restauré après mise en arrière-plan. Si l’aperçu n’est plus affiché, veuillez resélectionner « ${saved.lastSelectedFileName} » depuis votre appareil.`
      );
    }
  }, [adminId, media]);

  // Sauvegarde continue des métadonnées du formulaire tant que la modale est ouverte
  useEffect(() => {
    if (!draftHydratedRef.current) return;
    if (!formOpen && !editingItem) return;
    saveMediaFormDraft(adminId, {
      formOpen: true,
      editingItemId: editingItem?.id ?? pendingEditingItemIdRef.current,
      title,
      description,
      descriptionHtml,
      category,
      mediaType,
      publishedAt,
      status,
      altText,
      displayOrder,
      showOnHome,
      homeDisplayOrder,
      homeSectionSlot,
      lastSelectedFileName: selectedFile?.name ?? null,
      lastSelectedFileSize: selectedFile?.size ?? null,
    });
  }, [
    adminId,
    altText,
    category,
    description,
    descriptionHtml,
    displayOrder,
    editingItem,
    formOpen,
    homeDisplayOrder,
    homeSectionSlot,
    mediaType,
    publishedAt,
    selectedFile,
    showOnHome,
    status,
    title,
  ]);

  // Si un brouillon d'édition a été restauré avant le chargement asynchrone de `media`
  useEffect(() => {
    if (!formOpen || editingItem || !pendingEditingItemIdRef.current) return;
    const match = media.find((m) => m.id === pendingEditingItemIdRef.current);
    if (match) {
      pendingEditingItemIdRef.current = null;
      setEditingItem(match);
    }
  }, [editingItem, formOpen, media]);

  const resetForm = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    if (coverPreviewUrlRef.current) {
      URL.revokeObjectURL(coverPreviewUrlRef.current);
      coverPreviewUrlRef.current = null;
    }
    clearMediaFormDraft(adminId);
    pendingEditingItemIdRef.current = null;
    setEditingItem(null);
    setSelectedFile(null);
    setPreviewUrl(null);
    setSelectedCoverFile(null);
    setCoverPreviewUrl(null);
    setTitle('');
    setDescription('');
    setDescriptionHtml('');
    setCategory('galerie_photo');
    setMediaType('photo');
    setPublishedAt('');
    setStatus('draft');
    setAltText('');
    setDisplayOrder('0');
    setShowOnHome(false);
    setHomeDisplayOrder('0');
    setHomeSectionSlot('featured_gallery');
    setUploadProgress(null);
    setUploadStage('');
    setFileError(null);
    setRestoredFileHint(null);
    setUploading(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (coverInputRef.current) coverInputRef.current.value = '';
  }, [adminId]);

  useEffect(() => {
    if (!formOpen && !editingItem && !confirmDeleteItems && !previewItem) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (confirmDeleteItems && !busyDelete) {
        setConfirmDeleteItems(null);
      } else if (previewItem) {
        setPreviewItem(null);
      } else if ((formOpen || editingItem) && !uploading) {
        setFormOpen(false);
        resetForm();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [busyDelete, confirmDeleteItems, editingItem, formOpen, previewItem, resetForm, uploading]);

  const featuredHomeMedia = useMemo(() => {
    return [...media]
      .filter((item) => Boolean(item.show_on_home))
      .sort((a, b) => {
        const diff = (a.home_display_order ?? a.display_order ?? 0) - (b.home_display_order ?? b.display_order ?? 0);
        if (diff !== 0) return diff;
        return new Date(b.published_at ?? b.created_at).getTime() - new Date(a.published_at ?? a.created_at).getTime();
      });
  }, [media]);

  const missingHomeSlotsCount = useMemo(() => {
    const existingSlots = new Set(
      media.map((m) => m.home_section_slot).filter((s): s is HomeSectionSlot => Boolean(s))
    );
    const missingHome = HOME_DEFAULT_MEDIA_CATALOG.filter((entry) => !existingSlots.has(entry.slot)).length;
    const missingOfficialBoard = media.some((m) => isOfficialBoardMediaItem(m)) ? 0 : 1;
    return missingHome + missingOfficialBoard;
  }, [media]);

  const openCreateForm = () => {
    resetForm();
    setPublishedAt(new Date().toISOString().slice(0, 16));
    setHomeDisplayOrder(String(featuredHomeMedia.length + 1));
    setFormOpen(true);
  };

  const openEditForm = (item: MediaItem) => {
    resetForm();
    setEditingItem(item);
    setTitle(item.title);
    const plainFallback = item.description ?? item.subtitle ?? '';
    const htmlValue =
      item.description_html && item.description_html.trim().length > 0
        ? sanitizeRichTextHtml(item.description_html)
        : plainTextToRichTextHtml(plainFallback);
    setDescriptionHtml(htmlValue);
    setDescription(richTextToPlainText(htmlValue) || plainFallback);
    setCategory((item.category ?? 'galerie_photo') as MediaCategory);
    setMediaType(item.media_type);
    setPublishedAt(
      item.published_at
        ? new Date(item.published_at).toISOString().slice(0, 16)
        : new Date(item.created_at).toISOString().slice(0, 16)
    );
    setStatus(item.status);
    setAltText(item.alt_text ?? '');
    setDisplayOrder(String(item.display_order ?? 0));
    setShowOnHome(Boolean(item.show_on_home));
    setHomeDisplayOrder(String(item.home_display_order ?? item.display_order ?? 0));
    setHomeSectionSlot((item.home_section_slot ?? 'featured_gallery') as HomeSectionSlot);
    setFormOpen(true);
  };

  const handleIncomingFile = async (file: File) => {
    setFileError(null);
    setRestoredFileHint(null);
    const check = await validateBrowserFileForUpload('public-media', file);
    if (!check.ok) {
      setFileError(check.reason);
      return;
    }
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
    }
    const nextUrl = URL.createObjectURL(file);
    previewUrlRef.current = nextUrl;
    setSelectedFile(file);
    setPreviewUrl(nextUrl);
    const inferred = inferMediaKindFromMime(check.resolvedMimeType);
    setMediaType(inferred);
    if (!title.trim()) {
      const cleaned = file.name
        .replace(/\.[^/.]+$/, '')
        .replace(/[_-]+/g, ' ')
        .trim()
        .slice(0, 120);
      setTitle(cleaned);
    }
    if (!formOpen) {
      setPublishedAt(new Date().toISOString().slice(0, 16));
      setFormOpen(true);
    }
  };

  const handleIncomingCover = async (file: File) => {
    setFileError(null);
    const check = await validateBrowserFileForUpload('public-media', file);
    if (!check.ok) {
      setFileError(check.reason);
      return;
    }
    if (!check.resolvedMimeType.startsWith('image/')) {
      setFileError('L’image de couverture doit être une image JPG, PNG, WEBP ou GIF.');
      return;
    }
    if (coverPreviewUrlRef.current) {
      URL.revokeObjectURL(coverPreviewUrlRef.current);
    }
    const nextCoverUrl = URL.createObjectURL(file);
    coverPreviewUrlRef.current = nextCoverUrl;
    setSelectedCoverFile(file);
    setCoverPreviewUrl(nextCoverUrl);
  };

  const handleCancelUpload = () => {
    abortControllerRef.current?.abort();
    setUploading(false);
    setUploadProgress(null);
    setUploadStage('');
    onFeedback({ type: 'err', text: 'Téléversement annulé.' });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (uploading) return;
    onFeedback(null);
    setFileError(null);

    if (!editingItem && !selectedFile) {
      setFileError('Sélectionnez un fichier depuis votre appareil avant d’enregistrer.');
      return;
    }

    setUploading(true);
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      let uploadedFilePayload: {
        bucket: 'public-media';
        storagePath: string;
        publicUrl: string;
        mimeType: string;
        sizeBytes: number;
        originalFilename: string;
      } | null = null;

      let uploadedCoverPayload: { storagePath: string; publicUrl: string } | null = null;

      if (selectedFile) {
        setUploadStage('Téléversement du fichier vers Supabase Storage…');
        const up = await uploadMediaFileToStorage({
          file: selectedFile,
          category,
          onProgress: (p) => setUploadProgress(p),
          abortSignal: controller.signal,
        });
        uploadedFilePayload = {
          bucket: up.bucket,
          storagePath: up.storagePath,
          publicUrl: up.publicUrl,
          mimeType: up.mimeType,
          sizeBytes: up.sizeBytes,
          originalFilename: up.originalFilename,
        };
      }

      if (selectedCoverFile) {
        setUploadStage('Téléversement de l’image de couverture…');
        const coverUp = await uploadMediaFileToStorage({
          file: selectedCoverFile,
          category,
          abortSignal: controller.signal,
        });
        uploadedCoverPayload = {
          storagePath: coverUp.storagePath,
          publicUrl: coverUp.publicUrl,
        };
      }

      setUploadStage('Enregistrement des métadonnées et de la mise en forme dans PostgreSQL…');
      const result = await saveUploadedMediaRecord({
        adminId,
        existingItem: editingItem,
        title,
        description,
        descriptionHtml,
        category,
        mediaType,
        status,
        publishedAt: publishedAt || null,
        altText,
        displayOrder: Number(displayOrder) || 0,
        showOnHome,
        homeDisplayOrder: Number(homeDisplayOrder) || 0,
        homeSectionSlot: showOnHome ? homeSectionSlot : null,
        uploadedFile: uploadedFilePayload,
        uploadedCover: uploadedCoverPayload,
      });

      await onRefresh();
      await loadStorageUsage();
      setFormOpen(false);
      resetForm();

      if (result.schemaLevel === 'v3') {
        onFeedback({
          type: 'ok',
          text: editingItem
            ? 'Publication mise à jour. La page d’accueil et la galerie publique sont actualisées automatiquement.'
            : 'Média téléversé dans Supabase Storage et enregistré. La page d’accueil et la galerie publique sont actualisées automatiquement.',
        });
      } else if (result.schemaLevel === 'v2') {
        onFeedback({
          type: 'ok',
          text: 'Fichier enregistré, mais la migration SQL 202612220001 est requise pour enregistrer la mise en forme enrichie et l’option d’affichage sur la page d’accueil.',
        });
      } else {
        onFeedback({
          type: 'ok',
          text: 'Fichier téléversé et enregistré (migrations SQL 202612200001 et 202612220001 requises pour toutes les colonnes).',
        });
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      const message = err instanceof Error ? err.message : 'Échec de l’opération média.';
      setFileError(message);
      onFeedback({ type: 'err', text: message });
    } finally {
      abortControllerRef.current = null;
      setUploading(false);
      setUploadProgress(null);
      setUploadStage('');
    }
  };

  const handleTogglePublish = async (item: MediaItem) => {
    setBusyToggleId(item.id);
    onFeedback(null);
    try {
      const nextPublish = item.status !== 'published';
      await toggleMediaPublishStatus(adminId, item, nextPublish);
      await onRefresh();
      onFeedback({
        type: 'ok',
        text: `Média ${nextPublish ? 'publié' : 'retiré de la publication'}.`,
      });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible de modifier le statut.',
      });
    } finally {
      setBusyToggleId(null);
    }
  };

  const handleToggleShowOnHome = async (item: MediaItem) => {
    setBusyHomeId(item.id);
    onFeedback(null);
    try {
      const nextShow = !item.show_on_home;
      await updateMediaHomeVisibilityAndOrder(adminId, item, {
        showOnHome: nextShow,
        homeDisplayOrder:
          nextShow && !item.home_display_order
            ? featuredHomeMedia.length + 1
            : item.home_display_order ?? 0,
      });
      await onRefresh();
      onFeedback({
        type: 'ok',
        text: nextShow
          ? item.status === 'published'
            ? 'Publication affichée sur la page d’accueil.'
            : 'Option d’accueil activée. Publiez l’élément pour le rendre visible publiquement.'
          : 'Publication retirée de la page d’accueil (elle reste accessible dans la galerie).',
      });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible de modifier l’affichage accueil.',
      });
    } finally {
      setBusyHomeId(null);
    }
  };

  const handleMoveHomeOrder = async (item: MediaItem, direction: 'up' | 'down') => {
    const idx = featuredHomeMedia.findIndex((m) => m.id === item.id);
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (idx < 0 || swapIdx < 0 || swapIdx >= featuredHomeMedia.length) return;
    const target = featuredHomeMedia[swapIdx];

    setBusyHomeId(item.id);
    onFeedback(null);
    try {
      const itemOrder = item.home_display_order ?? idx + 1;
      const targetOrder = target.home_display_order ?? swapIdx + 1;
      const nextItemOrder = targetOrder === itemOrder ? swapIdx + 1 : targetOrder;
      const nextTargetOrder = targetOrder === itemOrder ? idx + 1 : itemOrder;

      await Promise.all([
        updateMediaHomeVisibilityAndOrder(adminId, item, { homeDisplayOrder: nextItemOrder }),
        updateMediaHomeVisibilityAndOrder(adminId, target, { homeDisplayOrder: nextTargetOrder }),
      ]);
      await onRefresh();
      onFeedback({ type: 'ok', text: 'Ordre d’affichage sur la page d’accueil mis à jour.' });
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Impossible de réordonner.',
      });
    } finally {
      setBusyHomeId(null);
    }
  };

  const handleSeedHomepageMedia = async () => {
    setBusySeed(true);
    onFeedback(null);
    try {
      const res = await seedMissingHomepageMedia(adminId, media);
      await onRefresh();
      onFeedback({
        type: 'ok',
        text:
          res.insertedCount > 0
            ? `${res.insertedCount} image(s) éditoriale(s) de la page d’accueil centralisée(s) dans la médiathèque.`
            : 'Toutes les images éditoriales de la page d’accueil sont déjà centralisées.',
      });
    } catch (err) {
      onFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Impossible de centraliser les images de la page d’accueil.',
      });
    } finally {
      setBusySeed(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteItems || confirmDeleteItems.length === 0) return;
    setBusyDelete(true);
    onFeedback(null);
    try {
      const res = await deleteMediaItemsWithStorage(adminId, confirmDeleteItems);
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const id of res.deletedIds) next.delete(id);
        return next;
      });
      setConfirmDeleteItems(null);
      await onRefresh();
      await loadStorageUsage();
      if (res.storageWarning) {
        onFeedback({ type: 'err', text: res.storageWarning });
      } else if (res.skippedSharedFiles > 0) {
        onFeedback({
          type: 'ok',
          text: `${res.deletedIds.length} publication(s) supprimée(s). ${res.skippedSharedFiles} fichier(s) Storage partagé(s) conservé(s) car encore utilisé(s) par d’autres publications.`,
        });
      } else {
        onFeedback({
          type: 'ok',
          text: `${res.deletedIds.length} publication(s) supprimée(s) de la base et du stockage. La page d’accueil et la galerie publique sont actualisées automatiquement.`,
        });
      }
    } catch (err) {
      onFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Suppression impossible.',
      });
    } finally {
      setBusyDelete(false);
    }
  };

  const filteredMedia = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const rows = media.filter((item) => {
      if (q) {
        const plainBody = richTextToPlainText(item.description_html || item.description || item.subtitle || '');
        const hay = `${item.title} ${plainBody} ${item.original_filename ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (categoryFilter !== 'all' && (item.category ?? 'galerie_photo') !== categoryFilter) {
        return false;
      }
      if (statusFilter !== 'all' && item.status !== statusFilter) {
        return false;
      }
      if (homeFilter === 'home' && !item.show_on_home) {
        return false;
      }
      if (homeFilter === 'not_home' && item.show_on_home) {
        return false;
      }
      if (dateFilter) {
        const d = (item.published_at ?? item.created_at).slice(0, 10);
        if (d !== dateFilter) return false;
      }
      return true;
    });

    return [...rows].sort((a, b) => {
      if (sortBy === 'home_order') {
        const aHome = a.show_on_home ? 0 : 1;
        const bHome = b.show_on_home ? 0 : 1;
        if (aHome !== bHome) return aHome - bHome;
        return (a.home_display_order ?? a.display_order ?? 0) - (b.home_display_order ?? b.display_order ?? 0);
      }
      if (sortBy === 'oldest') {
        return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
      }
      if (sortBy === 'title') {
        return a.title.localeCompare(b.title, 'fr');
      }
      if (sortBy === 'size') {
        return (b.file_size_bytes ?? 0) - (a.file_size_bytes ?? 0);
      }
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }, [categoryFilter, dateFilter, homeFilter, media, searchQuery, sortBy, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredMedia.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedMedia = filteredMedia.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, categoryFilter, statusFilter, homeFilter, dateFilter, sortBy]);

  const toggleSelectId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectPage = () => {
    const pageIds = paginatedMedia.map((m) => m.id);
    const allSelected = pageIds.length > 0 && pageIds.every((id) => selectedIds.has(id));
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allSelected) {
        pageIds.forEach((id) => next.delete(id));
      } else {
        pageIds.forEach((id) => next.add(id));
      }
      return next;
    });
  };

  const selectedItems = useMemo(
    () => media.filter((m) => selectedIds.has(m.id)),
    [media, selectedIds]
  );

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    categoryFilter !== 'all' ||
    statusFilter !== 'all' ||
    homeFilter !== 'all' ||
    dateFilter.length > 0;

  const resetFilters = () => {
    setSearchQuery('');
    setCategoryFilter('all');
    setStatusFilter('all');
    setHomeFilter('all');
    setDateFilter('');
    setSortBy('newest');
  };

  return (
    <div className="space-y-6">
      {/* En-tête de section + espace Storage réel */}
      <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
            Galerie, Médiathèque &amp; Page d’accueil
          </h2>
          <p className="text-xs text-[#5C4033] dark:text-[#C9C2B2]">
            Bucket sécurisé : <span className="font-mono">public-media</span> · Descriptions
            enrichies, mise en avant sur l’accueil et gestion centralisée des visuels éditoriaux.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="px-3.5 py-2 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#101410] text-xs flex items-center gap-2.5">
            <HardDrive className="w-4 h-4 text-[#A68438] shrink-0" />
            <div>
              <p className="font-semibold text-[#111411] dark:text-[#F8F6F0] tabular-nums">
                {storageUsage?.available
                  ? `${formatFileSize(storageUsage.totalBytes)} (${storageUsage.fileCount} fichiers)`
                  : 'Stockage non mesuré'}
              </p>
              <p className="text-[10px] text-[#78655A] dark:text-[#A8A093]">
                {storageUsage?.available
                  ? 'Mesure réelle Supabase Storage'
                  : 'Migration SQL 202612200001 requise'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowHomeOrderPanel((v) => !v)}
            className="inline-flex items-center gap-2 px-3.5 py-2.5 min-h-[42px] rounded-lg border border-[#A68438]/60 bg-[#F8F6F0] dark:bg-[#101410] hover:border-[#1B4332] text-[#111411] dark:text-[#F8F6F0] text-xs font-medium transition-colors cursor-pointer"
          >
            <Home className="w-4 h-4 text-[#A68438]" />
            <span>Accueil ({featuredHomeMedia.length})</span>
          </button>

          <button
            type="button"
            onClick={openCreateForm}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-lg bg-[#1B4332] hover:bg-[#143326] text-[#F8F6F0] text-xs font-semibold transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4 text-[#A68438]" />
            <span>Ajouter un média</span>
          </button>
        </div>
      </div>

      {/* Bandeau de centralisation des images éditoriales de la page d'accueil */}
      {missingHomeSlotsCount > 0 && (
        <div className="bg-[#EFECE4] dark:bg-[#1A221B] border border-[#A68438]/50 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-start gap-2.5">
            <Layers className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                {missingHomeSlotsCount} visuel(s) officiel(s) en attente d’intégration dans la galerie
              </p>
              <p className="text-[#5C4033] dark:text-[#C9C2B2]">
                Enregistrez-les en un clic dans la médiathèque (dont Harpe sacrée Ngombi et Planche officielle C.I.T.R.A.B.) pour activer J’aime, commentaires, modification et suppression sans doublon.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busySeed}
            onClick={() => void handleSeedHomepageMedia()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#A68438] hover:bg-[#91722E] text-[#111411] font-semibold transition-colors cursor-pointer disabled:opacity-50 shrink-0"
          >
            {busySeed && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
            <span>Centraliser les images de l’accueil</span>
          </button>
        </div>
      )}

      {/* Panneau de réorganisation rapide des publications mises en avant sur l'accueil */}
      {showHomeOrderPanel && (
        <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#A68438]/45 rounded-xl p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="font-serif text-base font-semibold text-[#111411] dark:text-[#F8F6F0] flex items-center gap-2">
                <Star className="w-4 h-4 text-[#A68438]" />
                <span>Ordre des publications mises en avant sur la page d’accueil</span>
              </h3>
              <p className="text-[11px] text-[#78655A] dark:text-[#A8A093]">
                Seules les publications ayant le statut « Publié » et leur date échue sont visibles par le public.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowHomeOrderPanel(false)}
              className="p-1.5 rounded-md hover:bg-[#EFECE4] dark:hover:bg-[#1E261E] cursor-pointer"
              aria-label="Fermer le panneau d’ordre"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {featuredHomeMedia.length === 0 ? (
            <p className="text-[#5C4033] dark:text-[#C9C2B2] py-3">
              Aucune publication n’est encore cochée pour apparaître sur la page d’accueil.
            </p>
          ) : (
            <ol className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {featuredHomeMedia.map((item, idx) => (
                <li
                  key={item.id}
                  className="flex flex-wrap sm:flex-nowrap items-center gap-3 p-2.5 rounded-lg border border-[#EFECE4] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#101410]"
                >
                  <span className="w-7 h-7 rounded-md bg-[#1B4332] text-[#F8F6F0] font-semibold flex items-center justify-center shrink-0 tabular-nums">
                    {idx + 1}
                  </span>
                  <div className="w-12 h-9 rounded overflow-hidden bg-[#111411] shrink-0 flex items-center justify-center">
                    {item.media_type === 'photo' ? (
                      <img
                        src={item.thumbnail_url ?? item.media_url}
                        alt={item.alt_text ?? item.title}
                        className="w-full h-full object-cover"
                      />
                    ) : item.media_type === 'video' ? (
                      <Film className="w-4 h-4 text-[#A68438]" />
                    ) : (
                      <FileText className="w-4 h-4 text-[#A68438]" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-[#111411] dark:text-[#F8F6F0] truncate">
                      {item.title}
                    </p>
                    <p className="text-[10px] text-[#78655A] dark:text-[#A8A093] truncate">
                      {item.home_section_slot
                        ? HOME_SECTION_SLOT_LABELS[item.home_section_slot]
                        : 'Publication mise en avant'}{' '}
                      · {item.status === 'published' ? 'Publié' : 'Non publié'}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={idx === 0 || busyHomeId === item.id}
                      onClick={() => void handleMoveHomeOrder(item, 'up')}
                      aria-label={`Monter ${item.title}`}
                      className="p-1.5 rounded border border-[#DFDAD0] dark:border-[#2C3F33] hover:border-[#1B4332] cursor-pointer disabled:opacity-35"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === featuredHomeMedia.length - 1 || busyHomeId === item.id}
                      onClick={() => void handleMoveHomeOrder(item, 'down')}
                      aria-label={`Descendre ${item.title}`}
                      className="p-1.5 rounded border border-[#DFDAD0] dark:border-[#2C3F33] hover:border-[#1B4332] cursor-pointer disabled:opacity-35"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={busyHomeId === item.id}
                      onClick={() => void handleToggleShowOnHome(item)}
                      className="px-2 py-1 rounded border border-[#DFDAD0] dark:border-[#2C3F33] hover:border-[#8B261D] text-[10px] text-[#5C4033] dark:text-[#D5CFC2] cursor-pointer"
                    >
                      Retirer
                    </button>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      {/* Fenêtre modale d'ajout / modification de publication */}
      {(formOpen || editingItem) && (
        <div
          className="fixed inset-0 z-50 bg-[#111411]/75 backdrop-blur-xs flex items-start sm:items-center justify-center p-3 sm:p-4 overflow-y-auto safe-top safe-bottom safe-x"
          onClick={() => {
            if (!uploading) {
              setFormOpen(false);
              resetForm();
            }
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="media-form-modal-title"
            onSubmit={handleSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl max-h-[92dvh] overflow-y-auto bg-[#FFFFFF] dark:bg-[#161B16] border border-[#A68438]/55 rounded-2xl p-5 sm:p-6 space-y-5 text-xs shadow-2xl my-auto"
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#EFECE4] dark:border-[#2C3F33] pb-3">
              <div className="min-w-0 space-y-0.5">
                <p className="text-[10px] uppercase tracking-widest text-[#A68438]">
                  {editingItem ? 'Modification de publication' : 'Nouvelle publication'}
                </p>
                <h3
                  id="media-form-modal-title"
                  className="text-lg font-serif font-semibold text-[#111411] dark:text-[#F8F6F0] break-words"
                >
                  {editingItem
                    ? `Modifier : ${editingItem.title}`
                    : 'Téléverser un nouveau média depuis votre appareil'}
                </h3>
              </div>
              <button
                type="button"
                disabled={uploading}
                onClick={() => {
                  setFormOpen(false);
                  resetForm();
                }}
                className="p-1.5 rounded-md text-[#5C4033] dark:text-[#C9C2B2] hover:bg-[#EFECE4] dark:hover:bg-[#1E261E] cursor-pointer disabled:opacity-50 shrink-0"
                aria-label="Fermer la fenêtre média"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Zone Drag & Drop */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const file = e.dataTransfer.files?.[0];
                if (file) void handleIncomingFile(file);
              }}
              className={`rounded-xl border-2 border-dashed p-5 text-center transition-colors ${
                isDragging
                  ? 'border-[#1B4332] bg-[#1B4332]/10'
                  : 'border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#101410]'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept={ACCEPTED_MEDIA_TYPES}
                className="hidden"
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  // Permettre de resélectionner exactement le même fichier après annulation ou erreur
                  e.target.value = '';
                  if (file) void handleIncomingFile(file);
                }}
              />

              <div className="flex flex-col items-center gap-2.5">
                <UploadCloud className="w-7 h-7 text-[#A68438]" />
                <div className="space-y-0.5">
                  <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                    {editingItem && !selectedFile
                      ? 'Remplacer le fichier (optionnel)'
                      : 'Glissez-déposez un fichier ici'}
                  </p>
                  <p className="text-[11px] text-[#78655A] dark:text-[#A8A093]">
                    {editingItem && !selectedFile
                      ? 'Si aucun nouveau fichier n’est sélectionné, le fichier original est conservé automatiquement.'
                      : 'Images (JPG, PNG, WEBP, GIF ≤ 10 Mo) · Vidéos (MP4, WEBM ≤ 50 Mo) · Documents (PDF ≤ 20 Mo)'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={uploading}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    fileInputRef.current?.click();
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 min-h-[38px] rounded-md border border-[#1B4332] text-[#1B4332] dark:text-[#A68438] dark:border-[#A68438]/60 hover:bg-[#1B4332] hover:text-[#F8F6F0] font-medium transition-colors cursor-pointer disabled:opacity-50"
                >
                  <UploadCloud className="w-3.5 h-3.5" />
                  <span>{selectedFile || editingItem ? 'Remplacer le fichier' : 'Parcourir mon appareil'}</span>
                </button>
              </div>

              {(previewUrl || editingItem?.media_url) && (
                <div className="mt-4 pt-4 border-t border-[#DFDAD0] dark:border-[#2C3F33] flex flex-col sm:flex-row items-center gap-4 text-left">
                  <div className="w-full sm:w-44 h-28 rounded-lg overflow-hidden bg-[#111411] border border-[#2C3F33] flex items-center justify-center shrink-0">
                    {mediaType === 'photo' ? (
                      <img
                        src={previewUrl ?? editingItem?.media_url}
                        alt={altText || title || 'Aperçu'}
                        decoding="async"
                        className="w-full h-full object-cover"
                      />
                    ) : mediaType === 'video' ? (
                      <video
                        src={previewUrl ?? editingItem?.media_url}
                        poster={coverPreviewUrl ?? editingItem?.thumbnail_url ?? undefined}
                        controls
                        preload="metadata"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="flex flex-col items-center gap-1 text-[#F8F6F0]/85 p-3">
                        <FileText className="w-8 h-8 text-[#A68438]" />
                        <span className="text-[10px] uppercase tracking-wider">Document PDF</span>
                      </div>
                    )}
                  </div>
                  <div className="space-y-1 min-w-0 flex-1 w-full">
                    <p className="font-semibold text-[#111411] dark:text-[#F8F6F0] truncate">
                      {selectedFile?.name ?? editingItem?.original_filename ?? editingItem?.title}
                    </p>
                    <p className="text-[11px] text-[#5C4033] dark:text-[#C9C2B2] tabular-nums">
                      Type : {selectedFile?.type ?? editingItem?.mime_type ?? mediaType} · Taille :{' '}
                      {formatFileSize(selectedFile?.size ?? editingItem?.file_size_bytes)}
                    </p>
                    {editingItem?.storage_path && !selectedFile && (
                      <p className="text-[10px] font-mono text-[#78655A] dark:text-[#A8A093] truncate">
                        Chemin : {editingItem.storage_path}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>

            {restoredFileHint && !selectedFile && (
              <div className="p-3 rounded-lg border border-[#A68438]/45 bg-[#A68438]/10 text-[#5C4033] dark:text-[#E2C275] flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[#A68438]" />
                <span>{restoredFileHint}</span>
              </div>
            )}

            {fileError && (
              <div className="p-3 rounded-lg border border-[#8B261D]/45 bg-[#EFECE4] dark:bg-[#231616] text-[#8B261D] dark:text-[#FCA5A5] flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{fileError}</span>
              </div>
            )}

            {/* Option mise en avant sur la page d'accueil */}
            <div className="p-4 rounded-xl border border-[#A68438]/50 bg-[#F8F6F0] dark:bg-[#101410] space-y-3">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showOnHome}
                  onChange={(e) => setShowOnHome(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#1B4332] shrink-0"
                />
                <div className="space-y-0.5">
                  <span className="font-semibold text-[#111411] dark:text-[#F8F6F0] flex items-center gap-1.5">
                    <Star className="w-3.5 h-3.5 text-[#A68438]" />
                    <span>Afficher cette publication sur la page d’accueil</span>
                  </span>
                  <p className="text-[11px] text-[#5C4033] dark:text-[#C9C2B2]">
                    Si la case est cochée et que le statut est « Publié », ce contenu apparaît automatiquement sur la page d’accueil selon l’ordre choisi ci-dessous.
                  </p>
                </div>
              </label>

              {showOnHome && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#DFDAD0] dark:border-[#2C3F33]">
                  <div>
                    <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                      Emplacement sur la page d’accueil
                    </label>
                    <select
                      value={homeSectionSlot}
                      onChange={(e) => setHomeSectionSlot(e.target.value as HomeSectionSlot)}
                      className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#FFFFFF] dark:bg-[#161B16] dark:text-[#F8F6F0]"
                    >
                      {HOME_SECTION_SLOT_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                      Ordre d’affichage sur l’accueil
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={999}
                      value={homeDisplayOrder}
                      onChange={(e) => setHomeDisplayOrder(e.target.value)}
                      className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#FFFFFF] dark:bg-[#161B16] dark:text-[#F8F6F0] tabular-nums"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Métadonnées complètes */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                  Titre du média *
                </label>
                <input
                  type="text"
                  required
                  maxLength={160}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex. : La harpe sacrée Ngombi"
                  className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                />
              </div>

              <div>
                <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                  Catégorie
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as MediaCategory)}
                  className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                >
                  {MEDIA_CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                  Type de média
                </label>
                <select
                  value={mediaType}
                  onChange={(e) => setMediaType(e.target.value as MediaType)}
                  className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                >
                  <option value="photo">Image / Photographie</option>
                  <option value="video">Vidéo (MP4 / WEBM)</option>
                  <option value="document">Document (PDF)</option>
                </select>
              </div>

              <div>
                <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                  Statut de publication
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as EditorialValidationStatus)}
                  className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                >
                  <option value="draft">Brouillon (non publié)</option>
                  <option value="pending_validation">En attente de validation</option>
                  <option value="published">Publié</option>
                </select>
              </div>

              <div>
                <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                  Date de publication
                </label>
                <input
                  type="datetime-local"
                  value={publishedAt}
                  onChange={(e) => setPublishedAt(e.target.value)}
                  className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                />
              </div>

              <div>
                <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
                  Texte alternatif (accessibilité)
                </label>
                <input
                  type="text"
                  maxLength={400}
                  value={altText}
                  onChange={(e) => setAltText(e.target.value)}
                  placeholder="Description courte pour les lecteurs d’écran"
                  className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
                />
              </div>
            </div>

            {/* Éditeur de description enrichie */}
            <RichTextEditor
              label="Description de la publication (mise en forme enrichie)"
              value={descriptionHtml}
              disabled={uploading}
              onChange={(sanitizedHtml, plainText) => {
                setDescriptionHtml(sanitizedHtml);
                setDescription(plainText);
              }}
            />

            {mediaType === 'video' && (
              <div className="p-4 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#101410] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
                    Image de couverture vidéo (optionnelle)
                  </p>
                  <p className="text-[11px] text-[#78655A] dark:text-[#A8A093]">
                    {selectedCoverFile
                      ? `Sélectionnée : ${selectedCoverFile.name}`
                      : editingItem?.thumbnail_url
                        ? 'Couverture actuelle conservée'
                        : 'JPG, PNG, WEBP ou GIF affichée avant la lecture'}
                  </p>
                </div>
                <input
                  ref={coverInputRef}
                  type="file"
                  accept={ACCEPTED_COVER_TYPES}
                  className="hidden"
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null;
                    e.target.value = '';
                    if (f) void handleIncomingCover(f);
                  }}
                />
                <button
                  type="button"
                  disabled={uploading}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    coverInputRef.current?.click();
                  }}
                  className="px-3.5 py-2 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] hover:border-[#A68438] text-[#111411] dark:text-[#F8F6F0] font-medium cursor-pointer shrink-0"
                >
                  Choisir une couverture
                </button>
              </div>
            )}

            {/* Barre de progression réelle + Annuler */}
            {uploading && (
              <div className="p-4 rounded-lg border border-[#A68438]/55 bg-[#EFECE4] dark:bg-[#1E261E] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-[#111411] dark:text-[#F8F6F0]">
                    {uploadStage || 'Téléversement en cours…'}
                  </span>
                  <span className="font-mono tabular-nums font-semibold text-[#1B4332] dark:text-[#A68438]">
                    {uploadProgress ? `${uploadProgress.percent}%` : '…'}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[#DFDAD0] dark:bg-[#111411] overflow-hidden">
                  <div
                    className="h-full bg-[#1B4332] transition-all duration-150"
                    style={{ width: `${uploadProgress?.percent ?? 10}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] text-[#5C4033] dark:text-[#C9C2B2]">
                  <span className="tabular-nums">
                    {uploadProgress
                      ? `${formatFileSize(uploadProgress.loaded)} / ${formatFileSize(uploadProgress.total)}`
                      : 'Préparation…'}
                  </span>
                  <button
                    type="button"
                    onClick={handleCancelUpload}
                    className="text-[#8B261D] dark:text-[#FCA5A5] font-semibold hover:underline cursor-pointer"
                  >
                    Annuler le téléversement
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#EFECE4] dark:border-[#2C3F33]">
              <div className="flex items-center gap-2">
                <label className="text-[11px] text-[#78655A] dark:text-[#A8A093]">
                  Ordre galerie
                </label>
                <input
                  type="number"
                  value={displayOrder}
                  onChange={(e) => setDisplayOrder(e.target.value)}
                  className="w-20 px-2 py-1.5 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0] tabular-nums"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  disabled={uploading}
                  onClick={() => {
                    setFormOpen(false);
                    resetForm();
                  }}
                  className="px-4 py-2 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] text-[#5C4033] dark:text-[#D5CFC2] hover:bg-[#EFECE4] dark:hover:bg-[#1E261E] cursor-pointer disabled:opacity-50"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={uploading}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-[#1B4332] hover:bg-[#143326] text-[#F8F6F0] font-semibold cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4 text-[#A68438]" />
                  <span>
                    {uploading
                      ? 'Envoi vers Supabase…'
                      : editingItem
                        ? 'Enregistrer les modifications'
                        : 'Téléverser et enregistrer'}
                  </span>
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Barre de recherche, filtres et bascule vue grille / liste */}
      <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-4 space-y-3 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div className="relative lg:col-span-2">
            <Search className="w-3.5 h-3.5 text-[#78655A] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Rechercher par titre, description ou fichier…"
              className="w-full pl-9 pr-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | MediaCategory)}
            aria-label="Filtrer par catégorie"
            className="px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
          >
            <option value="all">Toutes les catégories</option>
            {MEDIA_CATEGORY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | EditorialValidationStatus)}
            aria-label="Filtrer par statut"
            className="px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
          >
            <option value="all">Tous les statuts</option>
            <option value="published">Publiées</option>
            <option value="draft">Brouillons</option>
            <option value="pending_validation">En attente</option>
          </select>

          <select
            value={homeFilter}
            onChange={(e) => setHomeFilter(e.target.value as 'all' | 'home' | 'not_home')}
            aria-label="Filtrer par affichage sur l’accueil"
            className="px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
          >
            <option value="all">Accueil : Toutes</option>
            <option value="home">Affichées sur l’accueil</option>
            <option value="not_home">Non affichées sur l’accueil</option>
          </select>

          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            aria-label="Filtrer par date"
            className="px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#EFECE4] dark:border-[#2C3F33]">
          <div className="flex flex-wrap items-center gap-2">
            {canDelete && (
              <>
                <button
                  type="button"
                  onClick={toggleSelectPage}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-[#DFDAD0] dark:border-[#2C3F33] text-[#5C4033] dark:text-[#D5CFC2] hover:border-[#A68438] cursor-pointer"
                >
                  {paginatedMedia.length > 0 && paginatedMedia.every((m) => selectedIds.has(m.id)) ? (
                    <CheckSquare className="w-3.5 h-3.5 text-[#1B4332] dark:text-[#A68438]" />
                  ) : (
                    <Square className="w-3.5 h-3.5" />
                  )}
                  <span>Tout sélectionner ({paginatedMedia.length})</span>
                </button>

                {selectedItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteItems(selectedItems)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#8B261D] text-[#FFFFFF] font-medium cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Supprimer la sélection ({selectedItems.length})</span>
                  </button>
                )}
              </>
            )}

            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-[#DFDAD0] dark:border-[#2C3F33] text-[#5C4033] dark:text-[#D5CFC2] hover:border-[#A68438] cursor-pointer"
              >
                <X className="w-3 h-3" />
                <span>Réinitialiser les filtres</span>
              </button>
            )}

            <span className="text-[11px] text-[#78655A] dark:text-[#A8A093] tabular-nums">
              {filteredMedia.length} résultat(s)
            </span>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={sortBy}
              onChange={(e) =>
                setSortBy(e.target.value as 'newest' | 'oldest' | 'title' | 'size' | 'home_order')
              }
              aria-label="Trier les médias"
              className="px-2.5 py-1.5 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
            >
              <option value="newest">Plus récents</option>
              <option value="home_order">Ordre page d’accueil</option>
              <option value="oldest">Plus anciens</option>
              <option value="title">Titre (A–Z)</option>
              <option value="size">Taille décroissante</option>
            </select>

            <div className="inline-flex rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] overflow-hidden">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                aria-label="Vue en grille"
                className={`p-1.5 cursor-pointer ${
                  viewMode === 'grid'
                    ? 'bg-[#1B4332] text-[#F8F6F0]'
                    : 'bg-[#F8F6F0] dark:bg-[#101410] text-[#5C4033] dark:text-[#C9C2B2]'
                }`}
              >
                <Grid className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                aria-label="Vue en liste"
                className={`p-1.5 cursor-pointer ${
                  viewMode === 'list'
                    ? 'bg-[#1B4332] text-[#F8F6F0]'
                    : 'bg-[#F8F6F0] dark:bg-[#101410] text-[#5C4033] dark:text-[#C9C2B2]'
                }`}
              >
                <List className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Liste / Grille des médias */}
      {paginatedMedia.length === 0 ? (
        <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-10 text-center space-y-3 text-xs">
          <ImageIcon className="w-8 h-8 text-[#A68438] mx-auto" />
          <p className="font-serif text-lg font-semibold text-[#111411] dark:text-[#F8F6F0]">
            Aucun média ne correspond à votre recherche
          </p>
          <p className="text-[#5C4033] dark:text-[#C9C2B2]">
            Ajoutez une photographie, une vidéo ou un document PDF depuis votre appareil.
          </p>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {paginatedMedia.map((item) => {
            const isSelected = selectedIds.has(item.id);
            const catLabel =
              MEDIA_CATEGORY_LABELS[(item.category ?? 'galerie_photo') as MediaCategory] ??
              'Galerie';
            const excerpt = getRichTextPreviewExcerpt(
              item.description_html || item.description || item.subtitle,
              110
            );
            return (
              <article
                key={item.id}
                className={`bg-[#FFFFFF] dark:bg-[#161B16] border rounded-xl overflow-hidden flex flex-col transition-colors ${
                  isSelected
                    ? 'border-[#1B4332] ring-1 ring-[#1B4332]'
                    : item.show_on_home
                      ? 'border-[#A68438]/65'
                      : 'border-[#DFDAD0] dark:border-[#2C3F33]'
                }`}
              >
                <div className="relative aspect-[16/10] bg-[#111411] overflow-hidden">
                  {item.media_type === 'photo' ? (
                    <img
                      src={item.thumbnail_url ?? item.media_url}
                      alt={item.alt_text ?? item.title}
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                  ) : item.media_type === 'video' ? (
                    item.thumbnail_url ? (
                      <img
                        src={item.thumbnail_url}
                        alt={item.alt_text ?? item.title}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center text-[#F8F6F0]/80 gap-1">
                        <Film className="w-7 h-7 text-[#A68438]" />
                        <span className="text-[10px] uppercase tracking-wider">Vidéo</span>
                      </div>
                    )
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center text-[#F8F6F0]/80 gap-1">
                      <FileText className="w-7 h-7 text-[#A68438]" />
                      <span className="text-[10px] uppercase tracking-wider">Document PDF</span>
                    </div>
                  )}

                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => toggleSelectId(item.id)}
                      aria-label={`Sélectionner ${item.title}`}
                      className="absolute top-2 left-2 p-1 rounded bg-[#111411]/80 text-[#F8F6F0] cursor-pointer"
                    >
                      {isSelected ? (
                        <CheckSquare className="w-4 h-4 text-[#A68438]" />
                      ) : (
                        <Square className="w-4 h-4" />
                      )}
                    </button>
                  )}

                  <span
                    className={`absolute top-2 right-2 px-2 py-0.5 rounded text-[10px] font-medium ${
                      item.status === 'published'
                        ? 'bg-[#1B4332] text-[#F8F6F0]'
                        : 'bg-[#111411]/85 text-[#A68438] border border-[#A68438]/40'
                    }`}
                  >
                    {item.status === 'published'
                      ? 'Publié'
                      : item.status === 'pending_validation'
                        ? 'En attente'
                        : 'Brouillon'}
                  </span>

                  {item.show_on_home && (
                    <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#A68438] text-[#111411] text-[10px] font-semibold shadow-xs tabular-nums">
                      <Star className="w-2.5 h-2.5 fill-current" />
                      <span>Accueil #{item.home_display_order ?? item.display_order ?? 0}</span>
                    </span>
                  )}
                </div>

                <div className="p-3.5 flex-1 flex flex-col justify-between gap-3 text-xs">
                  <div className="space-y-1 min-w-0">
                    <p className="font-semibold text-[#111411] dark:text-[#F8F6F0] truncate">
                      {item.title}
                    </p>
                    <p className="text-[11px] text-[#A68438] truncate">
                      {catLabel}
                      {item.home_section_slot && item.home_section_slot !== 'featured_gallery'
                        ? ` · ${HOME_SECTION_SLOT_LABELS[item.home_section_slot]}`
                        : ''}
                    </p>
                    {excerpt && (
                      <p className="text-[11px] text-[#5C4033] dark:text-[#C9C2B2] line-clamp-2 leading-relaxed">
                        {excerpt}
                      </p>
                    )}
                    <p className="text-[10px] text-[#78655A] dark:text-[#A8A093] tabular-nums pt-0.5">
                      {formatFileSize(item.file_size_bytes)} ·{' '}
                      {formatGabonDateTime(item.published_at ?? item.created_at)}
                    </p>
                  </div>

                  <div className="space-y-1.5 pt-2 border-t border-[#EFECE4] dark:border-[#2C3F33]">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditForm(item)}
                        aria-label={`Modifier ${item.title}`}
                        className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 min-h-[34px] rounded-md border border-[#1B4332]/40 dark:border-[#A68438]/45 bg-[#1B4332]/8 dark:bg-[#1B4332]/25 hover:bg-[#1B4332] hover:text-[#F8F6F0] text-[11px] font-medium text-[#1B4332] dark:text-[#E5D3A1] transition-colors cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5 shrink-0" />
                        <span>Modifier</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewItem(item)}
                        aria-label={`Prévisualiser ${item.title}`}
                        title="Prévisualiser"
                        className="inline-flex items-center justify-center px-2.5 py-1.5 min-h-[34px] rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] hover:border-[#A68438] text-[#5C4033] dark:text-[#D5CFC2] transition-colors cursor-pointer"
                      >
                        <Eye className="w-3.5 h-3.5 shrink-0" />
                      </button>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteItems([item])}
                          aria-label={`Supprimer ${item.title}`}
                          className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 min-h-[34px] rounded-md border border-[#8B261D]/40 hover:bg-[#8B261D] hover:text-[#FFFFFF] text-[11px] font-medium text-[#8B261D] dark:text-[#FCA5A5] transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5 shrink-0" />
                          <span>Supprimer</span>
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        disabled={busyToggleId === item.id}
                        onClick={() => void handleTogglePublish(item)}
                        className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] text-[10px] text-[#5C4033] dark:text-[#D5CFC2] hover:border-[#1B4332] cursor-pointer disabled:opacity-50"
                      >
                        {item.status === 'published' ? (
                          <>
                            <EyeOff className="w-3 h-3" /> Dépublier
                          </>
                        ) : (
                          <>
                            <Eye className="w-3 h-3" /> Publier
                          </>
                        )}
                      </button>
                      <button
                        type="button"
                        disabled={busyHomeId === item.id}
                        onClick={() => void handleToggleShowOnHome(item)}
                        className={`inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md border text-[10px] cursor-pointer disabled:opacity-50 ${
                          item.show_on_home
                            ? 'border-[#A68438] bg-[#A68438]/15 text-[#111411] dark:text-[#E5C97B] font-medium'
                            : 'border-[#DFDAD0] dark:border-[#2C3F33] text-[#5C4033] dark:text-[#D5CFC2] hover:border-[#A68438]'
                        }`}
                      >
                        <Star className={`w-3 h-3 ${item.show_on_home ? 'fill-current' : ''}`} />
                        <span>{item.show_on_home ? 'Sur accueil' : 'Mettre accueil'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#F8F6F0] dark:bg-[#101410] border-b border-[#DFDAD0] dark:border-[#2C3F33] text-[#5C4033] dark:text-[#D5CFC2]">
              <tr>
                {canDelete && <th className="p-3 w-10"></th>}
                <th className="p-3">Média &amp; aperçu</th>
                <th className="p-3">Catégorie</th>
                <th className="p-3">Accueil</th>
                <th className="p-3">Statut</th>
                <th className="p-3">Date</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE4] dark:divide-[#2C3F33]">
              {paginatedMedia.map((item) => {
                const isSelected = selectedIds.has(item.id);
                const excerpt = getRichTextPreviewExcerpt(
                  item.description_html || item.description || item.subtitle,
                  80
                );
                return (
                  <tr key={item.id} className="hover:bg-[#F8F6F0]/60 dark:hover:bg-[#1E261E]/50">
                    {canDelete && (
                      <td className="p-3">
                        <button
                          type="button"
                          onClick={() => toggleSelectId(item.id)}
                          aria-label={`Sélectionner ${item.title}`}
                          className="cursor-pointer text-[#5C4033] dark:text-[#D5CFC2]"
                        >
                          {isSelected ? (
                            <CheckSquare className="w-4 h-4 text-[#1B4332] dark:text-[#A68438]" />
                          ) : (
                            <Square className="w-4 h-4" />
                          )}
                        </button>
                      </td>
                    )}
                    <td className="p-3 font-medium text-[#111411] dark:text-[#F8F6F0]">
                      <div className="flex items-center gap-2.5 min-w-[200px]">
                        <div className="w-11 h-10 rounded overflow-hidden bg-[#111411] shrink-0 flex items-center justify-center">
                          {item.media_type === 'photo' ? (
                            <img
                              src={item.thumbnail_url ?? item.media_url}
                              alt=""
                              className="w-full h-full object-cover"
                            />
                          ) : item.media_type === 'video' ? (
                            <Film className="w-4 h-4 text-[#A68438]" />
                          ) : (
                            <FileText className="w-4 h-4 text-[#A68438]" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="truncate max-w-[230px]">{item.title}</p>
                          {excerpt && (
                            <p className="text-[10px] font-normal text-[#78655A] dark:text-[#A8A093] truncate max-w-[230px]">
                              {excerpt}
                            </p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="p-3 text-[#5C4033] dark:text-[#C9C2B2] whitespace-nowrap">
                      {MEDIA_CATEGORY_LABELS[(item.category ?? 'galerie_photo') as MediaCategory]}
                    </td>
                    <td className="p-3 whitespace-nowrap">
                      <button
                        type="button"
                        disabled={busyHomeId === item.id}
                        onClick={() => void handleToggleShowOnHome(item)}
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-medium cursor-pointer border ${
                          item.show_on_home
                            ? 'bg-[#A68438]/20 border-[#A68438] text-[#111411] dark:text-[#E5C97B]'
                            : 'bg-[#F8F6F0] dark:bg-[#101410] border-[#DFDAD0] dark:border-[#2C3F33] text-[#78655A]'
                        }`}
                      >
                        <Star className={`w-3 h-3 ${item.show_on_home ? 'fill-current' : ''}`} />
                        <span>
                          {item.show_on_home
                            ? `#${item.home_display_order ?? item.display_order ?? 0}`
                            : 'Non'}
                        </span>
                      </button>
                    </td>
                    <td className="p-3 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                          item.status === 'published'
                            ? 'bg-[#1B4332]/15 text-[#1B4332] dark:text-[#6EE7B7]'
                            : 'bg-[#EFECE4] dark:bg-[#101410] text-[#5C4033] dark:text-[#C9C2B2]'
                        }`}
                      >
                        {item.status === 'published'
                          ? 'Publié'
                          : item.status === 'pending_validation'
                            ? 'En attente'
                            : 'Brouillon'}
                      </span>
                    </td>
                    <td className="p-3 tabular-nums text-[#78655A] dark:text-[#A8A093] whitespace-nowrap">
                      {formatGabonDateTime(item.published_at ?? item.created_at)}
                    </td>
                    <td className="p-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setPreviewItem(item)}
                          className="p-1.5 rounded border border-[#DFDAD0] dark:border-[#2C3F33] hover:border-[#A68438] cursor-pointer"
                          title="Prévisualiser"
                          aria-label={`Prévisualiser ${item.title}`}
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditForm(item)}
                          aria-label={`Modifier ${item.title}`}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#1B4332]/35 hover:bg-[#1B4332] hover:text-[#F8F6F0] text-[#1B4332] dark:text-[#E5D3A1] cursor-pointer"
                          title="Modifier"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Modifier</span>
                        </button>
                        {canDelete && (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteItems([item])}
                            aria-label={`Supprimer ${item.title}`}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#8B261D]/35 hover:bg-[#8B261D] hover:text-[#FFFFFF] text-[#8B261D] dark:text-[#FCA5A5] cursor-pointer"
                            title="Supprimer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Supprimer</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between gap-3 text-xs">
          <span className="text-[#78655A] dark:text-[#A8A093] tabular-nums">
            Page {safePage} sur {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded border border-[#DFDAD0] dark:border-[#2C3F33] cursor-pointer disabled:opacity-40"
            >
              <ChevronLeft className="w-3.5 h-3.5" /> Précédent
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded border border-[#DFDAD0] dark:border-[#2C3F33] cursor-pointer disabled:opacity-40"
            >
              Suivant <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Modale de prévisualisation fidèle au rendu public */}
      {previewItem && (
        <div
          className="fixed inset-0 z-50 bg-[#111411]/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 safe-top safe-bottom safe-x"
          onClick={() => setPreviewItem(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="media-preview-dialog-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[90dvh] overflow-y-auto rounded-2xl bg-[#FFFFFF] dark:bg-[#161B16] border border-[#A68438]/55 shadow-2xl"
          >
            <div className="px-5 py-4 border-b border-[#EFECE4] dark:border-[#2C3F33] flex items-start justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-[10px] uppercase tracking-wider text-[#A68438]">
                  <span>
                    {MEDIA_CATEGORY_LABELS[(previewItem.category ?? 'galerie_photo') as MediaCategory]}
                  </span>
                  {previewItem.show_on_home && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#A68438] text-[#111411] font-semibold">
                      <Star className="w-2.5 h-2.5 fill-current" /> Accueil #{previewItem.home_display_order ?? 0}
                    </span>
                  )}
                </div>
                <h3
                  id="media-preview-dialog-title"
                  className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]"
                >
                  {previewItem.title}
                </h3>
                <p className="text-[11px] text-[#78655A] dark:text-[#A8A093] tabular-nums">
                  {formatGabonDateTime(previewItem.published_at ?? previewItem.created_at)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                aria-label="Fermer la prévisualisation"
                className="p-1.5 rounded-md hover:bg-[#EFECE4] dark:hover:bg-[#1E261E] cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="bg-[#111411] flex justify-center p-4">
              {previewItem.media_type === 'photo' ? (
                <img
                  src={previewItem.media_url}
                  alt={previewItem.alt_text ?? previewItem.title}
                  className="max-h-[50vh] w-auto object-contain rounded-lg"
                />
              ) : previewItem.media_type === 'video' ? (
                <video
                  src={previewItem.media_url}
                  poster={previewItem.thumbnail_url ?? undefined}
                  controls
                  preload="metadata"
                  className="w-full max-h-[50vh] rounded-lg"
                />
              ) : (
                <div className="py-10 text-center space-y-2 text-[#F8F6F0]">
                  <FileText className="w-10 h-10 text-[#A68438] mx-auto" />
                  <p className="text-xs">Document PDF : {previewItem.original_filename ?? previewItem.title}</p>
                </div>
              )}
            </div>

            <div className="p-6">
              <RichTextRenderer
                html={previewItem.description_html}
                fallbackText={previewItem.description ?? previewItem.subtitle}
              />
            </div>
          </div>
        </div>
      )}

      {/* Fenêtre modale de confirmation de suppression */}
      {confirmDeleteItems && (
        <div
          className="fixed inset-0 z-50 bg-[#111411]/75 backdrop-blur-xs flex items-center justify-center p-4 safe-bottom safe-x"
          onClick={() => {
            if (!busyDelete) setConfirmDeleteItems(null);
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="media-delete-dialog-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl bg-[#FFFFFF] dark:bg-[#161B16] border border-[#8B261D]/50 p-6 space-y-4 shadow-2xl text-xs"
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-[#8B261D] dark:text-[#FCA5A5] shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3
                  id="media-delete-dialog-title"
                  className="text-lg font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]"
                >
                  Confirmer la suppression définitive
                </h3>
                <p className="text-[#5C4033] dark:text-[#C9C2B2] leading-relaxed">
                  {confirmDeleteItems.length === 1
                    ? 'Voulez-vous vraiment supprimer définitivement la publication suivante ?'
                    : `Voulez-vous vraiment supprimer définitivement ces ${confirmDeleteItems.length} publications ?`}
                </p>
              </div>
            </div>

            <ul className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {confirmDeleteItems.slice(0, 5).map((item) => (
                <li
                  key={item.id}
                  className="flex items-center gap-3 p-2.5 rounded-lg border border-[#EFECE4] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#101410]"
                >
                  <div className="w-12 h-10 rounded overflow-hidden bg-[#111411] shrink-0 flex items-center justify-center">
                    {item.media_type === 'photo' ? (
                      <img
                        src={item.thumbnail_url ?? item.media_url}
                        alt={item.alt_text ?? item.title}
                        className="w-full h-full object-cover"
                      />
                    ) : item.media_type === 'video' ? (
                      <Film className="w-4 h-4 text-[#A68438]" />
                    ) : (
                      <FileText className="w-4 h-4 text-[#A68438]" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-[#111411] dark:text-[#F8F6F0] break-words">
                      {item.title}
                    </p>
                    <p className="text-[11px] text-[#78655A] dark:text-[#A8A093]">
                      {MEDIA_CATEGORY_LABELS[(item.category ?? 'galerie_photo') as MediaCategory] ??
                        'Galerie'}
                    </p>
                  </div>
                </li>
              ))}
              {confirmDeleteItems.length > 5 && (
                <li className="text-[11px] text-[#78655A] dark:text-[#A8A093] px-1">
                  … et {confirmDeleteItems.length - 5} autre(s) publication(s) sélectionnée(s).
                </li>
              )}
            </ul>

            <p className="text-[11px] text-[#5C4033] dark:text-[#C9C2B2] bg-[#EFECE4] dark:bg-[#101410] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-lg p-3 leading-relaxed">
              Les fichiers du bucket <span className="font-mono">public-media</span> seront retirés
              uniquement s’ils ne sont plus utilisés par aucune autre publication. Cette action est
              irréversible.
            </p>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={busyDelete}
                onClick={() => setConfirmDeleteItems(null)}
                className="px-4 py-2 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] text-[#111411] dark:text-[#F8F6F0] cursor-pointer disabled:opacity-50"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={busyDelete}
                onClick={() => void handleConfirmDelete()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#8B261D] hover:bg-[#721E17] text-[#FFFFFF] font-semibold cursor-pointer disabled:opacity-50"
              >
                {busyDelete && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>Supprimer définitivement</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
