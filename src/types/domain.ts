export type OfficialRole =
  | 'member'
  | 'patient'
  | 'editor'
  | 'spiritual_responsible'
  | 'administrator';

export type AppRole = 'visitor' | OfficialRole;

export type AccountStatus =
  | 'active'
  | 'suspended'
  | 'pending_verification'
  | 'archived';

export type ThemeMode = 'ivory' | 'dark' | 'auto';
export type DisplayDensity = 'comfortable' | 'compact';
export type SupportedLanguage = 'fr' | 'en' | 'ja' | 'zh' | 'es';

export type ConsentType =
  | 'terms_of_use'
  | 'privacy_policy_apdpvp'
  | 'patient_sensitive_data'
  | 'video_consultation'
  | 'location_share';

export type AppointmentStatus =
  | 'pending'
  | 'accepted'
  | 'postponed'
  | 'refused'
  | 'confirmed'
  | 'awaiting_consultation'
  | 'in_progress'
  | 'completed'
  | 'cancelled'
  | 'no_show';

export type PatientRequestStatus =
  | 'new_request'
  | 'awaiting_review'
  | 'admin_review'
  | 'awaiting_spiritual_decision'
  | 'additional_info_requested'
  | 'awaiting_consultant_reply'
  | 'accepted'
  | 'refused'
  | 'appointment_proposed'
  | 'appointment_confirmed'
  | 'rescheduled'
  | 'consultation_in_progress'
  | 'accompaniment_in_progress'
  | 'consultation_completed'
  | 'cancelled'
  | 'closed';

export type OnlineConsultationStatus =
  | 'awaiting_confirmation'
  | 'confirmed'
  | 'awaiting_consultation'
  | 'in_progress'
  | 'completed'
  | 'cancelled'
  | 'no_show';

export type PreferredContactMode =
  | 'video'
  | 'audio'
  | 'whatsapp'
  | 'in_person'
  | 'remote'
  | 'undecided';

export type ConsultationMode = 'video' | 'audio' | 'whatsapp' | 'in_person' | 'remote';

export type TraditionalBranchKnowledge = 'yes' | 'no' | 'unknown';

export type EditorialValidationStatus =
  | 'draft'
  | 'pending_validation'
  | 'validated'
  | 'scheduled'
  | 'published';

export interface MemberProfile {
  id: string;
  full_name: string | null;
  email: string | null;
  avatar_url: string | null;
  phone: string | null;
  country: string | null;
  city: string | null;
  account_status: AccountStatus;
  profile_completed: boolean;
  auth_provider: string;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
  member_number?: number | null;
}

export interface UserRoleRecord {
  id: string;
  user_id: string;
  role: Exclude<AppRole, 'visitor'> | 'visitor';
  granted_by: string | null;
  created_at: string;
}

export interface UserPreferences {
  id?: string;
  user_id: string;
  language: SupportedLanguage;
  notification_email: boolean;
  notification_push: boolean;
  theme: ThemeMode;
  display_density?: DisplayDensity;
  reduce_animations?: boolean;
  privacy_flags?: {
    show_profile_to_members?: boolean;
    allow_location_share?: boolean;
  };
  version?: number;
  created_at?: string;
  updated_at?: string;
}

export interface UserActivityLog {
  id: string;
  user_id: string;
  activity_type: string;
  description: string;
  ip_address?: string | null;
  created_at: string;
}

export interface UserConsent {
  id?: string;
  user_id: string;
  consent_type: ConsentType;
  consent_version: string;
  accepted: boolean;
  accepted_at: string | null;
  withdrawn_at: string | null;
  created_at?: string;
}

export interface MemberBundle {
  profile: MemberProfile;
  roles: AppRole[];
  roleRecords: UserRoleRecord[];
  preferences: UserPreferences;
  activities: UserActivityLog[];
  consents: UserConsent[];
  migrationPending: boolean;
}

export interface ProfileUpdatePayload {
  full_name: string;
  phone: string | null;
  country: string | null;
  city: string | null;
}

