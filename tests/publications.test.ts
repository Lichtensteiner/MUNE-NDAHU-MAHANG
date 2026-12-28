import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  filterHomePublications,
  filterTickerAnnouncements,
  sanitizeMediaOrLocalUrl,
} from '../src/services/cmsPublicService';
import { computeUnreferencedPaths } from '../src/services/mediaStorageService';
import {
  PUBLICATION_IMAGE_MAX_BYTES,
  buildOrganizedMediaPath,
  validatePublicationImageMetadata,
} from '../src/utils/fileValidation';
import { contentInputSchema } from '../src/utils/validation';
import type { SiteContentItem } from '../src/types/domain';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function makePublication(overrides: Partial<SiteContentItem> = {}): SiteContentItem {
  return {
    id: overrides.id ?? '11111111-1111-4111-8111-111111111111',
    slug: overrides.slug ?? 'pub-test',
    category: overrides.category ?? 'publication',
    title: overrides.title ?? 'Publication officielle test',
    subtitle: overrides.subtitle ?? null,
    body: overrides.body ?? 'Contenu officiel de test validé pour la plateforme MUNE NDAHU MAHANG.',
    image_url: overrides.image_url ?? null,
    image_storage_path: overrides.image_storage_path ?? null,
    show_on_home: overrides.show_on_home,
    status: overrides.status ?? 'published',
    display_order: overrides.display_order ?? 0,
    created_by: overrides.created_by ?? null,
    updated_by: overrides.updated_by ?? null,
    published_at: overrides.published_at ?? '2026-12-20T10:00:00Z',
    created_at: overrides.created_at ?? '2026-12-20T09:00:00Z',
    updated_at: overrides.updated_at ?? '2026-12-20T10:00:00Z',
  };
}

