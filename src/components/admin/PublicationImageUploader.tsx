import React, { useEffect, useId, useRef, useState } from 'react';
import { Image as ImageIcon, Loader2, RefreshCw, Trash2, Upload, X } from 'lucide-react';
import {
  removeStorageFiles,
  uploadPublicationImageToStorage,
} from '../../services/mediaStorageService';
import { sanitizeMediaOrLocalUrl } from '../../services/cmsPublicService';
import {
  PUBLICATION_IMAGE_MAX_BYTES,
  formatFileSize,
  validatePublicationImageFile,
} from '../../utils/fileValidation';

export interface PublicationImageValue {
  imageUrl: string;
  storagePath: string | null;
}

interface PublicationImageUploaderProps {
  value: PublicationImageValue;
  onChange: (next: PublicationImageValue) => void;
  /** Chemin Storage déjà enregistré en base pour cette publication (ne pas supprimer avant enregistrement SQL). */
  savedStoragePath?: string | null;
  onUploadingChange?: (isUploading: boolean) => void;
  disabled?: boolean;
  variant?: 'admin' | 'workspace';
  label?: string;
}

export const PublicationImageUploader: React.FC<PublicationImageUploaderProps> = ({
  value,
  onChange,
  savedStoragePath = null,
  onUploadingChange,
  disabled = false,
  variant = 'admin',
  label = 'Image de la publication (optionnel)',
}) => {
  const inputId = useId();
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const localPreviewUrlRef = useRef<string | null>(null);

  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [localPreview, setLocalPreview] = useState<string | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);
  const [uploadedFileSize, setUploadedFileSize] = useState<number | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [imageLoadError, setImageLoadError] = useState(false);

  const revokeLocalPreview = () => {
    if (localPreviewUrlRef.current) {
      URL.revokeObjectURL(localPreviewUrlRef.current);
      localPreviewUrlRef.current = null;
    }
    setLocalPreview(null);
  };

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (localPreviewUrlRef.current) {
        URL.revokeObjectURL(localPreviewUrlRef.current);
        localPreviewUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    setImageLoadError(false);
  }, [value.imageUrl, localPreview]);

  useEffect(() => {
    onUploadingChange?.(uploading);
  }, [onUploadingChange, uploading]);

  const cleanupTempUploadIfNeeded = (pathToCheck: string | null) => {
    if (!pathToCheck) return;
    // Ne jamais supprimer un fichier déjà lié à la publication enregistrée tant que le formulaire n'est pas validé
    if (savedStoragePath && pathToCheck === savedStoragePath) return;
    void removeStorageFiles([pathToCheck]).catch(() => {
      // Nettoyage best-effort (le rôle éditeur n'a pas le droit DELETE sur public-media)
    });
  };

  const handleFileSelected = async (file: File | null | undefined) => {
    if (!file || disabled || uploading) return;
    setError(null);

    const validation = await validatePublicationImageFile(file);
    if (!validation.ok) {
      setError(validation.reason);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const previousTempPath = value.storagePath;
    revokeLocalPreview();
    const objectUrl = URL.createObjectURL(file);
    localPreviewUrlRef.current = objectUrl;
    setLocalPreview(objectUrl);
    setUploadedFileName(file.name);
    setUploadedFileSize(file.size);
    setProgress(0);
    setUploading(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const result = await uploadPublicationImageToStorage({
        file,
        onProgress: (info) => setProgress(info.percent),
        abortSignal: controller.signal,
      });

      if (previousTempPath && previousTempPath !== result.storagePath) {
        cleanupTempUploadIfNeeded(previousTempPath);
      }

      onChange({
        imageUrl: result.publicUrl,
        storagePath: result.storagePath,
      });
      setUploadedFileName(result.originalFilename);
      setUploadedFileSize(result.sizeBytes);
      setProgress(100);
      revokeLocalPreview();
    } catch (err) {
      revokeLocalPreview();
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError('Téléversement annulé.');
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Impossible de téléverser cette image. Veuillez réessayer.'
        );
      }
      setUploadedFileName(null);
      setUploadedFileSize(null);
      setProgress(0);
    } finally {
      setUploading(false);
      abortRef.current = null;
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleCancelUpload = () => {
    abortRef.current?.abort();
  };

  const handleRemoveImage = () => {
    if (disabled || uploading) return;
    setError(null);
    cleanupTempUploadIfNeeded(value.storagePath);
    revokeLocalPreview();
    setUploadedFileName(null);
    setUploadedFileSize(null);
    setProgress(0);
    onChange({ imageUrl: '', storagePath: null });
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const openFilePicker = () => {
    if (disabled || uploading) return;
    fileInputRef.current?.click();
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!disabled && !uploading) setDragActive(true);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (disabled || uploading) return;
    const droppedFile = e.dataTransfer.files?.[0];
    void handleFileSelected(droppedFile);
  };

  const safeStoredUrl = sanitizeMediaOrLocalUrl(value.imageUrl);
  const previewSrc = localPreview || safeStoredUrl;
  const maxMb = Math.round(PUBLICATION_IMAGE_MAX_BYTES / (1024 * 1024));

  const isWorkspace = variant === 'workspace';
  const labelClass = isWorkspace
    ? 'block font-medium text-[var(--ws-text)] mb-1.5'
    : 'block font-medium text-[#5C4033] dark:text-[#D5CFC2] mb-1.5';
  const dropzoneBase = isWorkspace
    ? 'border-[var(--ws-border)] bg-[var(--ws-bg)] text-[var(--ws-text-muted)]'
    : 'border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#101410] text-[#5C4033] dark:text-[#D5CFC2]';
  const dropzoneActive = isWorkspace
    ? 'border-[#087E8B] bg-[#087E8B]/5'
    : 'border-[#1B4332] dark:border-[#A68438] bg-[#1B4332]/5';
  const primaryBtn = isWorkspace
    ? 'bg-[#087E8B] text-[#FFFFFF] hover:bg-[#06636E]'
    : 'bg-[#1B4332] text-[#F8F6F0] hover:bg-[#143326]';
  const secondaryBtn = isWorkspace
    ? 'border-[var(--ws-border)] text-[var(--ws-text)] hover:bg-[var(--ws-surface-muted)]'
    : 'border-[#DFDAD0] dark:border-[#2C3F33] text-[#111411] dark:text-[#F8F6F0] hover:bg-[#EFECE4] dark:hover:bg-[#1E251F]';
  const progressTrack = isWorkspace
    ? 'bg-[var(--ws-surface-muted)]'
    : 'bg-[#EFECE4] dark:bg-[#1E251F]';
  const progressFill = isWorkspace ? 'bg-[#087E8B]' : 'bg-[#1B4332] dark:bg-[#A68438]';

  return (
    <div className="text-xs space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={inputId} className={labelClass.replace('mb-1.5', '')}>
          {label}
        </label>
        <span
          className={
            isWorkspace
              ? 'text-[11px] text-[var(--ws-text-subtle)]'
              : 'text-[11px] text-[#78655A] dark:text-[#A8A095]'
          }
        >
          JPG, PNG, WEBP · max {maxMb} Mo
        </span>
      </div>

      <input
        ref={fileInputRef}
        id={inputId}
        type="file"
        accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
        disabled={disabled || uploading}
        onChange={(e) => void handleFileSelected(e.target.files?.[0])}
        className="sr-only"
      />

      {!previewSrc ? (
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`rounded-lg border border-dashed p-4 sm:p-5 text-center transition-colors ${
            dragActive ? dropzoneActive : dropzoneBase
          }`}
        >
          <div className="flex flex-col items-center gap-2.5">
            <div
              className={`w-10 h-10 rounded-full flex items-center justify-center ${
                isWorkspace
                  ? 'bg-[var(--ws-surface-muted)] text-[#087E8B]'
                  : 'bg-[#EFECE4] dark:bg-[#1E251F] text-[#1B4332] dark:text-[#A68438]'
              }`}
            >
              <Upload className="w-4 h-4" />
            </div>
            <div className="space-y-1">
              <p
                className={
                  isWorkspace
                    ? 'font-medium text-[var(--ws-text)]'
                    : 'font-medium text-[#111411] dark:text-[#F8F6F0]'
                }
              >
                Sélectionnez une image depuis votre appareil
              </p>
              <p className="text-[11px] opacity-80">
                Ordinateur, tablette ou téléphone — glissez-déposez ou parcourez vos fichiers.
              </p>
            </div>
            <button
              type="button"
              disabled={disabled || uploading}
              onClick={openFilePicker}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md font-medium transition-colors cursor-pointer disabled:opacity-50 ${primaryBtn}`}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              Choisir une image
            </button>
          </div>
        </div>
      ) : (
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`rounded-lg border overflow-hidden transition-colors ${
            dragActive ? dropzoneActive : dropzoneBase
          }`}
        >
          <div className="relative aspect-[16/9] bg-[#111411] overflow-hidden flex items-center justify-center">
            {imageLoadError ? (
              <div className="flex flex-col items-center gap-1.5 text-[#F8F6F0]/75 p-4 text-center">
                <ImageIcon className="w-6 h-6 text-[#A68438]" />
                <span className="text-[11px]">Aperçu indisponible pour cette image</span>
              </div>
            ) : (
              <img
                src={previewSrc}
                alt="Aperçu de l’image sélectionnée"
                referrerPolicy="no-referrer"
                onError={() => setImageLoadError(true)}
                className={`w-full h-full object-cover transition-opacity ${
                  uploading ? 'opacity-60' : 'opacity-100'
                }`}
              />
            )}

            {uploading && (
              <div className="absolute inset-0 bg-[#111411]/55 flex flex-col items-center justify-center gap-2 p-4 text-[#F8F6F0]">
                <Loader2 className="w-5 h-5 animate-spin text-[#A68438]" />
                <span className="text-xs font-medium tabular-nums">
                  Téléversement… {progress}%
                </span>
                <button
                  type="button"
                  onClick={handleCancelUpload}
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] rounded border border-[#F8F6F0]/40 hover:bg-[#F8F6F0]/10 cursor-pointer"
                >
                  <X className="w-3 h-3" />
                  Annuler
                </button>
              </div>
            )}
          </div>

          {uploading && (
            <div className={`h-1.5 w-full ${progressTrack}`}>
              <div
                className={`h-full transition-all duration-150 ${progressFill}`}
                style={{ width: `${progress}%` }}
              />
            </div>
          )}

          <div className="p-3 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p
                className={`text-[11px] font-medium truncate ${
                  isWorkspace ? 'text-[var(--ws-text)]' : 'text-[#111411] dark:text-[#F8F6F0]'
                }`}
              >
                {uploadedFileName || (value.storagePath ? 'Image téléversée' : 'Image enregistrée')}
              </p>
              <p className="text-[11px] opacity-75 tabular-nums">
                {uploading
                  ? `Envoi en cours (${progress}%)`
                  : uploadedFileSize
                  ? `Prête · ${formatFileSize(uploadedFileSize)}`
                  : 'Prête pour la publication'}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={disabled || uploading}
                onClick={openFilePicker}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-50 ${secondaryBtn}`}
              >
                <RefreshCw className="w-3 h-3" />
                Remplacer
              </button>
              <button
                type="button"
                disabled={disabled || uploading}
                onClick={handleRemoveImage}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-[#8B261D]/35 text-[#8B261D] dark:text-[#FCA5A5] text-[11px] font-medium hover:bg-[#8B261D]/5 transition-colors cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3 h-3" />
                Retirer
              </button>
            </div>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="text-[11px] text-[#8B261D] dark:text-[#FCA5A5] leading-snug">
          {error}
        </p>
      )}
    </div>
  );
};
