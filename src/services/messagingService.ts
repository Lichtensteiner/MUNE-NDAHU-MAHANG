import { supabase } from './supabaseClient';
import { matchesMagicBytes } from '../utils/fileValidation';
import type {
  AttachmentKind,
  ChatMessageItem,
  ChatMessageType,
  ConversationDeletionResult,
  ConversationNotificationItem,
  ConversationSummary,
  MessageAccessAuditLog,
  MessageAttachmentItem,
  MessageDeliveryStatus,
  MessageReadReceipt,
  MessageReportItem,
  MessagingContact,
  MessagingSupervisionStats,
  ReportReason,
  ReportStatus,
  UserBlockItem,
} from '../types/messaging';

export const MESSAGE_ATTACHMENTS_BUCKET = 'message-attachments';
export const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024; // 15 Mo
export const DELETE_WINDOW_MS = 48 * 60 * 60 * 1000; // 48 heures
const DRAFT_STORAGE_PREFIX = 'mnm_msg_draft:';

export const ALLOWED_MESSAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
] as const;

export const ALLOWED_MESSAGE_EXTENSIONS = [
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.pdf',
  '.txt',
  '.csv',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
] as const;

const EXT_TO_MIME: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.csv': 'text/csv',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

const MAGIC_CHECKED_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'application/pdf',
]);

function isMissingTableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code) : '';
  const msg =
    'message' in error ? String((error as { message?: unknown }).message).toLowerCase() : '';
  return (
    code === 'PGRST205' ||
    code === 'PGRST202' ||
    code === '42P01' ||
    msg.includes('could not find the table') ||
    msg.includes('does not exist')
  );
}

function isMissingColumnError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code) : '';
  const msg =
    'message' in error ? String((error as { message?: unknown }).message).toLowerCase() : '';
  return code === '42703' || code === 'PGRST204' || msg.includes('column');
}

function getFileExtension(fileName: string): string {
  const clean = fileName.trim().toLowerCase();
  const idx = clean.lastIndexOf('.');
  return idx >= 0 ? clean.slice(idx) : '';
}

export function inferAttachmentKind(mimeType: string): AttachmentKind {
  if (mimeType.startsWith('image/')) return 'image';
  if (
    mimeType === 'application/pdf' ||
    mimeType.includes('word') ||
    mimeType.includes('excel') ||
    mimeType.includes('sheet') ||
    mimeType === 'text/plain' ||
    mimeType === 'text/csv'
  ) {
    return 'document';
  }
  return 'file';
}

export function validateMessagingAttachment(params: {
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  headerBytes?: Uint8Array;
}): { ok: true; resolvedMime: string; extension: string; kind: AttachmentKind } | { ok: false; reason: string } {
  if (!params.fileName || params.fileName.includes('..') || params.fileName.includes('/') || params.fileName.includes('\\')) {
    return { ok: false, reason: 'Nom de fichier invalide.' };
  }
  const ext = getFileExtension(params.fileName);
  if (!(ALLOWED_MESSAGE_EXTENSIONS as readonly string[]).includes(ext)) {
    return {
      ok: false,
      reason: `Format non autorisé (${ext || 'sans extension'}). Formats acceptés : images, PDF, TXT, CSV, Word et Excel.`,
    };
  }
  const rawMime = params.mimeType.trim().toLowerCase();
  const resolvedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime || EXT_TO_MIME[ext] || '';
  if (!(ALLOWED_MESSAGE_MIME_TYPES as readonly string[]).includes(resolvedMime)) {
    return { ok: false, reason: `Type de fichier refusé (${resolvedMime || 'inconnu'}).` };
  }
  if (!Number.isFinite(params.sizeBytes) || params.sizeBytes <= 0) {
    return { ok: false, reason: 'Le fichier est vide.' };
  }
  if (params.sizeBytes > MAX_ATTACHMENT_BYTES) {
    return { ok: false, reason: 'Taille maximale dépassée (15 Mo maximum par pièce jointe).' };
  }
  if (params.headerBytes && MAGIC_CHECKED_MIMES.has(resolvedMime)) {
    if (!matchesMagicBytes(resolvedMime, params.headerBytes)) {
      return { ok: false, reason: 'La signature du fichier ne correspond pas au format déclaré.' };
    }
  }
  return {
    ok: true,
    resolvedMime,
    extension: ext,
    kind: inferAttachmentKind(resolvedMime),
  };
}

