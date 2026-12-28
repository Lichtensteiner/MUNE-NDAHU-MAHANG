import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  isValidPublicSupabaseKey,
  normalizeSupabaseUrl,
} from '../src/config/env';
import {
  extractOAuthErrorFromUrl,
  inspectLinkedAuthMethods,
  sanitizeRedirectPath,
  translateAuthError,
} from '../src/services/authService';
import { slugifyTitle } from '../src/services/adminService';
import { sanitizeMediaOrLocalUrl } from '../src/services/cmsPublicService';
import {
  buildFallbackProfileFromUser,
  sanitizeAvatarUrl,
  sanitizeTextField,
} from '../src/services/memberService';
import { evaluateRouteAccess } from '../src/routes/ProtectedRoute';
import {
  DIRECTION_ROLES,
  getAccessibleSpaces,
  getEffectivePermissions,
  hasPermission,
  isDirectionRole,
  normalizeAppRole,
  normalizeRoleList,
  OFFICIAL_ROLES,
  resolvePostLoginDestination,
  ROLE_PERMISSIONS_MATRIX,
} from '../src/config/permissions';
import {
  createMapProviderAdapter,
  parseValidatedTempleCoords,
} from '../src/services/geolocationService';
import { isPotentiallySecretSettingKey } from '../src/services/settingsService';
import { buildSafeCsvContent, classifySupabaseError } from '../src/services/platformService';
import {
  ONLINE_CONSULTATION_STATUS_META,
  ONLINE_CONSULTATION_STATUS_ORDER,
  PATIENT_REQUEST_STATUS_META,
  PATIENT_REQUEST_STATUS_ORDER,
  canJoinVideoConsultation,
  resolveConsultationStatus,
} from '../src/services/patientWorkflowService';
import {
  REMINDER_OFFSETS_MINUTES,
  REMINDER_TIMEZONE,
  computeExpectedReminders,
  formatGabonDateParts,
  reconcileRemindersOnChange,
} from '../src/services/reminderService';
import {
  evaluatePasswordStrength,
  isWeakPassword,
  registerFormSchema,
  safeEmailSchema,
  safePhoneSchema,
  safeUuidSchema,
  sanitizeExternalHttpsUrl,
  strongPasswordSchema,
  supportRequestSchema,
} from '../src/utils/validation';
import {
  buildOrganizedMediaPath,
  buildSafeStorageObjectPath,
  formatFileSize,
  resolveMimeTypeForUpload,
  validateUploadMetadata,
} from '../src/utils/fileValidation';
import {
  MEDIA_DRAFT_TTL_MS,
  buildMediaDraftStorageKey,
  isValidMediaFormDraft,
  resolveRestoredAdminSection,
} from '../src/utils/mediaDraftStorage';
import {
  buildMediaCategoryBreakdown,
  buildTimeSeriesFromDates,
  resolveDateRange,
} from '../src/services/adminAnalyticsService';
import {
  PWA_DISMISS_COOLDOWN_MS,
  detectIOSDevice,
  isPromptDismissedRecently,
  shouldShowAutoInstallPromptOnPath,
} from '../src/hooks/usePWAInstall';
import { computeUnreferencedPaths } from '../src/services/mediaStorageService';
import {
  DEFAULT_ADMIN_ALERT_EMAIL,
  buildLoginDedupKey,
  classifyAuthEvent,
  formatGabonDateAndTime,
  isValidAlertEmail,
  shouldDispatchLoginAlert,
} from '../src/services/loginNotificationService';
import {
  buildMessageAttachmentPath,
  canDeleteMessage,
  computeMessageDeliveryStatus,
  filterConversationsList,
  mergeMessageIdempotent,
  translateDirectConversationError,
  validateDirectMessageTarget,
  validateMessagingAttachment,
} from '../src/services/messagingService';
import {
  computeMissingTranslations,
  resolveTranslatedFields,
} from '../src/services/translationService';
import { normalizeLanguageCode } from '../src/i18n/config';
import {
  getRichTextPreviewExcerpt,
  normalizeSafeLinkUrl,
  parseSafeRichTextAst,
  plainTextToRichTextHtml,
  richTextToPlainText,
  sanitizeRichTextHtml,
} from '../src/utils/richText';
import { filterEligibleHomeFeaturedMedia } from '../src/services/cmsPublicService';
import {
  groupCommentsIntoThreads,
  isValidCommunityUuid,
  sanitizeCommunityText,
  sanitizePublicDisplayName,
  translateCommunityError,
  validateCommentBody,
  validateReviewInput,
} from '../src/services/communityService';
import {
  parseSearchIntent,
  searchAuthorizedCorpus,
} from '../src/services/smartSearchEngine';
import {
  formatMemberNumber,
  formatMessageNumber,
  formatNotificationNumber,
  formatTaskNumber,
} from '../src/utils/formatters';
import {
  DEFAULT_STUN_SERVERS,
  buildIceServers,
  buildRtcConfiguration,
  formatCallDuration,
  getMediaStreamConstraints,
  hasTurnServers,
  mergeIceServers,
  sanitizeIceServerList,
} from '../src/utils/webrtc';
import {
  DIRECT_CALL_RING_TIMEOUT_MS,
  describeCallLogEntry,
  isActiveCallStatus,
  isTerminalCallStatus,
} from '../src/services/directCallService';
import {
  aggregatePresenceState,
  buildPresencePayload,
  derivePublicPresenceScope,
  formatPresenceCountLabel,
  sanitizePresenceDisplayName,
} from '../src/contexts/PresenceContext';
import type { AIKnowledgeItem, MediaItem, PostComment } from '../src/types/domain';
import type { DirectCallRow } from '../src/types/messaging';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function runTests() {
  // 0. Validation stricte des variables publiques Supabase
  assert.equal(
    normalizeSupabaseUrl('https://ocasrgnvtimqytiqegkc.supabase.co/rest/v1/'),
    'https://ocasrgnvtimqytiqegkc.supabase.co'
  );
  assert.equal(
    normalizeSupabaseUrl('"https://ocasrgnvtimqytiqegkc.supabase.co/rest/v1/"'),
    'https://ocasrgnvtimqytiqegkc.supabase.co'
  );
  assert.equal(
    normalizeSupabaseUrl('ocasrgnvtimqytiqegkc.supabase.co'),
    'https://ocasrgnvtimqytiqegkc.supabase.co'
  );
  assert.equal(normalizeSupabaseUrl('http://ocasrgnvtimqytiqegkc.supabase.co'), '');
  assert.equal(normalizeSupabaseUrl(''), '');
  assert.equal(
    isValidPublicSupabaseKey('postgresql://postgres:pwd@db.example.supabase.co:5432/postgres'),
    false
  );
  assert.equal(isValidPublicSupabaseKey('sb_secret_dummy_value_not_for_browser'), false);
  assert.equal(isValidPublicSupabaseKey('sb_publishable_of292ktG3odTY8huBanGsQ_pqfQEmgg'), true);

  // 1. Vérification des URLs de redirection (protection Open Redirect)
  assert.equal(sanitizeRedirectPath('/espace-membre'), '/espace-membre');
  assert.equal(sanitizeRedirectPath('/espace-membre?tab=profil'), '/espace-membre?tab=profil');
  assert.equal(sanitizeRedirectPath('/espace-client'), '/espace-client');
  assert.equal(sanitizeRedirectPath('https://evil.example/phish'), '/espace-membre');
  assert.equal(sanitizeRedirectPath('//evil.example/phish'), '/espace-membre');
  assert.equal(sanitizeRedirectPath('/connexion'), '/espace-membre');
  assert.equal(sanitizeRedirectPath('/inscription'), '/espace-membre');
  assert.equal(sanitizeRedirectPath(undefined), '/espace-membre');

  // 2. Vérification de la validation stricte des avatars Google (HTTPS uniquement)
  assert.equal(
    sanitizeAvatarUrl('https://lh3.googleusercontent.com/a/avatar123'),
    'https://lh3.googleusercontent.com/a/avatar123'
  );
  assert.equal(sanitizeAvatarUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeAvatarUrl('http://insecure.example/a.png'), null);
  assert.equal(sanitizeAvatarUrl('data:text/html,<script>alert(1)</script>'), null);

  // 3. Vérification de la troncature et nettoyage des champs texte
  assert.equal(sanitizeTextField('  Papa Eli  ', 120), 'Papa Eli');
  assert.equal(sanitizeTextField('   ', 120), null);
  assert.equal(sanitizeTextField('A'.repeat(200), 80)?.length, 80);

  // 4. Traduction des erreurs OAuth et extraction depuis URL
  assert.match(
    translateAuthError(new Error('Unsupported provider: provider is not enabled')),
    /n’est pas encore activée dans votre projet Supabase/
  );
  assert.match(
    translateAuthError(new Error('Unsupported provider: missing OAuth secret')),
    /Client ID ou le Client Secret Google Cloud/
  );
  assert.match(
    translateAuthError(new Error('500: Database error granting user')),
    /202612170002_fix_signin_trigger_and_backfill\.sql/
  );
  assert.match(
    translateAuthError(new Error('Invalid API key')),
    /VITE_SUPABASE_URL|VITE_SUPABASE_ANON_KEY|Clé API Supabase publique invalide/
  );
  assert.match(
    extractOAuthErrorFromUrl('?error=access_denied&error_description=User+cancelled+login', '') ?? '',
    /annulée/
  );
  assert.equal(extractOAuthErrorFromUrl('', ''), null);

  // 5. Construction sécurisée du profil de repli depuis auth.users sans élévation de rôle
  const mockGoogleUser = {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'membre@citrag.ga',
    created_at: '2026-12-17T10:00:00Z',
    last_sign_in_at: '2026-12-17T12:00:00Z',
    app_metadata: { provider: 'google' },
    user_metadata: {
      full_name: 'Jean Ndong',
      picture: 'https://lh3.googleusercontent.com/a/test-photo',
    },
  } as unknown as Parameters<typeof buildFallbackProfileFromUser>[0];

  const fallback = buildFallbackProfileFromUser(mockGoogleUser);
  assert.equal(fallback.id, '11111111-1111-4111-8111-111111111111');
  assert.equal(fallback.full_name, 'Jean Ndong');
  assert.equal(fallback.auth_provider, 'google');
  assert.equal(fallback.account_status, 'active');
  assert.equal(fallback.avatar_url, 'https://lh3.googleusercontent.com/a/test-photo');

  // 6. Vérification structurelle de la migration SQL et des politiques RLS
  const sql = fs.readFileSync(
    path.join(rootDir, 'supabase/migrations/202612170001_google_auth_and_members.sql'),
    'utf8'
  );

  for (const table of [
    'public.profiles',
    'public.user_roles',
    'public.user_preferences',
    'public.user_activity_logs',
    'public.user_consents',
  ]) {
    assert.ok(sql.includes(`CREATE TABLE IF NOT EXISTS ${table}`), `Table manquante : ${table}`);
    assert.ok(
      sql.includes(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`),
      `RLS manquant : ${table}`
    );
  }

  assert.ok(sql.includes('CREATE TRIGGER on_auth_user_created'), 'Trigger on_auth_user_created manquant');
  assert.ok(
    sql.includes('CREATE TRIGGER on_auth_user_signed_in'),
    'Trigger on_auth_user_signed_in manquant'
  );
  assert.ok(sql.includes("VALUES (NEW.id, 'member')"), "Attribution du rôle 'member' requise");
  assert.ok(
    sql.includes('guard_profile_sensitive_columns'),
    'Protection anti-modification account_status requise'
  );
  assert.ok(!sql.includes('DROP TABLE'), 'La migration ne doit jamais détruire de tables existantes');

  // 7. Vérification qu'aucun secret sensible n'est exposé dans .env.example
  const envExample = fs.readFileSync(path.join(rootDir, '.env.example'), 'utf8');
  assert.ok(
    !envExample.includes('service_role'),
    '.env.example ne doit contenir aucune clé service_role'
  );
  assert.ok(
    !envExample.includes('GOCSPX-'),
    '.env.example ne doit contenir aucun secret Google OAuth'
  );

  // 8. Vérification du CMS d'administration, URLs médias et politiques RLS 202612170003
  assert.equal(slugifyTitle('Cérémonie officielle à Ntoum!'), 'ceremonie-officielle-a-ntoum');
  assert.equal(
    sanitizeMediaOrLocalUrl('https://cdn.example.ga/photo.jpg'),
    'https://cdn.example.ga/photo.jpg'
  );
  assert.equal(sanitizeMediaOrLocalUrl('/assets/aistudio/logo.png'), '/assets/aistudio/logo.png');
  assert.equal(sanitizeMediaOrLocalUrl('javascript:alert(1)'), null);

  const adminSql = fs.readFileSync(
    path.join(rootDir, 'supabase/migrations/202612170003_admin_cms_and_features.sql'),
    'utf8'
  );
  for (const table of [
    'public.site_contents',
    'public.temple_events',
    'public.media_items',
    'public.site_features',
    'public.site_settings',
  ]) {
    assert.ok(
      adminSql.includes(`CREATE TABLE IF NOT EXISTS ${table}`),
      `Table admin manquante : ${table}`
    );
    assert.ok(
      adminSql.includes(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`),
      `RLS admin manquant : ${table}`
    );
  }
  assert.ok(
    adminSql.includes("public.has_role(auth.uid(), 'administrator')"),
    'Garde administrator requise'
  );

  // 9. Tests de séparation des 6 rôles (comptes synthétiques) + blocage comptes inactifs
  assert.deepEqual(
    evaluateRouteAccess({ isAuthenticated: false, userRoles: ['visitor'], requiredRoles: ['member'] }),
    { allowed: false, reason: 'unauthenticated' }
  );
  assert.deepEqual(
    evaluateRouteAccess({
      isAuthenticated: true,
      accountStatus: 'suspended',
      userRoles: ['member', 'administrator'],
      requiredRoles: ['member'],
    }),
    { allowed: false, reason: 'account_inactive' }
  );
  // Membre ne peut accéder ni à Patient, ni à Responsable spirituel, ni à Éditeur, ni à Admin
  for (const restricted of [['patient'], ['spiritual_responsible'], ['editor'], ['administrator']] as const) {
    assert.equal(
      evaluateRouteAccess({
        isAuthenticated: true,
        accountStatus: 'active',
        userRoles: ['member'],
        requiredRoles: [...restricted],
      }).reason,
      'insufficient_role'
    );
  }
  // Patient peut accéder à /espace-patient mais pas à /administration ou /espace-direction-spirituelle
  assert.equal(
    evaluateRouteAccess({
      isAuthenticated: true,
      accountStatus: 'active',
      userRoles: ['member', 'patient'],
      requiredRoles: ['patient'],
    }).allowed,
    true
  );
  assert.equal(
    evaluateRouteAccess({
      isAuthenticated: true,
      accountStatus: 'active',
      userRoles: ['member', 'patient'],
      requiredRoles: ['administrator', 'spiritual_responsible'],
    }).reason,
    'insufficient_role'
  );
  // Éditeur peut accéder à /espace-editeur mais pas à /administration ni /espace-patient
  assert.equal(
    evaluateRouteAccess({
      isAuthenticated: true,
      accountStatus: 'active',
      userRoles: ['member', 'editor'],
      requiredRoles: ['editor', 'spiritual_responsible', 'administrator'],
    }).allowed,
    true
  );
  assert.equal(
    evaluateRouteAccess({
      isAuthenticated: true,
      accountStatus: 'active',
      userRoles: ['member', 'editor'],
      requiredRoles: ['patient'],
    }).reason,
    'insufficient_role'
  );
  // Direction (administrator et spiritual_responsible) n'a pas accès automatique à l'espace patient confidentiel sans rôle patient
  assert.equal(
    evaluateRouteAccess({
      isAuthenticated: true,
      accountStatus: 'active',
      userRoles: ['member', 'administrator'],
      requiredRoles: ['patient'],
    }).reason,
    'insufficient_role'
  );
  // Responsable spirituel accède à /espace-direction-spirituelle et /administration
  assert.equal(
    evaluateRouteAccess({
      isAuthenticated: true,
      accountStatus: 'active',
      userRoles: ['member', 'spiritual_responsible'],
      requiredRoles: ['spiritual_responsible'],
    }).allowed,
    true
  );

  // 10. Géolocalisation V1 (Google Maps direct sans API Key + blocage coordonnées non validées)
  assert.equal(
    parseValidatedTempleCoords({ geo_latitude: '0.39', geo_longitude: '9.76', geo_validated: 'false' }),
    null
  );
  assert.equal(
    parseValidatedTempleCoords({ geo_latitude: '', geo_longitude: '', geo_validated: 'true' }),
    null
  );
  assert.equal(
    parseValidatedTempleCoords({ geo_latitude: '95', geo_longitude: '9.76', geo_validated: 'true' }),
    null
  );
  const validCoords = parseValidatedTempleCoords({
    geo_latitude: '0.381234',
    geo_longitude: '9.761234',
    geo_validated: 'true',
  });
  assert.deepEqual(validCoords, { latitude: 0.381234, longitude: 9.761234, validated: true });

  const mapAdapter = createMapProviderAdapter('direct_google_maps');
  assert.ok(
    mapAdapter
      .buildDirectionsUrl(validCoords, { latitude: 0.4, longitude: 9.5, accuracyMeters: 20 }, 'Ntoum')
      .startsWith('https://www.google.com/maps/dir/?api=1&destination=')
  );

  // 11. Blocage des clés secrètes dans site_settings & protection CSV contre l'injection de formules
  assert.equal(isPotentiallySecretSettingKey('stripe_secret_key'), true);
  assert.equal(isPotentiallySecretSettingKey('smtp_password'), true);
  assert.equal(isPotentiallySecretSettingKey('official_name'), false);

  const safeCsv = buildSafeCsvContent(['Nom', 'Note'], [['=CMD()', '@SUM(1,1)']]);
  assert.ok(safeCsv.includes('"\'=CMD()"'));
  assert.ok(safeCsv.includes('"\'@SUM(1,1)"'));

  // 12. Vérification structurelle & sécurité RLS de la migration 202612180001 (préparée, non appliquée sans validation)
  const hardeningSql = fs.readFileSync(
    path.join(rootDir, 'supabase/migrations/202612180001_security_hardening_spaces_settings_geo.sql'),
    'utf8'
  );
  assert.ok(!hardeningSql.includes('DROP TABLE'), '202612180001 ne doit jamais supprimer de tables');
  assert.ok(
    hardeningSql.includes('prevent_last_admin_removal'),
    'Protection anti-suppression du dernier admin requise'
  );
  assert.ok(
    hardeningSql.includes('save_site_setting_with_version'),
    'RPC de contrôle optimiste de version requise'
  );
  assert.ok(
    hardeningSql.includes('get_admin_platform_metrics'),
    'RPC de métriques agrégées réelles requise'
  );
  assert.ok(
    hardeningSql.includes('notifications_select_recipient_only'),
    'Politique anti-fuite Realtime sur notifications requise'
  );
  assert.ok(
    hardeningSql.includes('DROP POLICY IF EXISTS "user_consents_own_all"') &&
      hardeningSql.includes('CREATE POLICY "user_consents_select_own"') &&
      hardeningSql.includes('CREATE POLICY "user_consents_insert_own"') &&
      hardeningSql.includes('CREATE POLICY "user_consents_update_own"') &&
      !/CREATE POLICY[^;]*user_consents[^;]*FOR (DELETE|ALL)/i.test(hardeningSql),
    'Suppression directe sur user_consents interdite (piste APDPVP)'
  );
  // Vérifier que les coordonnées GPS ne sont pas inventées dans le SQL
  assert.ok(
    hardeningSql.includes("('geo_latitude', 'Latitude officielle du temple (décimale, ex. 0.39...)', '', 'geolocation'"),
    'geo_latitude doit rester vide par défaut'
  );
  assert.ok(
    hardeningSql.includes("('geo_validated', 'Coordonnées GPS validées pour publication publique', 'false', 'geolocation'"),
    'geo_validated doit rester false par défaut'
  );

  // 13. Validation stricte Zod (mots de passe 12+, e-mail, téléphone, UUID, URLs externes)
  assert.equal(strongPasswordSchema.safeParse('court1!').success, false);
  assert.equal(strongPasswordSchema.safeParse('Abcdef123!@').success, false); // 11 chars < 12
  assert.equal(strongPasswordSchema.safeParse('sanschiffre!A').success, false);
  assert.equal(strongPasswordSchema.safeParse('SANS_MINUSCULE1!').success, false);
  assert.equal(strongPasswordSchema.safeParse('Citrag!2026Secure').success, false); // contient 'citrag'
  assert.equal(strongPasswordSchema.safeParse('Foret!Gabon#2026Z').success, true);

  assert.equal(safeEmailSchema.safeParse('INVALID').success, false);
  assert.equal(safeEmailSchema.safeParse('  Membre@Citrag.GA ').data, 'membre@citrag.ga');

  assert.equal(safePhoneSchema.safeParse('+241 06 12 34 56').success, true);
  assert.equal(safePhoneSchema.safeParse('<script>alert(1)</script>').success, false);

  assert.equal(safeUuidSchema.safeParse('11111111-1111-4111-8111-111111111111').success, true);
  assert.equal(safeUuidSchema.safeParse("1' OR '1'='1").success, false);

  assert.equal(sanitizeExternalHttpsUrl('https://citrag.ga/contact'), 'https://citrag.ga/contact');
  assert.equal(sanitizeExternalHttpsUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeExternalHttpsUrl('data:text/html,<script>1</script>'), null);
  assert.equal(sanitizeExternalHttpsUrl('http://insecure.example'), null);

  assert.equal(sanitizeRedirectPath('/\\evil.example'), '/espace-membre');
  assert.equal(sanitizeRedirectPath('/espace-membre\r\nLocation: https://evil.example'), '/espace-membre');

  assert.equal(
    registerFormSchema.safeParse({
      fullName: 'Jean Ndong',
      email: 'jean@citrag.ga',
      password: 'weak',
      isAdultAttested: true,
      apdpvpAccepted: true,
    }).success,
    false
  );

  // Vérifier que les chaînes ressemblant à XSS/SQLi restent rejetées ou traitées comme texte brut borné
  assert.equal(
    supportRequestSchema.safeParse({
      senderName: 'Visiteur Test',
      senderEmail: 'visiteur@example.ga',
      subject: 'Demande de contact',
      message: "Bonjour, ceci est un message valide de test d'au moins 10 caractères.",
      category: 'contact',
    }).success,
    true
  );

  // 14. Validation stricte des fichiers uploadés (extensions, taille, path traversal, magic bytes)
  const pdfMagic = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]); // %PDF-1.4
  const pngMagic = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const jpgMagic = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const exeFakeMagic = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]); // MZ executable

  for (const dangerous of ['shell.php', 'vector.svg', 'payload.exe', 'index.html', '../evil.pdf']) {
    const res = validateUploadMetadata({
      bucket: 'patient-docs',
      fileName: dangerous,
      mimeType: dangerous.endsWith('.pdf') ? 'application/pdf' : 'image/svg+xml',
      sizeBytes: 1024,
      headerBytes: pdfMagic,
    });
    assert.equal(res.ok, false, `Le fichier dangereux ${dangerous} aurait dû être refusé`);
  }

  // Faux type MIME (exécutable déguisé en PDF)
  assert.equal(
    validateUploadMetadata({
      bucket: 'patient-docs',
      fileName: 'document.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 2048,
      headerBytes: exeFakeMagic,
    }).ok,
    false
  );

  // Taille excessive (> 10 Mo sur patient-docs)
  assert.equal(
    validateUploadMetadata({
      bucket: 'patient-docs',
      fileName: 'scan.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 11 * 1024 * 1024,
      headerBytes: pdfMagic,
    }).ok,
    false
  );

  // Fichiers légitimes acceptés + chemin UUID sûr isolé au propriétaire
  assert.equal(
    validateUploadMetadata({
      bucket: 'patient-docs',
      fileName: 'compte-rendu.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 4096,
      headerBytes: pdfMagic,
    }).ok,
    true
  );
  assert.equal(
    validateUploadMetadata({
      bucket: 'member-docs',
      fileName: 'photo.png',
      mimeType: 'image/png',
      sizeBytes: 4096,
      headerBytes: pngMagic,
    }).ok,
    true
  );
  assert.equal(
    validateUploadMetadata({
      bucket: 'public-media',
      fileName: 'temple.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 8192,
      headerBytes: jpgMagic,
    }).ok,
    true
  );
  const safePath = buildSafeStorageObjectPath('11111111-1111-4111-8111-111111111111', '.pdf');
  assert.ok(safePath.startsWith('11111111-1111-4111-8111-111111111111/'));
  assert.ok(safePath.endsWith('.pdf'));
  assert.ok(!safePath.includes('..'));

  // 15. Vérification des correctifs SQL 202612180001 (historique old_value, triggers anti-falsification, limites Storage)
  for (const snippet of [
    'v_old_value := v_row.value;',
    'v_old_value := v_setting.value;',
    'guard_patient_record_columns',
    'guard_appointment_sensitive_columns',
    'guard_notification_update_columns',
    'guard_content_editor_publish',
    'chk_site_contents_image_url_safe',
    'chk_media_items_url_safe',
    'file_size_limit',
    'allowed_mime_types',
  ]) {
    assert.ok(
      hardeningSql.includes(snippet),
      `Correctif SQL 202612180001 manquant : ${snippet}`
    );
  }

  // 16. Vérification en-têtes HTTP & CSP Netlify + workflow CI anti-fuite
  const netlifyToml = fs.readFileSync(path.join(rootDir, 'netlify.toml'), 'utf8');
  assert.ok(netlifyToml.includes('Strict-Transport-Security'), 'HSTS manquant dans netlify.toml');
  assert.ok(netlifyToml.includes('Content-Security-Policy'), 'CSP manquante dans netlify.toml');
  assert.ok(netlifyToml.includes('X-Content-Type-Options = "nosniff"'), 'nosniff manquant');
  assert.ok(netlifyToml.includes('X-Frame-Options = "SAMEORIGIN"'), 'X-Frame-Options manquant');

  const ciWorkflow = fs.readFileSync(path.join(rootDir, '.github/workflows/ci-netlify.yml'), 'utf8');
  assert.ok(
    ciWorkflow.includes('grep -rlIE'),
    'Le contrôle anti-secrets CI doit utiliser grep -rlIE pour ne jamais afficher de valeur secrète'
  );

  // 17. Vérification de la configuration PWA sécurisée (zero cache Supabase / routes privées / iOS detection)
  assert.equal(detectIOSDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'), true);
  assert.equal(detectIOSDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 'MacIntel', 5), true);
  assert.equal(detectIOSDevice('Mozilla/5.0 (Linux; Android 14; Pixel 8)', 'Linux armv8l', 5), false);

  const viteConfigContent = fs.readFileSync(path.join(rootDir, 'vite.config.ts'), 'utf8');
  for (const snippet of [
    "manifestFilename: 'manifest.webmanifest'",
    "name: 'MUNE NDAHU MAHANG'",
    "short_name: 'NDAHU MAHANG'",
    "handler: 'NetworkOnly'",
    'supabase\\.co',
    'accounts\\.google\\.com',
    '/^\\/espace-patient/',
    '/^\\/espace-client/',
    '/^\\/espace-responsable/',
    '/^\\/administration/',
    '/^\\/visioconference/',
    "purpose: 'maskable'",
  ]) {
    assert.ok(viteConfigContent.includes(snippet), `Configuration PWA manquante : ${snippet}`);
  }
  assert.ok(netlifyToml.includes("worker-src 'self'"), 'worker-src manquant dans CSP Netlify');
  assert.ok(netlifyToml.includes("manifest-src 'self'"), 'manifest-src manquant dans CSP Netlify');
  assert.ok(netlifyToml.includes('for = "/sw.js"'), 'Règle non-cache /sw.js manquante dans netlify.toml');

  // Déclencheur automatique PWA (cooldown 7 jours & exclusion des pages sensibles)
  const baseNow = 1_766_000_000_000;
  assert.equal(isPromptDismissedRecently(null, baseNow), false);
  assert.equal(isPromptDismissedRecently('invalid', baseNow), false);
  assert.equal(isPromptDismissedRecently(String(baseNow - 60_000), baseNow), true);
  assert.equal(
    isPromptDismissedRecently(String(baseNow - PWA_DISMISS_COOLDOWN_MS - 1), baseNow),
    false
  );
  assert.equal(shouldShowAutoInstallPromptOnPath('/'), true);
  assert.equal(shouldShowAutoInstallPromptOnPath('/temple'), true);
  assert.equal(shouldShowAutoInstallPromptOnPath('/connexion'), false);
  assert.equal(shouldShowAutoInstallPromptOnPath('/espace-patient'), false);
  assert.equal(shouldShowAutoInstallPromptOnPath('/administration'), false);
  assert.equal(shouldShowAutoInstallPromptOnPath('/visioconference/123'), false);

  const publicLayoutContent = fs.readFileSync(
    path.join(rootDir, 'src/layouts/PublicLayout.tsx'),
    'utf8'
  );
  assert.ok(
    publicLayoutContent.includes('<PWAInstallPrompt />'),
    'PWAInstallPrompt doit être monté dans PublicLayout.tsx'
  );

  // 18. Validation médiathèque étendue (GIF magic bytes, PDF, limites par type, chemins organisés, formatFileSize)
  const gif89Magic = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00]); // GIF89a
  assert.equal(
    validateUploadMetadata({
      bucket: 'public-media',
      fileName: 'animation.gif',
      mimeType: 'image/gif',
      sizeBytes: 2048,
      headerBytes: gif89Magic,
    }).ok,
    true
  );
  assert.equal(
    validateUploadMetadata({
      bucket: 'public-media',
      fileName: 'rapport.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 15 * 1024 * 1024, // 15 Mo (< 20 Mo document)
      headerBytes: pdfMagic,
    }).ok,
    true
  );
  assert.equal(
    validateUploadMetadata({
      bucket: 'public-media',
      fileName: 'trop-lourd.jpg',
      mimeType: 'image/jpeg',
      sizeBytes: 12 * 1024 * 1024, // > 10 Mo image
      headerBytes: jpgMagic,
    }).ok,
    false
  );
  assert.equal(
    validateUploadMetadata({
      bucket: 'public-media',
      fileName: 'rapport-trop-lourd.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 22 * 1024 * 1024, // > 20 Mo PDF
      headerBytes: pdfMagic,
    }).ok,
    false
  );
  assert.equal(
    validateUploadMetadata({
      bucket: 'public-media',
      fileName: 'video-trop-lourde.mp4',
      mimeType: 'video/mp4',
      sizeBytes: 55 * 1024 * 1024, // > 50 Mo vidéo
    }).ok,
    false
  );
  const fixedDate = new Date('2026-12-20T10:00:00Z');
  const orgPath = buildOrganizedMediaPath('ceremonies_evenements', 'Cérémonie Ntoum!!.jpg', '.jpg', fixedDate);
  assert.match(orgPath, /^media\/2026\/12\/ceremonies_evenements\/ceremonie-ntoum-[a-f0-9-]+\.jpg$/);
  assert.equal(formatFileSize(512), '512 o');
  assert.equal(formatFileSize(2048), '2.0 Ko');
  assert.equal(formatFileSize(5 * 1024 * 1024), '5.00 Mo');
  assert.equal(formatFileSize(null), '—');

  // 19. Tests purs des agrégations analytiques du tableau de bord administrateur
  const bounds7d = resolveDateRange('7d', undefined, undefined, fixedDate);
  assert.equal(bounds7d.label, '7 derniers jours');
  const ts = buildTimeSeriesFromDates(
    ['2026-12-19T12:00:00Z', '2026-12-19T18:00:00Z', '2026-12-20T09:00:00Z'],
    bounds7d
  );
  assert.ok(ts.length >= 6);
  const totalCount = ts.reduce((acc, p) => acc + p.value, 0);
  assert.equal(totalCount, 3);

  const breakdown = buildMediaCategoryBreakdown([
    { id: '1', category: 'vie_temple' } as never,
    { id: '2', category: 'vie_temple' } as never,
    { id: '3', category: 'archives' } as never,
  ]);
  assert.equal(breakdown.length, 2);
  assert.equal(breakdown[0].key, 'vie_temple');
  assert.equal(breakdown[0].value, 2);

  // 20. Vérification structurelle & sécurité de la migration 202612200001 (additive, RLS Storage, Realtime sûr)
  const mediaSql = fs.readFileSync(
    path.join(rootDir, 'supabase/migrations/202612200001_admin_media_storage_and_analytics.sql'),
    'utf8'
  );
  assert.ok(!mediaSql.includes('DROP TABLE'), '202612200001 ne doit jamais supprimer de tables');
  assert.ok(mediaSql.includes('public_media_update_staff'), 'Politique Storage UPDATE manquante');
  assert.ok(mediaSql.includes('public_media_delete_staff'), 'Politique Storage DELETE manquante');
  assert.ok(mediaSql.includes('get_public_media_storage_usage'), 'RPC usage Storage manquante');
  assert.ok(mediaSql.includes("'image/gif'"), 'MIME image/gif manquant dans 202612200001');
  assert.ok(mediaSql.includes("'application/pdf'"), 'MIME application/pdf manquant dans 202612200001');
  const realtimeSection = mediaSql.slice(mediaSql.indexOf('supabase_realtime'));
  assert.ok(
    !realtimeSection.includes('patient_records') &&
      !realtimeSection.includes('patient_documents') &&
      !realtimeSection.includes('private_messages'),
    'Aucune table clinique confidentielle ne doit être publiée sur supabase_realtime'
  );

  // 21. Politique mot de passe 12+, méthodes liées Google/e-mail, liens recovery et identité C.I.T.R.A.B.
  assert.equal(isWeakPassword('MonPassword!2026'), true);
  assert.equal(isWeakPassword('Xyz!AAAA2026#9'), true); // répétition AAAA
  assert.equal(isWeakPassword('Ndahu!Mahang2026'), true);
  assert.equal(isWeakPassword('Kouam#2026!Foret'), false);

  assert.equal(evaluatePasswordStrength('').score, 0);
  assert.equal(evaluatePasswordStrength('abc123').isStrongEnough, false);
  assert.equal(evaluatePasswordStrength('Kouam#2026!Foret').isStrongEnough, true);
  assert.ok(evaluatePasswordStrength('Kouam#2026!Foret').score >= 3);
  assert.equal(evaluatePasswordStrength('Kouam#2026!ForetVert$9').score, 4);

  assert.deepEqual(inspectLinkedAuthMethods(null), {
    hasGoogleIdentity: false,
    hasEmailIdentity: false,
    providers: [],
  });
  const googleOnly = inspectLinkedAuthMethods({
    app_metadata: { provider: 'google', providers: ['google'] },
    identities: [{ provider: 'google' } as never],
  });
  assert.equal(googleOnly.hasGoogleIdentity, true);
  assert.equal(googleOnly.hasEmailIdentity, false);

  const googleAndEmail = inspectLinkedAuthMethods({
    app_metadata: { provider: 'google', providers: ['google', 'email'] },
    identities: [{ provider: 'google' } as never, { provider: 'email' } as never],
  });
  assert.equal(googleAndEmail.hasGoogleIdentity, true);
  assert.equal(googleAndEmail.hasEmailIdentity, true);

  assert.match(translateAuthError(new Error('otp_expired')), /invalide ou a expiré/);
  assert.match(
    translateAuthError(new Error('weak_password: Password is too weak')),
    /trop faible/
  );
  assert.match(
    translateAuthError(new Error('Auth session missing!')),
    /session de récupération/
  );
  assert.match(
    translateAuthError(new Error('New password should be different from the old password')),
    /différent de l’ancien/
  );
  assert.equal(
    extractOAuthErrorFromUrl('?error=access_denied&error_code=otp_expired', '')?.includes('expiré'),
    true
  );
  assert.equal(sanitizeRedirectPath('/reinitialiser-mot-de-passe'), '/espace-membre');
  assert.equal(shouldShowAutoInstallPromptOnPath('/reinitialiser-mot-de-passe'), false);
  assert.ok(
    viteConfigContent.includes('/^\\/reinitialiser-mot-de-passe/'),
    'La route /reinitialiser-mot-de-passe doit être exclue du fallback SW'
  );

  // Vérification qu'aucune occurrence de C.I.T.R.A.M. ne subsiste dans index.html ou src/
  const collectFiles = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...collectFiles(full));
      else if (/\.(ts|tsx|js|jsx|html|json)$/.test(entry.name)) out.push(full);
    }
    return out;
  };
  const checkedFiles = [path.join(rootDir, 'index.html'), ...collectFiles(path.join(rootDir, 'src'))];
  for (const file of checkedFiles) {
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(
      !/c\.?i\.?t\.?r\.?a\.?m/i.test(text),
      `Sigle erroné C.I.T.R.A.M. détecté dans ${path.relative(rootDir, file)}`
    );
  }

  // Vérification qu'aucune migration SQL n'ajoute de colonne mot de passe à public.profiles
  const migrationsDir = path.join(rootDir, 'supabase/migrations');
  for (const entry of fs.readdirSync(migrationsDir)) {
    if (!entry.endsWith('.sql')) continue;
    const content = fs.readFileSync(path.join(migrationsDir, entry), 'utf8');
    assert.ok(
      !/ALTER TABLE\s+public\.profiles\s+ADD\s+COLUMN[^;]*password/i.test(content),
      `Aucune colonne mot de passe ne doit être ajoutée à public.profiles (${entry})`
    );
  }

  // 22. Suppression confirmation e-mail obligatoire & nouveaux messages de connexion
  assert.equal(
    translateAuthError(new Error('Invalid login credentials')),
    'Adresse e-mail ou mot de passe incorrect.'
  );
  assert.equal(
    translateAuthError(new Error('invalid_credentials')),
    'Adresse e-mail ou mot de passe incorrect.'
  );
  assert.equal(
    translateAuthError(new Error('user_not_found')),
    'Votre compte n’existe pas. Veuillez créer un compte.'
  );
  assert.match(
    translateAuthError({ code: 'email_not_confirmed', message: 'Email not confirmed' }),
    /compte ancien|régularisation/
  );
  assert.equal(
    translateAuthError(new Error('unexpected failure')),
    'Une erreur est survenue. Veuillez réessayer.'
  );
  const authServiceContent = fs.readFileSync(
    path.join(rootDir, 'src/services/authService.ts'),
    'utf8'
  );
  assert.ok(
    !authServiceContent.includes('en attente de confirmation'),
    'L’ancien message de confirmation e-mail ne doit plus figurer dans authService.ts'
  );
  assert.ok(
    !authServiceContent.includes('Confirm email'),
    'authService.ts ne doit plus demander de désactiver Confirm email aux utilisateurs'
  );
  assert.ok(
    authServiceContent.includes('sessionCreated: Boolean(data.session)'),
    'signUpWithEmail doit retourner sessionCreated pour l’accès immédiat'
  );
  const authPageContent = fs.readFileSync(
    path.join(rootDir, 'src/pages/AuthPage.tsx'),
    'utf8'
  );
  assert.ok(
    !authPageContent.includes('Veuillez confirmer votre adresse via le courrier envoyé'),
    'AuthPage ne doit plus imposer la confirmation e-mail avant connexion'
  );
  assert.ok(
    !authPageContent.includes('Confirm email'),
    'AuthPage ne doit plus afficher d’instruction admin Confirm email'
  );
  assert.ok(
    !authPageContent.includes('espace protégé demandé'),
    'AuthPage ne doit plus afficher le message technique de redirection protégée'
  );
  assert.ok(
    !/[^=]\s*\{safeRedirectTo\}/.test(authPageContent) &&
      !/>[^<]*\/espace-client[^<]*</.test(authPageContent),
    'AuthPage ne doit jamais afficher de route interne à l’écran'
  );
  const frLocaleContent = fs.readFileSync(
    path.join(rootDir, 'src/i18n/locales/fr.ts'),
    'utf8'
  );
  assert.ok(
    authPageContent.includes("t('auth.signUpBtn')") &&
      frLocaleContent.includes("signUpBtn: 'Créer un compte'"),
    'Le bouton d’inscription doit afficher « Créer un compte » (via i18n)'
  );
  assert.ok(
    authPageContent.includes("t('auth.signInBtn')") &&
      frLocaleContent.includes("signInBtn: 'Se connecter'"),
    'Le bouton de connexion doit afficher « Se connecter » (via i18n)'
  );
  assert.ok(
    authPageContent.includes('Connexion réussie. Bienvenue dans votre espace.'),
    'AuthPage doit afficher le nouveau message de succès de connexion'
  );
  for (const icon of ['User', 'Lock', 'ShieldCheck', 'LogIn', 'UserPlus', 'KeyRound', 'ArrowLeft']) {
    assert.ok(authPageContent.includes(icon), `Icône Lucide manquante dans AuthPage : ${icon}`);
  }
  assert.ok(
    authPageContent.includes('resolvePostLoginDestination(') &&
      authPageContent.includes('safeRedirectTo'),
    'La redirection interne sécurisée doit être conservée après authentification'
  );

  // Vérification qu'aucun fichier src/ ne bloque sur email_confirmed_at
  for (const file of checkedFiles) {
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(
      !/email_confirmed_at/i.test(text),
      `Aucun blocage artificiel sur email_confirmed_at ne doit exister dans ${path.relative(rootDir, file)}`
    );
  }

  // Vérification de sécurité du script SQL de régularisation des anciens comptes
  const regularizeSql = fs.readFileSync(
    path.join(rootDir, 'supabase/scripts/regularize_unconfirmed_users.sql'),
    'utf8'
  );
  assert.ok(regularizeSql.includes('email_confirmed_at = COALESCE(email_confirmed_at, now())'));
  assert.ok(!/SET\s+confirmed_at\s*=/i.test(regularizeSql), 'Ne doit jamais modifier la colonne générée confirmed_at');
  assert.ok(!/SET\s+encrypted_password\s*=/i.test(regularizeSql), 'Ne doit jamais modifier encrypted_password');
  assert.ok(!/DELETE\s+FROM|DROP\s+TABLE/i.test(regularizeSql), 'Ne doit rien supprimer');
  assert.ok(!/UPDATE\s+public\.user_roles/i.test(regularizeSql), 'Ne doit modifier aucun rôle');

  // 24. Gestion sécurisée de la galerie / médiathèque (partage Storage, modales, RBAC, Realtime)
  const uniqueOnly = computeUnreferencedPaths(
    [
      'media/2026/12/galerie_photo/unique.jpg',
      'media/2026/12/galerie_photo/shared.jpg',
      'media/2026/12/galerie_photo/unique.jpg', // doublon
      'media/../secret.pdf', // path traversal refusé
      '   ', // vide refusé
    ],
    ['media/2026/12/galerie_photo/shared.jpg', 'media/2026/12/galerie_photo/other.jpg']
  );
  assert.deepEqual(uniqueOnly, ['media/2026/12/galerie_photo/unique.jpg']);

  const allShared = computeUnreferencedPaths(
    ['media/2026/12/galerie_photo/cover.png'],
    ['media/2026/12/galerie_photo/cover.png']
  );
  assert.deepEqual(allShared, []);

  const mediaStorageContent = fs.readFileSync(
    path.join(rootDir, 'src/services/mediaStorageService.ts'),
    'utf8'
  );
  assert.ok(
    mediaStorageContent.includes("export const PUBLIC_MEDIA_BUCKET = 'public-media'"),
    'mediaStorageService doit cibler uniquement le bucket public-media'
  );
  assert.ok(
    !mediaStorageContent.includes('member-docs') && !mediaStorageContent.includes('patient-docs'),
    'mediaStorageService ne doit jamais référencer member-docs ou patient-docs'
  );
  assert.ok(
    mediaStorageContent.includes('filterUnreferencedStoragePaths('),
    'mediaStorageService doit vérifier les références partagées avant toute suppression Storage'
  );
  assert.ok(
    mediaStorageContent.includes('skippedSharedFiles'),
    'deleteMediaItemsWithStorage doit signaler les fichiers partagés préservés'
  );
  assert.ok(
    mediaStorageContent.includes(".select('id')") &&
      mediaStorageContent.includes('deletedIds.length === 0'),
    'deleteMediaItemsWithStorage doit détecter un blocage RLS silencieux (0 ligne supprimée)'
  );

  const mediaManagerContent = fs.readFileSync(
    path.join(rootDir, 'src/components/admin/MediaManagerSection.tsx'),
    'utf8'
  );
  assert.ok(
    mediaManagerContent.includes('role="dialog"') &&
      mediaManagerContent.includes('aria-labelledby="media-form-modal-title"'),
    'Le formulaire de modification média doit s’ouvrir dans une modale accessible'
  );
  assert.ok(
    mediaManagerContent.includes('role="alertdialog"') &&
      mediaManagerContent.includes('confirmDeleteItems.slice(0, 5).map') &&
      mediaManagerContent.includes('{item.title}'),
    'La modale de confirmation de suppression doit afficher le titre exact des publications'
  );
  assert.ok(
    mediaManagerContent.includes('<span>Modifier</span>') &&
      mediaManagerContent.includes('<span>Supprimer</span>'),
    'Les actions Modifier et Supprimer doivent être explicitement libellées'
  );
  assert.ok(
    mediaManagerContent.includes('canDelete = true') &&
      mediaManagerContent.includes('{canDelete && ('),
    'MediaManagerSection doit conditionner les actions de suppression à canDelete'
  );

  const adminDashContent = fs.readFileSync(
    path.join(rootDir, 'src/pages/AdminDashboardPage.tsx'),
    'utf8'
  );
  assert.ok(
    adminDashContent.includes('canDelete={isDirection}'),
    'AdminDashboardPage doit réserver la suppression galerie à la direction (administrator et spiritual_responsible)'
  );

  const cmsPublicContent = fs.readFileSync(
    path.join(rootDir, 'src/services/cmsPublicService.ts'),
    'utf8'
  );
  assert.ok(
    cmsPublicContent.includes('alt_text') && cmsPublicContent.includes('fallbackRes'),
    'fetchPublishedMedia doit lire les colonnes étendues avec repli rétrocompatible'
  );

  const publicShellContent = fs.readFileSync(
    path.join(rootDir, 'src/pages/PublicPageShell.tsx'),
    'utf8'
  );
  assert.ok(
    publicShellContent.includes("table: 'media_items'") &&
      publicShellContent.includes('removeChannel'),
    'PublicPageShell doit s’abonner en Realtime à media_items et nettoyer le canal'
  );
  assert.ok(
    publicShellContent.includes('m.alt_text') && publicShellContent.includes('m.description'),
    'PublicPageShell doit utiliser alt_text et description pour la galerie publique'
  );

  // 25. Alertes de connexion administrateur & système multilingue (5 langues + traductions dynamiques)
  assert.equal(isValidAlertEmail('admin@citrag.org'), true);
  assert.equal(isValidAlertEmail('invalide@'), false);
  assert.equal(isValidAlertEmail(''), false);

  assert.deepEqual(
    shouldDispatchLoginAlert({
      alertsEnabled: true,
      recipientEmail: 'ludo.consulting3@gmail.com',
    }),
    { dispatch: true, reason: null }
  );
  assert.deepEqual(
    shouldDispatchLoginAlert({
      alertsEnabled: false,
      recipientEmail: 'ludo.consulting3@gmail.com',
    }),
    { dispatch: false, reason: 'alerts_disabled' }
  );
  assert.deepEqual(
    shouldDispatchLoginAlert({
      alertsEnabled: true,
      recipientEmail: 'pas-un-email',
    }),
    { dispatch: false, reason: 'invalid_recipient_email' }
  );

  const dk1 = buildLoginDedupKey('user-123', 'login', '2026-12-20T10:00:10Z');
  const dk2 = buildLoginDedupKey('user-123', 'login', '2026-12-20T10:01:20Z');
  const dk3 = buildLoginDedupKey('user-123', 'oauth_login', '2026-12-20T10:00:10Z');
  assert.equal(dk1, dk2, 'buildLoginDedupKey doit être déterministe dans la fenêtre de 2 minutes');
  assert.notEqual(dk1, dk3, 'buildLoginDedupKey doit distinguer le type d’événement');

  assert.equal(normalizeLanguageCode('fr-FR'), 'fr');
  assert.equal(normalizeLanguageCode('en-GB'), 'en');
  assert.equal(normalizeLanguageCode('ja-JP'), 'ja');
  assert.equal(normalizeLanguageCode('zh-CN'), 'zh');
  assert.equal(normalizeLanguageCode('es-ES'), 'es');
  assert.equal(normalizeLanguageCode('de-DE'), 'fr', 'Langue inconnue doit retomber sur fr');

  const sampleEntity = { id: 'c1', title: 'Titre FR', subtitle: 'Sous-titre FR', body: 'Texte FR' };
  const resolvedDraft = resolveTranslatedFields(
    sampleEntity,
    'site_content',
    [
      {
        id: 't1',
        entity_type: 'site_content',
        entity_id: 'c1',
        language: 'en',
        title: 'Draft EN',
        subtitle: null,
        body: 'Draft body',
        is_sensitive: true,
        status: 'pending_validation',
        translated_by: 'u1',
        validated_by: null,
        validated_at: null,
        created_at: '',
        updated_at: '',
      },
    ],
    'en'
  );
  assert.equal(resolvedDraft.title, 'Titre FR', 'Une traduction non validée ne doit jamais être exposée');
  assert.equal(resolvedDraft.isTranslated, false);

  const resolvedPub = resolveTranslatedFields(
    sampleEntity,
    'site_content',
    [
      {
        id: 't2',
        entity_type: 'site_content',
        entity_id: 'c1',
        language: 'ja',
        title: '日本語タイトル',
        subtitle: null,
        body: '日本語本文',
        is_sensitive: false,
        status: 'published',
        translated_by: 'u1',
        validated_by: 'u2',
        validated_at: '2026-12-20T10:00:00Z',
        created_at: '',
        updated_at: '',
      },
    ],
    'ja'
  );
  assert.equal(resolvedPub.title, '日本語タイトル');
  assert.equal(resolvedPub.isTranslated, true);

  const missingSummary = computeMissingTranslations(
    [{ entityType: 'site_content', entityId: 'c1', originalTitle: 'Titre FR' }],
    [
      {
        id: 't2',
        entity_type: 'site_content',
        entity_id: 'c1',
        language: 'en',
        title: 'EN',
        subtitle: null,
        body: null,
        is_sensitive: false,
        status: 'published',
        translated_by: null,
        validated_by: null,
        validated_at: null,
        created_at: '',
        updated_at: '',
      },
      {
        id: 't3',
        entity_type: 'site_content',
        entity_id: 'c1',
        language: 'es',
        title: 'ES',
        subtitle: null,
        body: null,
        is_sensitive: true,
        status: 'pending_validation',
        translated_by: null,
        validated_by: null,
        validated_at: null,
        created_at: '',
        updated_at: '',
      },
    ]
  );
  assert.deepEqual(missingSummary[0].missingLanguages, ['ja', 'zh', 'es']);
  assert.equal(missingSummary[0].pendingValidationCount, 1);

  // Contrôles statiques Edge Function, migration SQL 202612210001 et préservation de la marque dans les 5 langues
  const edgeFnContent = fs.readFileSync(
    path.join(rootDir, 'supabase/functions/notify-admin-login/index.ts'),
    'utf8'
  );
  assert.ok(edgeFnContent.includes('auth.getUser'), 'L’Edge Function doit vérifier le JWT appelant');
  assert.ok(edgeFnContent.includes('escapeHtml'), 'L’Edge Function doit échapper les données HTML');
  assert.ok(
    edgeFnContent.includes('Nouvelle connexion – MUNE NDAHU MAHANG'),
    'L’Edge Function doit utiliser l’objet officiel demandé'
  );

  const migration20261221 = fs.readFileSync(
    path.join(rootDir, 'supabase/migrations/202612210001_login_notifications_and_i18n.sql'),
    'utf8'
  );
  assert.ok(
    migration20261221.includes('REVOKE INSERT, UPDATE, DELETE ON public.login_notification_events'),
    'La migration doit révoquer les écritures clientes sur login_notification_events'
  );
  assert.ok(
    migration20261221.includes('enforce_sensitive_translation_validation'),
    'La migration doit imposer la validation humaine pour les contenus spirituels sensibles'
  );

  for (const langCode of ['fr', 'en', 'ja', 'zh', 'es']) {
    const dict = fs.readFileSync(
      path.join(rootDir, `src/i18n/locales/${langCode}.ts`),
      'utf8'
    );
    assert.ok(dict.includes('MUNE NDAHU MAHANG'), `MUNE NDAHU MAHANG doit être préservé en ${langCode}`);
    assert.ok(dict.includes('C.I.T.R.A.B.'), `C.I.T.R.A.B. doit être préservé en ${langCode}`);
  }

  // Vérification qu'aucune clé RESEND_API_KEY n'est référencée dans src/
  const walkSrcFiles = (dir: string): string[] => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    return entries.flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return walkSrcFiles(full);
      return /\.(ts|tsx|js|jsx)$/.test(entry.name) ? [full] : [];
    });
  };
  for (const filePath of walkSrcFiles(path.join(rootDir, 'src'))) {
    const content = fs.readFileSync(filePath, 'utf8');
    assert.ok(
      !content.includes('VITE_RESEND_API_KEY') && !content.includes('re_live_'),
      `Clé Resend potentiellement exposée côté client dans ${filePath}`
    );
  }

  // 26. Correctif Android PWA (retour galerie photo sans redirection ni perte du formulaire)
  assert.equal(resolveMimeTypeForUpload('photo.jpg', ''), 'image/jpeg');
  assert.equal(resolveMimeTypeForUpload('photo.JPG', 'image/jpg'), 'image/jpeg');
  assert.equal(resolveMimeTypeForUpload('photo.png', ''), 'image/png');
  assert.equal(resolveMimeTypeForUpload('photo.webp', ''), 'image/webp');
  assert.equal(resolveMimeTypeForUpload('script.exe', ''), '', 'Extension interdite ne doit jamais être inférée');

  // JPG / PNG / WEBP magic bytes avec grande taille autorisée (< 10 Mo)
  const webpMagic = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00,
    0x57, 0x45, 0x42, 0x50,
  ]);
  assert.equal(
    validateUploadMetadata({
      bucket: 'public-media',
      fileName: 'haute-res.webp',
      mimeType: resolveMimeTypeForUpload('haute-res.webp', ''),
      sizeBytes: 9 * 1024 * 1024,
      headerBytes: webpMagic,
    }).ok,
    true
  );

  assert.equal(
    resolveRestoredAdminSection('media', 'overview', ['overview', 'media', 'settings']),
    'media'
  );
  assert.equal(
    resolveRestoredAdminSection(null, 'media', ['overview', 'media', 'settings']),
    'media'
  );
  assert.equal(
    resolveRestoredAdminSection('invalid_section', 'also_invalid', ['overview', 'media']),
    'overview'
  );

  const draftNow = 1_766_200_000_000;
  assert.ok(buildMediaDraftStorageKey('admin-1').includes('admin-1'));
  assert.equal(
    isValidMediaFormDraft(
      {
        formOpen: true,
        editingItemId: null,
        title: 'Photo test Android',
        description: 'Description sauvegardée',
        category: 'galerie_photo',
        mediaType: 'photo',
        publishedAt: '2026-12-20T12:00',
        status: 'draft',
        altText: 'Texte alt',
        displayOrder: '0',
        lastSelectedFileName: 'IMG_2026.jpg',
        lastSelectedFileSize: 2048000,
        updatedAt: draftNow - 1000,
      },
      draftNow
    ),
    true
  );
  assert.equal(
    isValidMediaFormDraft(
      {
        formOpen: true,
        editingItemId: null,
        title: 'Expiré',
        description: '',
        category: 'galerie_photo',
        mediaType: 'photo',
        publishedAt: '',
        status: 'draft',
        altText: '',
        displayOrder: '0',
        lastSelectedFileName: null,
        lastSelectedFileSize: null,
        updatedAt: draftNow - MEDIA_DRAFT_TTL_MS - 1,
      },
      draftNow
    ),
    false
  );

  const authCtxContent = fs.readFileSync(
    path.join(rootDir, 'src/contexts/AuthContext.tsx'),
    'utf8'
  );
  assert.ok(
    authCtxContent.includes('loadedUserIdRef') &&
      authCtxContent.includes("event === 'TOKEN_REFRESHED' && isSameLoadedUser"),
    'AuthContext doit ignorer le démontage bloquant sur TOKEN_REFRESHED pour le même utilisateur'
  );

  const protectedRouteContent = fs.readFileSync(
    path.join(rootDir, 'src/routes/ProtectedRoute.tsx'),
    'utf8'
  );
  assert.ok(
    protectedRouteContent.includes('if (loading || (user && !rolesLoaded))') &&
      protectedRouteContent.includes('${location.pathname}${location.search}'),
    'ProtectedRoute doit éviter le démontage sur memberLoading silencieux et préserver la query string'
  );

  const mediaManagerUpdated = fs.readFileSync(
    path.join(rootDir, 'src/components/admin/MediaManagerSection.tsx'),
    'utf8'
  );
  assert.ok(
    mediaManagerUpdated.includes("e.target.value = '';") &&
      mediaManagerUpdated.includes('saveMediaFormDraft') &&
      mediaManagerUpdated.includes('previewUrlRef') &&
      mediaManagerUpdated.includes('pendingEditingItemIdRef'),
    'MediaManagerSection doit réinitialiser input file, persister le brouillon et isoler le cleanup au démontage'
  );

  // 27. Vérification routage SPA Vercel & retour Google OAuth (anti-404 /espace-client)
  const vercelJsonRaw = fs.readFileSync(path.join(rootDir, 'vercel.json'), 'utf8');
  const vercelConfig = JSON.parse(vercelJsonRaw) as {
    trailingSlash?: boolean;
    rewrites?: Array<{ source: string; destination: string }>;
    headers?: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
  };
  assert.equal(vercelConfig.trailingSlash, false, 'vercel.json doit désactiver trailingSlash pour préserver /espace-client');
  assert.ok(
    Array.isArray(vercelConfig.rewrites) &&
      vercelConfig.rewrites.some((r) => r.destination === '/index.html'),
    'vercel.json doit réécrire les routes SPA vers /index.html'
  );
  const spaRewrite = vercelConfig.rewrites!.find((r) => r.destination === '/index.html')!;
  const rewriteRegex = new RegExp(`^${spaRewrite.source}$`);
  for (const spaPath of [
    '/espace-client',
    '/espace-membre',
    '/espace-patient',
    '/administration',
    '/connexion',
    '/inscription',
    '/reinitialiser-mot-de-passe',
    '/temple',
  ]) {
    assert.ok(rewriteRegex.test(spaPath), `La règle de réécriture Vercel doit couvrir ${spaPath}`);
  }
  for (const staticPath of ['/assets/index-abc.js', '/sw.js', '/registerSW.js', '/manifest.webmanifest', '/api/health']) {
    assert.ok(!rewriteRegex.test(staticPath), `La règle de réécriture Vercel doit exclure ${staticPath}`);
  }
  const globalHeaders = vercelConfig.headers?.find((h) => h.source === '/(.*)')?.headers ?? [];
  for (const requiredHeader of ['Strict-Transport-Security', 'X-Content-Type-Options', 'X-Frame-Options', 'Content-Security-Policy']) {
    assert.ok(
      globalHeaders.some((h) => h.key === requiredHeader),
      `En-tête de sécurité manquant dans vercel.json : ${requiredHeader}`
    );
  }
  assert.ok(
    vercelConfig.headers?.some((h) => h.source === '/sw.js'),
    'Règle no-cache /sw.js manquante dans vercel.json'
  );

  const appRoutesContent = fs.readFileSync(path.join(rootDir, 'src/routes/AppRoutes.tsx'), 'utf8');
  assert.ok(appRoutesContent.includes('path="/espace-client"'), 'La route /espace-client doit exister dans AppRoutes.tsx');
  assert.ok(
    authServiceContent.includes('const redirectTo = `${window.location.origin}${safePath}`;'),
    'signInWithGoogle doit calculer redirectTo dynamiquement depuis window.location.origin'
  );
  const supabaseClientContent = fs.readFileSync(path.join(rootDir, 'src/services/supabaseClient.ts'), 'utf8');
  for (const flag of ['persistSession: true', 'autoRefreshToken: true', 'detectSessionInUrl: true']) {
    assert.ok(supabaseClientContent.includes(flag), `Option Supabase Auth manquante : ${flag}`);
  }
  assert.equal(sanitizeRedirectPath('https://evil.example/phish'), '/espace-membre');
  assert.equal(sanitizeRedirectPath('//evil.example/phish'), '/espace-membre');
  assert.equal(sanitizeRedirectPath('/connexion?recovery=1'), '/espace-membre');
  assert.equal(sanitizeRedirectPath('/administration?section=media'), '/administration?section=media');

  // 28. Médiathèque centralisée, éditeur de texte riche sécurisé & page d'accueil dynamique
  const unsafeRichSample =
    '<h2>LA HARPE SACRÉE</h2><script>alert(1)</script><style>body{display:none}</style><iframe src="https://evil.example"></iframe>' +
    '<h3 data-align="center" onclick="alert(2)">Présentation</h3>' +
    '<p data-align="justify">La <b>harpe sacrée</b> occupe une <i>place</i> <u>importante</u> dans le <a href="https://citrag.ga/harpe">Bwiti</a> et <a href="javascript:alert(3)">lien bloqué</a> et <a href="data:text/html,xss">data bloqué</a>.</p>' +
    '<ul><li>La transmission des traditions.</li><li>La mémoire ancestrale.</li><li>L’unité et le partage.</li></ul>';
  const cleanedRich = sanitizeRichTextHtml(unsafeRichSample);
  assert.ok(!cleanedRich.toLowerCase().includes('<script'), 'Les balises script doivent être supprimées');
  assert.ok(!cleanedRich.toLowerCase().includes('<style'), 'Les balises style doivent être supprimées');
  assert.ok(!cleanedRich.toLowerCase().includes('<iframe'), 'Les balises iframe doivent être supprimées');
  assert.ok(!cleanedRich.toLowerCase().includes('onclick'), 'Les attributs événementiels doivent être supprimés');
  assert.ok(!cleanedRich.toLowerCase().includes('javascript:'), 'Les liens javascript: doivent être bloqués');
  assert.ok(!cleanedRich.toLowerCase().includes('data:text/html'), 'Les liens data: doivent être bloqués');
  assert.ok(cleanedRich.includes('<h2>LA HARPE SACRÉE</h2>'), 'Le titre H2 doit être préservé');
  assert.ok(cleanedRich.includes('<h3 data-align="center">Présentation</h3>'), 'L’alignement H3 doit être préservé');
  assert.ok(cleanedRich.includes('<strong>harpe sacrée</strong>'), 'b doit être normalisé en strong');
  assert.ok(cleanedRich.includes('<em>place</em>'), 'i doit être normalisé en em');
  assert.ok(cleanedRich.includes('<u>importante</u>'), 'u doit être préservé');
  assert.ok(cleanedRich.includes('<ul><li>La transmission des traditions.</li>'), 'Les listes à puces doivent être préservées');
  assert.ok(cleanedRich.includes('href="https://citrag.ga/harpe"'), 'Les liens HTTPS valides doivent être préservés');

  const ast = parseSafeRichTextAst(cleanedRich);
  assert.ok(ast.length >= 4, 'L’AST doit structurer les blocs sans HTML brut');

  const plainExcerpt = richTextToPlainText(cleanedRich);
  assert.ok(!plainExcerpt.includes('<') && !plainExcerpt.includes('>'), 'La conversion texte brut ne doit contenir aucune balise HTML');
  const shortExcerpt = getRichTextPreviewExcerpt(cleanedRich, 90);
  assert.ok(!shortExcerpt.includes('<') && !shortExcerpt.includes('>'), 'L’extrait ne doit contenir aucune balise HTML');
  assert.ok(shortExcerpt.length <= 91, 'L’extrait doit respecter la longueur maximale');

  const exactHarpeHtml =
    '<h2>LA HARPE SACRÉE</h2><h3>Présentation</h3><p>La harpe sacrée occupe une place importante dans les traditions et les cérémonies du Bwiti.</p>' +
    '<h3>Signification spirituelle</h3><p>Elle accompagne les chants et les moments de communion spirituelle.</p>' +
    '<p>Ses principales dimensions symboliques :</p><ul><li>La transmission des traditions.</li><li>La mémoire ancestrale.</li><li>L’unité et le partage.</li></ul>';
  assert.equal(sanitizeRichTextHtml(exactHarpeHtml), exactHarpeHtml, 'L’exemple LA HARPE SACRÉE doit être préservé à l’identique');
  assert.equal(plainTextToRichTextHtml('Premier\n\nDeuxième'), '<p>Premier</p><p>Deuxième</p>');
  assert.equal(normalizeSafeLinkUrl('javascript:alert(1)'), null);
  assert.equal(normalizeSafeLinkUrl('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(normalizeSafeLinkUrl('/temple'), '/temple');
  assert.equal(normalizeSafeLinkUrl('https://citrag.ga/evenements'), 'https://citrag.ga/evenements');

  // Filtrage strict des médias mis en avant sur la page d'accueil
  const nowMs = Date.parse('2026-12-21T12:00:00Z');
  const baseMedia = (overrides: Partial<MediaItem> & Pick<MediaItem, 'id' | 'title' | 'media_url' | 'status'>): MediaItem => ({
    subtitle: null,
    description: null,
    category: 'vie_temple',
    media_type: 'photo',
    thumbnail_url: null,
    alt_text: null,
    display_order: 0,
    published_at: null,
    created_by: null,
    updated_by: null,
    created_at: '2026-12-19T00:00:00Z',
    updated_at: '2026-12-19T00:00:00Z',
    ...overrides,
  });
  const sampleHomeItems: MediaItem[] = [
    baseMedia({
      id: 'h-second',
      title: 'Deuxième',
      media_url: 'https://cdn.example.com/2.jpg',
      status: 'published',
      show_on_home: true,
      home_display_order: 2,
      published_at: '2026-12-20T00:00:00Z',
    }),
    baseMedia({
      id: 'h-first',
      title: 'Premier',
      media_url: '/src/assets/images/ntoum_sanctuary_pavilion_1797515991533.jpg',
      status: 'published',
      show_on_home: true,
      home_display_order: 1,
      published_at: '2026-12-19T00:00:00Z',
    }),
    baseMedia({
      id: 'h-draft',
      title: 'Brouillon',
      media_url: 'https://cdn.example.com/draft.jpg',
      status: 'draft',
      show_on_home: true,
      home_display_order: 0,
    }),
    baseMedia({
      id: 'h-pending',
      title: 'En attente',
      media_url: 'https://cdn.example.com/pending.jpg',
      status: 'pending_validation',
      show_on_home: true,
      home_display_order: 0,
    }),
    baseMedia({
      id: 'h-hidden',
      title: 'Masqué accueil',
      media_url: 'https://cdn.example.com/hidden.jpg',
      status: 'published',
      show_on_home: false,
      home_display_order: 0,
    }),
    baseMedia({
      id: 'h-future',
      title: 'Futur',
      media_url: 'https://cdn.example.com/future.jpg',
      status: 'published',
      show_on_home: true,
      home_display_order: 0,
      published_at: '2027-01-01T00:00:00Z',
    }),
    baseMedia({
      id: 'h-xss',
      title: 'URL dangereuse',
      media_url: 'javascript:alert(1)',
      status: 'published',
      show_on_home: true,
      home_display_order: 0,
    }),
  ];
  const eligibleHome = filterEligibleHomeFeaturedMedia(sampleHomeItems, nowMs);
  assert.deepEqual(
    eligibleHome.map((item) => item.id),
    ['h-first', 'h-second'],
    'Seuls les médias publiés, non futurs, sûrs et show_on_home=true doivent apparaître dans l’ordre'
  );

  // Vérification de la migration SQL 202612220001 (schéma, RLS sans DELETE éditeur, 8 slots accueil)
  const mediaHomeMigration = fs.readFileSync(
    path.join(rootDir, 'supabase/migrations/202612220001_media_home_featured_and_richtext.sql'),
    'utf8'
  );
  for (const col of ['description_html', 'show_on_home', 'home_display_order', 'home_section_slot', '/src/assets/%']) {
    assert.ok(mediaHomeMigration.includes(col), `Élément manquant dans la migration 202612220001 : ${col}`);
  }
  const mediaDeleteBlock = mediaHomeMigration.match(
    /CREATE POLICY "media_items_delete_admin_responsible"[\s\S]*?;/
  )?.[0];
  assert.ok(mediaDeleteBlock, 'Politique media_items_delete_admin_responsible manquante');
  assert.ok(!mediaDeleteBlock.includes('editor'), 'Le rôle editor ne doit pas pouvoir supprimer dans media_items');
  const storageDeleteBlock = mediaHomeMigration.match(
    /CREATE POLICY "public_media_delete_admin_responsible"[\s\S]*?;/
  )?.[0];
  assert.ok(storageDeleteBlock, 'Politique public_media_delete_admin_responsible manquante');
  assert.ok(!storageDeleteBlock.includes('editor'), 'Le rôle editor ne doit pas pouvoir supprimer dans storage.objects');
  for (const slot of [
    'hero_banner',
    'hero_papa_eli',
    'card_temple',
    'card_tradition',
    'card_activites',
    'card_evenements',
    'section_ngombi',
    'section_mission',
  ]) {
    assert.ok(mediaHomeMigration.includes(`'${slot}'`), `Slot d’accueil manquant dans la migration : ${slot}`);
  }

  // Vérification du rendu sans dangerouslySetInnerHTML et du câblage UI
  const richRendererContent = fs.readFileSync(
    path.join(rootDir, 'src/components/RichTextRenderer.tsx'),
    'utf8'
  );
  const richRendererCodeOnly = richRendererContent
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  assert.ok(
    !richRendererCodeOnly.includes('dangerouslySetInnerHTML'),
    'RichTextRenderer ne doit jamais utiliser dangerouslySetInnerHTML'
  );
  const mediaManagerUiContent = fs.readFileSync(
    path.join(rootDir, 'src/components/admin/MediaManagerSection.tsx'),
    'utf8'
  );
  assert.ok(mediaManagerUiContent.includes('RichTextEditor'), 'MediaManagerSection doit intégrer RichTextEditor');
  assert.ok(
    mediaManagerUiContent.includes('Afficher cette publication sur la page d’accueil'),
    'MediaManagerSection doit proposer la case Afficher cette publication sur la page d’accueil'
  );
  assert.ok(
    mediaManagerUiContent.includes('Centraliser les images de l’accueil'),
    'MediaManagerSection doit proposer la centralisation des images de l’accueil'
  );
  const publicPageShellHomeContent = fs.readFileSync(
    path.join(rootDir, 'src/pages/PublicPageShell.tsx'),
    'utf8'
  );
  assert.ok(publicPageShellHomeContent.includes('fetchHomeFeaturedMedia'), 'PublicPageShell doit charger les médias mis en avant');
  assert.ok(publicPageShellHomeContent.includes('RichTextRenderer'), 'PublicPageShell doit utiliser RichTextRenderer');
  assert.ok(
    publicPageShellHomeContent.includes("page === 'accueil'") && publicPageShellHomeContent.includes("table: 'media_items'"),
    'PublicPageShell doit synchroniser l’accueil en temps réel avec media_items'
  );

  // 29. Système communautaire complet (J'aime, Commentaires, Avis validés, Notifications & RLS)
  assert.equal(isValidCommunityUuid('11111111-2222-3333-4444-555555555555'), true);
  assert.equal(isValidCommunityUuid('1'), false);
  assert.equal(isValidCommunityUuid('not-a-uuid'), false);

  assert.equal(sanitizeCommunityText('<b>Bonjour</b>\u0000 monde'), 'Bonjour monde');
  assert.equal(sanitizePublicDisplayName('membre@example.com'), 'Membre de la communauté');
  assert.equal(sanitizePublicDisplayName('Jean M.'), 'Jean M.');

  assert.equal(validateCommentBody(' ').valid, false);
  assert.equal(validateCommentBody('a').valid, false);
  assert.equal(validateCommentBody('Merci pour ce partage lumineux.').valid, true);

  assert.equal(
    validateReviewInput({
      rating: 0,
      comment: 'Très bon accueil au temple de Ntoum.',
      contextKey: 'general_experience',
    }).valid,
    false
  );
  assert.equal(
    validateReviewInput({
      rating: 5,
      comment: 'Court',
      contextKey: 'general_experience',
    }).valid,
    false
  );
  assert.equal(
    validateReviewInput({
      rating: 5,
      comment: 'Très bel accueil et respect profond de la tradition.',
      contextKey: 'general_experience',
      displayName: 'privé@example.com',
    }).valid,
    false
  );
  const validReviewCheck = validateReviewInput({
    rating: 5,
    comment: 'Très bel accueil et respect profond de la tradition.',
    contextKey: 'temple_visit',
    displayName: 'Marcel B.',
  });
  assert.equal(validReviewCheck.valid, true);
  assert.equal(validReviewCheck.rating, 5);
  assert.equal(validReviewCheck.displayName, 'Marcel B.');

  const mkComment = (id: string, parent_comment_id: string | null, created_at: string): PostComment => ({
    id,
    user_id: 'u1',
    target_type: 'media_item',
    target_id: '11111111-2222-3333-4444-555555555555',
    parent_comment_id,
    author_display_name: 'Membre',
    author_avatar_url: null,
    body: `Message ${id}`,
    status: 'visible',
    is_edited: false,
    edited_at: null,
    moderated_by: null,
    moderated_at: null,
    moderation_note: null,
    created_at,
    updated_at: created_at,
  });
  const threaded = groupCommentsIntoThreads([
    mkComment('root-1', null, '2026-12-21T10:00:00Z'),
    mkComment('reply-2', 'root-1', '2026-12-21T10:05:00Z'),
    mkComment('reply-1', 'root-1', '2026-12-21T10:02:00Z'),
  ]);
  assert.equal(threaded.length, 1);
  assert.deepEqual(
    threaded[0].replies.map((r) => r.id),
    ['reply-1', 'reply-2'],
    'Les réponses doivent être triées chronologiquement sous leur commentaire parent'
  );

  assert.ok(translateCommunityError(new Error('AUTH_REQUIRED')).includes('connecter'));
  assert.ok(
    translateCommunityError(new Error('Veuillez patienter quelques instants')).includes('patienter')
  );

  // Vérification de la migration SQL 202612230001
  const communitySql = fs.readFileSync(
    path.join(rootDir, 'supabase/migrations/202612230001_community_system.sql'),
    'utf8'
  );
  for (const requiredToken of [
    'CREATE TABLE IF NOT EXISTS public.post_likes',
    'CREATE TABLE IF NOT EXISTS public.post_comments',
    'CREATE TABLE IF NOT EXISTS public.community_reviews',
    'CREATE TABLE IF NOT EXISTS public.user_notifications',
    'CONSTRAINT uq_post_likes_user_target UNIQUE',
    'CONSTRAINT uq_community_reviews_user_context UNIQUE',
    'rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5)',
    'FUNCTION public.toggle_post_like',
    'FUNCTION public.get_post_engagement_counts',
    'FUNCTION public.get_community_review_summary',
    'FUNCTION public.get_admin_community_stats',
    'ALTER TABLE public.post_likes ENABLE ROW LEVEL SECURITY',
    'ALTER TABLE public.post_comments ENABLE ROW LEVEL SECURITY',
    'ALTER TABLE public.community_reviews ENABLE ROW LEVEL SECURITY',
    'ALTER TABLE public.user_notifications ENABLE ROW LEVEL SECURITY',
    "NEW.status := 'pending';",
    'v_recent_count >= 5',
  ]) {
    assert.ok(
      communitySql.includes(requiredToken),
      `Élément manquant dans la migration communautaire 202612230001 : ${requiredToken}`
    );
  }
  assert.ok(
    !/CREATE POLICY[\s\S]*ON public\.user_notifications FOR INSERT/i.test(communitySql),
    'user_notifications ne doit pas autoriser l’insertion directe par les clients'
  );

  // Vérification anti-XSS et câblage UI des composants communautaires
  for (const relPath of [
    'src/components/community/PostReactionBar.tsx',
    'src/components/community/PostCommentsSection.tsx',
    'src/components/community/CommunityReviewsSection.tsx',
    'src/components/admin/CommunityManagerSection.tsx',
    'src/components/admin/CommunityNotificationsPanel.tsx',
  ]) {
    const content = fs
      .readFileSync(path.join(rootDir, relPath), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    assert.ok(
      !content.includes('dangerouslySetInnerHTML'),
      `${relPath} ne doit jamais utiliser dangerouslySetInnerHTML`
    );
  }
  assert.ok(
    publicPageShellHomeContent.includes('CommunityReviewsSection'),
    'PublicPageShell doit afficher CommunityReviewsSection sur la page d’accueil'
  );
  assert.ok(
    publicPageShellHomeContent.includes('PostReactionBar') &&
      publicPageShellHomeContent.includes('PostCommentsSection'),
    'PublicPageShell doit intégrer les likes et commentaires'
  );
  const adminPageContent = fs.readFileSync(
    path.join(rootDir, 'src/pages/AdminDashboardPage.tsx'),
    'utf8'
  );
  assert.ok(
    adminPageContent.includes('CommunityManagerSection') &&
      adminPageContent.includes('CommunityNotificationsPanel'),
    'AdminDashboardPage doit intégrer Gestion de la communauté et les alertes communautaires'
  );
  const memberPageContent = fs.readFileSync(
    path.join(rootDir, 'src/pages/MemberSpacePage.tsx'),
    'utf8'
  );
  assert.ok(
    memberPageContent.includes('fetchMyCommunityNotifications') &&
      memberPageContent.includes('user_notifications'),
    'MemberSpacePage doit afficher les notifications communautaires en temps réel'
  );

  // 30. Assistant IA administratif & recherche intelligente conversationnelle
  const intentPhoto = parseSearchIntent('Je cherche les photographies de la dernière cérémonie');
  assert.ok(
    intentPhoto.contentTypes.includes('media_photo'),
    'parseSearchIntent doit détecter media_photo pour « photographies »'
  );
  assert.equal(
    intentPhoto.recencyRequested,
    true,
    'parseSearchIntent doit détecter recencyRequested pour « dernière »'
  );
  assert.ok(
    intentPhoto.keywords.some((k) => k.includes('ceremonie')),
    'parseSearchIntent doit extraire le sujet « ceremonie »'
  );

  const testCorpusPhotos: MediaItem[] = [
    {
      id: 'pub-photo-1',
      title: 'Cérémonie communautaire récente à Ntoum',
      subtitle: 'Photographie officielle',
      description: 'Instantané autorisé de la rencontre.',
      category: 'ceremonies_evenements',
      media_type: 'photo',
      media_url: 'https://ocasrgnvtimqytiqegkc.supabase.co/storage/v1/object/public/public-media/ceremonie.jpg',
      thumbnail_url: null,
      status: 'published',
      display_order: 1,
      published_at: new Date().toISOString(),
      created_by: null,
      updated_by: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
    {
      id: 'draft-photo-1',
      title: 'Brouillon privé cérémonie secrète',
      subtitle: 'Non publié',
      description: 'Ne doit jamais apparaître.',
      category: 'ceremonies_evenements',
      media_type: 'photo',
      media_url: 'https://ocasrgnvtimqytiqegkc.supabase.co/storage/v1/object/public/public-media/draft.jpg',
      thumbnail_url: null,
      status: 'draft',
      display_order: 2,
      published_at: null,
      created_by: null,
      updated_by: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
  ];
  const testKnowledge: AIKnowledgeItem[] = [
    {
      id: 'kb-pub-harpe',
      title: 'La harpe sacrée (ngombi)',
      category: 'tradition',
      content: 'Instrument traditionnel emblématique du patrimoine musical gabonais.',
      source_url: '/tradition',
      is_public: true,
      is_sensitive_cultural: false,
      is_validated: true,
      validated_by: null,
      validated_at: new Date().toISOString(),
      created_by: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
    {
      id: 'kb-secret-1',
      title: 'Protocole initiatique réservé',
      category: 'tradition',
      content: 'Information sensible réservée aux responsables.',
      source_url: '/tradition',
      is_public: true,
      is_sensitive_cultural: true,
      is_validated: true,
      validated_by: null,
      validated_at: new Date().toISOString(),
      created_by: null,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
  ];

  // Faute de frappe + filtre brouillon
  const typoSearch = searchAuthorizedCorpus('photgraphie ceremonie', {
    photos: testCorpusPhotos,
    knowledge: testKnowledge,
  });
  assert.ok(
    typoSearch.results.some((r) => r.id === 'photo-pub-photo-1'),
    'La recherche doit tolérer une faute simple (« photgraphie »)'
  );
  assert.ok(
    !typoSearch.results.some((r) => r.id === 'photo-draft-photo-1'),
    'La recherche publique ne doit jamais retourner un brouillon'
  );

  // Synonyme + exclusion stricte du savoir culturel sensible
  const synonymSearch = searchAuthorizedCorpus('musique traditionnelle ngombi', {
    photos: testCorpusPhotos,
    knowledge: testKnowledge,
  });
  assert.ok(
    synonymSearch.results.some((r) => r.id === 'kb-kb-pub-harpe'),
    'La recherche doit associer « musique » / « ngombi » à la harpe sacrée'
  );
  assert.ok(
    !synonymSearch.results.some((r) => r.id === 'kb-kb-secret-1'),
    'Une fiche marquée is_sensitive_cultural=true ne doit jamais sortir en recherche publique'
  );

  // Vérification de la migration SQL 202612240001_ai_center.sql
  const aiSql = fs.readFileSync(
    path.join(rootDir, 'supabase/migrations/202612240001_ai_center.sql'),
    'utf8'
  );
  for (const token of [
    'CREATE TABLE IF NOT EXISTS public.ai_conversations',
    'CREATE TABLE IF NOT EXISTS public.ai_messages',
    'CREATE TABLE IF NOT EXISTS public.ai_usage_logs',
    'CREATE TABLE IF NOT EXISTS public.ai_knowledge_items',
    'ALTER TABLE public.ai_conversations ENABLE ROW LEVEL SECURITY',
    'ALTER TABLE public.ai_messages ENABLE ROW LEVEL SECURITY',
    'ALTER TABLE public.ai_usage_logs ENABLE ROW LEVEL SECURITY',
    'ALTER TABLE public.ai_knowledge_items ENABLE ROW LEVEL SECURITY',
    'is_sensitive_cultural = false',
    'FUNCTION public.get_ai_usage_summary',
  ]) {
    assert.ok(aiSql.includes(token), `Élément manquant dans 202612240001_ai_center.sql : ${token}`);
  }

  // Vérification qu'aucune clé IA ni SDK @google/genai n'est présent dans src/
  for (const file of checkedFiles) {
    const content = fs.readFileSync(file, 'utf8');
    assert.ok(
      !content.includes('@google/genai'),
      `Le SDK @google/genai ne doit jamais être importé côté client (${path.relative(rootDir, file)})`
    );
    assert.ok(
      !/\b(GEMINI_API_KEY|OPENAI_API_KEY|ANTHROPIC_API_KEY)\b/.test(content),
      `Aucune variable secrète IA ne doit figurer dans src/ (${path.relative(rootDir, file)})`
    );
  }

  // Vérification anti-XSS et brouillon obligatoire dans les nouveaux modules IA
  const aiServiceContent = fs.readFileSync(
    path.join(rootDir, 'src/services/aiAssistantService.ts'),
    'utf8'
  );
  assert.ok(
    aiServiceContent.includes("status: 'draft'"),
    'aiAssistantService doit enregistrer les propositions IA strictement en brouillon'
  );
  assert.ok(
    !/status:\s*['"]published['"]/.test(aiServiceContent),
    'aiAssistantService ne doit jamais publier automatiquement un contenu généré par l’IA'
  );
  for (const relPath of [
    'src/components/admin/AdminAIAssistantSection.tsx',
    'src/components/SmartSearchModal.tsx',
  ]) {
    const raw = fs
      .readFileSync(path.join(rootDir, relPath), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/\/\/.*$/gm, '');
    assert.ok(
      !raw.includes('dangerouslySetInnerHTML'),
      `${relPath} ne doit jamais utiliser dangerouslySetInnerHTML`
    );
  }
  const publicLayoutAiContent = fs.readFileSync(
    path.join(rootDir, 'src/layouts/PublicLayout.tsx'),
    'utf8'
  );
  assert.ok(
    publicLayoutAiContent.includes('SmartSearchModal'),
    'PublicLayout doit intégrer le déclencheur et la modale SmartSearchModal'
  );
  assert.ok(
    adminPageContent.includes('AdminAIAssistantSection') &&
      adminPageContent.includes("'ai_assistant'"),
    'AdminDashboardPage doit intégrer la section Assistant IA'
  );

  // 31. Notifications serveur automatiques (inscriptions & connexions -> ludo.consulting3@gmail.com)
  assert.equal(DEFAULT_ADMIN_ALERT_EMAIL, 'ludo.consulting3@gmail.com');

  // Distinction stricte nouvelle inscription vs connexion normale (Google & e-mail)
  assert.deepEqual(
    classifyAuthEvent({
      provider: 'google',
      createdAt: '2026-12-21T10:00:00Z',
      lastSignInAt: '2026-12-21T10:00:05Z',
    }),
    { category: 'signup', eventType: 'signup_google' }
  );
  assert.deepEqual(
    classifyAuthEvent({
      provider: 'email',
      createdAt: '2026-12-21T10:00:00Z',
      lastSignInAt: '2026-12-21T10:00:12Z',
    }),
    { category: 'signup', eventType: 'signup_email' }
  );
  assert.deepEqual(
    classifyAuthEvent({
      provider: 'google',
      createdAt: '2026-12-20T10:00:00Z',
      lastSignInAt: '2026-12-21T10:00:00Z',
    }),
    { category: 'login', eventType: 'login_google' }
  );
  assert.deepEqual(
    classifyAuthEvent({
      provider: 'email',
      createdAt: '2026-12-20T10:00:00Z',
      lastSignInAt: '2026-12-21T10:00:00Z',
    }),
    { category: 'login', eventType: 'login_email' }
  );

  // Déduplication inscription déterministe
  assert.equal(
    buildLoginDedupKey('u-abc', 'signup_google', '2026-12-21T10:00:00Z'),
    'srv:signup:u-abc'
  );
  assert.equal(
    buildLoginDedupKey('u-abc', 'signup_email', '2026-12-21T12:00:00Z'),
    'srv:signup:u-abc'
  );

  // Vérification simplifiée de l'activation et du destinataire
  assert.deepEqual(
    shouldDispatchLoginAlert({
      alertsEnabled: true,
      recipientEmail: 'ludo.consulting3@gmail.com',
    }),
    { dispatch: true, reason: null }
  );
  assert.deepEqual(
    shouldDispatchLoginAlert({
      alertsEnabled: false,
      recipientEmail: 'ludo.consulting3@gmail.com',
    }),
    { dispatch: false, reason: 'alerts_disabled' }
  );

  // Fuseau Africa/Libreville
  assert.ok(
    formatGabonDateAndTime('2026-12-21T10:15:30Z').time.includes('Africa/Libreville'),
    'L’heure doit inclure explicitement le fuseau Africa/Libreville'
  );

  // Vérification de la migration SQL simplifiée 202612250001_auth_security_notifications.sql
  const authNotifSql = fs.readFileSync(
    path.join(rootDir, 'supabase/migrations/202612250001_auth_security_notifications.sql'),
    'utf8'
  );
  for (const token of [
    'ludo.consulting3@gmail.com',
    'login_alerts_enabled',
    'login_alerts_recipient_email',
    'on_auth_user_z_signup_notify',
    'on_auth_user_z_login_notify',
    'AFTER INSERT ON auth.users',
    'AFTER UPDATE OF last_sign_in_at ON auth.users',
    'v_seconds_since_signup <= 90',
    'FUNCTION public.get_auth_notification_stats',
    'REVOKE INSERT, UPDATE, DELETE ON public.login_notification_events FROM anon, authenticated',
    'EXCEPTION WHEN OTHERS THEN',
  ]) {
    assert.ok(
      authNotifSql.includes(token),
      `Élément manquant dans 202612250001_auth_security_notifications.sql : ${token}`
    );
  }
  assert.ok(
    !authNotifSql.includes('pg_cron'),
    'La migration simplifiée ne doit plus dépendre de pg_cron'
  );

  // Vérification anti-spoofing, templates simples et objets exacts dans Edge Function
  const edgeFnV2Content = fs.readFileSync(
    path.join(rootDir, 'supabase/functions/notify-admin-login/index.ts'),
    'utf8'
  );
  for (const token of [
    'constantTimeEquals',
    'x-webhook-secret',
    'AUTH_NOTIFY_WEBHOOK_SECRET',
    'Nouvelle inscription – MUNE NDAHU MAHANG',
    'Nouvelle connexion – MUNE NDAHU MAHANG',
    'Identifiant Supabase',
    'Africa/Libreville',
    'Connexion réussie',
    'Nouvelle inscription',
    'dispatch_event',
    'retry_event',
  ]) {
    assert.ok(
      edgeFnV2Content.includes(token),
      `Élément manquant dans notify-admin-login/index.ts : ${token}`
    );
  }
  assert.ok(
    !edgeFnV2Content.includes('body.eventType') &&
      !edgeFnV2Content.includes('body.dedupKey') &&
      !edgeFnV2Content.includes('process_pending'),
    'notify-admin-login doit rester simple et ne jamais faire confiance aux champs eventType/dedupKey du navigateur'
  );
  const serviceClientContent = fs.readFileSync(
    path.join(rootDir, 'src/services/loginNotificationService.ts'),
    'utf8'
  );
  assert.ok(
    !serviceClientContent.includes('RESEND_API_KEY') &&
      !serviceClientContent.includes('AUTH_NOTIFY_WEBHOOK_SECRET') &&
      !serviceClientContent.includes('process_pending'),
    'Aucun secret serveur ni file complexe ne doit apparaître dans loginNotificationService.ts'
  );
  const notifPanelContent = fs.readFileSync(
    path.join(rootDir, 'src/components/admin/LoginNotificationsPanel.tsx'),
    'utf8'
  );
  assert.ok(
    !notifPanelContent.includes('processPendingNotifications') &&
      !notifPanelContent.includes('Traiter la file'),
    'LoginNotificationsPanel doit rester simplifié sans file de retraitement complexe'
  );
  assert.ok(
    adminPageContent.includes("'notifications_security'"),
    'AdminDashboardPage doit intégrer la rubrique Notifications et sécurité'
  );

  // 32. Messagerie instantanée sécurisée (WhatsApp Web/Mobile) & harmonisation C.I.T.R.A.B.
  const validPdfHeader = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31]);
  assert.equal(
    validateMessagingAttachment({
      fileName: 'document.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 2048,
      headerBytes: validPdfHeader,
    }).ok,
    true
  );
  assert.equal(
    validateMessagingAttachment({
      fileName: '../secret.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 100,
    }).ok,
    false,
    'Traversal de chemin refusé'
  );
  assert.equal(
    validateMessagingAttachment({
      fileName: 'virus.exe',
      mimeType: 'application/octet-stream',
      sizeBytes: 100,
    }).ok,
    false,
    'Extension exécutable refusée'
  );
  assert.equal(
    validateMessagingAttachment({
      fileName: 'faux.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 100,
      headerBytes: new Uint8Array([0x00, 0x00, 0x00, 0x00]),
    }).ok,
    false,
    'Signature PDF falsifiée refusée'
  );
  assert.equal(
    validateMessagingAttachment({
      fileName: 'gros.pdf',
      mimeType: 'application/pdf',
      sizeBytes: 16 * 1024 * 1024,
    }).ok,
    false,
    'Fichier > 15 Mo refusé'
  );

  const attPath = buildMessageAttachmentPath('conv-111', 'user-222', '.pdf');
  assert.ok(attPath.startsWith('conv-111/user-222/') && attPath.endsWith('.pdf'));

  const msgNowMs = new Date('2026-12-21T12:00:00Z').getTime();
  assert.equal(
    canDeleteMessage(
      { sender_id: 'u1', deleted_at: null, created_at: '2026-12-21T10:00:00Z' },
      'u1',
      msgNowMs
    ),
    true
  );
  assert.equal(
    canDeleteMessage(
      { sender_id: 'u2', deleted_at: null, created_at: '2026-12-21T10:00:00Z' },
      'u1',
      msgNowMs
    ),
    false,
    'Impossible de supprimer le message d’un autre utilisateur'
  );
  assert.equal(
    canDeleteMessage(
      { sender_id: 'u1', deleted_at: null, created_at: '2026-12-18T10:00:00Z' },
      'u1',
      msgNowMs
    ),
    false,
    'Message de plus de 48h non supprimable'
  );

  assert.equal(
    computeMessageDeliveryStatus({ sender_id: 'u1', receipts: [], pending: false }, 'u1'),
    'sent'
  );
  assert.equal(
    computeMessageDeliveryStatus(
      {
        sender_id: 'u1',
        receipts: [
          {
            id: 'r1',
            message_id: 'm1',
            conversation_id: 'c1',
            user_id: 'u2',
            delivered_at: '2026-12-21T10:00:01Z',
            read_at: null,
          },
        ],
      },
      'u1'
    ),
    'delivered'
  );
  assert.equal(
    computeMessageDeliveryStatus(
      {
        sender_id: 'u1',
        receipts: [
          {
            id: 'r1',
            message_id: 'm1',
            conversation_id: 'c1',
            user_id: 'u2',
            delivered_at: '2026-12-21T10:00:01Z',
            read_at: '2026-12-21T10:00:05Z',
          },
        ],
      },
      'u1'
    ),
    'read'
  );

  // Merge idempotent Realtime (aucun doublon)
  const msgA = {
    id: 'm1',
    conversation_id: 'c1',
    sender_id: 'u1',
    reply_to_message_id: null,
    message_type: 'text' as const,
    body: 'Bonjour',
    deleted_at: null,
    deleted_by: null,
    created_at: '2026-12-21T10:00:00Z',
    updated_at: '2026-12-21T10:00:00Z',
    attachments: [],
    receipts: [],
  };
  assert.equal(mergeMessageIdempotent([msgA], msgA).length, 1);
  assert.equal(
    mergeMessageIdempotent([msgA], { ...msgA, deleted_at: '2026-12-21T10:01:00Z', body: '' })[0]
      .body,
    ''
  );

  // Filtres Tous / Non lus / Favoris / Archivées
  const convFixtures = [
    {
      id: 'c1',
      conversation_type: 'direct' as const,
      title: null,
      last_message_at: '2026-12-21T10:00:00Z',
      last_message_preview: 'Salut',
      last_message_sender_id: 'u2',
      is_favorite: true,
      is_archived: false,
      is_muted: false,
      last_read_at: null,
      unread_count: 2,
      peer: { id: 'u2', full_name: 'Papa Eli', avatar_url: null, primary_role: 'responsible' },
      is_blocked_by_me: false,
    },
    {
      id: 'c2',
      conversation_type: 'direct' as const,
      title: null,
      last_message_at: '2026-12-20T10:00:00Z',
      last_message_preview: 'Merci',
      last_message_sender_id: 'u1',
      is_favorite: false,
      is_archived: true,
      is_muted: false,
      last_read_at: null,
      unread_count: 0,
      peer: { id: 'u3', full_name: 'Jean', avatar_url: null, primary_role: 'member' },
      is_blocked_by_me: false,
    },
  ];
  assert.equal(filterConversationsList(convFixtures, 'all', '').length, 1);
  assert.equal(filterConversationsList(convFixtures, 'unread', '').length, 1);
  assert.equal(filterConversationsList(convFixtures, 'favorites', '').length, 1);
  assert.equal(filterConversationsList(convFixtures, 'archived', '').length, 1);
  assert.equal(filterConversationsList(convFixtures, 'all', 'papa').length, 1);

  // Vérification migration SQL messagerie & confidentialité stricte
  const msgSql = fs.readFileSync(
    path.join(rootDir, 'supabase/migrations/202612260001_instant_messaging.sql'),
    'utf8'
  );
  for (const token of [
    'public.conversations',
    'public.conversation_participants',
    'public.messages',
    'public.message_attachments',
    'public.message_read_receipts',
    'public.conversation_notifications',
    'public.user_blocks',
    'public.message_reports',
    'public.message_access_audit_logs',
    "'message-attachments'",
    'supabase_realtime',
    'is_conversation_participant',
    'get_messaging_supervision_stats',
    'request_exceptional_message_access',
    'REVOKE INSERT, UPDATE, DELETE ON public.message_access_audit_logs',
  ]) {
    assert.ok(msgSql.includes(token), `Élément manquant dans 202612260001_instant_messaging.sql : ${token}`);
  }
  assert.ok(
    msgSql.includes('CREATE POLICY "messages_select_participant"') &&
      !msgSql.includes('messages_select_admin'),
    'Les administrateurs ne doivent jamais avoir d’accès SELECT automatique aux messages privés'
  );

  // Vérification intégration dans les 3 espaces (Membre, Patient/Client, Admin)
  const memberPageText = fs.readFileSync(path.join(rootDir, 'src/pages/MemberSpacePage.tsx'), 'utf8');
  const patientPageText = fs.readFileSync(path.join(rootDir, 'src/pages/PatientSpacePage.tsx'), 'utf8');
  assert.ok(memberPageText.includes('MessagingWorkspace') && memberPageText.includes("'messages'"));
  assert.ok(patientPageText.includes('MessagingWorkspace') && patientPageText.includes("'chat'"));
  assert.ok(
    adminPageContent.includes('MessagingWorkspace') &&
      adminPageContent.includes('MessagingSupervisionSection') &&
      adminPageContent.includes("'messaging_supervision'")
  );

  // Vérification harmonisation C.I.T.R.A.B. dans les 5 langues
  for (const langCode of ['fr', 'en', 'ja', 'zh', 'es']) {
    const dict = fs.readFileSync(path.join(rootDir, `src/i18n/locales/${langCode}.ts`), 'utf8');
    assert.ok(!dict.includes('C.I.T.R.A.G') && !dict.includes('CITRAG'), `C.I.T.R.A.G restant en ${langCode}`);
    assert.ok(dict.includes('C.I.T.R.A.B.'), `C.I.T.R.A.B. manquant en ${langCode}`);
    assert.ok(dict.includes('MUNE NDAHU MAHANG'), `MUNE NDAHU MAHANG doit être préservé en ${langCode}`);
  }

  // 33. Restructuration RBAC 5 rôles officiels, égalité direction, confidentialité patient & audit
  assert.deepEqual(OFFICIAL_ROLES, [
    'member',
    'patient',
    'editor',
    'spiritual_responsible',
    'administrator',
  ]);
  assert.deepEqual(DIRECTION_ROLES, ['spiritual_responsible', 'administrator']);

  // Égalité stricte entre spiritual_responsible et administrator
  const spiritualPerms = [...ROLE_PERMISSIONS_MATRIX.spiritual_responsible].sort();
  const adminPerms = [...ROLE_PERMISSIONS_MATRIX.administrator].sort();
  assert.deepEqual(
    spiritualPerms,
    adminPerms,
    'spiritual_responsible et administrator doivent disposer exactement des mêmes permissions'
  );

  // Aucun accès automatique aux dossiers patients ni aux messages privés pour la direction
  for (const dirRole of DIRECTION_ROLES) {
    assert.equal(hasPermission([dirRole], 'patient:own_records'), false);
    assert.equal(hasPermission([dirRole], 'patient:own_documents'), false);
    assert.equal(hasPermission([dirRole], 'patient:own_appointments'), false);
    assert.equal(hasPermission([dirRole], 'patient:own_messages'), false);
    assert.equal(hasPermission([dirRole], 'direction:request_exceptional_access'), true);
    assert.equal(hasPermission([dirRole], 'direction:request_direction_change'), true);
    assert.equal(hasPermission([dirRole], 'direction:manage_users'), true);
    assert.equal(hasPermission([dirRole], 'direction:manage_roles'), true);
    assert.equal(hasPermission([dirRole], 'direction:manage_settings'), true);
    assert.equal(hasPermission([dirRole], 'direction:view_audit_logs'), true);
  }
  assert.equal(isDirectionRole(['spiritual_responsible']), true);
  assert.equal(isDirectionRole(['administrator']), true);
  assert.equal(isDirectionRole(['member', 'editor']), false);

  // Cloisonnement strict éditeur / membre / patient
  assert.equal(hasPermission(['member', 'editor'], 'direction:manage_roles'), false);
  assert.equal(hasPermission(['member', 'editor'], 'direction:manage_settings'), false);
  assert.equal(hasPermission(['member', 'editor'], 'direction:view_audit_logs'), false);
  assert.equal(hasPermission(['member', 'editor'], 'editorial:draft_content'), true);
  assert.equal(hasPermission(['member', 'editor'], 'editorial:publish'), false);
  assert.equal(hasPermission(['member', 'patient'], 'space:administrator'), false);
  assert.equal(hasPermission(['member', 'patient'], 'patient:own_records'), true);
  assert.equal(hasPermission(['member'], 'patient:own_records'), false);

  // Normalisation de compatibilité avant exécution SQL
  assert.equal(normalizeAppRole('responsible'), 'spiritual_responsible');
  assert.equal(normalizeAppRole('spiritual_responsible'), 'spiritual_responsible');
  assert.equal(normalizeAppRole('visitor'), null);
  assert.deepEqual(normalizeRoleList(['visitor', 'responsible', 'member', 'responsible']), [
    'member',
    'spiritual_responsible',
  ]);

  // Cumul de plusieurs rôles sans conflit
  const multiRoles = normalizeRoleList(['member', 'patient', 'editor']);
  const multiPerms = getEffectivePermissions(multiRoles);
  assert.ok(multiPerms.has('space:member') && multiPerms.has('patient:own_records') && multiPerms.has('space:editor'));
  assert.equal(multiPerms.has('direction:manage_roles'), false);

  // Routage post-connexion selon nombre d'espaces autorisés
  assert.equal(resolvePostLoginDestination(['member']), '/espace-membre');
  assert.equal(resolvePostLoginDestination(['member', 'patient']), '/choisir-espace');
  assert.equal(resolvePostLoginDestination(['member', 'editor'], '/espace-editeur'), '/espace-editeur');
  assert.equal(resolvePostLoginDestination(['member', 'editor'], '/administration'), '/choisir-espace');
  assert.equal(resolvePostLoginDestination(['member', 'patient'], '/espace-patient'), '/espace-patient');
  assert.equal(resolvePostLoginDestination(['member', 'spiritual_responsible']).startsWith('/choisir-espace'), true);
  assert.ok(getAccessibleSpaces(['member', 'patient', 'editor', 'spiritual_responsible', 'administrator']).length === 5);

  // Vérification redirections rétrocompatibles dans AppRoutes.tsx
  assert.ok(appRoutesContent.includes('path="/espace-membre"'));
  assert.ok(appRoutesContent.includes('path="/espace-direction-spirituelle"'));
  assert.ok(appRoutesContent.includes('path="/choisir-espace"'));
  assert.ok(appRoutesContent.includes('<Route path="/espace-client" element={<Navigate to="/espace-membre" replace />} />'));
  assert.ok(appRoutesContent.includes('path="/espace-responsable"'));

  // Vérification invariants SQL non destructifs (202612270001 + .down.sql)
  const rbacSql = fs.readFileSync(
    path.join(rootDir, 'supabase/migrations/202612270001_rbac_five_roles_and_audit.sql'),
    'utf8'
  );
  const rbacDownSql = fs.readFileSync(
    path.join(rootDir, 'supabase/migrations/202612270001_rbac_five_roles_and_audit.down.sql'),
    'utf8'
  );
  for (const requiredToken of [
    'public.is_direction_role',
    'public.audit_logs',
    'public.direction_change_requests',
    'public.protect_direction_accounts',
    'public.patient_care_assignments',
    'public.patient_access_requests',
    'public.has_authorized_patient_access',
    'public.direction_manage_user_role',
    'public.direction_set_account_status',
    'public.direction_request_exceptional_change',
    'public.direction_review_exceptional_change',
    'public.request_exceptional_patient_access',
    'public.review_exceptional_patient_access',
    'public.trg_post_comments_before_update',
    'public.trg_community_reviews_before_update',
    'REVOKE INSERT, UPDATE, DELETE ON public.audit_logs',
  ]) {
    assert.ok(rbacSql.includes(requiredToken), `Élément manquant dans 202612270001 : ${requiredToken}`);
  }
  assert.ok(
    !/DROP\s+TABLE\s+(IF\s+EXISTS\s+)?(public\.)?(profiles|user_roles|patient_records|messages|conversations)/i.test(rbacSql),
    'La migration RBAC ne doit supprimer aucune table de comptes, patients ou messages'
  );
  assert.ok(
    !/DROP\s+TABLE\s+(IF\s+EXISTS\s+)?public\.audit_logs/i.test(rbacDownSql),
    'Le rollback ne doit jamais supprimer audit_logs'
  );
  assert.ok(
    rbacDownSql.includes("INSERT INTO public.user_roles") &&
      rbacDownSql.includes("'responsible'") &&
      rbacDownSql.includes("prevent_last_admin_removal"),
    'Le rollback doit restaurer responsible et prevent_last_admin_removal sans perte de comptes'
  );

  // Vérification adaptation dynamique au schéma réel (pas de 42P01 ni de tables fictives)
  for (const guardedTable of [
    'public.notifications',
    'public.user_notifications',
    'public.ai_knowledge_items',
    'public.appointments',
    'public.patient_records',
    'public.patient_documents',
    'public.location_shares',
    'public.private_messages',
  ]) {
    assert.ok(
      rbacSql.includes(`to_regclass('${guardedTable}') IS NOT NULL`),
      `Garde to_regclass manquante dans 202612270001 pour ${guardedTable}`
    );
  }
  const stripSqlComments = (sql: string) =>
    sql.replace(/--[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(
    !/\bai_knowledge_base\b/i.test(stripSqlComments(rbacSql)),
    '202612270001 ne doit pas référencer ai_knowledge_base dans du code SQL'
  );
  assert.ok(
    !/\bai_knowledge_base\b/i.test(stripSqlComments(rbacDownSql)),
    '202612270001.down ne doit pas référencer ai_knowledge_base dans du code SQL'
  );
  assert.ok(
    !/CREATE\s+TABLE\s+(IF\s+NOT\s+EXISTS\s+)?(public\.)?notifications\b/i.test(stripSqlComments(rbacSql)),
    '202612270001 ne doit jamais créer artificiellement public.notifications'
  );
  assert.ok(
    /DROP\s+POLICY\s+IF\s+EXISTS\s+"?media_items_manage_admin"?\s+ON\s+public\.media_items/i.test(rbacSql),
    '202612270001 doit supprimer l’ancienne politique media_items_manage_admin'
  );
  for (const [label, sqlContent] of [
    ['202612270001.sql', rbacSql],
    ['202612270001.down.sql', rbacDownSql],
  ] as const) {
    const codeOnly = stripSqlComments(sqlContent);
    const beginCount = (codeOnly.match(/^\s*BEGIN\s*;/gim) || []).length;
    const commitCount = (codeOnly.match(/^\s*COMMIT\s*;/gim) || []).length;
    assert.equal(beginCount, 1, `${label} doit contenir exactement 1 instruction BEGIN;`);
    assert.equal(commitCount, 1, `${label} doit contenir exactement 1 instruction COMMIT;`);

    const tagCounts = new Map<string, number>();
    for (const match of codeOnly.matchAll(/\$[a-zA-Z_]*\$/g)) {
      const tag = match[0];
      tagCounts.set(tag, (tagCounts.get(tag) ?? 0) + 1);
    }
    for (const [tag, count] of tagCounts.entries()) {
      assert.equal(count % 2, 0, `${label} a un délimiteur dollar-quote non équilibré : ${tag} (${count})`);
    }
  }

  // Vérification gouvernance & SpaceSwitcher dans l'interface
  const govPanel = fs.readFileSync(
    path.join(rootDir, 'src/components/rbac/DirectionGovernancePanel.tsx'),
    'utf8'
  );
  assert.ok(govPanel.includes('audit_logs') || govPanel.includes('fetchAuditLogs'));
  assert.ok(adminPageContent.includes('DirectionGovernancePanel') && adminPageContent.includes('SpaceSwitcher'));
  const respSpace = fs.readFileSync(path.join(rootDir, 'src/pages/ResponsibleSpacePage.tsx'), 'utf8');
  assert.ok(respSpace.includes('DirectionGovernancePanel') && respSpace.includes('SpaceSwitcher'));
  const editorSpace = fs.readFileSync(path.join(rootDir, 'src/pages/EditorSpacePage.tsx'), 'utf8');
  assert.ok(editorSpace.includes('fetchEditorWorkspace') && editorSpace.includes('SpaceSwitcher'));

  // 34. Diagnostic précis des erreurs de l'Espace Patient (config vs table absente vs RLS vs schéma)
  assert.equal(classifySupabaseError({ code: '42P01', message: 'relation "public.patient_records" does not exist' }), 'missing_table');
  assert.equal(classifySupabaseError({ code: 'PGRST205', message: "Could not find the table 'public.appointments' in the schema cache" }), 'missing_table');
  assert.equal(classifySupabaseError({ code: '42501', message: 'new row violates row-level security policy for table "patient_records"' }), 'permission_denied');
  assert.equal(classifySupabaseError({ code: '42501', message: 'permission denied for table appointments' }), 'permission_denied');
  assert.equal(classifySupabaseError({ code: '42703', message: 'column patient_records.intake_notes does not exist' }), 'schema_mismatch');
  assert.equal(classifySupabaseError({ code: '42883', message: 'function public.has_authorized_patient_access(uuid) does not exist' }), 'schema_mismatch');
  assert.equal(classifySupabaseError({ code: 'PGRST301', message: 'JWT expired' }), 'auth_expired');
  assert.equal(classifySupabaseError({ message: 'TypeError: Failed to fetch' }), 'network');
  assert.ok(patientPageText.includes('diagnostic.configError'));
  assert.ok(patientPageText.includes('diagnostic.missingTables'));
  assert.ok(patientPageText.includes('diagnostic.permissionErrors'));
  assert.ok(patientPageText.includes("isTableUnavailable('patient_records')"));
  assert.ok(patientPageText.includes("isTableUnavailable('appointments')"));
  assert.ok(patientPageText.includes("isTableUnavailable('private_messages')"));

  // 35. Circuit de suivi des demandes patients & salle de visioconférence WebRTC sécurisée
  assert.equal(PATIENT_REQUEST_STATUS_ORDER.length, 12);
  for (const st of PATIENT_REQUEST_STATUS_ORDER) {
    assert.ok(PATIENT_REQUEST_STATUS_META[st]?.label, `Libellé manquant pour le statut ${st}`);
  }
  assert.equal(ONLINE_CONSULTATION_STATUS_ORDER.length, 7);
  for (const st of ONLINE_CONSULTATION_STATUS_ORDER) {
    assert.ok(
      ONLINE_CONSULTATION_STATUS_META[st]?.label,
      `Libellé manquant pour le statut consultation ${st}`
    );
  }
  assert.equal(resolveConsultationStatus({ status: 'pending' }), 'awaiting_confirmation');
  assert.equal(resolveConsultationStatus({ status: 'refused' }), 'cancelled');
  assert.equal(resolveConsultationStatus({ status: 'confirmed' }), 'confirmed');
  assert.equal(resolveConsultationStatus({ status: 'no_show' }), 'no_show');
  assert.equal(
    canJoinVideoConsultation({ consultation_mode: 'remote', status: 'confirmed' }),
    true
  );
  assert.equal(
    canJoinVideoConsultation({ consultation_mode: 'in_person', status: 'confirmed' }),
    false
  );
  assert.equal(
    canJoinVideoConsultation({ consultation_mode: 'remote', status: 'cancelled' }),
    false
  );

  const workflowSql = fs.readFileSync(
    path.join(rootDir, 'supabase/migrations/202612290001_patient_workflow_and_video_consultations.sql'),
    'utf8'
  );
  assert.equal((workflowSql.match(/^BEGIN;/gm) || []).length, 1);
  assert.equal((workflowSql.match(/^COMMIT;/gm) || []).length, 1);
  assert.equal((workflowSql.match(/DROP\s+TABLE/gi) || []).length, 0);
  assert.equal((workflowSql.match(/gen_random_bytes/gi) || []).length, 0);
  assert.ok(workflowSql.includes('patient_accompaniment_requests'));
  assert.ok(workflowSql.includes('patient_request_history'));
  assert.ok(workflowSql.includes("visibility = 'staff_only'"));
  assert.ok(workflowSql.includes('verify_video_room_access'));
  assert.ok(workflowSql.includes('list_managed_online_consultations'));
  assert.ok(workflowSql.includes('submit_patient_request'));
  assert.ok(workflowSql.includes('admin_process_patient_request'));
  assert.ok(workflowSql.includes('spiritual_decide_patient_request'));

  // Garantie WebRTC : contrôle d'accès serveur AVANT getUserMedia & zéro enregistrement automatique
  const videoRoomSrc = fs.readFileSync(
    path.join(rootDir, 'src/components/video/VideoConsultationRoom.tsx'),
    'utf8'
  );
  assert.ok(
    videoRoomSrc.indexOf('verifyVideoRoomAccess') < videoRoomSrc.indexOf('getUserMedia'),
    'verifyVideoRoomAccess doit être exécuté avant getUserMedia'
  );
  assert.ok(!videoRoomSrc.includes('MediaRecorder'), 'Aucun enregistrement MediaRecorder autorisé');
  assert.ok(videoRoomSrc.includes('RTCPeerConnection'), 'WebRTC réel requis');
  assert.ok(videoRoomSrc.includes('supabase.removeChannel'), 'Nettoyage Realtime requis');

  // 36. Rappels automatiques (24h, 1h, 15min), Africa/Libreville, annulations & reports
  assert.deepEqual([...REMINDER_OFFSETS_MINUTES], [1440, 60, 15]);
  assert.equal(REMINDER_TIMEZONE, 'Africa/Libreville');

  const nowIso = '2026-12-22T10:00:00.000Z';
  const futureDateIso = '2026-12-24T13:00:00.000Z'; // 14:00 à Libreville (UTC+1)
  const parts = formatGabonDateParts(futureDateIso);
  assert.equal(parts.timeLabel, '14:00', 'Heure Africa/Libreville (UTC+1) incorrecte');

  // Aucun rappel si le rendez-vous n'est pas confirmé / terminé / non honoré / annulé
  for (const nonConfirmed of ['pending', 'cancelled', 'refused', 'completed', 'no_show', 'postponed']) {
    const drafts = computeExpectedReminders({
      appointmentId: 'appt-1',
      patientId: 'patient-1',
      responsibleId: 'resp-1',
      status: nonConfirmed,
      preferredDate: futureDateIso,
      consultationMode: 'remote',
      nowIso,
    });
    assert.equal(drafts.length, 0, `Aucun rappel attendu pour le statut ${nonConfirmed}`);
  }

  // 3 rappels patient + 3 rappels direction spirituelle = 6 rappels uniques pour un RDV confirmé à 48h
  const createdConfirmed = computeExpectedReminders({
    appointmentId: 'appt-1',
    patientId: 'patient-1',
    responsibleId: 'resp-1',
    status: 'confirmed',
    preferredDate: futureDateIso,
    consultationMode: 'remote',
    nowIso,
  });
  assert.equal(createdConfirmed.length, 6);
  const uniqueDedup = new Set(createdConfirmed.map((d) => d.dedup_key));
  assert.equal(uniqueDedup.size, 6, 'Chaque rappel doit avoir une dedup_key unique');
  assert.ok(
    createdConfirmed
      .filter((d) => d.recipient_role === 'patient')
      .every((d) => d.target_url.includes('tab=consultations&appointment=appt-1')),
    'Le rappel distant patient doit inclure le lien direct vers la consultation en ligne'
  );

  // Idempotence : relancer la réconciliation sans changement ne crée aucun doublon
  const existingPending = createdConfirmed.map((d) => ({
    dedup_key: d.dedup_key,
    appointment_scheduled_for: d.appointment_scheduled_for,
    consultation_mode: d.consultation_mode,
    status: 'pending' as const,
    cancel_reason: null,
  }));
  const noOp = reconcileRemindersOnChange(existingPending, {
    appointmentId: 'appt-1',
    patientId: 'patient-1',
    responsibleId: 'resp-1',
    status: 'confirmed',
    preferredDate: futureDateIso,
    consultationMode: 'remote',
    nowIso,
  });
  assert.equal(noOp.cancelledKeys.length, 0);
  assert.equal(noOp.created.length, 0);

  // Report de date : annule les 6 anciens rappels ('rescheduled') et recrée les 6 nouveaux
  const movedDateIso = '2026-12-26T15:30:00.000Z';
  const rescheduled = reconcileRemindersOnChange(existingPending, {
    appointmentId: 'appt-1',
    patientId: 'patient-1',
    responsibleId: 'resp-1',
    status: 'confirmed',
    preferredDate: movedDateIso,
    consultationMode: 'remote',
    nowIso,
  });
  assert.equal(rescheduled.cancelledKeys.length, 6);
  assert.ok(rescheduled.cancelledKeys.every((c) => c.reason === 'rescheduled'));
  assert.equal(rescheduled.created.length, 6);
  assert.ok(
    rescheduled.created.every((c) => !existingPending.some((e) => e.dedup_key === c.dedup_key)),
    'Les nouveaux rappels reportés doivent utiliser de nouvelles dedup_key'
  );

  // Annulation / clôture / non honoré : annule automatiquement tous les rappels en attente
  for (const terminal of ['cancelled', 'completed', 'no_show'] as const) {
    const cancelledRes = reconcileRemindersOnChange(existingPending, {
      appointmentId: 'appt-1',
      patientId: 'patient-1',
      responsibleId: 'resp-1',
      status: terminal,
      consultationStatus: terminal,
      preferredDate: futureDateIso,
      consultationMode: 'remote',
      nowIso,
    });
    assert.equal(cancelledRes.cancelledKeys.length, 6);
    assert.equal(cancelledRes.created.length, 0);
    assert.ok(cancelledRes.cancelledKeys.every((c) => c.reason === terminal));
  }

  // Vérification SQL migration rappels & Edge Function Resend
  const reminderSql = fs.readFileSync(
    path.join(rootDir, 'supabase/migrations/202612300001_appointment_reminders_and_cron.sql'),
    'utf8'
  );
  assert.equal((reminderSql.match(/^BEGIN;/gm) || []).length, 1);
  assert.equal((reminderSql.match(/^COMMIT;/gm) || []).length, 1);
  assert.equal((reminderSql.match(/DROP\s+TABLE/gi) || []).length, 0);
  assert.ok(reminderSql.includes('ARRAY[1440, 60, 15]'));
  assert.ok(reminderSql.includes('FOR UPDATE SKIP LOCKED'));
  assert.ok(reminderSql.includes('ON CONFLICT (dedup_key) DO NOTHING'));
  assert.ok(reminderSql.includes('Africa/Libreville'));
  assert.ok(reminderSql.includes('trg_appointments_sync_reminders'));
  assert.ok(reminderSql.includes('pg_cron'));

  const reminderFn = fs.readFileSync(
    path.join(rootDir, 'supabase/functions/send-appointment-reminders/index.ts'),
    'utf8'
  );
  assert.ok(reminderFn.includes('constantTimeEquals'));
  assert.ok(reminderFn.includes('escapeHtml'));
  assert.ok(reminderFn.includes('Africa/Libreville'));
  assert.ok(reminderFn.includes('dispatch_due_appointment_reminders'));
  assert.ok(reminderFn.includes('MIN_WEBHOOK_SECRET_LENGTH = 24'));
  assert.ok(reminderFn.includes('claimToken'));
  assert.ok(reminderFn.includes('sending:'));
  assert.ok(reminderFn.includes('Idempotency-Key'));
  assert.ok(reminderFn.includes('MAX_RUNTIME_MS'));

  const supabaseConfig = fs.readFileSync(path.join(rootDir, 'supabase/config.toml'), 'utf8');
  assert.ok(supabaseConfig.includes('[functions.send-appointment-reminders]'));
  assert.ok(supabaseConfig.includes('verify_jwt = false'));
  assert.ok(!supabaseConfig.includes('[functions.citrag-ai]'));
  assert.ok(!supabaseConfig.includes('[functions.notify-admin-login]'));

  const reminderSvcSrc = fs.readFileSync(path.join(rootDir, 'src/services/reminderService.ts'), 'utf8');
  assert.ok(reminderSvcSrc.includes('cron-job.org'));

  // 37. Numérotation permanente, tâches admin, archivage/suppression sécurisés & Edge Functions
  assert.equal(formatMemberNumber(1), 'Membre N° 001');
  assert.equal(formatMemberNumber(42), 'Membre N° 042');
  assert.equal(formatMemberNumber(1024), 'Membre N° 1024');
  assert.equal(formatMemberNumber(null), 'Membre (N° en attente)');
  assert.equal(formatMemberNumber(undefined), 'Membre (N° en attente)');
  assert.equal(formatMemberNumber(0), 'Membre (N° en attente)');
  assert.equal(formatMemberNumber(-5), 'Membre (N° en attente)');

  assert.equal(formatMessageNumber(1), 'Message N° 0001');
  assert.equal(formatMessageNumber(37), 'Message N° 0037');
  assert.equal(formatMessageNumber(null), 'Message (N° en attente)');

  assert.equal(formatNotificationNumber(7), 'Notification N° 0007');
  assert.equal(formatNotificationNumber(0), 'Notification (N° en attente)');

  assert.equal(formatTaskNumber(3), 'Tâche N° 0003');
  assert.equal(formatTaskNumber(undefined), 'Tâche (N° en attente)');

  const adminNumberingSql = fs.readFileSync(
    path.join(rootDir, 'supabase/migrations/202612310001_admin_numbering_tasks_and_safe_deletion.sql'),
    'utf8'
  );
  // Aucun DEFAULT nextval() dans les instructions SQL actives (évite toute double incrémentation avec BEFORE INSERT)
  const adminNumberingSqlNoComments = adminNumberingSql
    .split('\n')
    .map((line) => line.replace(/--.*$/, ''))
    .join('\n');
  assert.ok(!/DEFAULT\s+nextval\s*\(/i.test(adminNumberingSqlNoComments), 'Aucun DEFAULT nextval() autorisé');
  for (const col of ['member_number', 'message_number', 'notification_number', 'task_number']) {
    assert.ok(
      adminNumberingSql.includes(`ALTER COLUMN ${col} DROP DEFAULT`),
      `DROP DEFAULT explicite manquant pour ${col}`
    );
  }
  for (const seq of [
    'member_number_seq',
    'message_number_seq',
    'notification_number_seq',
    'task_number_seq',
  ]) {
    assert.ok(
      adminNumberingSql.includes(`CREATE SEQUENCE IF NOT EXISTS public.${seq} START WITH 1 INCREMENT BY 1 NO CYCLE`),
      `Séquence NO CYCLE manquante : ${seq}`
    );
    assert.ok(
      adminNumberingSql.includes(`s.sequencename = '${seq}'`),
      `Recalage monotone pg_sequences manquant pour ${seq}`
    );
  }
  assert.ok(
    adminNumberingSql.includes('IF v_max > COALESCE(v_seq_last, 0) THEN'),
    'Garde monotone pg_sequences.last_value manquante'
  );
  assert.ok(
    adminNumberingSql.includes('BEFORE INSERT') && adminNumberingSql.includes('BEFORE UPDATE'),
    'Triggers BEFORE INSERT et BEFORE UPDATE freeze requis'
  );
  assert.ok(
    !adminNumberingSql.includes('CREATE OR REPLACE FUNCTION public.guard_profile_sensitive_columns'),
    'Ne doit pas écraser guard_profile_sensitive_columns() (architecture 5 rôles)'
  );
  assert.ok(
    !adminNumberingSql.includes('DROP TABLE'),
    'La migration 202612310001 ne doit jamais supprimer de tables'
  );
  assert.ok(
    adminNumberingSql.includes("CHECK (status IN ('todo', 'in_progress', 'waiting', 'done', 'cancelled'))"),
    'Statut cancelled requis sur public.admin_tasks'
  );
  assert.ok(
    adminNumberingSql.includes('CREATE TABLE IF NOT EXISTS public.admin_deletion_audit_logs') &&
      adminNumberingSql.includes('REVOKE INSERT, UPDATE, DELETE ON public.admin_deletion_audit_logs FROM PUBLIC, anon, authenticated'),
    'Journal immuable admin_deletion_audit_logs requis'
  );
  for (const triggerFn of [
    'assign_member_number',
    'freeze_member_number',
    'assign_message_number',
    'freeze_message_number',
    'assign_notification_number',
    'freeze_notification_number',
    'assign_task_number',
    'freeze_task_number',
  ]) {
    assert.ok(
      adminNumberingSql.includes(`REVOKE ALL ON FUNCTION public.${triggerFn}() FROM PUBLIC, anon, authenticated`),
      `REVOKE manquant sur ${triggerFn}`
    );
  }
  assert.ok(
    adminNumberingSql.includes('REVOKE ALL ON FUNCTION public.delete_message_as_participant(uuid) FROM PUBLIC, anon') &&
      adminNumberingSql.includes('REVOKE ALL ON FUNCTION public.delete_conversation_as_participant(uuid) FROM PUBLIC, anon') &&
      adminNumberingSql.includes('public.is_conversation_participant('),
    'Contrôle strict participant requis sur les RPC de suppression'
  );

  // Vérification des Edge Functions d'administration
  const deleteUserFn = fs.readFileSync(
    path.join(rootDir, 'supabase/functions/admin-delete-user/index.ts'),
    'utf8'
  );
  assert.ok(deleteUserFn.includes('userClient.auth.getUser()'), 'JWT check requis dans admin-delete-user');
  assert.ok(deleteUserFn.includes("actorRoles.includes('administrator')"), 'Garde administrator requise');
  assert.ok(deleteUserFn.includes('isSelf'), 'Blocage auto-suppression requis');
  assert.ok(deleteUserFn.includes('isLastActiveAdmin'), 'Blocage dernier administrateur actif requis');
  assert.ok(deleteUserFn.includes("mode === 'archive'"), 'Mode archivage logique requis');
  assert.ok(deleteUserFn.includes('confirmationText.toLowerCase() !== expectedConfirm'), 'Confirmation explicite requise');
  assert.ok(deleteUserFn.includes('admin_deletion_audit_logs'), 'Audit immuable requis dans admin-delete-user');

  const convDeleteFn = fs.readFileSync(
    path.join(rootDir, 'supabase/functions/manage-conversation-deletion/index.ts'),
    'utf8'
  );
  assert.ok(convDeleteFn.includes('userClient.auth.getUser()'), 'JWT check requis dans manage-conversation-deletion');
  assert.ok(convDeleteFn.includes('userClient.rpc(rpcName, rpcArgs)'), 'Suppression DB-first sous identité appelant requise');
  assert.ok(convDeleteFn.includes('isSafeAttachmentPath'), 'Validation anti-traversée chemin Storage requise');
  assert.ok(convDeleteFn.includes('i += 100'), 'Nettoyage Storage par lots de 100 requis');
  assert.ok(convDeleteFn.includes('partial_failure'), 'Gestion explicite des échecs partiels Storage requise');
  assert.ok(!convDeleteFn.includes('v_msg.body') && !convDeleteFn.includes('message_body'), 'Aucun contenu privé dans l’audit');

  // Les 2 nouvelles Edge Functions doivent conserver verify_jwt = true (par défaut, non désactivé dans config.toml)
  assert.ok(!supabaseConfig.includes('[functions.admin-delete-user]'));
  assert.ok(!supabaseConfig.includes('[functions.manage-conversation-deletion]'));

  // Aucune utilisation ni exposition de clé service_role / secrète côté navigateur (src/)
  for (const file of collectFiles(path.join(rootDir, 'src'))) {
    const content = fs.readFileSync(file, 'utf8');
    assert.ok(
      !/import\.meta\.env\.[A-Z0-9_]*SERVICE_ROLE|process\.env\.SUPABASE_SERVICE_ROLE_KEY|sb_secret_[A-Za-z0-9_-]{8,}/i.test(
        content
      ),
      `Clé service_role / secrète interdite dans le frontend : ${path.relative(rootDir, file)}`
    );
  }

  // Respect strict de la palette identitaire dans les nouveaux composants admin
  for (const rel of [
    'src/components/admin/UserDeletionModal.tsx',
    'src/components/admin/AdminTasksPanel.tsx',
  ]) {
    const src = fs.readFileSync(path.join(rootDir, rel), 'utf8');
    assert.ok(src.includes('#1B4332') || src.includes('#F8F6F0') || src.includes('#A68438'), `Palette MUNE NDAHU MAHANG attendue dans ${rel}`);
  }

  // 38. Appels audio & vidéo directs WebRTC + relais TURN Metered côté serveur (zéro secret frontend)
  assert.equal(formatCallDuration(0), '00:00');
  assert.equal(formatCallDuration(65), '01:05');
  assert.equal(formatCallDuration(3725), '01:02:05');
  assert.equal(formatCallDuration(-10), '00:00');

  const defaultIce = buildIceServers();
  assert.equal(defaultIce.length, DEFAULT_STUN_SERVERS.length);
  assert.ok(defaultIce.length >= 4, 'Plusieurs serveurs STUN par défaut attendus');
  assert.equal(hasTurnServers(defaultIce), false);

  const sanitizedMetered = sanitizeIceServerList([
    { urls: 'stun:stun.l.google.com:19302' }, // doublon STUN existant
    { urls: 'javascript:alert(1)' }, // schéma invalide rejeté
    {
      urls: [
        'turns:global.relay.metered.ca:443?transport=tcp',
        'turn:global.relay.metered.ca:3478',
      ],
      username: 'metered-user',
      credential: 'metered-pass',
    },
  ]);
  assert.equal(sanitizedMetered.length, 2);

  const mergedIce = mergeIceServers(DEFAULT_STUN_SERVERS, sanitizedMetered);
  assert.equal(mergedIce.length, DEFAULT_STUN_SERVERS.length + 1, 'Les doublons STUN doivent être éliminés');
  assert.equal(hasTurnServers(mergedIce), true);
  assert.equal(
    buildRtcConfiguration({ forceRelay: true, iceServers: sanitizedMetered }).iceTransportPolicy,
    'relay'
  );

  // Vérification Edge Function get-turn-credentials & absence totale de secrets TURN dans src/
  const turnFnSrc = fs.readFileSync(
    path.join(rootDir, 'supabase/functions/get-turn-credentials/index.ts'),
    'utf8'
  );
  assert.ok(turnFnSrc.includes('userClient.auth.getUser()'), 'JWT check requis dans get-turn-credentials');
  assert.ok(turnFnSrc.includes('get_direct_call_access'), 'Vérification participant direct_call requise');
  assert.ok(turnFnSrc.includes('verify_video_room_access'), 'Vérification participant consultation requise');
  assert.ok(turnFnSrc.includes('\\.metered\\.(live|ca)'), 'Liste blanche stricte domaine Metered requise');
  assert.ok(turnFnSrc.includes('AbortController'), 'Timeout réseau requis sur appel API Metered');
  assert.ok(!supabaseConfig.includes('[functions.get-turn-credentials]'), 'verify_jwt doit rester actif');

  const webrtcSrc = fs.readFileSync(path.join(rootDir, 'src/utils/webrtc.ts'), 'utf8');
  assert.ok(!webrtcSrc.includes('VITE_TURN_'), 'Aucun identifiant TURN ne doit être lu via VITE_*');
  assert.ok(!webrtcSrc.includes('METERED_API_KEY'), 'METERED_API_KEY interdit côté client');

  for (const file of collectFiles(path.join(rootDir, 'src'))) {
    const content = fs.readFileSync(file, 'utf8');
    assert.ok(
      !/METERED_API_KEY|METERED_TURN_CREDENTIAL|VITE_TURN_CREDENTIAL/i.test(content),
      `Secret Metered/TURN interdit côté navigateur : ${path.relative(rootDir, file)}`
    );
  }

  const videoRoomSrcAfter = fs.readFileSync(
    path.join(rootDir, 'src/components/video/VideoConsultationRoom.tsx'),
    'utf8'
  );
  assert.ok(
    videoRoomSrcAfter.includes('fetchAuthorizedIceServers('),
    'VideoConsultationRoom doit récupérer les serveurs TURN via Edge Function'
  );

  const audioConstraints = getMediaStreamConstraints('audio');
  assert.equal(audioConstraints.video, false);
  assert.ok(audioConstraints.audio && typeof audioConstraints.audio === 'object');

  const videoConstraints = getMediaStreamConstraints('video');
  assert.ok(videoConstraints.video && typeof videoConstraints.video === 'object');

  assert.equal(DIRECT_CALL_RING_TIMEOUT_MS, 45_000);
  assert.equal(isActiveCallStatus('ringing'), true);
  assert.equal(isActiveCallStatus('connected'), true);
  assert.equal(isActiveCallStatus('ended'), false);
  assert.equal(isTerminalCallStatus('missed'), true);
  assert.equal(isTerminalCallStatus('busy'), true);
  assert.equal(isTerminalCallStatus('connecting'), false);

  const sampleCall: DirectCallRow = {
    id: 'call-1',
    conversation_id: 'conv-1',
    caller_id: 'user-a',
    callee_id: 'user-b',
    call_type: 'video',
    status: 'missed',
    room_token: 'tok-123',
    started_at: '2026-12-22T12:00:00Z',
    answered_at: null,
    ended_at: '2026-12-22T12:00:45Z',
    ended_by: 'user-a',
    end_reason: 'no_answer',
    duration_seconds: 0,
    created_at: '2026-12-22T12:00:00Z',
    updated_at: '2026-12-22T12:00:45Z',
  };
  assert.equal(describeCallLogEntry(sampleCall, 'user-b').label, 'Appel vidéo manqué');
  assert.equal(describeCallLogEntry(sampleCall, 'user-b').canCallBack, true);
  assert.equal(describeCallLogEntry(sampleCall, 'user-a').label, 'Appel vidéo sans réponse');
  assert.equal(
    describeCallLogEntry({ ...sampleCall, status: 'busy', call_type: 'audio' }, 'user-a').label,
    'Appel audio — correspondant occupé'
  );
  assert.equal(
    describeCallLogEntry({ ...sampleCall, status: 'ended', duration_seconds: 134, call_type: 'audio' }, 'user-a').label,
    'Appel audio · 02:14'
  );

  // Vérification structurelle & sécurité de la migration 202701010001
  const directCallsSql = fs.readFileSync(
    path.join(rootDir, 'supabase/migrations/202701010001_direct_messaging_calls.sql'),
    'utf8'
  );
  assert.ok(!/DROP\s+TABLE/i.test(directCallsSql), 'Aucune suppression de table autorisée');
  assert.ok(directCallsSql.includes('CREATE TABLE IF NOT EXISTS public.conversation_calls'));
  assert.ok(directCallsSql.includes('ALTER TABLE public.conversation_calls ENABLE ROW LEVEL SECURITY'));
  assert.ok(
    directCallsSql.includes('REVOKE INSERT, UPDATE, DELETE ON public.conversation_calls FROM PUBLIC, anon, authenticated'),
    'Aucune écriture client directe sur conversation_calls'
  );
  assert.ok(directCallsSql.includes('pg_advisory_xact_lock'), 'Verrou transactionnel anti-appels simultanés requis');
  assert.ok(directCallsSql.includes('public.is_blocked_between('), 'Contrôle de blocage requis');
  assert.ok(directCallsSql.includes('public.is_conversation_participant('), 'Contrôle strict de participation requis');
  assert.ok(directCallsSql.includes("'busy'"), 'Gestion de l’état occupé requise');
  assert.ok(directCallsSql.includes('ALTER PUBLICATION supabase_realtime ADD TABLE public.conversation_calls'));
  for (const rpc of [
    'initiate_direct_call(uuid, text)',
    'respond_to_direct_call(uuid, text)',
    'update_direct_call_state(uuid, text, text)',
    'get_direct_call_access(uuid)',
    'get_my_active_direct_call()',
    'list_conversation_call_history(uuid, integer)',
  ]) {
    assert.ok(
      directCallsSql.includes(`REVOKE ALL ON FUNCTION public.${rpc} FROM PUBLIC, anon`),
      `REVOKE PUBLIC/anon manquant pour ${rpc}`
    );
  }

  // Vérification ordre sécurité WebRTC, zéro MediaRecorder, suppression ancien message & palette
  const directCallCtxSrc = fs.readFileSync(path.join(rootDir, 'src/contexts/DirectCallContext.tsx'), 'utf8');
  assert.ok(
    directCallCtxSrc.indexOf('getDirectCallAccess(') < directCallCtxSrc.indexOf('getUserMedia('),
    'getDirectCallAccess doit être vérifié AVANT getUserMedia'
  );
  assert.ok(directCallCtxSrc.includes('buildRtcConfiguration'), 'Doit réutiliser buildRtcConfiguration');
  assert.ok(directCallCtxSrc.includes('fetchAuthorizedIceServers('), 'Doit récupérer les relais TURN via Edge Function');
  assert.ok(!directCallCtxSrc.includes('MediaRecorder'), 'Aucun enregistrement MediaRecorder autorisé');

  const directCallOverlaySrc = fs.readFileSync(
    path.join(rootDir, 'src/components/messaging/DirectCallOverlay.tsx'),
    'utf8'
  );
  assert.ok(!directCallOverlaySrc.includes('MediaRecorder'), 'Aucun enregistrement MediaRecorder autorisé');
  assert.ok(
    directCallOverlaySrc.includes('#1B4332') &&
      directCallOverlaySrc.includes('#F8F6F0') &&
      directCallOverlaySrc.includes('#A68438'),
    'Palette identitaire MUNE NDAHU MAHANG attendue dans DirectCallOverlay'
  );

  const messagingWsSrc = fs.readFileSync(
    path.join(rootDir, 'src/components/messaging/MessagingWorkspace.tsx'),
    'utf8'
  );
  assert.ok(
    !messagingWsSrc.includes('Les appels directs ne sont pas encore activés sur cette messagerie'),
    'L’ancien message de désactivation des appels doit être supprimé'
  );
  assert.ok(messagingWsSrc.includes("startCall(activeConv, 'audio')"), 'Bouton appel audio requis');
  assert.ok(messagingWsSrc.includes("startCall(activeConv, 'video')"), 'Bouton appel vidéo requis');

  const appSrc = fs.readFileSync(path.join(rootDir, 'src/App.tsx'), 'utf8');
  assert.ok(appSrc.includes('<DirectCallProvider>') && appSrc.includes('<DirectCallOverlay />'));

  // 39. Guidage UX vers la procédure exceptionnelle auditée (sans affaiblir le double contrôle)
  const adminSvcSrc = fs.readFileSync(path.join(rootDir, 'src/services/adminService.ts'), 'utf8');
  const rbacSvcSrc = fs.readFileSync(path.join(rootDir, 'src/services/rbacService.ts'), 'utf8');
  assert.ok(
    adminSvcSrc.includes('exige la procédure exceptionnelle auditée') &&
      rbacSvcSrc.includes('exige la procédure exceptionnelle auditée') &&
      rbacSql.includes('exige la procédure exceptionnelle auditée'),
    'Les garde-fous SQL/services sur les rôles de direction doivent rester intacts'
  );
  assert.ok(
    adminPageContent.includes('requestExceptionalDirectionChange') &&
      adminPageContent.includes("actionType: 'revoke_direction_role'") &&
      adminPageContent.includes("setGovernanceSubTab('direction_requests')") &&
      adminPageContent.includes('initialSubTab={governanceSubTab}'),
    'AdminDashboardPage doit guider le retrait de rôle de direction vers la procédure exceptionnelle auditée'
  );
  assert.ok(
    govPanel.includes('En attente d’un autre compte de direction') &&
      govPanel.includes('Validation impossible par le compte ciblé') &&
      govPanel.includes('initialSubTab'),
    'DirectionGovernancePanel doit expliquer le double contrôle et prévenir l’auto-retrait'
  );

  // 40. Galerie institutionnelle C.I.T.R.A.B. & correctif définitif des commentaires
  const postCommentsSrc = fs.readFileSync(
    path.join(rootDir, 'src/components/community/PostCommentsSection.tsx'),
    'utf8'
  );
  assert.ok(
    postCommentsSrc.includes('onTotalCountChangeRef') &&
      postCommentsSrc.includes('requestSeqRef') &&
      postCommentsSrc.includes('confirmedLocalIdsRef') &&
      postCommentsSrc.includes('fetchError'),
    'PostCommentsSection doit stabiliser onTotalCountChange, séquencer les requêtes, préserver les commentaires locaux et distinguer les erreurs'
  );
  assert.ok(
    postCommentsSrc.includes('threads.length === 0 && displayedTotal === 0'),
    'PostCommentsSection ne doit jamais afficher l’état vide si des commentaires existent'
  );

  const communitySvcSrc = fs.readFileSync(
    path.join(rootDir, 'src/services/communityService.ts'),
    'utf8'
  );
  assert.ok(
    communitySvcSrc.includes('error: string | null;') &&
      communitySvcSrc.includes('error: missing ? null : translateCommunityError(error)'),
    'fetchCommentsForTarget doit exposer l’erreur au lieu de retourner silencieusement une liste vide'
  );

  const mediaSvcSrc = fs.readFileSync(
    path.join(rootDir, 'src/services/mediaStorageService.ts'),
    'utf8'
  );
  assert.ok(
    mediaSvcSrc.includes('OFFICIAL_BOARD_GALLERY_ENTRY') &&
      mediaSvcSrc.includes('isOfficialBoardMediaItem') &&
      mediaSvcSrc.includes('Planche officielle C.I.T.R.A.B.') &&
      mediaSvcSrc.includes('Harpe sacrée Ngombi'),
    'mediaStorageService doit centraliser les deux visuels officiels C.I.T.R.A.B. sans doublon'
  );

  const publicShellGallerySrc = fs.readFileSync(
    path.join(rootDir, 'src/pages/PublicPageShell.tsx'),
    'utf8'
  );
  assert.ok(
    publicShellGallerySrc.includes('adminPhotoItems.length > 0 ? adminPhotoItems : baseItems') &&
      publicShellGallerySrc.includes('handleMediaCommentCountChange') &&
      publicShellGallerySrc.includes('handleContentCommentCountChange'),
    'PublicPageShell doit rendre les médias Supabase sans doublon statique et utiliser des callbacks stables pour les commentaires'
  );

  const editorSpaceGallerySrc = fs.readFileSync(
    path.join(rootDir, 'src/pages/EditorSpacePage.tsx'),
    'utf8'
  );
  assert.ok(
    editorSpaceGallerySrc.includes('<MediaManagerSection') &&
      editorSpaceGallerySrc.includes('canDelete={false}'),
    'EditorSpacePage doit permettre l’édition/remplacement des médias sans droit de suppression'
  );

  const galleryMigrationSql = fs.readFileSync(
    path.join(
      rootDir,
      'supabase/migrations/202701020001_gallery_institutional_media_and_comments_fix.sql'
    ),
    'utf8'
  );
  assert.ok(
    galleryMigrationSql.includes("WHERE NOT EXISTS") &&
      galleryMigrationSql.includes('Harpe sacrée Ngombi') &&
      galleryMigrationSql.includes('Planche officielle C.I.T.R.A.B.') &&
      galleryMigrationSql.includes('uq_post_likes_user_target') &&
      galleryMigrationSql.includes('supabase_realtime') &&
      !/DROP\s+TABLE/i.test(galleryMigrationSql),
    'La migration 202701020001 doit être idempotente, non destructive, sans doublon et couvrir RLS + Realtime'
  );

  // 41. Présence en temps réel & durcissements issus de l'audit général
  assert.equal(sanitizePresenceDisplayName('Jean <script> jean@example.ga'), 'Jean script');
  assert.equal(sanitizePresenceDisplayName('   '), 'Utilisateur');
  assert.equal(derivePublicPresenceScope(['member', 'patient']), 'community');
  assert.equal(derivePublicPresenceScope(['editor']), 'editorial');
  assert.equal(derivePublicPresenceScope(['spiritual_responsible']), 'direction');
  assert.equal(derivePublicPresenceScope(['administrator']), 'direction');

  const safePayload = buildPresencePayload({
    userId: '11111111-1111-4111-8111-111111111111',
    fullName: 'Papa Eli eli@citrag.ga',
    avatarUrl: 'javascript:alert(1)',
    roles: ['member', 'patient'],
    sessionId: 'tab-a',
    connectedAt: '2026-12-26T10:00:00.000Z',
  });
  assert.equal(safePayload.avatarUrl, null);
  assert.equal(safePayload.scope, 'community');
  assert.ok(!('email' in safePayload), 'La présence ne doit jamais diffuser d’adresse e-mail');
  assert.ok(!safePayload.displayName.includes('@'), 'Le nom diffusé ne doit contenir aucun e-mail');

  const aggregated = aggregatePresenceState({
    '11111111-1111-4111-8111-111111111111': [
      {
        userId: '11111111-1111-4111-8111-111111111111',
        displayName: 'Alpha',
        scope: 'community',
        sessionId: 'device-1',
        connectedAt: '2026-12-26T10:00:00Z',
      },
      {
        userId: '11111111-1111-4111-8111-111111111111',
        displayName: 'Alpha',
        scope: 'community',
        sessionId: 'device-2',
        connectedAt: '2026-12-26T10:05:00Z',
      },
    ],
    invalid_key: [{ userId: 'not-a-uuid', displayName: 'Invalid' }],
  });
  assert.equal(aggregated.length, 1);
  assert.equal(aggregated[0].deviceCount, 2);
  assert.equal(formatPresenceCountLabel(0), 'Aucun utilisateur visible en ligne');
  assert.equal(formatPresenceCountLabel(1), '1 utilisateur en ligne');
  assert.equal(formatPresenceCountLabel(3), '3 utilisateurs en ligne');

  const presenceCtxSrc = fs.readFileSync(
    path.join(rootDir, 'src/contexts/PresenceContext.tsx'),
    'utf8'
  );
  assert.ok(
    presenceCtxSrc.includes('channel.untrack()') &&
      presenceCtxSrc.includes('removeChannel(channel)') &&
      presenceCtxSrc.includes("window.addEventListener('offline'") &&
      presenceCtxSrc.includes("window.addEventListener('pagehide'"),
    'PresenceContext doit gérer untrack, offline, pagehide et le nettoyage complet du canal'
  );

  const messagingWsPresenceSrc = fs.readFileSync(
    path.join(rootDir, 'src/components/messaging/MessagingWorkspace.tsx'),
    'utf8'
  );
  assert.ok(
    messagingWsPresenceSrc.includes('usePresence') &&
      messagingWsPresenceSrc.includes('isUserOnline') &&
      messagingWsPresenceSrc.includes("'En ligne'") &&
      messagingWsPresenceSrc.includes("'Hors ligne'"),
    'MessagingWorkspace doit afficher la présence temps réel dans la liste et l’en-tête'
  );

  const patientPageSrc = fs.readFileSync(
    path.join(rootDir, 'src/pages/PatientSpacePage.tsx'),
    'utf8'
  );
  assert.ok(
    patientPageSrc.includes('showDirectory={false}'),
    'PatientSpacePage ne doit jamais exposer d’annuaire global des utilisateurs en ligne'
  );

  for (const fnName of [
    'admin-delete-user',
    'manage-conversation-deletion',
    'get-turn-credentials',
  ]) {
    const fnSrc = fs.readFileSync(
      path.join(rootDir, `supabase/functions/${fnName}/index.ts`),
      'utf8'
    );
    assert.ok(
      !fnSrc.includes("?? '*'") &&
        fnSrc.includes('getAllowedOrigin(req)') &&
        fnSrc.includes('Vary: \'Origin\''),
      `La fonction ${fnName} ne doit plus utiliser de CORS générique * et doit envoyer Vary: Origin`
    );
  }

  const citragAiFnSrc = fs.readFileSync(
    path.join(rootDir, 'supabase/functions/citrag-ai/index.ts'),
    'utf8'
  );
  assert.ok(
    citragAiFnSrc.includes('checkRateLimit(adminRateBuckets') &&
      citragAiFnSrc.includes('checkRateLimit(publicRateBuckets') &&
      citragAiFnSrc.includes('rawCandidates'),
    'citrag-ai doit limiter les requêtes et assainir les candidats smart_search'
  );

  const aiServerSrc = fs.readFileSync(path.join(rootDir, 'server/aiServer.ts'), 'utf8');
  assert.ok(
    aiServerSrc.includes("r.role === 'spiritual_responsible'"),
    'server/aiServer.ts doit autoriser le rôle officiel spiritual_responsible'
  );

  const richEditorSrc = fs.readFileSync(
    path.join(rootDir, 'src/components/admin/RichTextEditor.tsx'),
    'utf8'
  );
  assert.ok(
    richEditorSrc.includes('const normalized = sanitizeRichTextHtml(value || \'\', maxLength);') &&
      richEditorSrc.includes('lastEmittedRef.current = sanitized;'),
    'RichTextEditor doit assainir la prop value avant toute écriture dans innerHTML'
  );

  // 42. Clic sur un utilisateur en ligne -> conversation privée directe (zéro doublon, sécurité stricte)
  const uuidA = '11111111-1111-4111-8111-111111111111';
  const uuidB = '22222222-2222-4222-8222-222222222222';
  assert.equal(validateDirectMessageTarget('', uuidB).ok, false);
  assert.equal(validateDirectMessageTarget(uuidA, 'invalid').ok, false);
  assert.equal(validateDirectMessageTarget(uuidA, uuidA).ok, false);
  assert.match(
    validateDirectMessageTarget(uuidA, uuidA).ok
      ? ''
      : (validateDirectMessageTarget(uuidA, uuidA) as { ok: false; reason: string }).reason,
    /propre compte/
  );
  assert.deepEqual(validateDirectMessageTarget(uuidA, uuidB), { ok: true });

  assert.match(
    translateDirectConversationError(new Error('un blocage est actif')),
    /blocage/
  );
  assert.match(
    translateDirectConversationError({ code: '42501', message: 'permission denied' }),
    /autorisation/
  );
  assert.match(
    translateDirectConversationError({ code: 'PGRST202', message: 'function does not exist' }),
    /migration SQL/
  );
  assert.match(
    translateDirectConversationError(new Error('Failed to fetch')),
    /Erreur réseau/
  );

  const onlinePanelSrc = fs.readFileSync(
    path.join(rootDir, 'src/components/presence/OnlineUsersPanel.tsx'),
    'utf8'
  );
  assert.ok(
    onlinePanelSrc.includes('inFlightUserRef') &&
      onlinePanelSrc.includes('getOrCreateDirectConversation') &&
      onlinePanelSrc.includes('validateDirectMessageTarget') &&
      onlinePanelSrc.includes('Envoyer un message') &&
      onlinePanelSrc.includes('onOpenConversation && !isSelf'),
    'OnlineUsersPanel doit empêcher l’auto-conversation, les doubles clics rapides et réutiliser getOrCreateDirectConversation'
  );

  assert.ok(
    messagingWsPresenceSrc.includes('initialConversationId') &&
      messagingWsPresenceSrc.includes('onInitialConversationHandled') &&
      messagingWsPresenceSrc.includes('Conversation introuvable ou accès refusé.'),
    'MessagingWorkspace doit ouvrir initialConversationId uniquement si la conversation appartient au compte connecté'
  );

  for (const hostPage of [
    'src/pages/AdminDashboardPage.tsx',
    'src/pages/MemberSpacePage.tsx',
    'src/pages/ResponsibleSpacePage.tsx',
    'src/pages/EditorSpacePage.tsx',
  ]) {
    const src = fs.readFileSync(path.join(rootDir, hostPage), 'utf8');
    assert.ok(
      src.includes('onOpenConversation={') && src.includes('initialConversationId={pendingConversationId}'),
      `${hostPage} doit relier OnlineUsersPanel à MessagingWorkspace via pendingConversationId`
    );
  }

  console.log('ALL AUTH, MEMBER, RBAC, ZOD, UPLOAD, MEDIA, ANALYTICS, GEO, HEADERS, PWA, PASSWORD, IDENTITY, SIGNUP, GALLERY, NOTIFICATIONS, I18N, ANDROID PWA, VERCEL OAUTH, MEDIA HOME/RICH TEXT, COMMUNITY, AI CENTER, SERVER AUTH ALERTS, INSTANT MESSAGING/CITRAB, 5-ROLE RBAC/AUDIT, PATIENT DIAGNOSTIC, WORKFLOW/WEBRTC, REMINDERS, ADMIN NUMBERING/TASKS/DELETION, DIRECT CALLS, EXCEPTIONAL DIRECTION GOVERNANCE, INSTITUTIONAL GALLERY/COMMENTS FIX, REALTIME PRESENCE/AUDIT HARDENING & ONLINE USER DIRECT MESSAGING TESTS PASSED (42/42)');
}

runTests();
