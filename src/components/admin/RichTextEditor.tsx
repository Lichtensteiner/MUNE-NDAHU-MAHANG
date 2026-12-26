import React, { useEffect, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  CornerDownLeft,
  Edit3,
  Eye,
  Heading2,
  Heading3,
  Italic,
  Link2,
  List,
  ListOrdered,
  Pilcrow,
  RemoveFormatting,
  Underline,
  Unlink,
  X,
} from 'lucide-react';
import { RichTextRenderer } from '../RichTextRenderer';
import {
  normalizeSafeLinkUrl,
  richTextToPlainText,
  sanitizeRichTextHtml,
} from '../../utils/richText';

interface RichTextEditorProps {
  value: string;
  onChange: (sanitizedHtml: string, plainText: string) => void;
  disabled?: boolean;
  placeholder?: string;
  label?: string;
  maxLength?: number;
}

type AlignCommand = 'justifyLeft' | 'justifyCenter' | 'justifyRight' | 'justifyFull';

export const RichTextEditor: React.FC<RichTextEditorProps> = ({
  value,
  onChange,
  disabled = false,
  placeholder = 'Rédigez une description structurée (titres, paragraphes, listes, liens)…',
  label = 'Description enrichie',
  maxLength = 24000,
}) => {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const lastEmittedRef = useRef<string>('');
  const savedRangeRef = useRef<Range | null>(null);

  const [mode, setMode] = useState<'edit' | 'preview'>('edit');
  const [linkDialogOpen, setLinkDialogOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState('');
  const [linkText, setLinkText] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);

  const prevModeRef = useRef<'edit' | 'preview'>(mode);

  // Synchronise le DOM contentEditable au montage, au retour depuis l'aperçu ou lors d'un changement externe
  useEffect(() => {
    const el = editorRef.current;
    const returnedToEdit = prevModeRef.current !== 'edit' && mode === 'edit';
    prevModeRef.current = mode;
    if (!el || mode !== 'edit') return;
    const normalized = sanitizeRichTextHtml(value || '', maxLength);
    if (
      returnedToEdit ||
      (normalized !== lastEmittedRef.current && el.innerHTML !== normalized)
    ) {
      el.innerHTML = normalized;
      lastEmittedRef.current = normalized;
    }
  }, [maxLength, mode, value]);

  const emitChange = () => {
    const el = editorRef.current;
    if (!el) return;
    const rawHtml = el.innerHTML;
    const sanitized = sanitizeRichTextHtml(rawHtml, maxLength);
    const plain = richTextToPlainText(sanitized, 8000);
    lastEmittedRef.current = sanitized;
    onChange(sanitized, plain);
  };

  const restoreSelection = () => {
    const selection = window.getSelection();
    if (selection && savedRangeRef.current) {
      selection.removeAllRanges();
      selection.addRange(savedRangeRef.current);
    }
  };

  const saveSelection = () => {
    const selection = window.getSelection();
    if (selection && selection.rangeCount > 0) {
      const range = selection.getRangeAt(0);
      if (editorRef.current?.contains(range.commonAncestorContainer)) {
        savedRangeRef.current = range.cloneRange();
      }
    }
  };

  const focusEditor = () => {
    const el = editorRef.current;
    if (!el || disabled) return;
    el.focus();
  };

  const runExec = (command: string, commandValue?: string) => {
    if (disabled || mode !== 'edit') return;
    focusEditor();
    try {
      document.execCommand('styleWithCSS', false, 'false');
    } catch {
      // Navigateurs ne supportant pas styleWithCSS
    }
    try {
      document.execCommand(command, false, commandValue);
    } catch {
      // Ignore safely
    }
    // Normaliser les attributs align créés par execCommand en data-align pour la persistance propre
    if (command.startsWith('justify') && editorRef.current) {
      const alignMap: Record<string, string> = {
        justifyLeft: 'left',
        justifyCenter: 'center',
        justifyRight: 'right',
        justifyFull: 'justify',
      };
      const targetAlign = alignMap[command];
      const selection = window.getSelection();
      if (targetAlign && selection && selection.rangeCount > 0) {
        let node: Node | null = selection.getRangeAt(0).commonAncestorContainer;
        while (node && node !== editorRef.current) {
          if (node instanceof HTMLElement && /^(P|H2|H3|H4|LI|DIV)$/.test(node.tagName)) {
            node.setAttribute('data-align', targetAlign);
            node.removeAttribute('align');
            break;
          }
          node = node.parentNode;
        }
      }
    }
    emitChange();
  };

  const applyAlignment = (cmd: AlignCommand) => {
    runExec(cmd);
  };

  const insertSpacingParagraph = () => {
    if (disabled || mode !== 'edit') return;
    focusEditor();
    try {
      document.execCommand('insertHTML', false, '<br /><p><br /></p>');
    } catch {
      document.execCommand('insertLineBreak', false);
    }
    emitChange();
  };

  const handleOpenLinkDialog = () => {
    if (disabled || mode !== 'edit') return;
    saveSelection();
    const selText = window.getSelection()?.toString().trim() ?? '';
    setLinkText(selText);
    setLinkUrl('https://');
    setLinkError(null);
    setLinkDialogOpen(true);
  };

  const handleInsertLink = () => {
    const safeUrl = normalizeSafeLinkUrl(linkUrl);
    if (!safeUrl) {
      setLinkError('Veuillez saisir une adresse valide (https://, http://, mailto: ou /chemin).');
      return;
    }
    setLinkDialogOpen(false);
    focusEditor();
    restoreSelection();

    const selection = window.getSelection();
    const selectedText = selection?.toString() ?? '';
    if (selectedText.trim().length > 0 && !linkText.trim()) {
      runExec('createLink', safeUrl);
    } else {
      const labelToUse = (linkText.trim() || safeUrl)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
      const isExternal = safeUrl.startsWith('http://') || safeUrl.startsWith('https://');
      const targetAttr = isExternal ? ' target="_blank" rel="noopener noreferrer"' : '';
      const escapedHref = safeUrl.replace(/"/g, '&quot;');
      try {
        document.execCommand(
          'insertHTML',
          false,
          `<a href="${escapedHref}"${targetAttr}>${labelToUse}</a>`
        );
      } catch {
        runExec('createLink', safeUrl);
      }
    }
    setLinkUrl('');
    setLinkText('');
    setLinkError(null);
    emitChange();
  };

  const handleClearFormatting = () => {
    if (disabled || mode !== 'edit') return;
    focusEditor();
    runExec('removeFormat');
    runExec('formatBlock', 'p');
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.preventDefault();
    const htmlData = e.clipboardData.getData('text/html');
    const plainData = e.clipboardData.getData('text/plain');
    const cleaned = htmlData
      ? sanitizeRichTextHtml(htmlData, maxLength)
      : sanitizeRichTextHtml(plainData, maxLength);
    if (!cleaned) return;
    try {
      document.execCommand('insertHTML', false, cleaned);
    } catch {
      document.execCommand('insertText', false, plainData);
    }
    emitChange();
  };

  const plainCount = richTextToPlainText(value, 8000).length;

  const toolbarBtnClass =
    'p-1.5 rounded-md border border-transparent text-[#111411] dark:text-[#F8F6F0] hover:bg-[#1B4332]/12 hover:border-[#1B4332]/25 dark:hover:bg-[#A68438]/20 dark:hover:border-[#A68438]/35 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed';

  return (
    <div className="space-y-2 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="block font-medium text-[#5C4033] dark:text-[#D5CFC2]">{label}</label>
        <div className="inline-flex rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] overflow-hidden bg-[#F8F6F0] dark:bg-[#101410]">
          <button
            type="button"
            onClick={() => setMode('edit')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
              mode === 'edit'
                ? 'bg-[#1B4332] text-[#F8F6F0]'
                : 'text-[#5C4033] dark:text-[#C9C2B2] hover:bg-[#EFECE4] dark:hover:bg-[#1E261E]'
            }`}
          >
            <Edit3 className="w-3 h-3" />
            <span>Éditer</span>
          </button>
          <button
            type="button"
            onClick={() => setMode('preview')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
              mode === 'preview'
                ? 'bg-[#1B4332] text-[#F8F6F0]'
                : 'text-[#5C4033] dark:text-[#C9C2B2] hover:bg-[#EFECE4] dark:hover:bg-[#1E261E]'
            }`}
          >
            <Eye className="w-3 h-3" />
            <span>Prévisualisation</span>
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#101410] overflow-hidden">
        {/* Barre d'outils */}
        {mode === 'edit' && (
          <div className="flex flex-wrap items-center gap-0.5 p-2 border-b border-[#DFDAD0] dark:border-[#2C3F33] bg-[#EFECE4]/70 dark:bg-[#161B16]">
            {/* Styles de texte */}
            <button
              type="button"
              disabled={disabled}
              title="Gras"
              aria-label="Gras"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runExec('bold')}
              className={toolbarBtnClass}
            >
              <Bold className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={disabled}
              title="Italique"
              aria-label="Italique"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runExec('italic')}
              className={toolbarBtnClass}
            >
              <Italic className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={disabled}
              title="Souligné"
              aria-label="Souligné"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runExec('underline')}
              className={toolbarBtnClass}
            >
              <Underline className="w-3.5 h-3.5" />
            </button>

            <span className="w-px h-4 bg-[#DFDAD0] dark:bg-[#2C3F33] mx-1" aria-hidden="true" />

            {/* Titres & Paragraphe */}
            <button
              type="button"
              disabled={disabled}
              title="Titre principal (H2)"
              aria-label="Titre principal"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runExec('formatBlock', 'h2')}
              className={toolbarBtnClass}
            >
              <Heading2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={disabled}
              title="Sous-titre (H3)"
              aria-label="Sous-titre"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runExec('formatBlock', 'h3')}
              className={toolbarBtnClass}
            >
              <Heading3 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={disabled}
              title="Paragraphe normal"
              aria-label="Paragraphe"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runExec('formatBlock', 'p')}
              className={toolbarBtnClass}
            >
              <Pilcrow className="w-3.5 h-3.5" />
            </button>

            <span className="w-px h-4 bg-[#DFDAD0] dark:bg-[#2C3F33] mx-1" aria-hidden="true" />

            {/* Listes */}
            <button
              type="button"
              disabled={disabled}
              title="Liste à puces"
              aria-label="Liste à puces"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runExec('insertUnorderedList')}
              className={toolbarBtnClass}
            >
              <List className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={disabled}
              title="Liste numérotée"
              aria-label="Liste numérotée"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runExec('insertOrderedList')}
              className={toolbarBtnClass}
            >
              <ListOrdered className="w-3.5 h-3.5" />
            </button>

            <span className="w-px h-4 bg-[#DFDAD0] dark:bg-[#2C3F33] mx-1" aria-hidden="true" />

            {/* Alignements */}
            <button
              type="button"
              disabled={disabled}
              title="Aligner à gauche"
              aria-label="Aligner à gauche"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyAlignment('justifyLeft')}
              className={toolbarBtnClass}
            >
              <AlignLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={disabled}
              title="Centrer"
              aria-label="Centrer"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyAlignment('justifyCenter')}
              className={toolbarBtnClass}
            >
              <AlignCenter className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={disabled}
              title="Aligner à droite"
              aria-label="Aligner à droite"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyAlignment('justifyRight')}
              className={toolbarBtnClass}
            >
              <AlignRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={disabled}
              title="Justifier"
              aria-label="Justifier"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => applyAlignment('justifyFull')}
              className={toolbarBtnClass}
            >
              <AlignJustify className="w-3.5 h-3.5" />
            </button>

            <span className="w-px h-4 bg-[#DFDAD0] dark:bg-[#2C3F33] mx-1" aria-hidden="true" />

            {/* Liens & espacement */}
            <button
              type="button"
              disabled={disabled}
              title="Insérer un lien hypertexte"
              aria-label="Insérer un lien"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleOpenLinkDialog}
              className={toolbarBtnClass}
            >
              <Link2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={disabled}
              title="Retirer le lien"
              aria-label="Retirer le lien"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => runExec('unlink')}
              className={toolbarBtnClass}
            >
              <Unlink className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              disabled={disabled}
              title="Insérer un retour à la ligne / espace"
              aria-label="Insérer un retour à la ligne"
              onMouseDown={(e) => e.preventDefault()}
              onClick={insertSpacingParagraph}
              className={toolbarBtnClass}
            >
              <CornerDownLeft className="w-3.5 h-3.5" />
            </button>

            <span className="w-px h-4 bg-[#DFDAD0] dark:bg-[#2C3F33] mx-1" aria-hidden="true" />

            {/* Nettoyer la mise en forme */}
            <button
              type="button"
              disabled={disabled}
              title="Supprimer la mise en forme"
              aria-label="Supprimer la mise en forme"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleClearFormatting}
              className={toolbarBtnClass}
            >
              <RemoveFormatting className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Panneau inline d'insertion de lien (sans window.prompt) */}
        {mode === 'edit' && linkDialogOpen && (
          <div className="p-3 border-b border-[#A68438]/40 bg-[#FFFFFF] dark:bg-[#161B16] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold text-[#111411] dark:text-[#F8F6F0] flex items-center gap-1.5">
                <Link2 className="w-3.5 h-3.5 text-[#A68438]" />
                <span>Insérer un lien hypertexte sécurisé</span>
              </p>
              <button
                type="button"
                onClick={() => setLinkDialogOpen(false)}
                className="p-1 rounded hover:bg-[#EFECE4] dark:hover:bg-[#1E261E] cursor-pointer"
                aria-label="Fermer l’éditeur de lien"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="url"
                value={linkUrl}
                onChange={(e) => {
                  setLinkUrl(e.target.value);
                  setLinkError(null);
                }}
                placeholder="https://exemple.org ou /temple"
                className="px-2.5 py-1.5 rounded border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#101410] text-[#111411] dark:text-[#F8F6F0]"
              />
              <input
                type="text"
                value={linkText}
                onChange={(e) => setLinkText(e.target.value)}
                placeholder="Texte affiché (optionnel)"
                className="px-2.5 py-1.5 rounded border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#101410] text-[#111411] dark:text-[#F8F6F0]"
              />
            </div>
            {linkError && (
              <p className="text-[11px] text-[#8B261D] dark:text-[#FCA5A5]">{linkError}</p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setLinkDialogOpen(false)}
                className="px-3 py-1 rounded border border-[#DFDAD0] dark:border-[#2C3F33] text-[#5C4033] dark:text-[#D5CFC2] cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={handleInsertLink}
                className="px-3 py-1 rounded bg-[#1B4332] text-[#F8F6F0] font-medium cursor-pointer"
              >
                Appliquer le lien
              </button>
            </div>
          </div>
        )}

        {/* Zone d'édition ou prévisualisation fidèle au rendu public */}
        {mode === 'edit' ? (
          <div className="relative">
            {plainCount === 0 && (
              <p
                aria-hidden="true"
                className="pointer-events-none select-none absolute left-4 top-3.5 right-4 text-sm text-[#78655A]/70 dark:text-[#A8A093]/70"
              >
                {placeholder}
              </p>
            )}
            <div
              ref={editorRef}
              contentEditable={!disabled}
              suppressContentEditableWarning
              role="textbox"
              aria-multiline="true"
              aria-label={label}
              onInput={emitChange}
              onBlur={() => {
                saveSelection();
                emitChange();
              }}
              onKeyUp={saveSelection}
              onMouseUp={saveSelection}
              onPaste={handlePaste}
              className="min-h-[190px] max-h-[380px] overflow-y-auto px-4 py-3.5 text-sm leading-relaxed text-[#111411] dark:text-[#F8F6F0] focus:outline-none [&_h2]:font-serif [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:mt-4 [&_h2]:mb-1.5 [&_h3]:font-serif [&_h3]:text-base [&_h3]:font-semibold [&_h3]:text-[#1B4332] dark:[&_h3]:text-[#A68438] [&_h3]:mt-3 [&_h3]:mb-1 [&_p]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:my-2 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:my-2 [&_li]:my-0.5 [&_a]:underline [&_a]:text-[#1B4332] dark:[&_a]:text-[#A68438] [&_[data-align=center]]:text-center [&_[data-align=right]]:text-right [&_[data-align=justify]]:text-justify"
            />
          </div>
        ) : (
          <div className="min-h-[190px] max-h-[380px] overflow-y-auto px-5 py-4 bg-[#FFFFFF] dark:bg-[#161B16]">
            {plainCount === 0 ? (
              <p className="text-xs italic text-[#78655A] dark:text-[#A8A093]">
                Aucun texte à prévisualiser pour le moment.
              </p>
            ) : (
              <RichTextRenderer html={value} />
            )}
          </div>
        )}

        <div className="px-3.5 py-2 border-t border-[#DFDAD0] dark:border-[#2C3F33] bg-[#EFECE4]/50 dark:bg-[#161B16] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#78655A] dark:text-[#A8A093]">
          <span>
            {mode === 'preview'
              ? 'Aperçu exact du rendu public (sans balises HTML brutes).'
              : 'Mise en forme conservée automatiquement et sécurisée avant publication.'}
          </span>
          <span className="tabular-nums">{plainCount} caractère(s)</span>
        </div>
      </div>
    </div>
  );
};
