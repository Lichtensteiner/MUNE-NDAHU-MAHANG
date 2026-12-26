import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  Ban,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  Download,
  FileText,
  Flag,
  Image as ImageIcon,
  Lock,
  MessageCircle,
  MoreVertical,
  Paperclip,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOutgoing,
  Plus,
  Reply,
  Search,
  Send,
  Smile,
  Star,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { MemberAvatar } from '../MemberAvatar';
import { useAuth } from '../../contexts/AuthContext';
import { useDirectCall } from '../../contexts/DirectCallContext';
import { usePresence } from '../../contexts/PresenceContext';
import { supabase } from '../../services/supabaseClient';
import {
  describeCallLogEntry,
  listConversationCallHistory,
} from '../../services/directCallService';
import {
  ALLOWED_MESSAGE_EXTENSIONS,
  blockChatUser,
  canDeleteMessage,
  clearMessageDraft,
  computeMessageDeliveryStatus,
  deleteConversationSecure,
  deleteMessageSecure,
  fetchConversationMessages,
  fetchConversations,
  filterConversationsList,
  formatMessageTimestamp,
  getOrCreateDirectConversation,
  listMessagableContacts,
  loadMessageDraft,
  markConversationRead,
  mergeMessageIdempotent,
  saveMessageDraft,
  sendChatMessage,
  softDeleteOwnMessage,
  submitMessageReport,
  translateDirectConversationError,
  unblockChatUser,
  updateConversationPreference,
  type ConversationFilter,
} from '../../services/messagingService';
import type {
  ChatMessageItem,
  ConversationSummary,
  DirectCallRow,
  MessageAttachmentItem,
  MessageReadReceipt,
  MessagingContact,
  ReportReason,
} from '../../types/messaging';
import { formatFileSize } from '../../utils/fileValidation';
import { formatMessageNumber } from '../../utils/formatters';

interface MessagingWorkspaceProps {
  /** Hauteur adaptée selon l'espace hôte (membre, patient ou administration). */
  heightClassName?: string;
  /** Permet de remonter le compteur global de messages non lus à la barre de navigation. */
  onUnreadCountChange?: (count: number) => void;
  /** Titre discret optionnel. */
  heading?: string;
  /** Active les contrôles de suppression définitive (réservés aux conversations participantes). */
  allowPermanentDelete?: boolean;
  /** Ouvre directement une conversation privée existante ou créée depuis un autre écran. */
  initialConversationId?: string | null;
  /** Callback invoqué après traitement de initialConversationId (succès ou erreur). */
  onInitialConversationHandled?: () => void;
}

const EMOJI_PALETTE = [
  '🙏', '🌿', '✨', '❤️', '👍', '😊', '🤝', '🔥',
  '👏', '😄', '🎉', '🙌', '💬', '📄', '✅', '⏳',
  '🕊️', '🌟', '🌍', '📍', '📅', '🔔', '🙏🏾', '💐',
];

const REPORT_REASONS: Array<{ value: ReportReason; label: string }> = [
  { value: 'spam', label: 'Spam ou publicité non sollicitée' },
  { value: 'harassment', label: 'Harcèlement ou intimidation' },
  { value: 'inappropriate', label: 'Contenu inapproprié ou offensant' },
  { value: 'fraud', label: 'Tentative de fraude ou usurpation' },
  { value: 'other', label: 'Autre motif' },
];

const ROLE_DISPLAY: Record<string, string> = {
  spiritual_responsible: 'Responsable spirituel',
  administrator: 'Administration',
  editor: 'Éditeur',
  patient: 'Client / Patient',
  member: 'Membre',
};

interface PendingFile {
  id: string;
  file: File;
  previewUrl: string | null;
  isImage: boolean;
}

