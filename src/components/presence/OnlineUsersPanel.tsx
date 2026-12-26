import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  Laptop,
  Loader2,
  MessageCircle,
  Radio,
  Search,
  WifiOff,
  X,
} from 'lucide-react';
import { MemberAvatar } from '../MemberAvatar';
import { useAuth } from '../../contexts/AuthContext';
import {
  formatPresenceCountLabel,
  usePresence,
  type OnlineUserSummary,
  type PublicPresenceScope,
} from '../../contexts/PresenceContext';
import {
  getOrCreateDirectConversation,
  translateDirectConversationError,
  validateDirectMessageTarget,
} from '../../services/messagingService';

interface OnlineUsersPanelProps {
  /** Titre du bloc (défaut : « Utilisateurs en ligne »). */
  title?: string;
  /**
   * Si false (ex. Espace Patient), affiche uniquement le contrôle de confidentialité
   * (« Mode discret ») sans exposer la liste des autres utilisateurs connectés.
   */
  showDirectory?: boolean;
  /** Nombre maximal d'utilisateurs affichés avant défilement. */
  maxVisible?: number;
  /**
   * Ouvre la conversation privée existante ou nouvellement créée dans la messagerie
   * de l'espace hôte (sans rechargement complet).
   */
  onOpenConversation?: (
    conversationId: string,
    targetUser: OnlineUserSummary
  ) => void;
  className?: string;
}

const SCOPE_LABELS: Record<PublicPresenceScope, string> = {
  direction: 'Direction',
  editorial: 'Rédaction',
  community: 'Communauté',
};