export interface PreferencesUpdatePayload {
  language: SupportedLanguage;
  notification_email: boolean;
  notification_push: boolean;
  theme: ThemeMode;
  display_density?: DisplayDensity;
  reduce_animations?: boolean;
  privacy_flags?: {
    show_profile_to_members?: boolean;
    allow_location_share?: boolean;
  };
}

export type ContentCategory =
  | 'news'
  | 'announcement'
  | 'publication'
  | 'service'
  | 'faq'
  | 'page_section';

export interface SiteContentItem {
  id: string;
  slug: string;
  category: ContentCategory;
  title: string;
  subtitle: string | null;
  body: string;
  image_url: string | null;
  image_storage_path?: string | null;
  show_on_home?: boolean;
  status: EditorialValidationStatus;
  display_order: number;
  created_by: string | null;
  updated_by: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export type EventStatus = 'draft' | 'pending_validation' | 'published' | 'cancelled';

export interface TempleEvent {
  id: string;
  title: string;
  description: string;
  event_date: string;
  location: string;
  capacity: number | null;
  registration_open: boolean;
  status: EventStatus;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export type MediaType = 'photo' | 'video' | 'document';

export type MediaCategory =
  | 'vie_temple'
  | 'ceremonies_evenements'
  | 'activites_communautaires'
  | 'culture_traditions'
  | 'actualites'
  | 'galerie_photo'
  | 'archives';

export type HomeSectionSlot =
  | 'hero_banner'
  | 'hero_papa_eli'
  | 'card_temple'
  | 'card_tradition'
  | 'card_activites'
  | 'card_evenements'
  | 'section_ngombi'
  | 'section_mission'
  | 'featured_gallery';

export interface MediaItem {
  id: string;
  title: string;
  subtitle: string | null;
  description?: string | null;
  description_html?: string | null;
  category?: MediaCategory | null;
  media_type: MediaType;
  media_url: string;
  thumbnail_url: string | null;
  storage_bucket?: string | null;
  storage_path?: string | null;
  thumbnail_storage_path?: string | null;
  original_filename?: string | null;
  mime_type?: string | null;
  file_size_bytes?: number | null;
  alt_text?: string | null;
  status: EditorialValidationStatus;
  display_order: number;
  show_on_home?: boolean;
  home_display_order?: number;
  home_section_slot?: HomeSectionSlot | null;
  published_at?: string | null;
  created_by: string | null;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface SiteFeatureFlag {
  key: string;
  label: string;
  description: string;
  category: string;
  is_enabled: boolean;
  updated_by: string | null;
  updated_at: string;
}

export interface SiteSetting {
  key: string;
  label: string;
  value: string;
  category?: string;
  value_type?: string;
  is_sensitive?: boolean;
  requires_confirmation?: boolean;
  version?: number;
  updated_by: string | null;
  updated_at: string;
}

export interface SiteSettingsHistoryEntry {
  id: string;
  setting_key: string;
  old_value: string | null;
  new_value: string | null;
  version: number;
  changed_by: string | null;
  outcome: 'saved' | 'restored' | 'rejected';
  note: string | null;
  created_at: string;
}

export interface AdminActivityLog {
  id: string;
  actor_id: string | null;
  action_type: string;
  target_table: string | null;
  target_id: string | null;
  summary: string;
  created_at: string;
}

export interface SystemErrorLog {
  id: string;
  user_id: string | null;
  source: string;
  severity: 'info' | 'warning' | 'error' | 'critical';
  message: string;
  resolved: boolean;
  created_at: string;
}

export interface AppNotification {
  id: string;
  recipient_user_id: string | null;
  recipient_role: Exclude<AppRole, 'visitor'> | null;
  title: string;
  body: string;
  priority: 'normal' | 'high' | 'urgent';
  action_url: string | null;
  read_at: string | null;
  created_by: string | null;
  created_at: string;
}

export interface LocationShare {
  id: string;
  user_id: string;
  recipient_role: 'spiritual_responsible';
  latitude: number;
  longitude: number;
  accuracy_meters: number | null;
  purpose: string;
  expires_at: string;
  revoked_at: string | null;
  created_at: string;
}

export interface EventRegistration {
  id: string;
  event_id: string;
  user_id: string;
  status: 'registered' | 'cancelled' | 'attended';
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface SupportRequest {
  id: string;
  user_id: string | null;
  sender_name: string;
  sender_email: string;
  subject: string;
  message: string;
  category: 'contact' | 'assistance' | 'patient_access';
  status: 'open' | 'in_progress' | 'answered' | 'closed';
  admin_response: string | null;
  responded_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface AppointmentItem {
  id: string;
  patient_id: string;
  responsible_id: string | null;
  availability_id: string | null;
  consultation_mode: ConsultationMode;
  preferred_date: string | null;
  motif_summary: string;
  status: AppointmentStatus;
  consultation_status?: OnlineConsultationStatus | null;
  responsible_note: string | null;
  video_room_code: string | null;
  linked_request_id?: string | null;
  proposed_by?: string | null;
  patient_confirmed_at?: string | null;
  consultation_started_at?: string | null;
  consultation_ended_at?: string | null;
  outcome_note?: string | null;
  duration_minutes?: number | null;
  whatsapp_phone?: string | null;
  category_id?: string | null;
  reschedule_requested_at?: string | null;
  reschedule_note?: string | null;
  cancelled_by?: string | null;
  cancellation_reason?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ConsultationCategory {
  id: string;
  slug: string;
  label: string;
  description: string | null;
  default_duration_minutes: number;
  supports_video: boolean;
  supports_audio: boolean;
  supports_whatsapp: boolean;
  is_active: boolean;
  display_order: number;
  updated_by?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface ConsultationPrivateNote {
  id: string;
  request_id: string;
  appointment_id: string | null;
  author_id: string;
  body: string;
  created_at: string;
}

export interface NimaAvailabilitySettings {
  id?: string;
  responsible_id: string;
  timezone: 'Africa/Libreville';
  working_days: number[];
  day_start_time: string;
  day_end_time: string;
  default_duration_minutes: number;
  buffer_minutes: number;
  max_consultations_per_day: number;
  updated_at?: string;
}

export interface NimaBlockedPeriod {
  id: string;
  responsible_id: string;
  start_at: string;
  end_at: string;
  reason: string | null;
  created_at: string;
}

export interface PatientAccompanimentRequest {
  id: string;
  reference_code: string;
  patient_id: string;
  contact_full_name: string;
  contact_phone: string | null;
  whatsapp_phone?: string | null;
  contact_email: string | null;
  contact_city: string | null;
  contact_country: string | null;
  preferred_mode: PreferredContactMode;
  category_id?: string | null;
  category_label?: string | null;
  general_subject: string;
  request_description?: string | null;
  is_bwiti_initiated?: boolean | null;
  knows_traditional_branch?: TraditionalBranchKnowledge | null;
  traditional_branch?: string | null;
  consulted_nima_before?: boolean | null;
  privacy_consent_at?: string | null;
  reschedule_reason?: string | null;
  cancellation_reason?: string | null;
  cancelled_by?: string | null;
  cancelled_at?: string | null;
  status: PatientRequestStatus;
  is_incomplete: boolean;
  duplicate_of_request_id: string | null;
  admin_note: string | null;
  admin_checked_by: string | null;
  admin_checked_at: string | null;
  forwarded_by: string | null;
  forwarded_at: string | null;
  spiritual_decision_by: string | null;
  spiritual_decision_at: string | null;
  spiritual_motif: string | null;
  info_request_origin: 'administration' | 'spiritual_direction' | null;
  info_request_message: string | null;
  patient_reply_message: string | null;
  patient_replied_at: string | null;
  assigned_companion_id: string | null;
  companion_consented_by_patient: boolean;
  linked_appointment_id: string | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface PatientRequestHistoryItem {
  id: string;
  request_id: string;
  actor_id: string | null;
  actor_space: 'patient' | 'administration' | 'spiritual_direction' | 'system';
  previous_status: PatientRequestStatus | null;
  new_status: PatientRequestStatus | null;
  action_type: string;
  visibility: 'all' | 'staff_only';
  public_message: string | null;
  internal_note: string | null;
  created_at: string;
}

export interface ManagedOnlineConsultation {
  id: string;
  patient_id: string;
  patient_name: string;
  responsible_id: string | null;
  availability_id: string | null;
  consultation_mode: ConsultationMode;
  preferred_date: string | null;
  status: AppointmentStatus;
  consultation_status: OnlineConsultationStatus;
  responsible_note: string | null;
  video_room_code: string | null;
  linked_request_id: string | null;
  linked_reference_code: string | null;
  patient_confirmed_at: string | null;
  consultation_started_at: string | null;
  consultation_ended_at: string | null;
  outcome_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface VideoRoomAccessInfo {
  appointment_id: string;
  room_token: string;
  room_code: string;
  participant_role: 'patient' | 'spiritual_responsible';
  consultation_status: OnlineConsultationStatus | AppointmentStatus;
  preferred_date: string | null;
  peer_label: string;
}

export interface WorkflowUserNotification {
  id: string;
  recipient_user_id: string | null;
  recipient_role: string | null;
  notification_type: string;
  title: string;
  body: string;
  target_url: string | null;
  related_entity_type: string | null;
  related_entity_id: string | null;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface AppointmentAvailability {
  id: string;
  responsible_id: string;
  start_at: string;
  end_at: string;
  mode: 'in_person' | 'remote' | 'both';
  is_booked: boolean;
  created_at: string;
}

export interface PatientRecord {
  id: string;
  patient_id: string;
  is_adult_attested: boolean;
  intake_notes: string | null;
  spiritual_guidance: string | null;
  follow_up_instructions: string | null;
  validated_by_responsible: string | null;
  created_at: string;
  updated_at: string;
}

export interface PatientDocument {
  id: string;
  patient_id: string;
  title: string;
  document_type: 'consigne' | 'compte_rendu' | 'piece_jointe';
  storage_path: string;
  authorized_for_patient: boolean;
  uploaded_by: string | null;
  created_at: string;
}

export interface PrivateMessage {
  id: string;
  patient_id: string;
  sender_id: string;
  sender_role: 'patient' | 'spiritual_responsible';
  body: string;
  read_at: string | null;
  created_at: string;
}

export type AdminTaskStatus = 'todo' | 'in_progress' | 'waiting' | 'done' | 'cancelled';

export interface AdminTask {
  id: string;
  task_number?: number | null;
  title: string;
  description: string | null;
  status: AdminTaskStatus;
  priority: 'low' | 'normal' | 'high';
  assigned_to: string | null;
  due_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface UserDeletionImpactCounts {
  accompaniment_requests: number;
  appointments: number;
  private_messages: number;
  chat_messages: number;
  post_comments: number;
  community_reviews: number;
  activity_logs: number;
  patient_records: number;
}

export interface UserDeletionPreview {
  target: {
    id: string;
    full_name: string | null;
    email: string | null;
    account_status: AccountStatus;
    member_number: number | null;
    roles: string[];
    is_direction: boolean;
  };
  impact: UserDeletionImpactCounts;
  totalHistoricalRecords: number;
  hasSensitiveHistory: boolean;
  recommendedMode: 'archive' | 'permanent';
  canProceed: boolean;
  blockingReason: string | null;
  expectedPermanentConfirmation: string;
}

export interface UserDeletionResult {
  ok: boolean;
  mode: 'archive' | 'permanent';
  authBanApplied?: boolean;
  deletedUserId?: string;
  auditRecorded?: boolean;
  failedStoragePaths?: string[];
  warning?: string | null;
}

export interface AdminPlatformMetrics {
  total_profiles: number;
  active_profiles: number;
  new_members_30d?: number;
  patients_count?: number;
  published_contents: number;
  pending_contents: number;
  published_events: number;
  events_completed?: number;
  media_count?: number;
  total_event_registrations: number;
  open_support_requests: number;
  contact_pending_count?: number;
  assistance_requests_count?: number;
  appointments_total_count?: number;
  appointments_pending_count: number;
  appointments_confirmed_count: number;
  unread_notifications_count?: number;
  unresolved_errors_count: number;
  open_tasks_count: number;
}

export interface AdminMemberSummary {
  profile: MemberProfile;
  roles: AppRole[];
}

export type LoginNotificationStatus = 'pending' | 'sent' | 'skipped' | 'failed';
export type LoginEventType =
  | 'signup_email'
  | 'signup_google'
  | 'login_email'
  | 'login_google'
  | 'login'
  | 'signup_login'
  | 'oauth_login'
  | 'test_alert';
export type LoginEventCategory = 'signup' | 'login' | 'test';
export type LoginEventSource = 'server_trigger' | 'server_verified' | 'admin_test';

export interface LoginNotificationEvent {
  id: string;
  user_id: string;
  user_name: string | null;
  user_email: string | null;
  auth_provider: string;
  event_type: LoginEventType;
  event_category?: LoginEventCategory;
  event_source?: LoginEventSource;
  event_status?: string;
  is_admin_login: boolean;
  dedup_key: string;
  recipient_email: string | null;
  notification_status: LoginNotificationStatus;
  provider_name: string | null;
  provider_message_id: string | null;
  error_detail: string | null;
  occurred_at: string;
  sent_at: string | null;
  created_at: string;
}

export interface AuthNotificationStats {
  total_signups: number;
  total_logins: number;
}

export interface LoginAlertServiceStatus {
  available: boolean;
  provider: string;
  apiKeyConfigured: boolean;
  fromConfigured: boolean;
  dashboardUrlConfigured: boolean;
  webhookSecretConfigured?: boolean;
  diagnostic?: string;
}

export type TranslationEntityType = 'site_content' | 'temple_event' | 'media_item';
export type TranslationStatus = 'draft' | 'pending_validation' | 'validated' | 'published';

export interface ContentTranslation {
  id: string;
  entity_type: TranslationEntityType;
  entity_id: string;
  language: SupportedLanguage;
  title: string | null;
  subtitle: string | null;
  body: string | null;
  is_sensitive: boolean;
  status: TranslationStatus;
  translated_by: string | null;
  validated_by: string | null;
  validated_at: string | null;
  created_at: string;
  updated_at: string;
}

export type CommunityTargetType = 'media_item' | 'site_content';
export type CommentStatus = 'visible' | 'hidden' | 'deleted';
export type ReviewStatus = 'pending' | 'approved' | 'rejected' | 'hidden';
export type ReviewContextKey =
  | 'general_experience'
  | 'temple_visit'
  | 'guidance_experience';

export type CommunityNotificationType =
  | 'comment_created'
  | 'comment_reply'
  | 'review_submitted'
  | 'review_approved'
  | 'review_rejected'
  | 'system';

export interface PostEngagementCounts {
  target_id: string;
  like_count: number;
  comment_count: number;
  liked_by_me: boolean;
}

export interface PostComment {
  id: string;
  user_id: string;
  target_type: CommunityTargetType;
  target_id: string;
  parent_comment_id: string | null;
  author_display_name: string;
  author_avatar_url: string | null;
  body: string;
  status: CommentStatus;
  is_edited: boolean;
  edited_at: string | null;
  moderated_by: string | null;
  moderated_at: string | null;
  moderation_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface CommunityReview {
  id: string;
  user_id: string;
  context_key: ReviewContextKey;
  rating: number;
  comment: string;
  author_display_name: string;
  author_avatar_url: string | null;
  status: ReviewStatus;
  moderated_by: string | null;
  moderated_at: string | null;
  moderation_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface CommunityReviewSummary {
  approved_count: number;
  average_rating: number;
  distribution: Record<'1' | '2' | '3' | '4' | '5', number>;
}

export interface CommunityUserNotification {
  id: string;
  notification_number?: number | null;
  recipient_user_id: string | null;
  recipient_role: 'administrator' | 'spiritual_responsible' | null;
  notification_type: CommunityNotificationType;
  title: string;
  body: string;
  target_url: string | null;
  related_entity_type: 'media_item' | 'site_content' | 'post_comment' | 'community_review' | null;
  related_entity_id: string | null;
  is_read: boolean;
  read_at: string | null;
  created_at: string;
}

export interface AdminCommunityTopItem {
  target_type: CommunityTargetType;
  target_id: string;
  title: string;
  count: number;
}

export interface AdminCommunityStats {
  total_likes: number;
  total_comments: number;
  visible_comments: number;
  hidden_comments: number;
  total_reviews: number;
  pending_reviews: number;
  approved_reviews: number;
  rejected_reviews: number;
  average_rating: number;
  top_liked: AdminCommunityTopItem[];
  top_commented: AdminCommunityTopItem[];
}

export type AIProviderName = 'gemini' | 'openai' | 'anthropic';
export type AIConversationType = 'admin_assistant' | 'editorial' | 'analytics';
export type AIUsageFeature = 'admin_chat' | 'editorial' | 'analytics' | 'smart_search';
export type AIKnowledgeCategory =
  | 'institution'
  | 'temple'
  | 'tradition'
  | 'activites'
  | 'evenements'
  | 'reglement'
  | 'faq'
  | 'mediatheque';

export interface AIConversation {
  id: string;
  user_id: string;
  title: string;
  conversation_type: AIConversationType;
  provider: AIProviderName;
  model: string;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface AIMessage {
  id: string;
  conversation_id: string;
  user_id: string;
  role: 'user' | 'assistant';
  content: string;
  suggested_title?: string | null;
  suggested_category?: string | null;
  suggested_html?: string | null;
  source_media_id?: string | null;
  source_content_id?: string | null;
  provider?: AIProviderName | null;
  model?: string | null;
  prompt_tokens?: number | null;
  completion_tokens?: number | null;
  duration_ms?: number | null;
  created_at: string;
}

export interface AIKnowledgeItem {
  id: string;
  title: string;
  category: AIKnowledgeCategory;
  content: string;
  source_url: string | null;
  is_public: boolean;
  is_sensitive_cultural: boolean;
  is_validated: boolean;
  validated_by: string | null;
  validated_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface AIUsageSummary {
  window_days: number;
  total_requests: number;
  error_count: number;
  rate_limited_count: number;
  total_prompt_tokens: number;
  total_completion_tokens: number;
  estimated_cost_usd: number;
  by_feature: Array<{ feature: string; count: number }>;
}

export interface AIServiceStatus {
  available: boolean;
  provider: AIProviderName;
  model: string;
  endpointMode: 'server_proxy' | 'edge_function' | 'unavailable';
  rateLimitPerMinute: number;
  adminRateLimitPerMinute: number;
  configuredProviders: AIProviderName[];
  diagnostic?: string;
}
export interface AuditLogEntry {
  id: string;
  actor_id: string | null;
  actor_roles: string[];
  target_user_id: string | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  previous_value: Record<string, unknown> | null;
  new_value: Record<string, unknown> | null;
  justification: string | null;
  is_exceptional: boolean;
  created_at: string;
}

export type DirectionChangeActionType =
  | 'revoke_direction_role'
  | 'suspend_direction_account'
  | 'archive_direction_account';

export interface DirectionChangeRequest {
  id: string;
  requested_by: string;
  target_user_id: string;
  action_type: DirectionChangeActionType;
  target_role: 'spiritual_responsible' | 'administrator' | null;
  justification: string;
  status: 'pending' | 'approved' | 'rejected' | 'executed';
  reviewed_by: string | null;
  review_note: string | null;
  created_at: string;
  reviewed_at: string | null;
}

export type PatientAccessScope =
  | 'appointments'
  | 'records'
  | 'documents'
  | 'messages'
  | 'location';

export interface PatientCareAssignment {
  id: string;
  patient_id: string;
  assigned_user_id: string;
  allowed_scopes: PatientAccessScope[];
  patient_consented: boolean;
  granted_by: string | null;
  status: 'active' | 'revoked' | 'expired';
  expires_at: string | null;
  revoked_at: string | null;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface PatientAccessRequest {
  id: string;
  actor_id: string;
  patient_id: string;
  requested_scopes: PatientAccessScope[];
  justification: string;
  status: 'pending' | 'approved' | 'denied' | 'expired';
  reviewed_by: string | null;
  review_note: string | null;
  expires_at: string | null;
  created_at: string;
  reviewed_at: string | null;
}