export function buildMessageAttachmentPath(
  conversationId: string,
  uploaderId: string,
  safeExtension: string
): string {
  const safeConv = conversationId.replace(/[^a-zA-Z0-9-]/g, '');
  const safeUser = uploaderId.replace(/[^a-zA-Z0-9-]/g, '');
  const safeExt = safeExtension.startsWith('.')
    ? safeExtension.toLowerCase().replace(/[^a-z0-9.]/g, '')
    : '';
  const randomId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  return `${safeConv}/${safeUser}/${randomId}${safeExt}`;
}

export function canDeleteMessage(
  msg: Pick<ChatMessageItem, 'sender_id' | 'deleted_at' | 'created_at'>,
  currentUserId: string,
  nowMs = Date.now()
): boolean {
  if (!msg || msg.sender_id !== currentUserId || msg.deleted_at) return false;
  const createdMs = new Date(msg.created_at).getTime();
  if (!Number.isFinite(createdMs)) return false;
  return nowMs - createdMs <= DELETE_WINDOW_MS;
}

export function computeMessageDeliveryStatus(
  msg: Pick<ChatMessageItem, 'sender_id' | 'receipts' | 'pending'>,
  currentUserId: string
): MessageDeliveryStatus {
  if (msg.pending) return 'sending';
  if (msg.sender_id !== currentUserId) return 'delivered';
  const otherReceipts = (msg.receipts ?? []).filter((r) => r.user_id !== currentUserId);
  if (otherReceipts.some((r) => Boolean(r.read_at))) return 'read';
  if (otherReceipts.length > 0) return 'delivered';
  return 'sent';
}

export function mergeMessageIdempotent(
  existing: ChatMessageItem[],
  incoming: ChatMessageItem
): ChatMessageItem[] {
  const idx = existing.findIndex((m) => m.id === incoming.id);
  if (idx >= 0) {
    const next = [...existing];
    next[idx] = {
      ...next[idx],
      ...incoming,
      attachments:
        incoming.attachments.length > 0 ? incoming.attachments : next[idx].attachments,
      receipts: incoming.receipts.length > 0 ? incoming.receipts : next[idx].receipts,
      pending: false,
    };
    return next;
  }
  return [...existing, incoming].sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  );
}

export type ConversationFilter = 'all' | 'unread' | 'favorites' | 'archived';

export function filterConversationsList(
  conversations: ConversationSummary[],
  filter: ConversationFilter,
  query: string
): ConversationSummary[] {
  const q = query.trim().toLowerCase();
  return conversations.filter((c) => {
    if (filter === 'archived') {
      if (!c.is_archived) return false;
    } else if (c.is_archived) {
      return false;
    }
    if (filter === 'unread' && c.unread_count <= 0) return false;
    if (filter === 'favorites' && !c.is_favorite) return false;
    if (!q) return true;
    const name = (c.peer?.full_name || c.title || '').toLowerCase();
    const preview = (c.last_message_preview || '').toLowerCase();
    return name.includes(q) || preview.includes(q);
  });
}

export function formatMessageTimestamp(iso: string | null): string {
  if (!iso) return '';
  try {
    const dt = new Date(iso);
    const now = new Date();
    const sameDay =
      dt.toLocaleDateString('fr-FR', { timeZone: 'Africa/Libreville' }) ===
      now.toLocaleDateString('fr-FR', { timeZone: 'Africa/Libreville' });
    if (sameDay) {
      return new Intl.DateTimeFormat('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Africa/Libreville',
      }).format(dt);
    }
    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      timeZone: 'Africa/Libreville',
    }).format(dt);
  } catch {
    return '';
  }
}

