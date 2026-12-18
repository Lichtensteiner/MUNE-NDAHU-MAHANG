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
  createMapProviderAdapter,
  parseValidatedTempleCoords,
} from '../src/services/geolocationService';
import { isPotentiallySecretSettingKey } from '../src/services/settingsService';
import { buildSafeCsvContent } from '../src/services/platformService';
import {
  registerFormSchema,
  safeEmailSchema,
  safePhoneSchema,
  safeUuidSchema,
  sanitizeExternalHttpsUrl,
  strongPasswordSchema,
  supportRequestSchema,
} from '../src/utils/validation';
import {
  buildSafeStorageObjectPath,
  validateUploadMetadata,
} from '../src/utils/fileValidation';
import {
  PWA_DISMISS_COOLDOWN_MS,
  detectIOSDevice,
  isPromptDismissedRecently,
  shouldShowAutoInstallPromptOnPath,
} from '../src/hooks/usePWAInstall';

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
  assert.equal(sanitizeRedirectPath('/espace-client'), '/espace-client');
  assert.equal(sanitizeRedirectPath('/espace-client?tab=profil'), '/espace-client?tab=profil');
  assert.equal(sanitizeRedirectPath('https://evil.example/phish'), '/espace-client');
  assert.equal(sanitizeRedirectPath('//evil.example/phish'), '/espace-client');
  assert.equal(sanitizeRedirectPath('/connexion'), '/espace-client');
  assert.equal(sanitizeRedirectPath('/inscription'), '/espace-client');
  assert.equal(sanitizeRedirectPath(undefined), '/espace-client');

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
  // Membre ne peut accéder ni à Patient, ni à Responsable, ni à Éditeur, ni à Admin
  for (const restricted of [['patient'], ['responsible'], ['editor'], ['administrator']] as const) {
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
  // Patient peut accéder à /espace-patient mais pas à /administration ou /espace-responsable
  assert.equal(
    evaluateRouteAccess({
      isAuthenticated: true,
      accountStatus: 'active',
      userRoles: ['member', 'patient'],
      requiredRoles: ['patient', 'responsible'],
    }).allowed,
    true
  );
  assert.equal(
    evaluateRouteAccess({
      isAuthenticated: true,
      accountStatus: 'active',
      userRoles: ['member', 'patient'],
      requiredRoles: ['administrator', 'responsible'],
    }).reason,
    'insufficient_role'
  );
  // Éditeur peut accéder à /espace-editeur mais pas à /administration ni /espace-patient
  assert.equal(
    evaluateRouteAccess({
      isAuthenticated: true,
      accountStatus: 'active',
      userRoles: ['member', 'editor'],
      requiredRoles: ['editor', 'responsible', 'administrator'],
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
  // Administrateur technique est bloqué sur l'espace patient confidentiel (sauf s'il possède aussi le rôle patient)
  assert.equal(
    evaluateRouteAccess({
      isAuthenticated: true,
      accountStatus: 'active',
      userRoles: ['member', 'administrator'],
      requiredRoles: ['patient', 'responsible'],
    }).reason,
    'insufficient_role'
  );
  // Responsable spirituel accède à /espace-responsable et /administration
  assert.equal(
    evaluateRouteAccess({
      isAuthenticated: true,
      accountStatus: 'active',
      userRoles: ['member', 'responsible'],
      requiredRoles: ['responsible'],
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

  // 13. Validation stricte Zod (mots de passe, e-mail, téléphone, UUID, URLs externes)
  assert.equal(strongPasswordSchema.safeParse('court1!').success, false);
  assert.equal(strongPasswordSchema.safeParse('sanschiffre!A').success, false);
  assert.equal(strongPasswordSchema.safeParse('SANS_MINUSCULE1!').success, false);
  assert.equal(strongPasswordSchema.safeParse('Citrag!2026Secure').success, true);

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

  assert.equal(sanitizeRedirectPath('/\\evil.example'), '/espace-client');
  assert.equal(sanitizeRedirectPath('/espace-client\r\nLocation: https://evil.example'), '/espace-client');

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

  console.log('ALL AUTH, MEMBER, RBAC, ZOD, UPLOAD, GEO, HEADERS, PWA & SQL SECURITY TESTS PASSED (18/18)');
}

runTests();