export const MessagingWorkspace: React.FC<MessagingWorkspaceProps> = ({
  heightClassName = 'h-[calc(100dvh-14rem)] min-h-[540px] max-h-[820px]',
  onUnreadCountChange,
  heading = 'Messages',
  allowPermanentDelete = false,
  initialConversationId = null,
  onInitialConversationHandled,
}) => {
  const { user, profile } = useAuth();
  const { startCall, isCallBusy, lastEndedCallEvent } = useDirectCall();
  const { isUserOnline } = usePresence();
  const currentUserId = user?.id ?? '';

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [migrationPending, setMigrationPending] = useState(false);
  const [loadingConversations, setLoadingConversations] = useState(true);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [callHistory, setCallHistory] = useState<DirectCallRow[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);

  const [filter, setFilter] = useState<ConversationFilter>('all');
  const [convSearch, setConvSearch] = useState('');
  const [inChatSearchOpen, setInChatSearchOpen] = useState(false);
  const [inChatSearch, setInChatSearch] = useState('');

  const [draftText, setDraftText] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessageItem | null>(null);
  const [pendingFiles, setPendingFiles] = useState<PendingFile[]>([]);
  const [sending, setSending] = useState(false);
  const [toast, setToast] = useState<{ type: 'ok' | 'err' | 'info'; text: string } | null>(null);

  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [showHeaderMenu, setShowHeaderMenu] = useState(false);

  const [newChatOpen, setNewChatOpen] = useState(false);
  const [contactQuery, setContactQuery] = useState('');
  const [contacts, setContacts] = useState<MessagingContact[]>([]);
  const [loadingContacts, setLoadingContacts] = useState(false);

  const [reportModal, setReportModal] = useState<{
    open: boolean;
    messageId: string | null;
    reportedUserId: string | null;
  }>({ open: false, messageId: null, reportedUserId: null });
  const [reportReason, setReportReason] = useState<ReportReason>('inappropriate');
  const [reportDetails, setReportDetails] = useState('');
  const [submittingReport, setSubmittingReport] = useState(false);

  const [deleteConfirm, setDeleteConfirm] = useState<
    | { type: 'message'; msg: ChatMessageItem }
    | { type: 'conversation'; conv: ConversationSummary }
    | null
  >(null);
  const [deletingTarget, setDeletingTarget] = useState(false);

  const [previewImage, setPreviewImage] = useState<MessageAttachmentItem | null>(null);

  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const selectedConvRef = useRef<string | null>(null);
  selectedConvRef.current = selectedConvId;

  const showToast = useCallback((type: 'ok' | 'err' | 'info', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 4500);
  }, []);

  const refreshConversations = useCallback(async () => {
    if (!currentUserId) return [];
    const res = await fetchConversations(currentUserId);
    setConversations(res.conversations);
    setMigrationPending(res.migrationPending);
    setLoadingConversations(false);
    const totalUnread = res.conversations.reduce(
      (sum, c) => sum + (c.is_archived ? 0 : c.unread_count),
      0
    );
    onUnreadCountChange?.(totalUnread);
    return res.conversations;
  }, [currentUserId, onUnreadCountChange]);

  useEffect(() => {
    void refreshConversations();
  }, [refreshConversations]);

  // Ouverture directe demandée depuis le panneau « Utilisateurs en ligne »
  // (vérifie strictement que la conversation appartient au compte connecté)
  const handledInitialConvRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialConversationId) {
      handledInitialConvRef.current = null;
      return;
    }
    if (!currentUserId || handledInitialConvRef.current === initialConversationId) return;
    handledInitialConvRef.current = initialConversationId;

    let cancelled = false;
    void refreshConversations()
      .then((list) => {
        if (cancelled) return;
        const match = list.find((c) => c.id === initialConversationId);
        if (!match) {
          showToast('err', 'Conversation introuvable ou accès refusé.');
          return;
        }
        setSelectedConvId(match.id);
      })
      .catch((err) => {
        if (!cancelled) {
          showToast('err', translateDirectConversationError(err));
        }
      })
      .finally(() => {
        if (!cancelled) {
          onInitialConversationHandled?.();
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    currentUserId,
    initialConversationId,
    onInitialConversationHandled,
    refreshConversations,
    showToast,
  ]);

  const activeConv = useMemo(
    () => conversations.find((c) => c.id === selectedConvId) ?? null,
    [conversations, selectedConvId]
  );

  // Charger les messages et restaurer le brouillon lors du changement de conversation
  useEffect(() => {
    if (!selectedConvId || !currentUserId) {
      setMessages([]);
      return;
    }
    setDraftText(loadMessageDraft(currentUserId, selectedConvId));
    setReplyTo(null);
    setInChatSearch('');
    setInChatSearchOpen(false);
    setShowHeaderMenu(false);
    setLoadingMessages(true);
    let cancelled = false;
    Promise.all([
      fetchConversationMessages(selectedConvId),
      listConversationCallHistory(selectedConvId, 30),
    ])
      .then(([rows, callsRes]) => {
        if (cancelled) return;
        setMessages(rows);
        setCallHistory(callsRes.calls);
        void markConversationRead(selectedConvId).then(() => {
          void refreshConversations();
        });
      })
      .catch((err) => {
        if (!cancelled) {
          showToast('err', err instanceof Error ? err.message : 'Erreur de chargement des messages.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingMessages(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedConvId, currentUserId, refreshConversations, showToast]);

  // Rafraîchir l'historique des appels de la conversation dès qu'un appel se termine
  useEffect(() => {
    if (!selectedConvId || !lastEndedCallEvent) return;
    if (lastEndedCallEvent.conversationId !== selectedConvId) return;
    void listConversationCallHistory(selectedConvId, 30).then((res) => {
      if (selectedConvRef.current === selectedConvId) {
        setCallHistory(res.calls);
      }
    });
  }, [lastEndedCallEvent, selectedConvId]);

  // Sauvegarder automatiquement le brouillon (résistant au changement d'app mobile / PWA)
  useEffect(() => {
    if (!currentUserId || !selectedConvId) return;
    saveMessageDraft(currentUserId, selectedConvId, draftText);
  }, [currentUserId, selectedConvId, draftText]);

  // Scroller en bas à chaque nouveau message
  useEffect(() => {
    if (!inChatSearch.trim()) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [messages.length, inChatSearch]);

  // Nettoyer les URL d'aperçu mémoire à la fermeture
  useEffect(() => {
    return () => {
      pendingFiles.forEach((pf) => {
        if (pf.previewUrl) URL.revokeObjectURL(pf.previewUrl);
      });
    };
  }, [pendingFiles]);

  // Abonnement Supabase Realtime (nouveaux messages, accusés de lecture, notifications)
  useEffect(() => {
    const client = supabase;
    if (!client || !currentUserId || migrationPending) return;

    const channel = client
      .channel(`citrag-messaging-${currentUserId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'messages' },
        (payload) => {
          const record = (payload.new || payload.old) as
            | (Partial<ChatMessageItem> & { id?: string; conversation_id?: string })
            | undefined;
          if (!record?.id || !record.conversation_id) return;

          if (record.conversation_id === selectedConvRef.current) {
            if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
              // Recharge légère ciblée si un message contient potentiellement une pièce jointe
              const row = payload.new as Omit<ChatMessageItem, 'attachments' | 'receipts'>;
              setMessages((prev) =>
                mergeMessageIdempotent(prev, {
                  ...row,
                  attachments: [],
                  receipts: [],
                })
              );
              if (row.message_type !== 'text') {
                void fetchConversationMessages(row.conversation_id).then((full) => {
                  if (selectedConvRef.current === row.conversation_id) setMessages(full);
                });
              }
              if (payload.eventType === 'INSERT' && row.sender_id !== currentUserId) {
                void markConversationRead(row.conversation_id);
              }
            }
          } else if (payload.eventType === 'INSERT' && record.sender_id !== currentUserId) {
            showToast('info', 'Nouveau message reçu.');
          }
          void refreshConversations();
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'message_read_receipts' },
        (payload) => {
          const rec = payload.new as MessageReadReceipt | undefined;
          if (!rec?.message_id || rec.conversation_id !== selectedConvRef.current) return;
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id !== rec.message_id) return m;
              const others = m.receipts.filter((r) => r.user_id !== rec.user_id);
              return { ...m, receipts: [...others, rec] };
            })
          );
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'conversation_notifications',
          filter: `recipient_user_id=eq.${currentUserId}`,
        },
        () => {
          void refreshConversations();
        }
      )
      .subscribe();

    return () => {
      void client.removeChannel(channel);
    };
  }, [currentUserId, migrationPending, refreshConversations, showToast]);

  // Recherche de contacts pour démarrer une nouvelle discussion
  useEffect(() => {
    if (!newChatOpen) return;
    let active = true;
    setLoadingContacts(true);
    listMessagableContacts(contactQuery)
      .then((rows) => {
        if (active) setContacts(rows);
      })
      .finally(() => {
        if (active) setLoadingContacts(false);
      });
    return () => {
      active = false;
    };
  }, [newChatOpen, contactQuery]);

  const filteredConversations = useMemo(
    () => filterConversationsList(conversations, filter, convSearch),
    [conversations, filter, convSearch]
  );

  const visibleMessages = useMemo(() => {
    const q = inChatSearch.trim().toLowerCase();
    if (!q) return messages;
    return messages.filter(
      (m) =>
        m.body.toLowerCase().includes(q) ||
        m.attachments.some((a) => a.original_filename.toLowerCase().includes(q))
    );
  }, [messages, inChatSearch]);

  const timelineItems = useMemo(() => {
    const q = inChatSearch.trim().toLowerCase();
    const items: Array<
      | { kind: 'message'; createdAt: string; msg: ChatMessageItem }
      | { kind: 'call'; createdAt: string; call: DirectCallRow }
    > = visibleMessages.map((msg) => ({
      kind: 'message',
      createdAt: msg.created_at,
      msg,
    }));

    if (!q) {
      for (const call of callHistory) {
        if (call.status === 'ringing' || call.status === 'accepted' || call.status === 'connecting' || call.status === 'connected') {
          continue;
        }
        items.push({ kind: 'call', createdAt: call.created_at, call });
      }
    }

    items.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    return items;
  }, [visibleMessages, callHistory, inChatSearch]);

  const handleStartConversation = async (contact: MessagingContact) => {
    try {
      const convId = await getOrCreateDirectConversation(contact.id);
      setNewChatOpen(false);
      setContactQuery('');
      await refreshConversations();
      setSelectedConvId(convId);
    } catch (err) {
      showToast('err', translateDirectConversationError(err));
    }
  };

  const handlePickFiles = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    if (files.length === 0) return;
    const additions: PendingFile[] = files.slice(0, 5).map((file) => {
      const isImage = file.type.startsWith('image/');
      return {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        previewUrl: isImage ? URL.createObjectURL(file) : null,
        isImage,
      };
    });
    setPendingFiles((prev) => [...prev, ...additions].slice(0, 5));
    setShowAttachMenu(false);
    event.target.value = '';
  };

  const removePendingFile = (id: string) => {
    setPendingFiles((prev) => {
      const target = prev.find((f) => f.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((f) => f.id !== id);
    });
  };

  const handleSend = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!selectedConvId || !currentUserId || sending) return;
    if (!draftText.trim() && pendingFiles.length === 0) return;
    if (activeConv?.is_blocked_by_me) {
      showToast('err', 'Vous avez bloqué ce contact. Débloquez-le pour écrire.');
      return;
    }

    setSending(true);
    setShowEmojiPicker(false);
    setShowAttachMenu(false);
    const bodyToSend = draftText;
    const filesToSend = pendingFiles.map((p) => p.file);
    const replyId = replyTo?.id ?? null;

    try {
      const sentMsg = await sendChatMessage({
        conversationId: selectedConvId,
        senderId: currentUserId,
        body: bodyToSend,
        replyToMessageId: replyId,
        files: filesToSend,
      });
      setMessages((prev) => mergeMessageIdempotent(prev, sentMsg));
      setDraftText('');
      clearMessageDraft(currentUserId, selectedConvId);
      setReplyTo(null);
      pendingFiles.forEach((pf) => {
        if (pf.previewUrl) URL.revokeObjectURL(pf.previewUrl);
      });
      setPendingFiles([]);
      void refreshConversations();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Échec de l’envoi du message.');
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMessage = async (msgId: string) => {
    try {
      await softDeleteOwnMessage(msgId);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId ? { ...m, body: '', deleted_at: new Date().toISOString() } : m
        )
      );
      void refreshConversations();
      showToast('ok', 'Message supprimé.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Suppression impossible.');
    }
  };

  const handleConfirmPermanentDelete = async () => {
    if (!deleteConfirm) return;
    setDeletingTarget(true);
    try {
      if (deleteConfirm.type === 'message') {
        const res = await deleteMessageSecure(deleteConfirm.msg.id);
        setMessages((prev) => prev.filter((m) => m.id !== deleteConfirm.msg.id));
        await refreshConversations();
        showToast(
          res.warning ? 'info' : 'ok',
          res.warning ||
            `${formatMessageNumber(deleteConfirm.msg.message_number)} supprimé définitivement${res.deletedAttachmentsCount > 0 ? ` (${res.deletedAttachmentsCount} pièce(s) jointe(s) purgée(s))` : ''}.`
        );
      } else {
        const res = await deleteConversationSecure(deleteConfirm.conv.id);
        setSelectedConvId(null);
        setMessages([]);
        await refreshConversations();
        showToast(
          res.warning ? 'info' : 'ok',
          res.warning ||
            `Conversation supprimée définitivement${res.deletedAttachmentsCount > 0 ? ` (${res.deletedAttachmentsCount} pièce(s) jointe(s) purgée(s))` : ''}.`
        );
      }
      setDeleteConfirm(null);
    } catch (err) {
      showToast(
        'err',
        err instanceof Error ? err.message : 'Suppression définitive impossible.'
      );
    } finally {
      setDeletingTarget(false);
    }
  };

  const handleToggleFavorite = async () => {
    if (!activeConv) return;
    try {
      await updateConversationPreference(activeConv.id, currentUserId, {
        is_favorite: !activeConv.is_favorite,
      });
      await refreshConversations();
      showToast('ok', !activeConv.is_favorite ? 'Ajoutée aux favoris.' : 'Retirée des favoris.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Action impossible.');
    }
    setShowHeaderMenu(false);
  };

  const handleToggleArchive = async () => {
    if (!activeConv) return;
    try {
      const nextArchived = !activeConv.is_archived;
      await updateConversationPreference(activeConv.id, currentUserId, {
        is_archived: nextArchived,
      });
      await refreshConversations();
      if (nextArchived) setSelectedConvId(null);
      showToast('ok', nextArchived ? 'Conversation archivée.' : 'Conversation restaurée.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Action impossible.');
    }
    setShowHeaderMenu(false);
  };

  const handleToggleMute = async () => {
    if (!activeConv) return;
    try {
      await updateConversationPreference(activeConv.id, currentUserId, {
        is_muted: !activeConv.is_muted,
      });
      await refreshConversations();
      showToast('ok', !activeConv.is_muted ? 'Notifications coupées.' : 'Notifications réactivées.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Action impossible.');
    }
    setShowHeaderMenu(false);
  };

  const handleToggleBlock = async () => {
    if (!activeConv?.peer) return;
    try {
      if (activeConv.is_blocked_by_me) {
        await unblockChatUser(currentUserId, activeConv.peer.id);
        showToast('ok', 'Utilisateur débloqué.');
      } else {
        await blockChatUser(currentUserId, activeConv.peer.id);
        showToast('ok', 'Utilisateur bloqué. Il ne peut plus vous écrire.');
      }
      await refreshConversations();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Action impossible.');
    }
    setShowHeaderMenu(false);
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUserId) return;
    setSubmittingReport(true);
    try {
      await submitMessageReport({
        reporterId: currentUserId,
        reportedUserId: reportModal.reportedUserId,
        conversationId: selectedConvId,
        messageId: reportModal.messageId,
        reason: reportReason,
        details: reportDetails,
      });
      setReportModal({ open: false, messageId: null, reportedUserId: null });
      setReportDetails('');
      showToast('ok', 'Signalement transmis à la modération administrative.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Signalement impossible.');
    } finally {
      setSubmittingReport(false);
    }
  };

  const unreadTotal = useMemo(
    () => conversations.reduce((sum, c) => sum + (c.is_archived ? 0 : c.unread_count), 0),
    [conversations]
  );

  const archivedCount = useMemo(
    () => conversations.filter((c) => c.is_archived).length,
    [conversations]
  );

  if (!user) return null;

  return (
    <div className="space-y-3">
      {/* Notification toast in-app */}
      {toast && (
        <div
          role="status"
          className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-lg border text-xs ${
            toast.type === 'err'
              ? 'bg-[#FFFFFF] dark:bg-[#161B16] border-[#8B261D]/45 text-[#8B261D] dark:text-[#F4A79E]'
              : toast.type === 'ok'
                ? 'bg-[#FFFFFF] dark:bg-[#161B16] border-[#1B4332]/45 text-[#1B4332] dark:text-[#A3D9B1]'
                : 'bg-[#111411] border-[#A68438]/60 text-[#F8F6F0]'
          }`}
        >
          <span className="flex items-center gap-2">
            {toast.type === 'err' ? (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            ) : (
              <Bell className="w-4 h-4 shrink-0 text-[#A68438]" />
            )}
            {toast.text}
          </span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="p-1 opacity-70 hover:opacity-100 cursor-pointer"
            aria-label="Fermer la notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {migrationPending && (
        <div className="rounded-xl border border-[#A68438]/50 bg-[#EFECE4] dark:bg-[#161B16] p-4 flex items-start gap-3 text-xs text-[#5C4033] dark:text-[#C9C2B2]">
          <AlertTriangle className="w-4 h-4 text-[#A68438] shrink-0 mt-0.5" />
          <div className="space-y-1">
            <p className="font-semibold text-[#111411] dark:text-[#F8F6F0]">
              Base de données messagerie en attente de migration SQL
            </p>
            <p>
              Exécutez{' '}
              <code className="font-mono">supabase/migrations/202612260001_instant_messaging.sql</code>{' '}
              dans Supabase SQL Editor pour activer la messagerie en temps réel et le bucket privé des pièces jointes.
            </p>
          </div>
        </div>
      )}

      {/* Conteneur principal 2 panneaux inspiré WhatsApp Web & Mobile */}
      <div
        className={`grid grid-cols-1 md:grid-cols-12 rounded-xl overflow-hidden border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] ${heightClassName}`}
      >
        {/* ==================== PANNEAU GAUCHE : CONVERSATIONS ==================== */}
        <aside
          className={`md:col-span-4 lg:col-span-4 flex flex-col border-r border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] min-h-0 ${
            selectedConvId ? 'hidden md:flex' : 'flex'
          }`}
        >
          {/* En-tête panneau gauche */}
          <div className="px-4 py-3 bg-[#111411] text-[#F8F6F0] flex items-center justify-between gap-2 shrink-0 border-b border-[#253B2F]">
            <div className="flex items-center gap-2.5 min-w-0">
              <MemberAvatar
                src={profile?.avatar_url}
                name={profile?.full_name}
                email={profile?.email}
                size="sm"
              />
              <div className="min-w-0">
                <h2 className="font-serif text-base font-semibold leading-tight truncate">
                  {heading}
                </h2>
                <p className="text-[11px] text-[#F8F6F0]/65 tabular-nums truncate">
                  {unreadTotal > 0 ? `${unreadTotal} non lu(s)` : 'Discussions privées'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setNewChatOpen(true)}
              title="Nouvelle conversation"
              aria-label="Nouvelle conversation"
              className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg bg-[#1B4332] hover:bg-[#143326] text-[#F8F6F0] border border-[#A68438]/40 transition-colors cursor-pointer shrink-0"
            >
              <Plus className="w-4 h-4 text-[#A68438]" />
            </button>
          </div>

          {/* Recherche */}
          <div className="p-3 border-b border-[#EFECE4] dark:border-[#243028] shrink-0 space-y-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-[#78655A] dark:text-[#A8A093] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={convSearch}
                onChange={(e) => setConvSearch(e.target.value)}
                placeholder="Rechercher une conversation…"
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411] text-[#111411] dark:text-[#F8F6F0] focus:outline-none focus:ring-2 focus:ring-[#A68438]/50"
              />
            </div>

            {/* Filtres interactifs : Tous / Non lus / Favoris / Archivées */}
            <div className="flex items-center gap-1 p-1 bg-[#F8F6F0] dark:bg-[#111411] rounded-lg overflow-x-auto">
              {(
                [
                  { id: 'all', label: 'Tous' },
                  { id: 'unread', label: unreadTotal > 0 ? `Non lus (${unreadTotal})` : 'Non lus' },
                  { id: 'favorites', label: 'Favoris' },
                  ...(archivedCount > 0 || filter === 'archived'
                    ? [{ id: 'archived' as const, label: `Archivées (${archivedCount})` }]
                    : []),
                ] as Array<{ id: ConversationFilter; label: string }>
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilter(tab.id)}
                  className={`px-2.5 py-1.5 text-[11px] font-medium rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    filter === tab.id
                      ? 'bg-[#1B4332] text-[#F8F6F0]'
                      : 'text-[#5C4033] dark:text-[#C9C2B2] hover:text-[#111411] dark:hover:text-[#F8F6F0]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {/* Liste des conversations */}
          <div className="flex-1 overflow-y-auto divide-y divide-[#EFECE4] dark:divide-[#243028] min-h-0">
            {loadingConversations ? (
              <div className="p-4 space-y-3">
                {[0, 1, 2].map((i) => (
                  <div key={i} className="flex items-center gap-3 animate-pulse">
                    <div className="w-10 h-10 rounded-full bg-[#EFECE4] dark:bg-[#243028]" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3 w-2/3 rounded bg-[#EFECE4] dark:bg-[#243028]" />
                      <div className="h-2.5 w-1/2 rounded bg-[#EFECE4] dark:bg-[#243028]" />
                    </div>
                  </div>
                ))}
              </div>
            ) : filteredConversations.length === 0 ? (
              <div className="p-8 text-center space-y-3">
                <MessageCircle className="w-9 h-9 mx-auto text-[#A68438]/70" />
                <p className="text-xs text-[#5C4033] dark:text-[#C9C2B2]">
                  {filter === 'unread'
                    ? 'Aucun message non lu.'
                    : filter === 'favorites'
                      ? 'Aucune conversation favorite.'
                      : filter === 'archived'
                        ? 'Aucune conversation archivée.'
                        : 'Aucune conversation pour le moment.'}
                </p>
                <button
                  type="button"
                  onClick={() => setNewChatOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[#1B4332] text-[#F8F6F0] hover:bg-[#143326] transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-[#A68438]" />
                  Démarrer un échange
                </button>
              </div>
            ) : (
              filteredConversations.map((conv) => {
                const isActive = conv.id === selectedConvId;
                const displayName = conv.peer?.full_name || conv.title || 'Utilisateur';
                const peerOnline =
                  !conv.is_blocked_by_me && Boolean(conv.peer?.id && isUserOnline(conv.peer.id));
                return (
                  <button
                    key={conv.id}
                    type="button"
                    onClick={() => setSelectedConvId(conv.id)}
                    className={`w-full text-left px-4 py-3 flex items-center gap-3 transition-colors cursor-pointer min-h-[68px] ${
                      isActive
                        ? 'bg-[#EFECE4] dark:bg-[#1E2A22]'
                        : 'hover:bg-[#F8F6F0] dark:hover:bg-[#1B221D]'
                    }`}
                  >
                    <div className="relative shrink-0">
                      <MemberAvatar
                        src={conv.peer?.avatar_url}
                        name={displayName}
                        size="md"
                      />
                      {conv.peer?.id && !conv.is_blocked_by_me && (
                        <span
                          aria-label={peerOnline ? 'En ligne' : 'Hors ligne'}
                          title={peerOnline ? 'En ligne' : 'Hors ligne'}
                          className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full ring-2 ring-[#FFFFFF] dark:ring-[#161B16] ${
                            peerOnline ? 'bg-emerald-600' : 'bg-[#A8A093]/70'
                          }`}
                        />
                      )}
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-[#111411] dark:text-[#F8F6F0] truncate flex items-center gap-1">
                          {displayName}
                          {conv.is_favorite && (
                            <Star className="w-3 h-3 text-[#A68438] fill-[#A68438] shrink-0" />
                          )}
                          {conv.is_muted && (
                            <BellOff className="w-3 h-3 text-[#78655A] shrink-0" />
                          )}
                        </span>
                        <span className="text-[11px] text-[#78655A] dark:text-[#A8A093] tabular-nums shrink-0">
                          {formatMessageTimestamp(conv.last_message_at)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <p className="text-xs text-[#5C4033] dark:text-[#C9C2B2] truncate">
                          {conv.is_blocked_by_me
                            ? 'Contact bloqué'
                            : conv.last_message_preview || 'Démarrez la discussion…'}
                        </p>
                        {conv.unread_count > 0 && (
                          <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#1B4332] text-[#F8F6F0] text-[10px] font-semibold tabular-nums inline-flex items-center justify-center shrink-0">
                            {conv.unread_count > 99 ? '99+' : conv.unread_count}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* ==================== PANNEAU DROIT : DISCUSSION ==================== */}
        <section
          className={`md:col-span-8 lg:col-span-8 flex flex-col min-h-0 bg-[#F8F6F0] dark:bg-[#111411] ${
            selectedConvId ? 'flex' : 'hidden md:flex'
          }`}
        >
          {!activeConv ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-4">
              <div className="w-16 h-16 rounded-full bg-[#1B4332]/12 dark:bg-[#1B4332]/30 border border-[#A68438]/40 flex items-center justify-center">
                <MessageCircle className="w-8 h-8 text-[#1B4332] dark:text-[#A68438]" />
              </div>
              <div className="space-y-1.5 max-w-md">
                <h3 className="font-serif text-xl font-semibold text-[#111411] dark:text-[#F8F6F0]">
                  Messagerie privée MUNE NDAHU MAHANG
                </h3>
                <p className="text-xs text-[#5C4033] dark:text-[#C9C2B2] leading-relaxed">
                  Sélectionnez une conversation ou démarrez un nouvel échange. Vos messages et pièces
                  jointes sont strictement privés et protégés par les règles d’accès Supabase.
                </p>
              </div>
              <div className="flex items-center gap-1.5 text-[11px] text-[#78655A] dark:text-[#A8A093]">
                <Lock className="w-3.5 h-3.5 text-[#A68438]" />
                <span>Accès réservé aux participants de la conversation</span>
              </div>
            </div>
          ) : (
            <>
              {/* En-tête de la conversation */}
              <header className="px-3 sm:px-4 py-2.5 bg-[#FFFFFF] dark:bg-[#161B16] border-b border-[#DFDAD0] dark:border-[#2C3F33] flex items-center justify-between gap-2 shrink-0 relative">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    type="button"
                    onClick={() => setSelectedConvId(null)}
                    aria-label="Retour aux conversations"
                    className="md:hidden min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg hover:bg-[#EFECE4] dark:hover:bg-[#1E261E] text-[#111411] dark:text-[#F8F6F0] cursor-pointer shrink-0"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  <div className="relative shrink-0">
                    <MemberAvatar
                      src={activeConv.peer?.avatar_url}
                      name={activeConv.peer?.full_name || activeConv.title}
                      size="md"
                    />
                    {activeConv.peer?.id && !activeConv.is_blocked_by_me && (
                      <span
                        aria-hidden="true"
                        className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full ring-2 ring-[#FFFFFF] dark:ring-[#161B16] ${
                          isUserOnline(activeConv.peer.id)
                            ? 'bg-emerald-600'
                            : 'bg-[#A8A093]/70'
                        }`}
                      />
                    )}
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-sm font-semibold text-[#111411] dark:text-[#F8F6F0] truncate">
                      {activeConv.peer?.full_name || activeConv.title || 'Correspondant'}
                    </h3>
                    <p className="text-[11px] text-[#78655A] dark:text-[#A8A093] truncate flex items-center gap-1.5">
                      {activeConv.is_blocked_by_me ? (
                        <span>Contact bloqué</span>
                      ) : (
                        <>
                          <span>
                            {ROLE_DISPLAY[activeConv.peer?.primary_role ?? 'member'] ?? 'Membre'}
                          </span>
                          {activeConv.peer?.id && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  isUserOnline(activeConv.peer.id)
                                    ? 'text-[#1B4332] dark:text-[#7FD1A8] font-medium'
                                    : 'text-[#78655A] dark:text-[#A8A093]'
                                }
                              >
                                {isUserOnline(activeConv.peer.id) ? 'En ligne' : 'Hors ligne'}
                              </span>
                            </>
                          )}
                        </>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setInChatSearchOpen((v) => !v)}
                    title="Rechercher dans la conversation"
                    aria-label="Rechercher dans la conversation"
                    className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-[#5C4033] dark:text-[#C9C2B2] hover:bg-[#EFECE4] dark:hover:bg-[#1E261E] cursor-pointer"
                  >
                    <Search className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void startCall(activeConv, 'audio')}
                    disabled={
                      isCallBusy ||
                      activeConv.is_blocked_by_me ||
                      activeConv.conversation_type !== 'direct' ||
                      !activeConv.peer
                    }
                    title={
                      activeConv.is_blocked_by_me
                        ? 'Contact bloqué'
                        : isCallBusy
                          ? 'Un appel est déjà en cours'
                          : 'Appel audio direct'
                    }
                    aria-label="Lancer un appel audio"
                    className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-[#1B4332] dark:text-[#A68438] hover:bg-[#1B4332]/10 dark:hover:bg-[#1B4332]/30 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    <Phone className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void startCall(activeConv, 'video')}
                    disabled={
                      isCallBusy ||
                      activeConv.is_blocked_by_me ||
                      activeConv.conversation_type !== 'direct' ||
                      !activeConv.peer
                    }
                    title={
                      activeConv.is_blocked_by_me
                        ? 'Contact bloqué'
                        : isCallBusy
                          ? 'Un appel est déjà en cours'
                          : 'Appel vidéo direct'
                    }
                    aria-label="Lancer un appel vidéo"
                    className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-[#1B4332] dark:text-[#A68438] hover:bg-[#1B4332]/10 dark:hover:bg-[#1B4332]/30 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    <Video className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowHeaderMenu((v) => !v)}
                    title="Options de la conversation"
                    aria-label="Options de la conversation"
                    className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-[#5C4033] dark:text-[#C9C2B2] hover:bg-[#EFECE4] dark:hover:bg-[#1E261E] cursor-pointer"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>
                </div>

                {/* Menu contextuel conversation */}
                {showHeaderMenu && (
                  <div className="absolute right-3 top-14 z-30 w-56 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] shadow-lg py-1.5 text-xs">
                    <button
                      type="button"
                      onClick={() => void handleToggleFavorite()}
                      className="w-full px-3.5 py-2 flex items-center gap-2.5 text-left text-[#111411] dark:text-[#F8F6F0] hover:bg-[#F8F6F0] dark:hover:bg-[#1E261E] cursor-pointer"
                    >
                      <Star className="w-3.5 h-3.5 text-[#A68438]" />
                      {activeConv.is_favorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleMute()}
                      className="w-full px-3.5 py-2 flex items-center gap-2.5 text-left text-[#111411] dark:text-[#F8F6F0] hover:bg-[#F8F6F0] dark:hover:bg-[#1E261E] cursor-pointer"
                    >
                      {activeConv.is_muted ? (
                        <Bell className="w-3.5 h-3.5 text-[#1B4332] dark:text-[#A68438]" />
                      ) : (
                        <BellOff className="w-3.5 h-3.5 text-[#78655A]" />
                      )}
                      {activeConv.is_muted ? 'Activer les notifications' : 'Couper les notifications'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleArchive()}
                      className="w-full px-3.5 py-2 flex items-center gap-2.5 text-left text-[#111411] dark:text-[#F8F6F0] hover:bg-[#F8F6F0] dark:hover:bg-[#1E261E] cursor-pointer"
                    >
                      <Archive className="w-3.5 h-3.5 text-[#5C4033] dark:text-[#C9C2B2]" />
                      {activeConv.is_archived ? 'Désarchiver' : 'Archiver la conversation'}
                    </button>
                    <div className="my-1 border-t border-[#EFECE4] dark:border-[#243028]" />
                    <button
                      type="button"
                      onClick={() => void handleToggleBlock()}
                      className="w-full px-3.5 py-2 flex items-center gap-2.5 text-left text-[#8B261D] dark:text-[#F4A79E] hover:bg-[#F8F6F0] dark:hover:bg-[#1E261E] cursor-pointer"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      {activeConv.is_blocked_by_me ? 'Débloquer ce contact' : 'Bloquer ce contact'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setReportModal({
                          open: true,
                          messageId: null,
                          reportedUserId: activeConv.peer?.id ?? null,
                        });
                        setShowHeaderMenu(false);
                      }}
                      className="w-full px-3.5 py-2 flex items-center gap-2.5 text-left text-[#8B261D] dark:text-[#F4A79E] hover:bg-[#F8F6F0] dark:hover:bg-[#1E261E] cursor-pointer"
                    >
                      <Flag className="w-3.5 h-3.5" />
                      Signaler un abus
                    </button>
                    {allowPermanentDelete && (
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteConfirm({ type: 'conversation', conv: activeConv });
                          setShowHeaderMenu(false);
                        }}
                        className="w-full px-3.5 py-2 flex items-center gap-2.5 text-left text-[#8B261D] dark:text-[#F4A79E] hover:bg-[#8B261D]/10 cursor-pointer font-medium"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Supprimer la conversation
                      </button>
                    )}
                  </div>
                )}
              </header>

              {/* Barre de recherche interne à la conversation */}
              {inChatSearchOpen && (
                <div className="px-4 py-2 bg-[#FFFFFF] dark:bg-[#161B16] border-b border-[#EFECE4] dark:border-[#243028] flex items-center gap-2 shrink-0">
                  <Search className="w-3.5 h-3.5 text-[#78655A] shrink-0" />
                  <input
                    type="search"
                    autoFocus
                    value={inChatSearch}
                    onChange={(e) => setInChatSearch(e.target.value)}
                    placeholder="Rechercher dans cet échange…"
                    className="flex-1 bg-transparent text-xs text-[#111411] dark:text-[#F8F6F0] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setInChatSearch('');
                      setInChatSearchOpen(false);
                    }}
                    className="p-1 text-[#78655A] hover:text-[#111411] dark:hover:text-[#F8F6F0] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Historique des messages */}
              <div className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 space-y-2.5 min-h-0">
                {loadingMessages ? (
                  <p className="text-center text-xs text-[#78655A] py-8">Chargement des messages…</p>
                ) : timelineItems.length === 0 ? (
                  <div className="text-center py-12 space-y-2">
                    <p className="text-xs text-[#5C4033] dark:text-[#C9C2B2]">
                      {inChatSearch.trim()
                        ? 'Aucun message ne correspond à votre recherche.'
                        : 'Aucun message pour l’instant. Envoyez le premier message ou lancez un appel audio/vidéo.'}
                    </p>
                  </div>
                ) : (
                  timelineItems.map((item) => {
                    if (item.kind === 'call') {
                      const desc = describeCallLogEntry(item.call, currentUserId);
                      const isMissed = desc.tone === 'missed';
                      return (
                        <div key={`call-${item.call.id}`} className="flex justify-center py-1">
                          <div
                            className={`inline-flex flex-wrap items-center gap-2 px-3.5 py-1.5 rounded-full border text-[11px] ${
                              isMissed
                                ? 'bg-[#FFF5F5] dark:bg-[#2A1414] border-[#9B2C2C]/35 text-[#8B261D] dark:text-[#F4A79E]'
                                : 'bg-[#FFFFFF] dark:bg-[#161B16] border-[#DFDAD0] dark:border-[#2C3F33] text-[#5C4033] dark:text-[#C9C2B2]'
                            }`}
                          >
                            {item.call.call_type === 'video' ? (
                              <Video className="w-3.5 h-3.5 text-[#A68438]" />
                            ) : isMissed ? (
                              <PhoneMissed className="w-3.5 h-3.5" />
                            ) : desc.direction === 'incoming' ? (
                              <PhoneIncoming className="w-3.5 h-3.5 text-[#1B4332] dark:text-[#86C8A5]" />
                            ) : (
                              <PhoneOutgoing className="w-3.5 h-3.5 text-[#1B4332] dark:text-[#A68438]" />
                            )}
                            <span className="font-medium">{desc.label}</span>
                            <span className="opacity-70 tabular-nums">
                              {formatMessageTimestamp(item.call.created_at)}
                            </span>
                            {desc.canCallBack && !activeConv.is_blocked_by_me && activeConv.peer && (
                              <button
                                type="button"
                                disabled={isCallBusy}
                                onClick={() => void startCall(activeConv, item.call.call_type)}
                                className="ml-1 px-2 py-0.5 rounded-full bg-[#1B4332] text-[#F8F6F0] hover:bg-[#143326] text-[10px] font-semibold cursor-pointer disabled:opacity-45"
                              >
                                Rappeler
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    }

                    const msg = item.msg;
                    const isMine = msg.sender_id === currentUserId;
                    const status = computeMessageDeliveryStatus(msg, currentUserId);
                    const quotedMsg = msg.reply_to_message_id
                      ? messages.find((x) => x.id === msg.reply_to_message_id)
                      : null;
                    const deletable = canDeleteMessage(msg, currentUserId);

                    return (
                      <div
                        key={msg.id}
                        className={`group flex items-end gap-1.5 ${isMine ? 'justify-end' : 'justify-start'}`}
                      >
                        {/* Actions discrètes au survol */}
                        {isMine && !msg.deleted_at && (
                          <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center gap-0.5 mb-1">
                            <button
                              type="button"
                              onClick={() => setReplyTo(msg)}
                              title="Répondre"
                              aria-label="Répondre"
                              className="p-1.5 rounded-md text-[#78655A] hover:bg-[#EFECE4] dark:hover:bg-[#1E261E] cursor-pointer"
                            >
                              <Reply className="w-3.5 h-3.5" />
                            </button>
                            {(deletable || allowPermanentDelete) && (
                              <button
                                type="button"
                                onClick={() =>
                                  allowPermanentDelete
                                    ? setDeleteConfirm({ type: 'message', msg })
                                    : void handleDeleteMessage(msg.id)
                                }
                                title={
                                  allowPermanentDelete
                                    ? `Supprimer définitivement (${formatMessageNumber(msg.message_number)})`
                                    : 'Supprimer ce message (48 h)'
                                }
                                aria-label="Supprimer ce message"
                                className="p-1.5 rounded-md text-[#8B261D] hover:bg-[#EFECE4] dark:hover:bg-[#1E261E] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}

                        <div
                          className={`max-w-[82%] sm:max-w-[68%] rounded-xl px-3.5 py-2.5 text-xs sm:text-[13px] leading-relaxed border ${
                            isMine
                              ? 'bg-[#1B4332] text-[#F8F6F0] border-[#143326] rounded-br-sm'
                              : 'bg-[#FFFFFF] dark:bg-[#1A211C] text-[#111411] dark:text-[#F8F6F0] border-[#DFDAD0] dark:border-[#2C3F33] rounded-bl-sm'
                          }`}
                        >
                          {/* Citation de réponse */}
                          {quotedMsg && (
                            <div
                              className={`mb-2 px-2.5 py-1.5 rounded-md text-[11px] border ${
                                isMine
                                  ? 'bg-[#111411]/35 border-[#A68438]/40 text-[#F8F6F0]/85'
                                  : 'bg-[#F8F6F0] dark:bg-[#111411] border-[#DFDAD0] dark:border-[#2C3F33] text-[#5C4033] dark:text-[#C9C2B2]'
                              }`}
                            >
                              <p className="font-semibold text-[10px] text-[#A68438] mb-0.5">
                                {quotedMsg.sender_id === currentUserId
                                  ? 'Vous'
                                  : activeConv.peer?.full_name || 'Correspondant'}
                              </p>
                              <p className="truncate">
                                {quotedMsg.deleted_at
                                  ? 'Message supprimé'
                                  : quotedMsg.body || 'Pièce jointe'}
                              </p>
                            </div>
                          )}

                          {msg.deleted_at ? (
                            <p className="italic opacity-70 text-xs">Ce message a été supprimé.</p>
                          ) : (
                            <>
                              {/* Pièces jointes */}
                              {msg.attachments.length > 0 && (
                                <div className="space-y-2 mb-1.5">
                                  {msg.attachments.map((att) =>
                                    att.kind === 'image' && att.signedUrl ? (
                                      <button
                                        key={att.id}
                                        type="button"
                                        onClick={() => setPreviewImage(att)}
                                        className="block w-full overflow-hidden rounded-lg border border-black/10 cursor-pointer"
                                      >
                                        <img
                                          src={att.signedUrl}
                                          alt={att.original_filename}
                                          referrerPolicy="no-referrer"
                                          className="max-h-60 w-full object-cover"
                                        />
                                      </button>
                                    ) : (
                                      <div
                                        key={att.id}
                                        className={`flex items-center justify-between gap-2.5 p-2 rounded-lg border ${
                                          isMine
                                            ? 'bg-[#111411]/30 border-[#A68438]/30'
                                            : 'bg-[#F8F6F0] dark:bg-[#111411] border-[#DFDAD0] dark:border-[#2C3F33]'
                                        }`}
                                      >
                                        <div className="flex items-center gap-2 min-w-0">
                                          {att.kind === 'image' ? (
                                            <ImageIcon className="w-4 h-4 text-[#A68438] shrink-0" />
                                          ) : (
                                            <FileText className="w-4 h-4 text-[#A68438] shrink-0" />
                                          )}
                                          <div className="min-w-0">
                                            <p className="text-[11px] font-medium truncate">
                                              {att.original_filename}
                                            </p>
                                            <p className="text-[10px] opacity-70 tabular-nums">
                                              {formatFileSize(att.file_size_bytes)}
                                            </p>
                                          </div>
                                        </div>
                                        {att.signedUrl && (
                                          <a
                                            href={att.signedUrl}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            download={att.original_filename}
                                            aria-label={`Télécharger ${att.original_filename}`}
                                            className="p-1.5 rounded-md hover:bg-black/10 shrink-0"
                                          >
                                            <Download className="w-3.5 h-3.5" />
                                          </a>
                                        )}
                                      </div>
                                    )
                                  )}
                                </div>
                              )}

                              {msg.body && (
                                <p className="whitespace-pre-wrap break-words">{msg.body}</p>
                              )}
                            </>
                          )}

                          {/* Horodatage, référence permanente & statut envoyé / reçu / lu */}
                          <div
                            className={`mt-1 flex items-center justify-between gap-3 text-[10px] tabular-nums ${
                              isMine ? 'text-[#F8F6F0]/75' : 'text-[#78655A] dark:text-[#A8A093]'
                            }`}
                          >
                            {msg.message_number ? (
                              <span className="font-mono opacity-80">
                                {formatMessageNumber(msg.message_number)}
                              </span>
                            ) : (
                              <span />
                            )}
                            <span className="inline-flex items-center gap-1">
                              <span>{formatMessageTimestamp(msg.created_at)}</span>
                              {isMine && !msg.deleted_at && (
                                <span
                                  title={
                                    status === 'read'
                                      ? 'Lu'
                                      : status === 'delivered'
                                        ? 'Reçu'
                                        : 'Envoyé'
                                  }
                                >
                                  {status === 'read' ? (
                                    <CheckCheck className="w-3.5 h-3.5 text-[#E2C275]" />
                                  ) : status === 'delivered' ? (
                                    <CheckCheck className="w-3.5 h-3.5 opacity-80" />
                                  ) : (
                                    <Check className="w-3.5 h-3.5 opacity-80" />
                                  )}
                                </span>
                              )}
                            </span>
                          </div>
                        </div>

                        {!isMine && !msg.deleted_at && (
                          <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center gap-0.5 mb-1">
                            <button
                              type="button"
                              onClick={() => setReplyTo(msg)}
                              title="Répondre"
                              aria-label="Répondre"
                              className="p-1.5 rounded-md text-[#78655A] hover:bg-[#EFECE4] dark:hover:bg-[#1E261E] cursor-pointer"
                            >
                              <Reply className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setReportModal({
                                  open: true,
                                  messageId: msg.id,
                                  reportedUserId: msg.sender_id,
                                })
                              }
                              title="Signaler ce message"
                              aria-label="Signaler ce message"
                              className="p-1.5 rounded-md text-[#8B261D] hover:bg-[#EFECE4] dark:hover:bg-[#1E261E] cursor-pointer"
                            >
                              <Flag className="w-3.5 h-3.5" />
                            </button>
                            {allowPermanentDelete && (
                              <button
                                type="button"
                                onClick={() => setDeleteConfirm({ type: 'message', msg })}
                                title={`Supprimer définitivement (${formatMessageNumber(msg.message_number)})`}
                                aria-label="Supprimer définitivement ce message"
                                className="p-1.5 rounded-md text-[#8B261D] hover:bg-[#EFECE4] dark:hover:bg-[#1E261E] cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Zone de rédaction */}
              <div className="bg-[#FFFFFF] dark:bg-[#161B16] border-t border-[#DFDAD0] dark:border-[#2C3F33] shrink-0 relative pb-[env(safe-area-inset-bottom)]">
                {/* Bannière de réponse */}
                {replyTo && (
                  <div className="px-4 py-2 bg-[#F8F6F0] dark:bg-[#111411] border-b border-[#EFECE4] dark:border-[#243028] flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-[#A68438]">
                        Réponse à{' '}
                        {replyTo.sender_id === currentUserId
                          ? 'vous-même'
                          : activeConv.peer?.full_name || 'Correspondant'}
                      </p>
                      <p className="truncate text-[#5C4033] dark:text-[#C9C2B2]">
                        {replyTo.body || 'Pièce jointe'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReplyTo(null)}
                      aria-label="Annuler la réponse"
                      className="p-1 text-[#78655A] hover:text-[#111411] dark:hover:text-[#F8F6F0] cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                )}

                {/* Prévisualisation des pièces jointes en attente d'envoi */}
                {pendingFiles.length > 0 && (
                  <div className="px-4 py-2.5 bg-[#F8F6F0] dark:bg-[#111411] border-b border-[#EFECE4] dark:border-[#243028] flex flex-wrap gap-2">
                    {pendingFiles.map((pf) => (
                      <div
                        key={pf.id}
                        className="relative flex items-center gap-2 p-1.5 pr-2 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] text-[11px]"
                      >
                        {pf.previewUrl ? (
                          <img
                            src={pf.previewUrl}
                            alt={pf.file.name}
                            className="w-10 h-10 rounded object-cover"
                          />
                        ) : (
                          <div className="w-10 h-10 rounded bg-[#1B4332]/10 flex items-center justify-center">
                            <FileText className="w-5 h-5 text-[#A68438]" />
                          </div>
                        )}
                        <div className="max-w-[120px] min-w-0">
                          <p className="truncate font-medium text-[#111411] dark:text-[#F8F6F0]">
                            {pf.file.name}
                          </p>
                          <p className="text-[10px] text-[#78655A] tabular-nums">
                            {formatFileSize(pf.file.size)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => removePendingFile(pf.id)}
                          aria-label="Retirer ce fichier"
                          className="p-0.5 rounded-full bg-[#111411]/75 text-[#FFFFFF] hover:bg-[#8B261D] cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                {/* Palette d'émojis */}
                {showEmojiPicker && (
                  <div className="absolute bottom-full left-3 mb-2 z-30 w-64 p-2.5 rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] shadow-lg">
                    <div className="grid grid-cols-8 gap-1">
                      {EMOJI_PALETTE.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => setDraftText((prev) => prev + emoji)}
                          className="h-8 w-8 rounded-md hover:bg-[#F8F6F0] dark:hover:bg-[#1E261E] flex items-center justify-center text-base cursor-pointer"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Menu pièces jointes */}
                {showAttachMenu && (
                  <div className="absolute bottom-full left-12 mb-2 z-30 w-52 rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] shadow-lg py-1.5 text-xs">
                    <button
                      type="button"
                      onClick={() => imageInputRef.current?.click()}
                      className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-[#111411] dark:text-[#F8F6F0] hover:bg-[#F8F6F0] dark:hover:bg-[#1E261E] cursor-pointer"
                    >
                      <ImageIcon className="w-4 h-4 text-[#1B4332] dark:text-[#A68438]" />
                      Image (JPG, PNG, WEBP)
                    </button>
                    <button
                      type="button"
                      onClick={() => docInputRef.current?.click()}
                      className="w-full px-3.5 py-2.5 flex items-center gap-2.5 text-left text-[#111411] dark:text-[#F8F6F0] hover:bg-[#F8F6F0] dark:hover:bg-[#1E261E] cursor-pointer"
                    >
                      <FileText className="w-4 h-4 text-[#A68438]" />
                      Document (PDF, Word, Excel)
                    </button>
                  </div>
                )}

                {/* Inputs fichiers cachés */}
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  multiple
                  className="hidden"
                  onChange={handlePickFiles}
                />
                <input
                  ref={docInputRef}
                  type="file"
                  accept={ALLOWED_MESSAGE_EXTENSIONS.join(',')}
                  multiple
                  className="hidden"
                  onChange={handlePickFiles}
                />

                {activeConv.is_blocked_by_me ? (
                  <div className="px-4 py-3 text-center text-xs text-[#8B261D] dark:text-[#F4A79E]">
                    Vous avez bloqué ce contact. Débloquez-le depuis le menu pour reprendre l’échange.
                  </div>
                ) : (
                  <form onSubmit={(e) => void handleSend(e)} className="px-2.5 sm:px-3 py-2.5 flex items-end gap-1.5 sm:gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowEmojiPicker((v) => !v);
                        setShowAttachMenu(false);
                      }}
                      title="Émojis"
                      aria-label="Insérer un émoji"
                      className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-[#5C4033] dark:text-[#C9C2B2] hover:bg-[#EFECE4] dark:hover:bg-[#1E261E] cursor-pointer shrink-0"
                    >
                      <Smile className="w-5 h-5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowAttachMenu((v) => !v);
                        setShowEmojiPicker(false);
                      }}
                      title="Joindre un fichier"
                      aria-label="Joindre un fichier"
                      className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-[#5C4033] dark:text-[#C9C2B2] hover:bg-[#EFECE4] dark:hover:bg-[#1E261E] cursor-pointer shrink-0"
                    >
                      <Paperclip className="w-5 h-5" />
                    </button>

                    <textarea
                      rows={1}
                      value={draftText}
                      onChange={(e) => setDraftText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault();
                          void handleSend();
                        }
                      }}
                      maxLength={4000}
                      placeholder="Écrire un message…"
                      className="flex-1 min-h-[40px] max-h-28 resize-none px-3.5 py-2.5 text-sm rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411] text-[#111411] dark:text-[#F8F6F0] focus:outline-none focus:ring-2 focus:ring-[#A68438]/50"
                    />

                    <button
                      type="submit"
                      disabled={sending || (!draftText.trim() && pendingFiles.length === 0)}
                      title="Envoyer"
                      aria-label="Envoyer le message"
                      className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-xl bg-[#1B4332] hover:bg-[#143326] text-[#F8F6F0] transition-colors cursor-pointer disabled:opacity-45 shrink-0"
                    >
                      <Send className="w-4 h-4 text-[#A68438]" />
                    </button>
                  </form>
                )}
              </div>
            </>
          )}
        </section>
      </div>

      {/* Modale : Nouvelle conversation */}
      {newChatOpen && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] overflow-hidden shadow-xl">
            <div className="px-4 py-3 bg-[#111411] text-[#F8F6F0] flex items-center justify-between">
              <h3 className="font-serif text-base font-semibold">Nouvelle conversation</h3>
              <button
                type="button"
                onClick={() => setNewChatOpen(false)}
                aria-label="Fermer"
                className="p-1 text-[#F8F6F0]/75 hover:text-[#F8F6F0] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 border-b border-[#EFECE4] dark:border-[#243028]">
              <div className="relative">
                <Search className="w-4 h-4 text-[#78655A] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="search"
                  autoFocus
                  value={contactQuery}
                  onChange={(e) => setContactQuery(e.target.value)}
                  placeholder="Rechercher un membre…"
                  className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411] text-[#111411] dark:text-[#F8F6F0]"
                />
              </div>
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-[#EFECE4] dark:divide-[#243028]">
              {loadingContacts ? (
                <p className="p-6 text-center text-xs text-[#78655A]">Recherche des contacts…</p>
              ) : contacts.length === 0 ? (
                <p className="p-6 text-center text-xs text-[#78655A]">
                  Aucun contact disponible trouvé.
                </p>
              ) : (
                contacts.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => void handleStartConversation(c)}
                    className="w-full px-4 py-3 flex items-center gap-3 hover:bg-[#F8F6F0] dark:hover:bg-[#1E261E] text-left cursor-pointer"
                  >
                    <MemberAvatar src={c.avatar_url} name={c.full_name} size="md" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-[#111411] dark:text-[#F8F6F0] truncate">
                        {c.full_name}
                      </p>
                      <p className="text-[11px] text-[#78655A] dark:text-[#A8A093]">
                        {ROLE_DISPLAY[c.primary_role] ?? 'Membre'}
                      </p>
                    </div>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modale : Signalement d'abus */}
      {reportModal.open && (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void handleSubmitReport(e)}
            className="w-full max-w-md rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] overflow-hidden shadow-xl"
          >
            <div className="px-4 py-3 bg-[#111411] text-[#F8F6F0] flex items-center justify-between">
              <h3 className="font-serif text-base font-semibold">Signaler un abus</h3>
              <button
                type="button"
                onClick={() => setReportModal({ open: false, messageId: null, reportedUserId: null })}
                aria-label="Fermer"
                className="p-1 text-[#F8F6F0]/75 hover:text-[#F8F6F0] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              <label className="block space-y-1">
                <span className="font-medium text-[#111411] dark:text-[#F8F6F0]">Motif</span>
                <select
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value as ReportReason)}
                  className="w-full px-3 py-2 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
                >
                  {REPORT_REASONS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block space-y-1">
                <span className="font-medium text-[#111411] dark:text-[#F8F6F0]">
                  Précisions (optionnel)
                </span>
                <textarea
                  rows={3}
                  maxLength={1000}
                  value={reportDetails}
                  onChange={(e) => setReportDetails(e.target.value)}
                  placeholder="Expliquez brièvement le problème rencontré…"
                  className="w-full px-3 py-2 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#F8F6F0] dark:bg-[#111411]"
                />
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setReportModal({ open: false, messageId: null, reportedUserId: null })}
                  className="px-3.5 py-2 rounded-lg border border-[#DFDAD0] dark:border-[#2C3F33] cursor-pointer"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={submittingReport}
                  className="px-4 py-2 rounded-lg bg-[#8B261D] text-[#FFFFFF] font-medium cursor-pointer disabled:opacity-50"
                >
                  {submittingReport ? 'Envoi…' : 'Transmettre le signalement'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* Modale de confirmation de suppression définitive (message ou conversation) */}
      {deleteConfirm && (
        <div
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-xl border border-[#DFDAD0] dark:border-[#2C3F33] bg-[#FFFFFF] dark:bg-[#161B16] p-5 space-y-4 shadow-2xl">
            <h3 className="text-base font-serif font-semibold text-[#111411] dark:text-[#F8F6F0]">
              {deleteConfirm.type === 'message'
                ? `Supprimer définitivement ${formatMessageNumber(deleteConfirm.msg.message_number)} ?`
                : 'Supprimer définitivement cette conversation ?'}
            </h3>
            <p className="text-xs text-[#5C4033] dark:text-[#D5CFC2] leading-relaxed">
              {deleteConfirm.type === 'message'
                ? 'Ce message et ses éventuelles pièces jointes seront supprimés côté serveur. Son numéro permanent ne sera jamais réattribué. Les signalements et journaux d’audit restent préservés.'
                : `Tous les messages et pièces jointes de votre échange avec ${deleteConfirm.conv.peer?.full_name || deleteConfirm.conv.title || 'ce correspondant'} seront supprimés côté serveur. Les journaux d’audit et signalements restent préservés.`}
            </p>
            <div className="flex justify-end gap-2 text-xs">
              <button
                type="button"
                disabled={deletingTarget}
                onClick={() => setDeleteConfirm(null)}
                className="px-3.5 py-2 rounded-md border border-[#DFDAD0] dark:border-[#2C3F33] hover:bg-[#EFECE4] dark:hover:bg-[#1E251F] cursor-pointer"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={deletingTarget}
                onClick={() => void handleConfirmPermanentDelete()}
                className="px-4 py-2 rounded-md bg-[#8B261D] hover:bg-[#701D16] text-[#F8F6F0] font-medium cursor-pointer disabled:opacity-50"
              >
                {deletingTarget ? 'Suppression…' : 'Confirmer la suppression'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Lightbox aperçu d'image */}
      {previewImage?.signedUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xs flex flex-col items-center justify-center p-4 gap-3"
          onClick={() => setPreviewImage(null)}
        >
          <img
            src={previewImage.signedUrl}
            alt={previewImage.original_filename}
            referrerPolicy="no-referrer"
            className="max-h-[80dvh] max-w-[92vw] rounded-lg object-contain"
            onClick={(e) => e.stopPropagation()}
          />
          <div className="flex items-center gap-3 text-xs text-[#F8F6F0]" onClick={(e) => e.stopPropagation()}>
            <span>{previewImage.original_filename}</span>
            <a
              href={previewImage.signedUrl}
              download={previewImage.original_filename}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#1B4332] border border-[#A68438]/60"
            >
              <Download className="w-3.5 h-3.5" />
              Télécharger
            </a>
            <button
              type="button"
              onClick={() => setPreviewImage(null)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md border border-[#F8F6F0]/30 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Fermer
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