export function saveMessageDraft(userId: string, conversationId: string, text: string): void {
  if (typeof window === 'undefined') return;
  try {
    const key = `${DRAFT_STORAGE_PREFIX}${userId}:${conversationId}`;
    if (!text.trim()) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, text.slice(0, 4000));
    }
  } catch {
    // ignore storage quota errors
  }
}

export function loadMessageDraft(userId: string, conversationId: string): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(`${DRAFT_STORAGE_PREFIX}${userId}:${conversationId}`) ?? '';
  } catch {
    return '';
  }
}

export function clearMessageDraft(userId: string, conversationId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(`${DRAFT_STORAGE_PREFIX}${userId}:${conversationId}`);
  } catch {
    // ignore
  }
}

// ------------------------------------------------------------------------------
// REQUÊTES SUPABASE RÉELLES
// ------------------------------------------------------------------------------

export async function fetchConversations(currentUserId: string): Promise<{
  conversations: ConversationSummary[];
  migrationPending: boolean;
}> {
  if (!supabase) return { conversations: [], migrationPending: true };

  const { data: myParts, error: partErr } = await supabase
    .from('conversation_participants')
    .select('conversation_id, is_favorite, is_archived, is_muted, last_read_at')
    .eq('user_id', currentUserId);

  if (partErr) {
    return { conversations: [], migrationPending: isMissingTableError(partErr) };
  }
  const partList = (myParts ?? []) as Array<{
    conversation_id: string;
    is_favorite: boolean;
    is_archived: boolean;
    is_muted: boolean;
    last_read_at: string | null;
  }>;
  if (partList.length === 0) {
    return { conversations: [], migrationPending: false };
  }

  const convIds = partList.map((p) => p.conversation_id);
  const [convRes, profilesRes, notifRes, blocksRes, allPartsRes] = await Promise.all([
    supabase
      .from('conversations')
      .select('id, conversation_type, title, last_message_at, last_message_preview, last_message_sender_id')
      .in('id', convIds),
    supabase.rpc('get_conversation_directory_profiles', { _conversation_ids: convIds }),
    supabase
      .from('conversation_notifications')
      .select('conversation_id')
      .eq('recipient_user_id', currentUserId)
      .eq('is_read', false)
      .in('conversation_id', convIds),
    supabase
      .from('user_blocks')
      .select('blocked_user_id')
      .eq('blocker_id', currentUserId),
    supabase
      .from('conversation_participants')
      .select('conversation_id, user_id')
      .in('conversation_id', convIds)
      .neq('user_id', currentUserId),
  ]);

  if (convRes.error) {
    return { conversations: [], migrationPending: isMissingTableError(convRes.error) };
  }

  const unreadByConv = new Map<string, number>();
  for (const n of (notifRes.data ?? []) as Array<{ conversation_id: string }>) {
    unreadByConv.set(n.conversation_id, (unreadByConv.get(n.conversation_id) ?? 0) + 1);
  }

  const blockedSet = new Set<string>(
    ((blocksRes.data ?? []) as Array<{ blocked_user_id: string }>).map((b) => b.blocked_user_id)
  );

  const profileByUser = new Map<string, MessagingContact>();
  for (const p of (profilesRes.data ?? []) as Array<{
    user_id: string;
    full_name: string;
    avatar_url: string | null;
    primary_role: string;
  }>) {
    profileByUser.set(p.user_id, {
      id: p.user_id,
      full_name: p.full_name,
      avatar_url: p.avatar_url,
      primary_role: p.primary_role,
    });
  }

  const peerUserByConv = new Map<string, string>();
  for (const row of (allPartsRes.data ?? []) as Array<{ conversation_id: string; user_id: string }>) {
    if (!peerUserByConv.has(row.conversation_id)) {
      peerUserByConv.set(row.conversation_id, row.user_id);
    }
  }

  const partMap = new Map(partList.map((p) => [p.conversation_id, p]));
  const items: ConversationSummary[] = (
    (convRes.data ?? []) as Array<{
      id: string;
      conversation_type: 'direct' | 'group';
      title: string | null;
      last_message_at: string | null;
      last_message_preview: string | null;
      last_message_sender_id: string | null;
    }>
  ).map((c) => {
    const myPart = partMap.get(c.id);
    const peerId = peerUserByConv.get(c.id) ?? null;
    const peer = peerId ? profileByUser.get(peerId) ?? null : null;
    return {
      id: c.id,
      conversation_type: c.conversation_type,
      title: c.title,
      last_message_at: c.last_message_at,
      last_message_preview: c.last_message_preview,
      last_message_sender_id: c.last_message_sender_id,
      is_favorite: Boolean(myPart?.is_favorite),
      is_archived: Boolean(myPart?.is_archived),
      is_muted: Boolean(myPart?.is_muted),
      last_read_at: myPart?.last_read_at ?? null,
      unread_count: unreadByConv.get(c.id) ?? 0,
      peer,
      is_blocked_by_me: peerId ? blockedSet.has(peerId) : false,
    };
  });

  items.sort((a, b) => {
    const ta = a.last_message_at ? new Date(a.last_message_at).getTime() : 0;
    const tb = b.last_message_at ? new Date(b.last_message_at).getTime() : 0;
    return tb - ta;
  });

  return { conversations: items, migrationPending: false };
}

