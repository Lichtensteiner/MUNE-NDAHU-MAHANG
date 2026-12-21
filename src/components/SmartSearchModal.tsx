import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Calendar,
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {
  fetchPublishedContents,
  fetchPublishedEvents,
  fetchPublishedMedia,
} from '../services/cmsPublicService';
import {
  fetchAIKnowledgeItems,
  fetchSmartSearchSummary,
} from '../services/aiAssistantService';
import {
  searchAuthorizedCorpus,
  type AuthorizedSearchCorpus,
  type SmartSearchIntent,
  type SmartSearchResult,
  type SmartSearchSourceType,
} from '../services/smartSearchEngine';

interface SmartSearchModalProps {
  open: boolean;
  onClose: () => void;
}

const EXAMPLE_QUERIES = [
  'Je cherche les photographies de la dernière cérémonie',
  'Où trouver les informations sur la harpe sacrée ?',
  'Quels sont les prochains événements du temple ?',
  'Comment contacter MUNE NDAHU MAHANG à Ntoum ?',
];

function getSourceIcon(sourceType: SmartSearchSourceType): React.ReactNode {
  switch (sourceType) {
    case 'media_photo':
      return <ImageIcon className="w-4 h-4 text-[#A68438]" />;
    case 'media_video':
      return <Film className="w-4 h-4 text-[#A68438]" />;
    case 'event':
      return <Calendar className="w-4 h-4 text-[#A68438]" />;
    default:
      return <FileText className="w-4 h-4 text-[#A68438]" />;
  }
}