export const OnlineUsersPanel: React.FC<OnlineUsersPanelProps> = ({
  title = 'Utilisateurs en ligne',
  showDirectory = true,
  maxVisible = 24,
  onOpenConversation,
  className = '',
}) => {
  const { user } = useAuth();
  const {
    onlineUsers,
    totalOnline,
    connectionState,
    isHidden,
    setHidden,
    isUserOnline,
  } = usePresence();
  const [query, setQuery] = useState('');
  const [openingUserId, setOpeningUserId] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{
    tone: 'error' | 'info';
    text: string;
  } | null>(null);
  const inFlightUserRef = useRef<string | null>(null);

  const filteredUsers = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? onlineUsers.filter((u) => u.displayName.toLowerCase().includes(q))
      : onlineUsers;
    return list.slice(0, maxVisible);
  }, [maxVisible, onlineUsers, query]);

  const statusMeta =
    connectionState === 'online'
      ? { label: 'Temps réel actif', tone: 'text-[#1B4332] dark:text-[#7FD1A8]' }
      : connectionState === 'offline'
        ? { label: 'Hors connexion', tone: 'text-[#8B261D] dark:text-[#F4A79E]' }
        : connectionState === 'error'
          ? { label: 'Reconnexion…', tone: 'text-[#A68438]' }
          : { label: 'Connexion…', tone: 'text-[#78655A] dark:text-[#A8A093]' };

  const handleStartDirectMessage = async (entry: OnlineUserSummary) => {
    if (!onOpenConversation) return;
    if (inFlightUserRef.current) return;

    const validation = validateDirectMessageTarget(user?.id, entry.userId);
    if (!validation.ok) {
      setActionFeedback({ tone: 'error', text: validation.reason });
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setActionFeedback({
        tone: 'error',
        text: 'Connexion Internet requise pour ouvrir une conversation privée.',
      });
      return;
    }

    const wasOnlineAtClick = isUserOnline(entry.userId);
    inFlightUserRef.current = entry.userId;
    setOpeningUserId(entry.userId);
    setActionFeedback(null);

    try {
      const conversationId = await getOrCreateDirectConversation(entry.userId);
      if (!wasOnlineAtClick || !isUserOnline(entry.userId)) {
        setActionFeedback({
          tone: 'info',
          text: `${entry.displayName} vient de se déconnecter. La conversation privée reste accessible.`,
        });
      }
      onOpenConversation(conversationId, entry);
    } catch (err) {
      setActionFeedback({
        tone: 'error',
        text: translateDirectConversationError(err),
      });
    } finally {
      inFlightUserRef.current = null;
      setOpeningUserId(null);
    }
  };

  return (
    <section
      aria-label={title}
      className={`rounded-2xl bg-[var(--ws-surface,#FFFFFF)] border border-[var(--ws-border,#DFDAD0)] p-5 space-y-4 ${className}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2">
            {connectionState === 'offline' ? (
              <WifiOff className="w-4 h-4 text-[#8B261D] dark:text-[#F4A79E] shrink-0" />
            ) : (
              <Radio className="w-4 h-4 text-[#1B4332] dark:text-[#A68438] shrink-0" />
            )}
            <h2 className="font-serif text-lg font-semibold text-[var(--ws-text,#111411)] truncate">
              {title}
            </h2>
          </div>
          <p className="text-xs text-[var(--ws-text-muted,#5C4033)] flex flex-wrap items-center gap-x-2 gap-y-0.5">
            {showDirectory && (
              <span className="tabular-nums font-medium">
                {formatPresenceCountLabel(totalOnline)}
              </span>
            )}
            {showDirectory && <span aria-hidden="true">·</span>}
            <span className={statusMeta.tone}>{statusMeta.label}</span>
          </p>
        </div>

        <button
          type="button"
          onClick={() => setHidden(!isHidden)}
          aria-pressed={isHidden}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
            isHidden
              ? 'border-[#A68438] bg-[#A68438]/12 text-[#5C4033] dark:text-[#E7CA7C]'
              : 'border-[var(--ws-border,#DFDAD0)] text-[var(--ws-text,#111411)] hover:bg-[var(--ws-surface-muted,#F8F6F0)]'
          }`}
        >
          {isHidden ? (
            <>
              <EyeOff className="w-3.5 h-3.5 text-[#A68438]" />
              <span>Mode discret actif</span>
            </>
          ) : (
            <>
              <Eye className="w-3.5 h-3.5 text-[#1B4332] dark:text-[#7FD1A8]" />
              <span>Statut visible</span>
            </>
          )}
        </button>
      </div>

      {!showDirectory ? (
        <p className="text-xs text-[var(--ws-text-muted,#5C4033)] leading-relaxed">
          {isHidden
            ? 'Votre présence en ligne est masquée. Vos correspondants vous voient hors ligne, mais vos échanges privés et rendez-vous restent pleinement disponibles.'
            : 'Votre présence est uniquement signalée aux participants de vos conversations autorisées. Activez le mode discret à tout moment pour apparaître hors ligne.'}
        </p>
      ) : (
        <>
          {actionFeedback && (
            <div
              role="alert"
              className={`rounded-lg border px-3 py-2 text-xs flex items-start justify-between gap-2 ${
                actionFeedback.tone === 'error'
                  ? 'border-[#9B2C2C]/40 bg-[#FFF5F5] dark:bg-[#2A1414] text-[#8B261D] dark:text-[#F4A79E]'
                  : 'border-[#A68438]/40 bg-[#F8F6F0] dark:bg-[#1E261E] text-[#5C4033] dark:text-[#E7CA7C]'
              }`}
            >
              <div className="flex items-start gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <p className="leading-snug">{actionFeedback.text}</p>
              </div>
              <button
                type="button"
                onClick={() => setActionFeedback(null)}
                aria-label="Fermer le message"
                className="p-0.5 rounded hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {onlineUsers.length >= 6 && (
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[#78655A] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Rechercher un utilisateur en ligne…"
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-[var(--ws-border,#DFDAD0)] bg-[var(--ws-surface-muted,#F8F6F0)] text-[var(--ws-text,#111411)] focus:outline-none focus:border-[#1B4332]"
              />
            </div>
          )}

          {filteredUsers.length === 0 ? (
            <div className="py-6 text-center space-y-1">
              <p className="text-xs font-medium text-[var(--ws-text-muted,#5C4033)]">
                {query.trim()
                  ? 'Aucun utilisateur en ligne ne correspond à cette recherche.'
                  : connectionState === 'offline'
                    ? 'Présence indisponible hors connexion.'
                    : 'Aucun utilisateur visible actuellement en ligne.'}
              </p>
              {isHidden && !query.trim() && (
                <p className="text-[11px] text-[var(--ws-text-subtle,#78655A)]">
                  Votre propre statut est actuellement masqué (Mode discret).
                </p>
              )}
            </div>
          ) : (
            <ul className="divide-y divide-[var(--ws-border,#EFECE4)] max-h-[340px] overflow-y-auto">
              {filteredUsers.map((entry) => {
                const isSelf = entry.userId === user?.id;
                const canMessage = Boolean(onOpenConversation && !isSelf);
                const isOpening = openingUserId === entry.userId;
                const isAnyOpening = openingUserId !== null;
                const rowInner = (
                  <>
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="relative shrink-0">
                        <MemberAvatar
                          src={entry.avatarUrl}
                          name={entry.displayName}
                          size="sm"
                        />
                        <span
                          aria-label="En ligne"
                          className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-600 ring-2 ring-[var(--ws-surface,#FFFFFF)]"
                        />
                      </div>
                      <div className="min-w-0 text-left">
                        <p className="text-xs font-semibold text-[var(--ws-text,#111411)] truncate">
                          {entry.displayName}
                          {isSelf && (
                            <span className="ml-1.5 font-normal text-[11px] text-[var(--ws-text-subtle,#78655A)]">
                              (vous)
                            </span>
                          )}
                        </p>
                        <p className="text-[11px] text-[var(--ws-text-subtle,#78655A)] truncate flex items-center gap-1.5">
                          <span className="text-[#1B4332] dark:text-[#7FD1A8] font-medium">
                            En ligne
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{SCOPE_LABELS[entry.scope]}</span>
                          {entry.deviceCount > 1 && (
                            <span
                              title={`${entry.deviceCount} sessions actives`}
                              className="inline-flex items-center gap-0.5 tabular-nums ml-1"
                            >
                              <Laptop className="w-3 h-3" />
                              <span>{entry.deviceCount}</span>
                            </span>
                          )}
                        </p>
                      </div>
                    </div>

                    {canMessage && (
                      <span
                        className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[#1B4332]/25 dark:border-[#A68438]/40 bg-[#1B4332]/6 dark:bg-[#1B4332]/25 text-[#1B4332] dark:text-[#E7CA7C] text-[11px] font-medium group-hover:bg-[#1B4332] group-hover:text-[#F8F6F0] group-hover:border-[#1B4332] transition-colors whitespace-nowrap"
                        aria-hidden="true"
                      >
                        {isOpening ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <MessageCircle className="w-3.5 h-3.5" />
                        )}
                        <span className="hidden sm:inline">
                          {isOpening ? 'Ouverture…' : 'Envoyer un message'}
                        </span>
                      </span>
                    )}
                  </>
                );

                return (
                  <li key={entry.userId} className="py-1.5 first:pt-0 last:pb-0">
                    {canMessage ? (
                      <button
                        type="button"
                        disabled={isAnyOpening}
                        onClick={() => void handleStartDirectMessage(entry)}
                        aria-label={`Envoyer un message à ${entry.displayName}`}
                        title={`Ouvrir une conversation privée avec ${entry.displayName}`}
                        className="group w-full flex items-center justify-between gap-3 rounded-xl px-2 py-2 -mx-2 hover:bg-[var(--ws-surface-muted,#F8F6F0)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4332] transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-wait"
                      >
                        {rowInner}
                      </button>
                    ) : (
                      <div className="flex items-center justify-between gap-3 px-2 py-2 -mx-2">
                        {rowInner}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          <p className="pt-2 border-t border-[var(--ws-border,#EFECE4)] text-[11px] text-[var(--ws-text-subtle,#78655A)] leading-relaxed">
            La présence en ligne n’expose ni adresse e-mail, ni statut patient, ni conversation privée,
            et ne confère aucun accès supplémentaire. Cliquez sur un profil pour ouvrir votre discussion privée.
          </p>
        </>
      )}
    </section>
  );
};