export async function listMessagableContacts(search = ''): Promise<MessagingContact[]> {
  if (!supabase) return [];
  const { data, error } = await supabase.rpc('list_messagable_contacts', { _search: search });
  if (error || !data) return [];
  return data as MessagingContact[];
}

const DIRECT_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validateDirectMessageTarget(
  currentUserId: string | null | undefined,
  targetUserId: string | null | undefined
): { ok: true } | { ok: false; reason: string } {
  const me = (currentUserId ?? '').trim();
  const target = (targetUserId ?? '').trim();
  if (!me || !DIRECT_UUID_REGEX.test(me)) {
    return { ok: false, reason: 'Veuillez vous connecter pour envoyer un message.' };
  }
  if (!target || !DIRECT_UUID_REGEX.test(target)) {
    return { ok: false, reason: 'Identifiant du correspondant invalide.' };
  }
  if (me === target) {
    return {
      ok: false,
      reason: 'Vous ne pouvez pas démarrer une conversation avec votre propre compte.',
    };
  }
  return { ok: true };
}

export function translateDirectConversationError(error: unknown): string {
  const raw =
    error instanceof Error
      ? error.message
      : error && typeof error === 'object' && 'message' in error
        ? String((error as { message?: unknown }).message ?? '')
        : '';
  const code =
    error && typeof error === 'object' && 'code' in error
      ? String((error as { code?: unknown }).code ?? '')
      : '';
  const lower = raw.toLowerCase();

  if (lower.includes('blocage') || lower.includes('blocked')) {
    return 'Conversation impossible : un blocage est actif entre ces comptes.';
  }
  if (lower.includes('introuvable') || lower.includes('not found')) {
    return 'Utilisateur ou conversation introuvable.';
  }
  if (lower.includes('correspondant invalide') || lower.includes('propre compte')) {
    return 'Vous ne pouvez pas démarrer une conversation avec votre propre compte.';
  }
  if (
    code === '42501' ||
    lower.includes('refus') ||
    lower.includes('permission') ||
    lower.includes('not authorized') ||
    lower.includes('non autoris')
  ) {
    return 'Vous n’avez pas l’autorisation d’envoyer un message à ce compte.';
  }
  if (
    code === 'PGRST202' ||
    code === 'PGRST205' ||
    code === '42P01' ||
    lower.includes('does not exist') ||
    lower.includes('could not find the function')
  ) {
    return 'La messagerie instantanée nécessite la migration SQL Supabase correspondante.';
  }
  if (
    lower.includes('failed to fetch') ||
    lower.includes('network') ||
    lower.includes('offline') ||
    lower.includes('load failed')
  ) {
    return 'Erreur réseau : impossible de joindre le serveur. Vérifiez votre connexion.';
  }
  if (raw.trim() && raw.trim().length <= 180) {
    return raw.trim();
  }
  return 'Impossible d’ouvrir la conversation privée. Veuillez réessayer.';
}

