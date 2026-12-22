export type ConversationType = 'direct' | 'group';
export type ChatMessageType = 'text' | 'image' | 'document' | 'mixed';
export type AttachmentKind = 'image' | 'document' | 'file';
export type MessageDeliveryStatus = 'sending' | 'sent' | 'delivered' | 'read';
export type ReportReason = 'spam' | 'harassment' | 'inappropriate' | 'fraud' | 'other';
export type ReportStatus = 'open' | 'reviewing' | 'resolved' | 'dismissed';

export interface MessagingContact {
  id: string;
  full_name: string;
  avatar_url: string | null;
  primary_role: string;
}

export interface ConversationRow {
  id: string;
  conversation_type: ConversationType;
  direct_key: string | null;
  title: string | null;
  created_by: string | null;
  last_message_at: string | null;
  last_message_preview: string | null;
  last_message_sender_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface ConversationParticipantRow {
  id: string;
  conversation_id: string;
  user_id: string;
  role: 'member' | 'owner';
  is_favorite: boolean;
  is_archived: boolean;
  is_muted: boolean;
  last_read_at: string | null;
  joined_at: string;
}

export interface MessageAttachmentItem {
  id: string;
  message_id: string;
  conversation_id: string;
  uploader_id: string;
  bucket_id: string;
  storage_path: string;
  original_filename: string;
  mime_type: string;
  file_size_bytes: number;
  kind: AttachmentKind;
  created_at: string;
  signedUrl?: string | null;
}

export interface MessageReadReceipt {
  id: string;
  message_id: string;
  conversation_id: string;
  user_id: string;
  delivered_at: string;
  read_at: string | null;
}

export interface ChatMessageItem {
  id: string;
  message_number?: number | null;
  conversation_id: string;
  sender_id: string;
  reply_to_message_id: string | null;
  message_type: ChatMessageType;
  body: string;
  deleted_at: string | null;
  deleted_by: string | null;
  created_at: string;
  updated_at: string;
  attachments: MessageAttachmentItem[];
  receipts: MessageReadReceipt[];
  pending?: boolean;
}

export interface ConversationSummary {
  id: string;
  conversation_type: ConversationType;
  title: string | null;
  last_message_at: string | null;
  last_message_preview: string | null;
  last_message_sender_id: string | null;
  is_favorite: boolean;
  is_archived: boolean;
  is_muted: boolean;
  last_read_at: string | null;
  unread_count: number;
  peer: MessagingContact | null;
  is_blocked_by_me: boolean;
}

export interface ConversationNotificationItem {
  id: string;
  conversation_id: string;
  message_id: string | null;
  recipient_user_id: string;
  sender_id: string | null;
  preview_text: string;
  is_read: boolean;
  read_at: string | null;
  push_queued: boolean;
  created_at: string;
}

export interface UserBlockItem {
  id: string;
  blocker_id: string;
  blocked_user_id: string;
  reason: string | null;
  created_at: string;
}

export interface MessageReportItem {
  id: string;
  reporter_id: string;
  reported_user_id: string | null;
  conversation_id: string | null;
  message_id: string | null;
  reason: ReportReason;
  details: string | null;
  status: ReportStatus;
  admin_note: string | null;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface MessageAccessAuditLog {
  id: string;
  actor_id: string;
  report_id: string | null;
  conversation_id: string | null;
  justification: string;
  status: 'pending_approval' | 'approved_time_limited' | 'denied' | 'expired';
  expires_at: string | null;
  created_at: string;
}

export interface MessagingSupervisionStats {
  total_conversations: number;
  total_messages: number;
  active_users_30d: number;
  open_reports: number;
  total_reports: number;
  total_blocks: number;
  exceptional_access_requests: number;
}

export interface ConversationDeletionResult {
  ok: boolean;
  action: 'delete_message' | 'delete_conversation';
  conversationId: string;
  deletedAttachmentsCount: number;
  storageCleanupStatus: 'none' | 'ok' | 'partial_failure';
  failedStoragePaths: string[];
  warning?: string | null;
}

export type DirectCallType = 'audio' | 'video';

export type DirectCallStatus =
  | 'ringing'
  | 'accepted'
  | 'connecting'
  | 'connected'
  | 'rejected'
  | 'missed'
  | 'busy'
  | 'cancelled'
  | 'ended'
  | 'failed';

export interface DirectCallRow {
  id: string;
  conversation_id: string;
  caller_id: string;
  callee_id: string;
  call_type: DirectCallType;
  status: DirectCallStatus;
  room_token: string;
  started_at: string;
  answered_at: string | null;
  ended_at: string | null;
  ended_by: string | null;
  end_reason: string | null;
  duration_seconds: number | null;
  created_at: string;
  updated_at: string;
}

export interface DirectCallAccessInfo {
  call_id: string;
  conversation_id: string;
  room_token: string;
  call_type: DirectCallType;
  status: DirectCallStatus;
  is_caller: boolean;
  peer_id: string;
  peer_name: string;
  peer_avatar_url: string | null;
}

export interface DirectCallStartResult {
  ok: boolean;
  reason: 'busy' | 'migration_pending' | null;
  call: DirectCallRow | null;
  caller_name: string;
  caller_avatar_url: string | null;
  callee_name: string;
  callee_avatar_url: string | null;
}

export interface ActiveDirectCallInfo {
  call: DirectCallRow;
  is_caller: boolean;
  peer_id: string;
  peer_name: string;
  peer_avatar_url: string | null;
}