function runTests() {
  let passed = 0;
  const check = (label: string, fn: () => void) => {
    fn();
    passed += 1;
    console.log(`  PASS  ${label}`);
  };

  const JPEG_MAGIC = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  const PNG_MAGIC = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const WEBP_MAGIC = new Uint8Array([
    0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
  ]);
  const FAKE_HTML_MAGIC = new Uint8Array([0x3c, 0x73, 0x63, 0x72, 0x69, 0x70, 0x74, 0x3e]);

  // 1. Validation des images de publication (desktop & mobile)
  check('JPG, JPEG, PNG et WEBP valides sont acceptés', () => {
    assert.equal(
      validatePublicationImageMetadata({
        fileName: 'photo-bureau.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 245_000,
        headerBytes: JPEG_MAGIC,
      }).ok,
      true
    );
    assert.equal(
      validatePublicationImageMetadata({
        fileName: 'MOBILE_PHOTO.JPEG',
        mimeType: '', // Certains sélecteurs Android retournent file.type vide
        sizeBytes: 512_000,
        headerBytes: JPEG_MAGIC,
      }).ok,
      true
    );
    assert.equal(
      validatePublicationImageMetadata({
        fileName: 'affiche.png',
        mimeType: 'image/png',
        sizeBytes: 1_200_000,
        headerBytes: PNG_MAGIC,
      }).ok,
      true
    );
    assert.equal(
      validatePublicationImageMetadata({
        fileName: 'ceremonie.webp',
        mimeType: 'image/webp',
        sizeBytes: 850_000,
        headerBytes: WEBP_MAGIC,
      }).ok,
      true
    );
  });

  check('Formats non autorisés, fichiers vides, >10 Mo, path traversal et faux MIME sont rejetés', () => {
    for (const bad of [
      { fileName: 'vecteur.svg', mimeType: 'image/svg+xml', sizeBytes: 1000, headerBytes: FAKE_HTML_MAGIC },
      { fileName: 'doc.pdf', mimeType: 'application/pdf', sizeBytes: 2000 },
      { fileName: 'anim.gif', mimeType: 'image/gif', sizeBytes: 2000 },
      { fileName: 'script.exe', mimeType: 'application/octet-stream', sizeBytes: 2000 },
      { fileName: '../escape.jpg', mimeType: 'image/jpeg', sizeBytes: 2000, headerBytes: JPEG_MAGIC },
      { fileName: 'vide.jpg', mimeType: 'image/jpeg', sizeBytes: 0, headerBytes: JPEG_MAGIC },
      {
        fileName: 'trop-lourd.png',
        mimeType: 'image/png',
        sizeBytes: PUBLICATION_IMAGE_MAX_BYTES + 1,
        headerBytes: PNG_MAGIC,
      },
      {
        fileName: 'faux-jpeg.jpg',
        mimeType: 'image/jpeg',
        sizeBytes: 2048,
        headerBytes: FAKE_HTML_MAGIC,
      },
    ]) {
      const res = validatePublicationImageMetadata(bad);
      assert.equal(res.ok, false, `Aurait dû rejeter ${bad.fileName}`);
    }
  });

  check('Chemin Storage organisé sous publications/ sans caractères dangereux', () => {
    const p = buildOrganizedMediaPath(
      'publications',
      'Cérémonie officielle été 2026!.webp',
      '.webp',
      new Date('2026-12-28T10:00:00Z')
    );
    assert.match(p, /^media\/2026\/12\/publications\/ceremonie-officielle-ete-2026-[a-z0-9-]+\.webp$/);
    assert.equal(p.includes('..'), false);
  });

  // 2. Schéma de validation du formulaire (avec et sans image, URL sûre)
  check('Validation Zod : publication avec image HTTPS valide et sans image', () => {
    const withImage = contentInputSchema.safeParse({
      category: 'publication',
      title: 'Communiqué officiel',
      subtitle: 'Information aux membres',
      body: 'Voici le texte complet du communiqué officiel du temple.',
      image_url: 'https://example.supabase.co/storage/v1/object/public/public-media/media/2026/12/publications/test.webp',
      image_storage_path: 'media/2026/12/publications/test.webp',
      show_on_home: true,
      status: 'published',
      display_order: 0,
    });
    assert.equal(withImage.success, true);

    const withoutImage = contentInputSchema.safeParse({
      category: 'announcement',
      title: 'Annonce sans visuel',
      subtitle: null,
      body: 'Annonce officielle publiée sans image jointe.',
      image_url: '',
      image_storage_path: null,
      show_on_home: true,
      status: 'published',
      display_order: 0,
    });
    assert.equal(withoutImage.success, true);
  });

  check('Validation Zod & sanitizeMediaOrLocalUrl bloquent javascript:, data: et path traversal', () => {
    assert.equal(sanitizeMediaOrLocalUrl('javascript:alert(1)'), null);
    assert.equal(sanitizeMediaOrLocalUrl('data:image/svg+xml,<svg/>'), null);
    assert.equal(sanitizeMediaOrLocalUrl('http://insecure.example/a.jpg'), null);

    const badUrl = contentInputSchema.safeParse({
      category: 'news',
      title: 'Test XSS',
      body: 'Contenu suffisamment long pour le test.',
      image_url: 'javascript:alert(1)',
      status: 'draft',
    });
    assert.equal(badUrl.success, false);

    const badPath = contentInputSchema.safeParse({
      category: 'news',
      title: 'Test traversal',
      body: 'Contenu suffisamment long pour le test.',
      image_url: '',
      image_storage_path: '../secret/file.png',
      status: 'draft',
    });
    assert.equal(badPath.success, false);
  });

  // 3. Filtrage, tri (plus récentes d'abord) et déduplication accueil & bandeau
  check('filterHomePublications : statut published, tri récent d’abord, sans sections techniques ni doublons', () => {
    const nowMs = new Date('2026-12-28T12:00:00Z').getTime();
    const oldest = makePublication({
      id: 'aaaa1111-1111-4111-8111-111111111111',
      title: 'Ancienne publication',
      published_at: '2026-12-01T10:00:00Z',
    });
    const newest = makePublication({
      id: 'bbbb2222-2222-4222-8222-222222222222',
      title: 'Dernière annonce',
      category: 'announcement',
      published_at: '2026-12-27T10:00:00Z',
      image_url: 'https://example.supabase.co/storage/v1/object/public/public-media/media/a.jpg',
    });
    const duplicateNewest = makePublication({
      ...newest,
      title: 'Dernière annonce (doublon rafraîchissement)',
    });
    const draft = makePublication({
      id: 'cccc3333-3333-4333-8333-333333333333',
      status: 'draft',
    });
    const pending = makePublication({
      id: 'dddd4444-4444-4444-8444-444444444444',
      status: 'pending_validation',
    });
    const hiddenFromHome = makePublication({
      id: 'eeee5555-5555-4555-8555-555555555555',
      show_on_home: false,
    });
    const techSection = makePublication({
      id: 'ffff6666-6666-4666-8666-666666666666',
      category: 'page_section',
    });
    const serviceItem = makePublication({
      id: '99997777-7777-4777-8777-777777777777',
      category: 'service',
    });
    const futureScheduled = makePublication({
      id: '88888888-8888-4888-8888-888888888888',
      published_at: '2027-01-10T10:00:00Z',
    });
    const historicNoFlag = makePublication({
      id: '77779999-9999-4999-8999-999999999999',
      title: 'Historique sans colonne show_on_home',
      show_on_home: undefined,
      published_at: '2026-12-15T10:00:00Z',
    });

    const result = filterHomePublications(
      [
        oldest,
        duplicateNewest,
        newest,
        draft,
        pending,
        hiddenFromHome,
        techSection,
        serviceItem,
        futureScheduled,
        historicNoFlag,
      ],
      nowMs
    );

    assert.deepEqual(
      result.map((r) => r.id),
      [
        duplicateNewest.id,
        historicNoFlag.id,
        oldest.id,
      ]
    );
  });

  check('filterTickerAnnouncements réutilise les mêmes publications sans doublons et respecte la limite', () => {
    const items = Array.from({ length: 15 }, (_, idx) =>
      makePublication({
        id: `00000000-0000-4000-8000-${String(idx).padStart(12, '0')}`,
        title: `Annonce ${idx + 1}`,
        published_at: new Date(Date.UTC(2026, 11, idx + 1, 10, 0, 0)).toISOString(),
      })
    );
    const ticker = filterTickerAnnouncements([...items, items[14]], 8);
    assert.equal(ticker.length, 8);
    assert.equal(ticker[0].title, 'Annonce 15');
    assert.equal(new Set(ticker.map((t) => t.id)).size, 8);
  });

  check('computeUnreferencedPaths empêche de supprimer un fichier encore utilisé par une autre publication', () => {
    const safe = computeUnreferencedPaths(
      ['media/2026/12/publications/partage.jpg', 'media/2026/12/publications/unique.jpg'],
      ['media/2026/12/publications/partage.jpg']
    );
    assert.deepEqual(safe, ['media/2026/12/publications/unique.jpg']);
  });

  // 4. Audits statiques : suppression du champ URL manuel, intégration uploader, ticker, RLS & migration
  const adminSrc = fs.readFileSync(path.join(rootDir, 'src/pages/AdminDashboardPage.tsx'), 'utf8');
  const editorSrc = fs.readFileSync(path.join(rootDir, 'src/pages/EditorSpacePage.tsx'), 'utf8');
  const uploaderSrc = fs.readFileSync(
    path.join(rootDir, 'src/components/admin/PublicationImageUploader.tsx'),
    'utf8'
  );
  const tickerSrc = fs.readFileSync(
    path.join(rootDir, 'src/components/public/AnnouncementsTicker.tsx'),
    'utf8'
  );
  const homePubSrc = fs.readFileSync(
    path.join(rootDir, 'src/components/public/HomePublicationsSection.tsx'),
    'utf8'
  );
  const publicShellSrc = fs.readFileSync(path.join(rootDir, 'src/pages/PublicPageShell.tsx'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(rootDir, 'src/index.css'), 'utf8');
  const migrationPath = path.join(
    rootDir,
    'supabase/migrations/202701080001_publications_home_and_storage.sql'
  );
  const rollbackPath = path.join(
    rootDir,
    'supabase/migrations/202701080001_publications_home_and_storage.down.sql'
  );

  check('Le champ manuel Image (https:// ou /assets/…) a été supprimé et remplacé par PublicationImageUploader', () => {
    assert.equal(adminSrc.includes('Image (https:// ou /assets/…'), false);
    assert.equal(adminSrc.includes('<PublicationImageUploader'), true);
    assert.equal(editorSrc.includes('<PublicationImageUploader'), true);
    assert.equal(uploaderSrc.includes('accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"'), true);
    assert.equal(uploaderSrc.includes('Remplacer'), true);
    assert.equal(uploaderSrc.includes('Retirer'), true);
    assert.equal(uploaderSrc.includes('Téléversement…'), true);
  });

  check('La page d’accueil intègre le bandeau défilant, la section automatique et la lecture complète avec likes/commentaires', () => {
    assert.equal(publicShellSrc.includes('<AnnouncementsTicker'), true);
    assert.equal(publicShellSrc.includes('<HomePublicationsSection'), true);
    assert.equal(publicShellSrc.includes('<PublicationDetailModal'), true);
    assert.equal(publicShellSrc.includes("table: 'site_contents'"), true);
    assert.equal(publicShellSrc.includes('removeChannel(contentChannel)'), true);
    assert.equal(tickerSrc.includes('prefers-reduced-motion'), true);
    assert.equal(tickerSrc.includes('aria-pressed={userPaused}'), true);
    assert.equal(tickerSrc.includes('onMouseEnter'), true);
    assert.equal(tickerSrc.includes('onTouchStart'), true);
    assert.equal(cssSrc.includes('citrag-ticker-scroll'), true);
    assert.equal(cssSrc.includes('@media (prefers-reduced-motion: reduce)'), true);
    assert.equal(homePubSrc.includes('Lire la suite'), true);
    assert.equal(homePubSrc.includes('PostReactionBar'), true);
    assert.equal(homePubSrc.includes('PostCommentsSection'), true);
  });

  check('Sécurité statique : zéro dangerouslySetInnerHTML, zéro window.alert, migration idempotente + rollback présents', () => {
    for (const [name, src] of [
      ['PublicationImageUploader.tsx', uploaderSrc],
      ['AnnouncementsTicker.tsx', tickerSrc],
      ['HomePublicationsSection.tsx', homePubSrc],
    ] as const) {
      assert.equal(src.includes('dangerouslySetInnerHTML'), false, name);
      assert.equal(src.includes('window.alert'), false, name);
      assert.equal(src.includes('window.open('), false, name);
    }

    assert.equal(fs.existsSync(migrationPath), true);
    assert.equal(fs.existsSync(rollbackPath), true);
    const migSql = fs.readFileSync(migrationPath, 'utf8');
    assert.equal(migSql.includes('ADD COLUMN IF NOT EXISTS image_storage_path text'), true);
    assert.equal(migSql.includes('ADD COLUMN IF NOT EXISTS show_on_home boolean NOT NULL DEFAULT true'), true);
    assert.equal(migSql.includes('chk_site_contents_image_url_safe'), true);
    assert.equal(migSql.includes("'public-media'"), true);
    assert.equal(migSql.includes('CREATE INDEX IF NOT EXISTS idx_site_contents_home_published'), true);
    // Vérifie qu'on ne recrée pas de table de publications parallèle
    assert.equal(/CREATE\s+TABLE/i.test(migSql), false);
    // Vérifie qu'on ne supprime jamais le bucket ou les fichiers existants
    assert.equal(/DELETE\s+FROM\s+storage\./i.test(migSql), false);
  });

  console.log(`\nToutes les vérifications Publications ont réussi (${passed}/${passed}).`);
}

runTests();