export async function getOrCreateDirectConversation(otherUserId: string): Promise<string> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const target = otherUserId.trim();
  if (!DIRECT_UUID_REGEX.test(target)) {
    throw new Error('Identifiant du correspondant invalide.');
  }
  const { data, error } = await supabase.rpc('get_or_create_direct_conversation', {
    _other_user_id: target,
  });
  if (error || !data) {
    throw new Error(translateDirectConversationError(error));
  }
  return String(data);
}

export async function getAttachmentSignedUrl(storagePath: string): Promise<string | null> {
  if (!supabase || !storagePath) return null;
  const { data, error } = await supabase.storage
    .from(MESSAGE_ATTACHMENTS_BUCKET)
    .createSignedUrl(storagePath, 3600);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}

export async function fetchConversationMessages(
  conversationId: string,
  limit = 100
): Promise<ChatMessageItem[]> {
  if (!supabase) return [];
  const [msgRes, attRes, recRes] = await Promise.all([
    supabase
      .from('messages')
      .select(
        'id, message_number, conversation_id, sender_id, reply_to_message_id, message_type, body, deleted_at, deleted_by, created_at, updated_at'
      )
      .eq('conversation_id', conversationId)
      .order('created_at', { ascending: true })
      .limit(limit),
    supabase
      .from('message_attachments')
      .select(
        'id, message_id, conversation_id, uploader_id, bucket_id, storage_path, original_filename, mime_type, file_size_bytes, kind, created_at'
      )
      .eq('conversation_id', conversationId),
    supabase
      .from('message_read_receipts')
      .select('id, message_id, conversation_id, user_id, delivered_at, read_at')
      .eq('conversation_id', conversationId),
  ]);

  let finalMsgRows = (msgRes.data ?? []) as Array<Omit<ChatMessageItem, 'attachments' | 'receipts'>>;
  if (msgRes.error) {
    if (isMissingColumnError(msgRes.error)) {
      const fallbackMsgRes = await supabase
        .from('messages')
        .select(
          'id, conversation_id, sender_id, reply_to_message_id, message_type, body, deleted_at, deleted_by, created_at, updated_at'
        )
        .eq('conversation_id', conversationId)
        .order('created_at', { ascending: true })
        .limit(limit);
      if (fallbackMsgRes.error) {
        throw new Error(fallbackMsgRes.error.message || 'Impossible de charger les messages.');
      }
      finalMsgRows = (fallbackMsgRes.data ?? []) as Array<Omit<ChatMessageItem, 'attachments' | 'receipts'>>;
    } else {
      throw new Error(msgRes.error.message || 'Impossible de charger les messages.');
    }
  }

  const rawAttachments = (attRes.data ?? []) as MessageAttachmentItem[];
  const signedAttachments = await Promise.all(
    rawAttachments.map(async (att) => ({
      ...att,
      signedUrl: await getAttachmentSignedUrl(att.storage_path),
    }))
  );

  const attByMsg = new Map<string, MessageAttachmentItem[]>();
  for (const att of signedAttachments) {
    const list = attByMsg.get(att.message_id) ?? [];
    list.push(att);
    attByMsg.set(att.message_id, list);
  }

  const recByMsg = new Map<string, MessageReadReceipt[]>();
  for (const rec of (recRes.data ?? []) as MessageReadReceipt[]) {
    const list = recByMsg.get(rec.message_id) ?? [];
    list.push(rec);
    recByMsg.set(rec.message_id, list);
  }

  return finalMsgRows.map((m) => ({
    ...m,
    attachments: attByMsg.get(m.id) ?? [],
    receipts: recByMsg.get(m.id) ?? [],
  }));
}

