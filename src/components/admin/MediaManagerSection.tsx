import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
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
  Image as ImageIcon,
  List,
  Plus,
  RefreshCw,
  Search,
  Square,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import {
  MEDIA_CATEGORY_LABELS,
  MEDIA_CATEGORY_OPTIONS,
  deleteMediaItemsWithStorage,
  fetchPublicMediaStorageUsage,
  saveUploadedMediaRecord,
  toggleMediaPublishStatus,
  uploadMediaFileToStorage,
  type StorageUsageSnapshot,
  type UploadProgressInfo,
} from '../../services/mediaStorageService';
import type {
  EditorialValidationStatus,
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
  const [category, setCategory] = useState<MediaCategory>('galerie_photo');
  const [mediaType, setMediaType] = useState<MediaType>('photo');
  const [publishedAt, setPublishedAt] = useState('');
  const [status, setStatus] = useState<EditorialValidationStatus>('draft');
  const [altText, setAltText] = useState('');
  const [displayOrder, setDisplayOrder] = useState('0');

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
  const [dateFilter, setDateFilter] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'title' | 'size'>('newest');
  const [page, setPage] = useState(1);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmDeleteItems, setConfirmDeleteItems] = useState<MediaItem[] | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);
  const [busyToggleId, setBusyToggleId] = useState<string | null>(null);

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
    setCategory(saved.category);
    setMediaType(saved.mediaType);
    setPublishedAt(saved.publishedAt);
    setStatus(saved.status);
    setAltText(saved.altText);
    setDisplayOrder(saved.displayOrder);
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
      category,
      mediaType,
      publishedAt,
      status,
      altText,
      displayOrder,
      lastSelectedFileName: selectedFile?.name ?? null,
      lastSelectedFileSize: selectedFile?.size ?? null,
    });
  }, [
    adminId,
    altText,
    category,
    description,
    displayOrder,
    editingItem,
    formOpen,
    mediaType,
    publishedAt,
    selectedFile,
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
    setCategory('galerie_photo');
    setMediaType('photo');
    setPublishedAt('');
    setStatus('draft');
    setAltText('');
    setDisplayOrder('0');
    setUploadProgress(null);
    setUploadStage('');
    setFileError(null);
    setRestoredFileHint(null);
    setUploading(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (coverInputRef.current) coverInputRef.current.value = '';
  }, [adminId]);

  useEffect(() => {
    if (!formOpen && !editingItem && !confirmDeleteItems) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (confirmDeleteItems && !busyDelete) {
        setConfirmDeleteItems(null);
      } else if ((formOpen || editingItem) && !uploading) {
        setFormOpen(false);
        resetForm();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [busyDelete, confirmDeleteItems, editingItem, formOpen, resetForm, uploading]);

  const openCreateForm = () => {
    resetForm();
    setPublishedAt(new Date().toISOString().slice(0, 16));
    setFormOpen(true);
  };

  const openEditForm = (item: MediaItem) => {
    resetForm();
    setEditingItem(item);
    setTitle(item.title);
    setDescription(item.description ?? item.subtitle ?? '');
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

      setUploadStage('Enregistrement des métadonnées dans PostgreSQL…');
      const result = await saveUploadedMediaRecord({
        adminId,
        existingItem: editingItem,
        title,
        description,
        category,
        mediaType,
        status,
        publishedAt: publishedAt || null,
        altText,
        displayOrder: Number(displayOrder) || 0,
        uploadedFile: uploadedFilePayload,
        uploadedCover: uploadedCoverPayload,
      });

      await onRefresh();
      await loadStorageUsage();
      setFormOpen(false);
      resetForm();

      onFeedback({
        type: 'ok',
        text: result.usedExtendedSchema
          ? editingItem
            ? 'Publication mise à jour. La galerie publique est actualisée automatiquement.'
            : 'Média téléversé dans Supabase Storage et enregistré. La galerie publique est actualisée automatiquement.'
          : 'Fichier téléversé et enregistré (colonnes étendues en attente de la migration SQL 202612200001).',
      });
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
          text: `${res.deletedIds.length} publication(s) supprimée(s) de la base et du stockage. La galerie publique est actualisée automatiquement.`,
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
        const hay = `${item.title} ${item.description ?? ''} ${item.subtitle ?? ''} ${item.original_filename ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (categoryFilter !== 'all' && (item.category ?? 'galerie_photo') !== categoryFilter) {
        return false;
      }
      if (statusFilter !== 'all' && item.status !== statusFilter) {
        return false;
      }
      if (dateFilter) {
        const d = (item.published_at ?? item.created_at).slice(0, 10);
        if (d !== dateFilter) return false;
      }
      return true;
    });

    return [...rows].sort((a, b) => {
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
  }, [categoryFilter, dateFilter, media, searchQuery, sortBy, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredMedia.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedMedia = filteredMedia.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, categoryFilter, statusFilter, dateFilter, sortBy]);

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
    dateFilter.length > 0;

  const resetFilters = () => {
    setSearchQuery('');
    setCategoryFilter('all');
    setStatusFilter('all');
    setDateFilter('');
    setSortBy('newest');
  };

  return (
    <div className="space-y-6">
      {/* En-tête de section + espace Storage réel */}
      <div className="bg-[#FFFFFF] dark:bg-[#161B16] border border-[#DFDAD0] dark:border-[#2C3F33] rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="text-xl font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
            Médiathèque &amp; Téléversement direct
          </h2>
          <p className="text-xs text-[#5C4033] dark:text-[#C9C2B2]">
            Bucket public sécurisé : <span className="font-mono">public-media</span> · Chemin :{' '}
            <span className="font-mono">media/année/mois/catégorie/fichier</span> · JPG, PNG, WEBP,
            GIF (10 Mo), PDF (20 Mo), MP4/WEBM (50 Mo).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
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
            onClick={openCreateForm}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[42px] rounded-lg bg-[#1B4332] hover:bg-[#143326] text-[#F8F6F0] text-xs font-semibold transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4 text-[#A68438]" />
            <span>Ajouter un média</span>
          </button>
        </div>
      </div>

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
            className="w-full max-w-3xl max-h-[92dvh] overflow-y-auto bg-[#FFFFFF] dark:bg-[#161B16] border border-[#A68438]/55 rounded-2xl p-5 sm:p-6 space-y-5 text-xs shadow-2xl my-auto"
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
            className={`rounded-xl border-2 border-dashed p-6 text-center transition-colors ${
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

            <div className="flex flex-col items-center gap-3">
              <UploadCloud className="w-8 h-8 text-[#A68438]" />
              <div className="space-y-1">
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

            {/* Aperçu avant publication */}
            {(previewUrl || editingItem?.media_url) && (
              <div className="mt-5 pt-4 border-t border-[#DFDAD0] dark:border-[#2C3F33] flex flex-col sm:flex-row items-center gap-4 text-left">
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
                placeholder="Ex. : Accueil communautaire à Ntoum"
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

          <div>
            <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1">
              Description
            </label>
            <textarea
              rows={3}
              maxLength={4000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Contexte institutionnel, lieu, mention d’autorisation…"
              className="w-full px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
            />
          </div>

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

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <div className="flex items-center gap-2">
              <label className="text-[11px] text-[#78655A] dark:text-[#A8A093]">
                Ordre d’affichage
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
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
          <div className="relative lg:col-span-2">
            <Search className="w-3.5 h-3.5 text-[#78655A] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Rechercher par titre ou nom de fichier…"
              className="w-full pl-9 pr-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | MediaCategory)}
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
            className="px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
          >
            <option value="all">Tous les statuts</option>
            <option value="draft">Brouillon</option>
            <option value="pending_validation">En attente</option>
            <option value="published">Publié</option>
          </select>

          <input
            type="date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            aria-label="Filtrer par date"
            className="px-3 py-2 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#EFECE4] dark:border-[#2C3F33]">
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
              onChange={(e) => setSortBy(e.target.value as 'newest' | 'oldest' | 'title' | 'size')}
              aria-label="Trier les médias"
              className="px-2.5 py-1.5 border border-[#DFDAD0] dark:border-[#2C3F33] rounded-md bg-[#F8F6F0] dark:bg-[#101410] dark:text-[#F8F6F0]"
            >
              <option value="newest">Plus récents</option>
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
            return (
              <article
                key={item.id}
                className={`bg-[#FFFFFF] dark:bg-[#161B16] border rounded-xl overflow-hidden flex flex-col transition-colors ${
                  isSelected
                    ? 'border-[#1B4332] ring-1 ring-[#1B4332]'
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
                </div>

                <div className="p-3.5 flex-1 flex flex-col justify-between gap-3 text-xs">
                  <div className="space-y-1 min-w-0">
                    <p className="font-semibold text-[#111411] dark:text-[#F8F6F0] truncate">
                      {item.title}
                    </p>
                    <p className="text-[11px] text-[#A68438] truncate">{catLabel}</p>
                    <p className="text-[11px] text-[#78655A] dark:text-[#A8A093] tabular-nums">
                      {formatFileSize(item.file_size_bytes)} ·{' '}
                      {formatGabonDateTime(item.published_at ?? item.created_at)}
                    </p>
                  </div>

                  <div className="space-y-2 pt-2 border-t border-[#EFECE4] dark:border-[#2C3F33]">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditForm(item)}
                        aria-label={`Modifier ${item.title}`}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 min-h-[34px] rounded-md border border-[#1B4332]/40 dark:border-[#A68438]/45 bg-[#1B4332]/8 dark:bg-[#1B4332]/25 hover:bg-[#1B4332] hover:text-[#F8F6F0] text-[11px] font-medium text-[#1B4332] dark:text-[#E5D3A1] transition-colors cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5 shrink-0" />
                        <span>Modifier</span>
                      </button>
                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteItems([item])}
                          aria-label={`Supprimer ${item.title}`}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 min-h-[34px] rounded-md border border-[#8B261D]/40 hover:bg-[#8B261D] hover:text-[#FFFFFF] text-[11px] font-medium text-[#8B261D] dark:text-[#FCA5A5] transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5 shrink-0" />
                          <span>Supprimer</span>
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={busyToggleId === item.id}
                      onClick={() => void handleTogglePublish(item)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-2 py-1.5 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] text-[11px] text-[#5C4033] dark:text-[#D5CFC2] hover:border-[#1B4332] cursor-pointer disabled:opacity-50"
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
                <th className="p-3">Média</th>
                <th className="p-3">Catégorie</th>
                <th className="p-3">Type</th>
                <th className="p-3">Taille</th>
                <th className="p-3">Statut</th>
                <th className="p-3">Date</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE4] dark:divide-[#2C3F33]">
              {paginatedMedia.map((item) => {
                const isSelected = selectedIds.has(item.id);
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
                      <div className="flex items-center gap-2.5 min-w-[180px]">
                        <div className="w-10 h-10 rounded overflow-hidden bg-[#111411] shrink-0 flex items-center justify-center">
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
                          <p className="truncate max-w-[220px]">{item.title}</p>
                          {item.original_filename && (
                            <p className="text-[10px] font-mono text-[#78655A] truncate max-w-[220px]">
                              {item.original_filename}
                            </p>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="p-3 text-[#5C4033] dark:text-[#C9C2B2] whitespace-nowrap">
                      {MEDIA_CATEGORY_LABELS[(item.category ?? 'galerie_photo') as MediaCategory]}
                    </td>
                    <td className="p-3 capitalize text-[#5C4033] dark:text-[#C9C2B2]">
                      {item.media_type}
                    </td>
                    <td className="p-3 tabular-nums text-[#5C4033] dark:text-[#C9C2B2] whitespace-nowrap">
                      {formatFileSize(item.file_size_bytes)}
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
                          disabled={busyToggleId === item.id}
                          onClick={() => void handleTogglePublish(item)}
                          className="p-1.5 rounded hover:bg-[#EFECE4] dark:hover:bg-[#1E261E] cursor-pointer"
                          title={item.status === 'published' ? 'Dépublier' : 'Publier'}
                        >
                          {item.status === 'published' ? (
                            <EyeOff className="w-3.5 h-3.5" />
                          ) : (
                            <Eye className="w-3.5 h-3.5" />
                          )}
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