function formatSearchDate(iso: string | null | undefined): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export const SmartSearchModal: React.FC<SmartSearchModalProps> = ({ open, onClose }) => {
  const [query, setQuery] = useState('');
  const [corpus, setCorpus] = useState<AuthorizedSearchCorpus | null>(null);
  const [loadingCorpus, setLoadingCorpus] = useState(false);
  const [searching, setSearching] = useState(false);
  const [summary, setSummary] = useState<string | null>(null);
  const [intent, setIntent] = useState<SmartSearchIntent | null>(null);
  const [results, setResults] = useState<SmartSearchResult[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 60);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  useEffect(() => {
    if (!open || corpus) return;
    let cancelled = false;
    setLoadingCorpus(true);
    void (async () => {
      try {
        const [photos, videos, contents, events, kbRes] = await Promise.all([
          fetchPublishedMedia('photo'),
          fetchPublishedMedia('video'),
          fetchPublishedContents(),
          fetchPublishedEvents(),
          fetchAIKnowledgeItems(true),
        ]);
        if (!cancelled) {
          setCorpus({
            photos,
            videos,
            contents,
            events,
            knowledge: kbRes.items,
          });
        }
      } finally {
        if (!cancelled) setLoadingCorpus(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, corpus]);

  const executeSearch = async (rawQuery: string) => {
    const trimmed = rawQuery.trim();
    if (!trimmed) return;
    setQuery(trimmed);
    setHasSearched(true);
    setSearching(true);
    setSummary(null);

    try {
      const activeCorpus = corpus ?? {};
      const { intent: parsedIntent, results: matched } = searchAuthorizedCorpus(
        trimmed,
        activeCorpus,
        10
      );
      setIntent(parsedIntent);
      setResults(matched);

      const aiRes = await fetchSmartSearchSummary(trimmed, matched);
      setSummary(aiRes.summary);
    } finally {
      setSearching(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center p-3 sm:p-6 pt-10 sm:pt-16"
          role="dialog"
          aria-modal="true"
          aria-labelledby="smart-search-modal-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-[#111411]/75 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, y: 14, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.98 }}
            transition={{ duration: 0.2 }}
            className="relative w-full max-w-3xl max-h-[85dvh] flex flex-col rounded-2xl border border-[#A68438]/40 bg-[#F8F6F0] dark:bg-[#161B16] text-[#111411] dark:text-[#F8F6F0] shadow-2xl overflow-hidden"
          >
            {/* En-tête */}
            <div className="px-5 py-4 bg-[#111411] text-[#F8F6F0] border-b border-[#253B2F] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-8 h-8 rounded-lg bg-[#1B4332] border border-[#A68438]/50 flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4 text-[#A68438]" />
                </div>
                <div className="min-w-0">
                  <h2
                    id="smart-search-modal-title"
                    className="font-serif text-sm sm:text-base font-semibold truncate"
                  >
                    Que recherchez-vous sur MUNE NDAHU MAHANG ?
                  </h2>
                  <p className="text-[11px] text-[#F8F6F0]/65 truncate">
                    Recherche intelligente sur les contenus publics autorisés uniquement
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Fermer la recherche"
                className="w-8 h-8 rounded-lg flex items-center justify-center hover:bg-[#1E261E] text-[#F8F6F0]/80 cursor-pointer shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Champ de recherche */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void executeSearch(query);
              }}
              className="p-4 border-b border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#111411]"
            >
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-[#A68438] absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    ref={inputRef}
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Posez votre question en français naturel…"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#161B16] text-xs sm:text-sm text-[#111411] dark:text-[#F8F6F0] focus:outline-none focus:border-[#A68438]"
                  />
                </div>
                <button
                  type="submit"
                  disabled={searching || !query.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#1B4332] text-[#F8F6F0] text-xs font-semibold hover:bg-[#143326] disabled:opacity-50 cursor-pointer shrink-0"
                >
                  {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                  <span className="hidden sm:inline">Rechercher</span>
                </button>
              </div>

              {/* Exemples de requêtes */}
              <div className="mt-3 flex flex-wrap gap-1.5">
                {EXAMPLE_QUERIES.map((example) => (
                  <button
                    key={example}
                    type="button"
                    onClick={() => void executeSearch(example)}
                    className="px-2.5 py-1 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#161B16] text-[11px] text-[#5C4033] dark:text-[#D5CFC2] hover:border-[#A68438] hover:text-[#1B4332] dark:hover:text-[#E5C97B] transition-colors cursor-pointer"
                  >
                    {example}
                  </button>
                ))}
              </div>
            </form>

            {/* Zone de résultats */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {loadingCorpus && (
                <div className="flex items-center gap-2 text-xs text-[#5C4033] dark:text-[#A8A093]">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[#A68438]" />
                  <span>Chargement du catalogue public autorisé…</span>
                </div>
              )}

              {intent && hasSearched && (
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#5C4033] dark:text-[#D5CFC2]">
                  <span className="px-2 py-0.5 rounded-md bg-[#1B4332]/10 text-[#1B4332] dark:text-[#6EE7B7] font-medium">
                    Source : {intent.targetSourceLabel}
                  </span>
                  {intent.recencyRequested && (
                    <span className="px-2 py-0.5 rounded-md bg-[#A68438]/15 text-[#8B6A24] dark:text-[#E5C97B] font-medium">
                      Priorité : récent
                    </span>
                  )}
                  <span className="text-[#5C4033]/80 dark:text-[#A8A093]">
                    {results.length} résultat{results.length > 1 ? 's' : ''}
                  </span>
                </div>
              )}

              {summary && (
                <div className="rounded-xl border border-[#A68438]/35 bg-[#FFFFFF] dark:bg-[#111411] p-4 space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#A68438]">
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Synthèse intelligente</span>
                  </div>
                  <p className="text-xs sm:text-sm leading-relaxed text-[#111411] dark:text-[#F2EFE7]">
                    {summary}
                  </p>
                </div>
              )}

              {hasSearched && !searching && results.length === 0 && (
                <div className="rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#111411] p-6 text-center space-y-2">
                  <p className="font-serif text-sm font-semibold text-[#111411] dark:text-[#F8F6F0]">
                    Aucun contenu public correspondant n’a été trouvé.
                  </p>
                  <p className="text-xs text-[#5C4033] dark:text-[#A8A093]">
                    Essayez avec d’autres termes ou parcourez directement{' '}
                    <Link to="/temple" onClick={onClose} className="text-[#1B4332] dark:text-[#E5C97B] underline">
                      Le Temple
                    </Link>
                    ,{' '}
                    <Link to="/galerie" onClick={onClose} className="text-[#1B4332] dark:text-[#E5C97B] underline">
                      la Galerie
                    </Link>{' '}
                    ou{' '}
                    <Link to="/evenements" onClick={onClose} className="text-[#1B4332] dark:text-[#E5C97B] underline">
                      les Événements
                    </Link>
                    .
                  </p>
                </div>
              )}

              {results.length > 0 && (
                <div className="grid grid-cols-1 gap-3">
                  {results.map((item) => {
                    const formattedDate = formatSearchDate(item.date);
                    return (
                      <article
                        key={item.id}
                        className="flex flex-col sm:flex-row gap-3.5 p-3.5 rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#111411] hover:border-[#A68438]/60 transition-colors"
                      >
                        {item.thumbnailUrl ? (
                          <img
                            src={item.thumbnailUrl}
                            alt={item.title}
                            loading="lazy"
                            className="w-full sm:w-24 h-36 sm:h-20 object-cover rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] shrink-0"
                          />
                        ) : (
                          <div className="hidden sm:flex w-16 h-16 rounded-lg bg-[#1B4332]/10 dark:bg-[#1B4332]/30 items-center justify-center shrink-0 self-center">
                            {getSourceIcon(item.sourceType)}
                          </div>
                        )}

                        <div className="flex-1 min-w-0 flex flex-col justify-between gap-2">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-[#A68438]">
                              <span>{item.category}</span>
                              {formattedDate && (
                                <span className="text-[#5C4033] dark:text-[#A8A093] font-normal">
                                  · {formattedDate}
                                </span>
                              )}
                            </div>
                            <h3 className="font-serif text-sm font-semibold text-[#111411] dark:text-[#F8F6F0] line-clamp-1">
                              {item.title}
                            </h3>
                            <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2] line-clamp-2 leading-relaxed">
                              {item.description}
                            </p>
                          </div>

                          <div className="flex justify-end">
                            <Link
                              to={item.route}
                              onClick={onClose}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1B4332] text-[#F8F6F0] text-[11px] font-semibold hover:bg-[#143326] transition-colors"
                            >
                              <span>Voir le contenu</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </Link>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