export async function sendChatMessage(params: {
  conversationId: string;
  senderId: string;
  body: string;
  replyToMessageId?: string | null;
  files?: File[];
}): Promise<ChatMessageItem> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const trimmedBody = params.body.trim();
  const files = params.files ?? [];
  if (!trimmedBody && files.length === 0) {
    throw new Error('Veuillez saisir un message ou joindre un fichier.');
  }

  // Valider les pièces jointes (extension, MIME, taille et signature binaire) AVANT tout envoi
  const validatedFiles: Array<{
    file: File;
    resolvedMime: string;
    extension: string;
    kind: AttachmentKind;
  }> = [];
  for (const file of files) {
    const headerBuf = await file.slice(0, 16).arrayBuffer();
    const check = validateMessagingAttachment({
      fileName: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
      headerBytes: new Uint8Array(headerBuf),
    });
    if (!check.ok) {
      throw new Error(check.reason);
    }
    validatedFiles.push({
      file,
      resolvedMime: check.resolvedMime,
      extension: check.extension,
      kind: check.kind,
    });
  }

  let messageType: ChatMessageType = 'text';
  if (validatedFiles.length > 0 && trimmedBody) {
    messageType = 'mixed';
  } else if (validatedFiles.length > 0) {
    messageType = validatedFiles.every((f) => f.kind === 'image') ? 'image' : 'document';
  }

  let { data: insertedMsg, error: msgErr } = await supabase
    .from('messages')
    .insert({
      conversation_id: params.conversationId,
      sender_id: params.senderId,
      reply_to_message_id: params.replyToMessageId ?? null,
      message_type: messageType,
      body: trimmedBody,
    })
    .select(
      'id, message_number, conversation_id, sender_id, reply_to_message_id, message_type, body, deleted_at, deleted_by, created_at, updated_at'
    )
    .single();

  if (msgErr && isMissingColumnError(msgErr)) {
    const fallbackInsert = await supabase
      .from('messages')
      .insert({
        conversation_id: params.conversationId,
        sender_id: params.senderId,
        reply_to_message_id: params.replyToMessageId ?? null,
        message_type: messageType,
        body: trimmedBody,
      })
      .select(
        'id, conversation_id, sender_id, reply_to_message_id, message_type, body, deleted_at, deleted_by, created_at, updated_at'
      )
      .single();
    insertedMsg = fallbackInsert.data as typeof insertedMsg;
    msgErr = fallbackInsert.error;
  }

  if (msgErr || !insertedMsg) {
    throw new Error(msgErr?.message || 'Impossible d’envoyer le message.');
  }

  const uploadedAttachments: MessageAttachmentItem[] = [];
  for (const item of validatedFiles) {
    const storagePath = buildMessageAttachmentPath(
      params.conversationId,
      params.senderId,
      item.extension
    );
    const { error: uploadErr } = await supabase.storage
      .from(MESSAGE_ATTACHMENTS_BUCKET)
      .upload(storagePath, item.file, {
        contentType: item.resolvedMime,
        upsert: false,
      });

    if (uploadErr) {
      throw new Error(`Échec du téléversement de ${item.file.name} : ${uploadErr.message}`);
    }

    const { data: attRow, error: attErr } = await supabase
      .from('message_attachments')
      .insert({
        message_id: insertedMsg.id,
        conversation_id: params.conversationId,
        uploader_id: params.senderId,
        bucket_id: MESSAGE_ATTACHMENTS_BUCKET,
        storage_path: storagePath,
        original_filename: item.file.name.slice(0, 255),
        mime_type: item.resolvedMime,
        file_size_bytes: item.file.size,
        kind: item.kind,
      })
      .select(
        'id, message_id, conversation_id, uploader_id, bucket_id, storage_path, original_filename, mime_type, file_size_bytes, kind, created_at'
      )
      .single();

    if (attErr || !attRow) {
      throw new Error(attErr?.message || 'Impossible d’enregistrer la pièce jointe.');
    }

    uploadedAttachments.push({
      ...(attRow as MessageAttachmentItem),
      signedUrl: await getAttachmentSignedUrl(storagePath),
    });
  }

  return {
    ...(insertedMsg as Omit<ChatMessageItem, 'attachments' | 'receipts'>),
    attachments: uploadedAttachments,
    receipts: [],
  };
}

export async function softDeleteOwnMessage(messageId: string): Promise<void> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { error } = await supabase.rpc('soft_delete_own_message', { _message_id: messageId });
  if (error) {
    throw new Error(error.message || 'Impossible de supprimer ce message.');
  }
}

export async function fetchUnreadChatMessagesCount(currentUserId: string): Promise<number> {
  if (!supabase || !currentUserId) return 0;
  try {
    const { count, error } = await supabase
      .from('conversation_notifications')
      .select('id', { count: 'exact', head: true })
      .eq('recipient_user_id', currentUserId)
      .eq('is_read', false);
    if (error) return 0;
    return count ?? 0;
  } catch {
    return 0;
  }
}

async function invokeConversationDeletionFunction(payload: {
  action: 'delete_message' | 'delete_conversation';
  messageId?: string;
  conversationId?: string;
}): Promise<ConversationDeletionResult> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { data, error } = await supabase.functions.invoke('manage-conversation-deletion', {
    body: payload,
  });
  if (error) {
    const bodyErr =
      data && typeof data === 'object' && 'error' in data
        ? String((data as { error?: unknown }).error ?? '')
        : '';
    throw new Error(
      bodyErr ||
        error.message ||
        'La suppression serveur (manage-conversation-deletion) n’est pas disponible.'
    );
  }
  if (data && typeof data === 'object' && 'error' in data && (data as { error?: unknown }).error) {
    throw new Error(String((data as { error: unknown }).error));
  }
  return data as ConversationDeletionResult;
}

export async function deleteMessageSecure(messageId: string): Promise<ConversationDeletionResult> {
  return invokeConversationDeletionFunction({ action: 'delete_message', messageId });
}

export async function deleteConversationSecure(
  conversationId: string
): Promise<ConversationDeletionResult> {
  return invokeConversationDeletionFunction({
    action: 'delete_conversation',
    conversationId,
  });
}

export async function markConversationRead(conversationId: string): Promise<void> {
  if (!supabase) return;
  await supabase.rpc('mark_conversation_read', { _conversation_id: conversationId });
}

export async function updateConversationPreference(
  conversationId: string,
  userId: string,
  patch: Partial<{ is_favorite: boolean; is_archived: boolean; is_muted: boolean }>
): Promise<void> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { error } = await supabase
    .from('conversation_participants')
    .update(patch)
    .eq('conversation_id', conversationId)
    .eq('user_id', userId);
  if (error) {
    throw new Error(error.message || 'Impossible de mettre à jour la conversation.');
  }
}

export async function blockChatUser(
  blockerId: string,
  blockedUserId: string,
  reason?: string
): Promise<void> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { error } = await supabase.from('user_blocks').upsert(
    {
      blocker_id: blockerId,
      blocked_user_id: blockedUserId,
      reason: reason?.trim().slice(0, 300) || null,
    },
    { onConflict: 'blocker_id,blocked_user_id' }
  );
  if (error) throw new Error(error.message || 'Blocage impossible.');
}

export async function unblockChatUser(blockerId: string, blockedUserId: string): Promise<void> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { error } = await supabase
    .from('user_blocks')
    .delete()
    .eq('blocker_id', blockerId)
    .eq('blocked_user_id', blockedUserId);
  if (error) throw new Error(error.message || 'Déblocage impossible.');
}

export async function fetchMyBlockedUsers(blockerId: string): Promise<UserBlockItem[]> {
  if (!supabase) return [];
  const { data } = await supabase
    .from('user_blocks')
    .select('id, blocker_id, blocked_user_id, reason, created_at')
    .eq('blocker_id', blockerId);
  return (data ?? []) as UserBlockItem[];
}

export async function submitMessageReport(params: {
  reporterId: string;
  reportedUserId?: string | null;
  conversationId?: string | null;
  messageId?: string | null;
  reason: ReportReason;
  details?: string;
}): Promise<void> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { error } = await supabase.from('message_reports').insert({
    reporter_id: params.reporterId,
    reported_user_id: params.reportedUserId ?? null,
    conversation_id: params.conversationId ?? null,
    message_id: params.messageId ?? null,
    reason: params.reason,
    details: params.details?.trim().slice(0, 1000) || null,
  });
  if (error) throw new Error(error.message || 'Impossible d’enregistrer le signalement.');
}

export async function fetchUnreadChatCount(userId: string): Promise<number> {
  if (!supabase) return 0;
  const { count, error } = await supabase
    .from('conversation_notifications')
    .select('id', { count: 'exact', head: true })
    .eq('recipient_user_id', userId)
    .eq('is_read', false);
  if (error) return 0;
  return count ?? 0;
}

export async function fetchConversationNotifications(
  userId: string,
  limit = 20
): Promise<ConversationNotificationItem[]> {
  if (!supabase) return [];
  const { data } = await supabase
    .from('conversation_notifications')
    .select(
      'id, conversation_id, message_id, recipient_user_id, sender_id, preview_text, is_read, read_at, push_queued, created_at'
    )
    .eq('recipient_user_id', userId)
    .order('created_at', { ascending: false })
    .limit(limit);
  return (data ?? []) as ConversationNotificationItem[];
}

// ------------------------------------------------------------------------------
// SUPERVISION ADMINISTRATIVE (SANS ACCÈS AUTOMATIQUE AUX CONVERSATIONS PRIVÉES)
// ------------------------------------------------------------------------------

export async function fetchMessagingSupervisionStats(): Promise<{
  stats: MessagingSupervisionStats | null;
  migrationPending: boolean;
}> {
  if (!supabase) return { stats: null, migrationPending: true };
  const { data, error } = await supabase.rpc('get_messaging_supervision_stats');
  if (error) {
    return { stats: null, migrationPending: isMissingTableError(error) };
  }
  return { stats: (data ?? null) as MessagingSupervisionStats | null, migrationPending: false };
}

export async function fetchMessageReports(limit = 60): Promise<MessageReportItem[]> {
  if (!supabase) return [];
  const { data } = await supabase
    .from('message_reports')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);
  return (data ?? []) as MessageReportItem[];
}

export async function updateMessageReportStatus(params: {
  reportId: string;
  status: ReportStatus;
  adminNote: string;
  resolvedBy: string;
}): Promise<void> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { error } = await supabase
    .from('message_reports')
    .update({
      status: params.status,
      admin_note: params.adminNote.trim().slice(0, 1000) || null,
      resolved_by: params.status === 'resolved' || params.status === 'dismissed' ? params.resolvedBy : null,
      resolved_at:
        params.status === 'resolved' || params.status === 'dismissed'
          ? new Date().toISOString()
          : null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', params.reportId);
  if (error) throw new Error(error.message || 'Mise à jour du signalement impossible.');
}

export async function fetchMessageAccessAuditLogs(limit = 40): Promise<MessageAccessAuditLog[]> {
  if (!supabase) return [];
  const { data } = await supabase
    .from('message_access_audit_logs')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(limit);
  return (data ?? []) as MessageAccessAuditLog[];
}

export async function requestExceptionalMessageAccess(params: {
  reportId: string | null;
  conversationId: string | null;
  justification: string;
}): Promise<string> {
  if (!supabase) throw new Error('Client Supabase non initialisé.');
  const { data, error } = await supabase.rpc('request_exceptional_message_access', {
    _report_id: params.reportId,
    _conversation_id: params.conversationId,
    _justification: params.justification,
  });
  if (error || !data) {
    throw new Error(error?.message || 'Demande d’accès exceptionnel impossible.');
  }
  return String(data);
}
